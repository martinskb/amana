import { describe, expect, it } from 'vitest';
import { formatarPreco, lerPreco, precoParaCampo } from '../../src/lib/preco';

describe('preço', () => {
  it('formata centavos em reais', () => {
    expect(formatarPreco(3500)).toBe('R$ 35,00');
    expect(formatarPreco(3550)).toBe('R$ 35,50');
    expect(formatarPreco(0)).toBe('R$ 0,00');
  });

  it('lê vírgula, ponto, R$ e inteiro; vazio é null; lixo é undefined', () => {
    expect(lerPreco('35')).toBe(3500);
    expect(lerPreco('35,5')).toBe(3550);
    expect(lerPreco('35.50')).toBe(3550);
    expect(lerPreco('R$ 35,50')).toBe(3550);
    expect(lerPreco('  ')).toBeNull();
    expect(lerPreco('trinta')).toBeUndefined();
    expect(lerPreco('-5')).toBeUndefined();
    expect(lerPreco('1,234')).toBeUndefined();
  });

  it('devolve o valor ao campo', () => {
    expect(precoParaCampo(3500)).toBe('35,00');
    expect(precoParaCampo(null)).toBe('');
    expect(precoParaCampo(undefined)).toBe('');
  });
});
