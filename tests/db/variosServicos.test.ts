// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { inserirCenario, sp } from '../helpers/cenario';
import { novoBanco } from '../helpers/pg';

const AGORA = sp('2026-11-17 08:30'); // terça; antecedência 60 → primeiro horário 09:30
const CABELO = 'dddddddd-0000-0000-0000-000000000011';
const BARBA = 'dddddddd-0000-0000-0000-000000000012';
const LUZES = 'dddddddd-0000-0000-0000-000000000013';
const OFF = 'dddddddd-0000-0000-0000-000000000014';
const BIA = 'eeeeeeee-0000-0000-0000-0000000000b1';
type R = { ok: boolean; erro?: string; inicio?: string; pessoa?: string | null };
type Combo = { ok: boolean; duracao_min?: number; horarios?: string[]; pessoas?: { id: string; horarios: string[] }[]; com_escolha?: boolean };

/** Cenário: Cabelo 20 min→30? Cabelo 30 (R$ 20), Barba 30 (R$ 20), Luzes 90, e um inativo. Pessoa 1 (sem nome) faz tudo; Bia só Cabelo. */
async function comServicos(): Promise<PGlite> {
  const db = await novoBanco();
  await inserirCenario(db);
  await db.query(
    `insert into servicos (id, nome, duracao_min, ativo, preco_centavos) values
     ($1, 'Cabelo', 30, true, 2000), ($2, 'Barba', 30, true, 2000), ($3, 'Luzes', 90, true, null), ($4, 'Antigo', 30, false, 1000)`,
    [CABELO, BARBA, LUZES, OFF],
  );
  await db.query(`update pessoas set nome = 'Ana' where ordem = 1`);
  await db.query(`insert into pessoas (id, nome, ordem) values ($1, 'Bia', 2)`, [BIA]);
  await db.query(`delete from pessoa_servicos where pessoa_id = $1`, [BIA]);
  await db.query(`insert into pessoa_servicos (pessoa_id, servico_id) values ($1, $2)`, [BIA, CABELO]);
  return db;
}

const combo = async (db: PGlite, ids: string[]) =>
  (await db.query<{ r: Combo }>('select horarios_servicos_em($1, $2::uuid[]) r', [AGORA.toISOString(), ids])).rows[0].r;

async function agendar(db: PGlite, inicio: string, args: { servico?: string | null; servicos?: string[] | null; pessoa?: string | null } = {}, tel = '11912345678') {
  const { rows: [r] } = await db.query<{ r: R }>('select agendar_publico_em($1, $2, $3, $4, $5, $6, $7, $8) r', [
    'Ana', tel, inicio, sp('2026-11-16 20:00').toISOString(), '1.1.1.1', args.servico ?? null, args.pessoa ?? null, args.servicos ?? null,
  ]);
  return r.r;
}

