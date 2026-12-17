-- Amana — 0011: vários serviços num agendamento só (pelo link).
-- Aplicar por cima da 0010, sem apagar dados.
--
-- O cliente marca mais de um serviço no mesmo horário: a duração é a soma, e quem atende precisa fazer
-- todos. Cada serviço fica em `agendamento_servicos` com o preço da hora da marcação (mudar o preço
-- depois não altera o que já foi marcado). `agendamentos.servico_id` continua guardando o primeiro
-- serviço: o app antigo, os relatórios e os agendamentos que o dono marca (um serviço só) seguem como
-- eram. Agendamento sem linhas aqui vale só pelo `servico_id`.

create table agendamento_servicos (
  agendamento_id uuid not null references agendamentos (id) on delete cascade,
  servico_id uuid not null references servicos (id),
  ordem integer not null default 1,
  preco_centavos integer check (preco_centavos is null or preco_centavos >= 0),
  primary key (agendamento_id, servico_id)
);
alter table agendamento_servicos enable row level security;
create policy dono_agendamento_servicos on agendamento_servicos for all to authenticated
  using (eh_dono()) with check (eh_dono());
grant select, insert, update, delete on agendamento_servicos to authenticated;

-- Se o dono trocar o serviço de um agendamento, a lista de vários serviços deixa de valer.
create function limpar_itens_ao_trocar_servico() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.servico_id is distinct from old.servico_id then
    delete from agendamento_servicos where agendamento_id = new.id;
  end if;
  return new;
end
$$;
create trigger agendamentos_trocou_servico after update of servico_id on agendamentos
  for each row execute function limpar_itens_ao_trocar_servico();
revoke execute on function limpar_itens_ao_trocar_servico() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Horários para uma combinação de serviços: duração somada, só quem faz todos.
-- Resposta no formato de um serviço de horarios_publicos, mais a duração total.

