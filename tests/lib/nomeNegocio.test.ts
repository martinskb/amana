import { beforeEach, describe, expect, it } from 'vitest';
import { ler } from '../../src/lib/cache';
import { lembrarNome } from '../../src/lib/nomeNegocio';

beforeEach(() => {
  localStorage.clear();
  document.title = '';
});

describe('lembrarNome', () => {
  it('grava o nome e muda document.title', () => {
    lembrarNome('Barbearia X');
    expect(document.title).toBe('Barbearia X');
    expect(ler<string>('nome')?.valor).toBe('Barbearia X');
  });
});
