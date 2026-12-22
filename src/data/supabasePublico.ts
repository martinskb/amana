import type { ClienteRpc } from './erros';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const chave = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || 'sem-chave';

/**
 * As páginas sem login só chamam funções do banco: um fetch basta, e o cliente do salão não baixa o
 * supabase-js inteiro (login, tempo real, arquivos) no 4G.
 */
export const supabasePublico: ClienteRpc = {
  async rpc(funcao, params = {}) {
    const r = await fetch(`${url || 'http://supabase-nao-configurado.invalid'}/rest/v1/rpc/${funcao}`, {
      method: 'POST',
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const corpo = await r.json().catch(() => null);
    return r.ok
      ? { data: corpo, error: null, status: r.status }
      : { data: null, error: { code: corpo?.code, message: corpo?.message ?? r.statusText }, status: r.status };
  },
};