create function horarios_servicos_em(agora timestamptz, ids uuid[]) returns jsonb
language sql stable security definer set search_path = public
as $$
  with pedido as (
    select coalesce(array_agg(distinct x), '{}') as ids from unnest(ids) x where x is not null
  ),
  sel as (
    select s.* from servicos s, pedido where s.ativo and s.id = any (pedido.ids)
  ),
  tot as (
    select (select count(*) from sel) as n, (select sum(duracao_min) from sel)::integer as dur,
           cardinality((select ids from pedido)) as pedidos
  ),
  fazem as (
    -- pessoas ativas que fazem todos os serviços pedidos
    select p.id as pessoa_id, p.nome, p.ordem
    from pessoas p
    where p.ativo and not exists (
      select 1 from sel where not exists (
        select 1 from pessoa_servicos ps where ps.pessoa_id = p.id and ps.servico_id = sel.id))
  ),
  ini as (
    select d.pessoa_id, d.inicio
    from tot, inicios_para_duracao_em(agora, coalesce(tot.dur, 1)) d
    where tot.n > 0 and tot.n = tot.pedidos and tot.pedidos <= 6
      and exists (select 1 from fazem f where f.pessoa_id = d.pessoa_id)
  )
  select case
    when tot.n = 0 or tot.n <> tot.pedidos or tot.pedidos > 6 then jsonb_build_object('ok', false)
    else jsonb_build_object(
      'ok', true,
      'duracao_min', tot.dur,
      'horarios', coalesce(
        (select jsonb_agg(to_char(x.h at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') order by x.h)
         from (select distinct i.inicio as h from ini i) x),
        '[]'::jsonb),
      'pessoas', coalesce(
        (select jsonb_agg(jsonb_build_object(
           'id', f.pessoa_id,
           'horarios', coalesce(
             (select jsonb_agg(to_char(i.inicio at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') order by i.inicio)
              from ini i where i.pessoa_id = f.pessoa_id),
             '[]'::jsonb)
         ) order by f.ordem)
         from fazem f where f.nome is not null),
        '[]'::jsonb),
      'com_escolha',
        exists (select 1 from fazem f where f.nome is not null) and (select count(*) from fazem) > 1)
    end
  from tot
$$;

create function horarios_servicos(servicos uuid[]) returns jsonb
language sql stable security definer set search_path = public
as $$
  select horarios_servicos_em(now(), servicos)
$$;

revoke execute on function horarios_servicos_em(timestamptz, uuid[]) from public, anon, authenticated;
grant execute on function horarios_servicos(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Agendar pelo link com vários serviços (p_servicos). As regras da 0006 continuam: link aberto, dados,
-- serviços ativos (no máximo 6), pessoa que faz todos, duração somada inteira livre, travas e limites.
-- p_servico segue valendo para o app antigo (um serviço só).

drop function agendar_publico(text, text, timestamptz, uuid, uuid);
drop function agendar_publico_em(text, text, timestamptz, timestamptz, text, uuid, uuid);

create function agendar_publico_em(p_nome text, p_telefone text, p_inicio timestamptz, p_agora timestamptz, p_ip text,
                                   p_servico uuid default null, p_pessoa uuid default null, p_servicos uuid[] default null)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  cfg configuracoes;
  nome_limpo text := btrim(coalesce(p_nome, ''));
  tel text := normalizar_telefone(p_telefone);
  id_cliente uuid;
  id_novo uuid;
  ids uuid[];
  duracao integer;
  com_servico boolean;
  candidata record;
begin
  select * into cfg from configuracoes where id = 1;

  if not cfg.link_ativo then
    return jsonb_build_object('ok', false, 'erro', 'link_fechado');
  end if;
  if char_length(nome_limpo) not between 1 and 80 or tel is null then
    return jsonb_build_object('ok', false, 'erro', 'dados_invalidos');
  end if;

  -- os serviços pedidos, sem repetir e na ordem em que vieram
  select coalesce(array_agg(t.x order by t.o), '{}') into ids
  from (select x, min(o) as o
        from unnest(case when p_servicos is not null and cardinality(p_servicos) > 0 then p_servicos
                         when p_servico is not null then array[p_servico] else '{}'::uuid[] end)
             with ordinality u (x, o)
        where x is not null
        group by x) t;

  com_servico := exists (select 1 from servicos where ativo);
  if com_servico then
    if cardinality(ids) = 0 or cardinality(ids) > 6
       or (select count(*) from servicos where id = any (ids) and ativo) <> cardinality(ids) then
      return jsonb_build_object('ok', false, 'erro', 'servico_invalido');
    end if;
    duracao := (select sum(duracao_min) from servicos where id = any (ids));
  else
    duracao := cfg.passo_min;
  end if;
  if p_pessoa is not null and not exists (
    select 1 from pessoas p
    where p.id = p_pessoa and p.ativo and p.nome is not null
      and (not com_servico or not exists (
        select 1 from unnest(ids) sid
        where not exists (select 1 from pessoa_servicos ps where ps.pessoa_id = p.id and ps.servico_id = sid)))
  ) then
    return jsonb_build_object('ok', false, 'erro', 'servico_invalido');
  end if;

  perform pg_advisory_xact_lock(hashtext('agendar_publico'));
  perform pg_advisory_xact_lock(hashtext('agendar_publico:' || p_ip));
  if (select count(*) from tentativas_publicas t
      where t.ip = p_ip and t.criado_em > p_agora - interval '1 hour') >= 3 then
    return jsonb_build_object('ok', false, 'erro', 'limite');
  end if;
  if (select count(*) from tentativas_publicas t where t.criado_em > p_agora - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'erro', 'limite');
  end if;
  if (select count(*) from agendamentos a join clientes c on c.id = a.cliente_id
      where c.telefone = tel and a.origem = 'link' and a.status in ('marcado', 'confirmado')
        and a.inicio > p_agora) >= 2 then
    return jsonb_build_object('ok', false, 'erro', 'limite');
  end if;

  for candidata in
    select d.pessoa_id, p.nome
    from inicios_para_duracao_em(p_agora, duracao) d join pessoas p on p.id = d.pessoa_id
    where d.inicio = p_inicio
      and (p_pessoa is null or d.pessoa_id = p_pessoa)
      and (not com_servico or not exists (
        select 1 from unnest(ids) sid
        where not exists (select 1 from pessoa_servicos ps where ps.pessoa_id = d.pessoa_id and ps.servico_id = sid)))
    order by (
      select count(*) from agendamentos a
      where a.pessoa_id = d.pessoa_id and a.status in ('marcado', 'confirmado')
        and (a.inicio at time zone cfg.fuso)::date = (p_inicio at time zone cfg.fuso)::date
    ), p.ordem
  loop
    begin
      insert into clientes (nome, telefone) values (nome_limpo, tel) on conflict (telefone) do nothing;
      select c.id into id_cliente from clientes c where c.telefone = tel;
      insert into agendamentos (cliente_id, servico_id, inicio, fim, status, origem, nome_informado, pessoa_id)
      values (id_cliente, ids[1], p_inicio, p_inicio + make_interval(mins => duracao), 'marcado', 'link', nome_limpo,
              candidata.pessoa_id)
      returning id into id_novo;
      if com_servico then
        insert into agendamento_servicos (agendamento_id, servico_id, ordem, preco_centavos)
        select id_novo, s.id, u.o, s.preco_centavos
        from unnest(ids) with ordinality u (sid, o) join servicos s on s.id = u.sid;
      end if;
    exception when exclusion_violation then
      continue;
    end;

    delete from tentativas_publicas where criado_em < p_agora - interval '30 days';
    insert into tentativas_publicas (ip, criado_em) values (p_ip, p_agora);

    return jsonb_build_object('ok', true, 'inicio', to_char(p_inicio at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                              'pessoa', candidata.nome);
  end loop;

  return jsonb_build_object('ok', false, 'erro', 'horario_indisponivel');
end
$$;

create function agendar_publico(nome text, telefone text, inicio timestamptz, servico uuid default null, pessoa uuid default null,
                                servicos uuid[] default null)
returns jsonb
language sql volatile security definer set search_path = public
as $$
  select agendar_publico_em(nome, telefone, inicio, now(), ip_cliente(), servico, pessoa, servicos)
$$;

revoke execute on function agendar_publico_em(text, text, timestamptz, timestamptz, text, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function agendar_publico(text, text, timestamptz, uuid, uuid, uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Link da equipe: o serviço do atendimento sai com todos os nomes.

-- Como na 0009, mas o serviço do atendimento sai com todos os nomes ("Cabelo + Barba").
create or replace function agenda_da_equipe_em(codigo text, agora timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  p pessoas;
  fuso_negocio text;
  negocio text;
  hoje date;
  posicao integer;
begin
  select * into p from pessoas
  where link_codigo = nullif(btrim(coalesce(codigo, ''), E' \t\r\n'), '') and ativo;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select c.fuso, c.nome_negocio into fuso_negocio, negocio from configuracoes c where c.id = 1;
  hoje := (agora at time zone fuso_negocio)::date;
  -- nome de exibição como no app: o nome; sem nome, "Pessoa N" pela posição entre as ativas
  select count(*) into posicao from pessoas where ativo and ordem <= p.ordem;

  return jsonb_build_object(
    'ok', true,
    'negocio', negocio,
    'pessoa', coalesce(p.nome, 'Pessoa ' || posicao),
    'whatsapp', p.link_whatsapp,
    'hoje', hoje,
    'amanha', hoje + 1,
    'dias', (
      select jsonb_agg(
        jsonb_build_object(
          'data', v.dia,
          'clientes', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'inicio', a.inicio,
                'fim', a.fim,
                'cliente', coalesce(c.nome, a.cliente_nome),
                'servico', coalesce(
                  (select string_agg(sv.nome, ' + ' order by i.ordem)
                   from agendamento_servicos i join servicos sv on sv.id = i.servico_id
                   where i.agendamento_id = a.id),
                  s.nome),
                'status', a.status
              ) || case when p.link_whatsapp and c.telefone is not null then jsonb_build_object('telefone', c.telefone) else '{}'::jsonb end
              order by a.inicio)
            from agendamentos a
            left join clientes c on c.id = a.cliente_id
            left join servicos s on s.id = a.servico_id
            where a.pessoa_id = p.id
              and a.status <> 'cancelado'
              and (a.inicio at time zone fuso_negocio)::date = v.dia
          ), '[]'::jsonb)
        ) order by v.dia)
      from (values (hoje), (hoje + 1)) as v (dia)
    )
  );
end
$$;

revoke execute on function agenda_da_equipe_em(text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Backup: como na 0008, mais os serviços de cada agendamento.
create or replace function exportar_backup(chave text) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not coalesce(chave_backup_confere(chave), false) then
    raise exception 'chave de backup inválida' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'versao', 2,
    'gerado_em', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'clientes', coalesce((select jsonb_agg(to_jsonb(c) order by c.nome) from clientes c), '[]'::jsonb),
    'servicos', coalesce((select jsonb_agg(to_jsonb(s) order by s.nome) from servicos s), '[]'::jsonb),
    'pessoas', coalesce((select jsonb_agg(to_jsonb(p) - 'link_codigo' order by p.ordem) from pessoas p), '[]'::jsonb),
    'pessoa_servicos', coalesce(
      (select jsonb_agg(to_jsonb(ps) order by ps.pessoa_id, ps.servico_id) from pessoa_servicos ps), '[]'::jsonb),
    'agendamentos', coalesce((select jsonb_agg(to_jsonb(a) order by a.inicio) from agendamentos a), '[]'::jsonb),
    'agendamento_servicos', coalesce(
      (select jsonb_agg(to_jsonb(i) order by i.agendamento_id, i.ordem) from agendamento_servicos i), '[]'::jsonb),
    'horarios_ajuste', coalesce((select jsonb_agg(to_jsonb(h) order by h.inicio) from horarios_ajuste h), '[]'::jsonb),
    'configuracoes', coalesce(
      (select jsonb_agg(to_jsonb(c) - 'backup_chave_hash' - 'backup_ativo') from configuracoes c), '[]'::jsonb)
  );
end
$$;
