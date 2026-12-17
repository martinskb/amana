import { describe, expect, it } from 'vitest';
import { nomesServicos, totalServicos } from '../../src/lib/servicosDoAgendamento';

const item = (ordem: number, nome: string, preco: number | null) => ({ ordem, preco_centavos: preco, servico: { nome } });

describe('serviços do agendamento', () => {
  it('um serviço só: o nome do servico; sem total', () => {
    expect(nomesServicos({ servico: { nome: 'Corte' } })).toBe('Corte');
    expect(totalServicos({})).toBeNull();
  });

  it('vários: nomes na ordem, ligados por "+", e o total dos preços guardados', () => {
    const a = { servico: { nome: 'Barba' }, itens: [item(2, 'Barba', 2000), item(1, 'Cabelo', 2000)] };
    expect(nomesServicos(a)).toBe('Cabelo + Barba');
    expect(totalServicos(a)).toBe(4000);
  });

  it('algum item sem preço: sem total; sem serviço nenhum: null', () => {
    expect(totalServicos({ itens: [item(1, 'Cabelo', 2000), item(2, 'Barba', null)] })).toBeNull();
    expect(nomesServicos({ servico: null })).toBeNull();
  });
});
