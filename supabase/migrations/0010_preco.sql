-- Amana — 0010: preço por serviço.
-- Aplicar por cima da 0009, sem apagar dados.
--
-- O dono preenche o preço de cada serviço em Ajustes (em centavos, para não ter arredondamento).
-- Vazio (null) = ainda não preenchido: o link não mostra preço desse serviço. Só mostra o valor: não há
-- pagamento no app nem controle de lucro. O backup já leva a coluna (exportar_backup usa to_jsonb(s)).

alter table servicos add column preco_centavos integer check (preco_centavos is null or preco_centavos >= 0);

-- Mesma resposta do link da 0006, com `preco_centavos` em cada serviço.
create or replace function horarios_publicos_em(agora timestamptz) returns jsonb
language sql stable security definer set search_path = public
as $$
  with fazem as (
    -- quem faz cada serviço ativo, entre as pessoas ativas
    select ps.servico_id, p.id as pessoa_id, p.nome, p.ordem
    from pessoa_servicos ps
      join pessoas p on p.id = ps.pessoa_id and p.ativo
      join servicos s on s.id = ps.servico_id and s.ativo
  ),
  srv as (
    select s.* from servicos s where s.ativo and exists (select 1 from fazem f where f.servico_id = s.id)
  ),
  ini as (
    -- inícios em que cabe o serviço inteiro, só de quem o faz
    select s.id as servico_id, d.pessoa_id, d.inicio
    from srv s cross join lateral inicios_para_duracao_em(agora, s.duracao_min) d
    where exists (select 1 from fazem f where f.servico_id = s.id and f.pessoa_id = d.pessoa_id)
  )
  select jsonb_build_object(
    'nome_negocio', c.nome_negocio,
    'telefone_negocio', c.telefone_negocio,
    'link_ativo', c.link_ativo,
    'horarios', coalesce(
      (select jsonb_agg(to_char(x.h at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') order by x.h)
       from (select distinct l.inicio as h from horarios_livres_em(agora) l) x),
      '[]'::jsonb),
    'pessoas', coalesce(
      (select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.ordem)
       from pessoas p where p.ativo and p.nome is not null),
      '[]'::jsonb),
    'servicos', coalesce(
      (select jsonb_agg(jsonb_build_object(
         'id', s.id, 'nome', s.nome, 'duracao_min', s.duracao_min, 'preco_centavos', s.preco_centavos,
         'horarios', coalesce(
           (select jsonb_agg(to_char(x.h at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') order by x.h)
            from (select distinct i.inicio as h from ini i where i.servico_id = s.id) x),
           '[]'::jsonb),
         'pessoas', coalesce(
           (select jsonb_agg(jsonb_build_object(
              'id', f.pessoa_id,
              'horarios', coalesce(
                (select jsonb_agg(to_char(i.inicio at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') order by i.inicio)
                 from ini i where i.servico_id = s.id and i.pessoa_id = f.pessoa_id),
                '[]'::jsonb)
            ) order by f.ordem)
            from fazem f where f.servico_id = s.id and f.nome is not null),
           '[]'::jsonb),
         'com_escolha',
           exists (select 1 from fazem f where f.servico_id = s.id and f.nome is not null)
           and (select count(*) from fazem f where f.servico_id = s.id) > 1
       ) order by s.nome)
       from srv s),
      '[]'::jsonb)
  )
  from configuracoes c where c.id = 1
$$;
