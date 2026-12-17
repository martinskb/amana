// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { inserirCenario, sp } from '../helpers/cenario';
import { novoBanco } from '../helpers/pg';

type Servico = { nome: string; preco_centavos: number | null };

describe('preço por serviço (0010)', { timeout: 30_000 }, () => {
  it('o link devolve o preço de cada serviço; sem preço vem null', async () => {
    const db = await novoBanco();
    await inserirCenario(db);
    await db.query(`insert into servicos (nome, duracao_min, preco_centavos) values ('Corte', 30, 3500), ('Barba', 30, null)`);
    const { rows: [r] } = await db.query<{ r: { servicos: Servico[] } }>('select horarios_publicos_em($1) r', [sp('2026-11-17 08:30').toISOString()]);
    const porNome = Object.fromEntries(r.r.servicos.map((s) => [s.nome, s.preco_centavos]));
    expect(porNome).toEqual({ Barba: null, Corte: 3500 });
  });

  it('preço negativo é recusado pelo banco', async () => {
    const db = await novoBanco();
    await expect(db.query(`insert into servicos (nome, duracao_min, preco_centavos) values ('Corte', 30, -1)`)).rejects.toThrow();
  });
});