describe('vários serviços num agendamento', { timeout: 60_000 }, () => {
  it('a combinação soma a duração e os horários são os de um serviço de 60 min', async () => {
    const db = await comServicos();
    const c = await combo(db, [CABELO, BARBA]);
    expect(c.ok).toBe(true);
    expect(c.duracao_min).toBe(60);
    // só a Ana faz os dois: os horários são os de 60 minutos dela
    const { rows } = await db.query<{ h: Date }>(
      'select distinct inicio as h from inicios_para_duracao_em($1, 60) where pessoa_id <> $2 order by h', [AGORA.toISOString(), BIA]);
    expect(c.horarios).toEqual(rows.map((r) => r.h.toISOString().replace('.000Z', 'Z')));
  });

  it('só entram na combinação as pessoas que fazem todos os serviços', async () => {
    const db = await comServicos();
    expect((await combo(db, [CABELO])).pessoas).toHaveLength(2);
    const c = await combo(db, [CABELO, BARBA]);
    expect(c.pessoas?.map((p) => p.id)).not.toContain(BIA);
    expect(c.pessoas).toHaveLength(1);
    expect(c.com_escolha).toBe(false);
  });

  it('serviço inativo, inexistente ou repetido: inativo/inexistente recusa, repetido conta uma vez', async () => {
    const db = await comServicos();
    expect((await combo(db, [CABELO, OFF])).ok).toBe(false);
    expect((await combo(db, [CABELO, '99999999-0000-0000-0000-000000000000'])).ok).toBe(false);
    expect((await combo(db, [])).ok).toBe(false);
    expect((await combo(db, [CABELO, CABELO])).duracao_min).toBe(30);
  });

  it('agenda dois serviços: fim com a soma, primeiro serviço no agendamento, preços guardados', async () => {
    const db = await comServicos();
    const inicio = sp('2026-11-18 10:00').toISOString();
    const r = await agendar(db, inicio, { servicos: [BARBA, CABELO] });
    expect(r.ok).toBe(true);
    const { rows: [a] } = await db.query<{ id: string; servico_id: string; fim: Date }>("select id, servico_id, fim from agendamentos where origem = 'link'");
    expect(a.servico_id).toBe(BARBA);
    expect(a.fim.toISOString()).toBe(sp('2026-11-18 11:00').toISOString());
    const { rows: itens } = await db.query<{ servico_id: string; ordem: number; preco_centavos: number }>(
      'select servico_id, ordem, preco_centavos from agendamento_servicos where agendamento_id = $1 order by ordem', [a.id]);
    expect(itens).toEqual([{ servico_id: BARBA, ordem: 1, preco_centavos: 2000 }, { servico_id: CABELO, ordem: 2, preco_centavos: 2000 }]);
    // mudar o preço depois não mexe no que já foi marcado
    await db.query('update servicos set preco_centavos = 5000');
    expect((await db.query<{ p: number }>('select sum(preco_centavos)::int p from agendamento_servicos')).rows[0].p).toBe(4000);
  });

  it('a pessoa escolhida precisa fazer todos os serviços; Sem preferência vai para quem faz', async () => {
    const db = await comServicos();
    const inicio = sp('2026-11-18 10:00').toISOString();
    expect(await agendar(db, inicio, { servicos: [CABELO, BARBA], pessoa: BIA })).toEqual({ ok: false, erro: 'servico_invalido' });
    const r = await agendar(db, inicio, { servicos: [CABELO, BARBA] });
    expect(r).toMatchObject({ ok: true, pessoa: 'Ana' });
  });

  it('a duração somada tem de caber: sem 60 minutos livres seguidos, horario_indisponivel', async () => {
    const db = await comServicos();
    // 11:30 só tem 30 min antes do almoço
    expect(await agendar(db, sp('2026-11-18 11:30').toISOString(), { servicos: [CABELO, BARBA] })).toEqual({ ok: false, erro: 'horario_indisponivel' });
  });

  it('mais de 6 serviços, ou serviço inativo, é recusado', async () => {
    const db = await comServicos();
    const inicio = sp('2026-11-18 10:00').toISOString();
    expect(await agendar(db, inicio, { servicos: [CABELO, OFF] })).toEqual({ ok: false, erro: 'servico_invalido' });
    const sete = Array.from({ length: 7 }, (_, i) => `dddddddd-0000-0000-0000-0000000001${i}0`);
    expect(await agendar(db, inicio, { servicos: sete })).toEqual({ ok: false, erro: 'servico_invalido' });
  });

  it('o app antigo (um serviço no parâmetro servico) segue funcionando e guarda um item', async () => {
    const db = await comServicos();
    expect((await agendar(db, sp('2026-11-18 10:00').toISOString(), { servico: LUZES })).ok).toBe(true);
    expect((await db.query('select * from agendamento_servicos')).rows).toHaveLength(1);
  });

  it('o link da equipe mostra "Cabelo + Barba"; backup leva os itens; trocar o serviço limpa a lista', async () => {
    const db = await comServicos();
    await agendar(db, sp('2026-11-18 10:00').toISOString(), { servicos: [CABELO, BARBA] });
    await db.query(`update pessoas set link_codigo = 'abc' where ordem = 1`);
    const { rows: [e] } = await db.query<{ r: { dias: { clientes: { servico: string }[] }[] } }>(
      'select agenda_da_equipe_em($1, $2) r', ['abc', sp('2026-11-18 08:00').toISOString()]);
    expect(e.r.dias[0].clientes[0].servico).toBe('Cabelo + Barba');

    await db.query(`update configuracoes set backup_chave_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, ['k'.repeat(43)]);
    const { rows: [b] } = await db.query<{ r: { agendamento_servicos: unknown[] } }>('select exportar_backup($1) r', ['k'.repeat(43)]);
    expect(b.r.agendamento_servicos).toHaveLength(2);

    await db.query(`update agendamentos set servico_id = $1 where origem = 'link'`, [LUZES]);
    expect((await db.query('select * from agendamento_servicos')).rows).toHaveLength(0);
  });
});
