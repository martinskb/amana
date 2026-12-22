import { afterEach, describe, expect, it, vi } from 'vitest';
import { SemConexaoError } from '../../src/data/erros';
import { getHorariosPublicos } from '../../src/data/publico';
import { supabasePublico } from '../../src/data/supabasePublico';

const responder = (r: Partial<Response> | Error) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (r instanceof Error) throw r;
    return r as Response;
  });
afterEach(() => vi.restoreAllMocks());

describe('cliente das páginas sem login', () => {
  it('chama a função pelo POST do PostgREST e devolve o corpo', async () => {
    const f = responder({ ok: true, status: 200, json: async () => ({ nome_negocio: 'X' }) });
    expect(await getHorariosPublicos(supabasePublico)).toEqual({ nome_negocio: 'X' });
    expect(f.mock.calls[0][0]).toMatch(/\/rest\/v1\/rpc\/horarios_publicos$/);
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{}' });
  });

  it('erro do banco vira erro com a mensagem; projeto pausado (HTML) e falta de internet viram sem conexão', async () => {
    responder({ ok: false, status: 400, statusText: 'Bad Request', json: async () => ({ code: 'PGRST202', message: 'função não existe' }) });
    await expect(getHorariosPublicos(supabasePublico)).rejects.toThrow('função não existe');
    responder({ ok: false, status: 540, statusText: '', json: async () => Promise.reject(new Error('html')) });
    await expect(getHorariosPublicos(supabasePublico)).rejects.toBeInstanceOf(SemConexaoError);
    responder(new TypeError('Failed to fetch'));
    await expect(getHorariosPublicos(supabasePublico)).rejects.toBeInstanceOf(SemConexaoError);
  });
});
