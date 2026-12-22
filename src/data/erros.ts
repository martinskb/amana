export class ConflitoDeHorarioError extends Error {
  constructor() {
    super('Esse horário já está ocupado.');
    this.name = 'ConflitoDeHorarioError';
  }
}

export class SemConexaoError extends Error {
  constructor(detalhe?: string) {
    super(`Não foi possível conectar.${detalhe ? ` (${detalhe})` : ''}`);
    this.name = 'SemConexaoError';
  }
}

/** A conta logada não é o dono: o RLS esconde todas as linhas. */
export class SemAcessoError extends Error {
  constructor() {
    super('Esta conta não tem acesso a esta agenda.');
    this.name = 'SemAcessoError';
  }
}

interface Resposta<T> {
  data: T | null;
  error: { code?: string; message: string } | null;
  status: number;
}

/** O que as páginas sem login usam do banco: só chamar funções (o cliente completo também serve). */
export interface ClienteRpc {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc(funcao: string, params?: Record<string, unknown>): PromiseLike<Resposta<any>>;
}

/** Traduz a resposta do supabase-js nos erros da aplicação e devolve os dados. */
export async function executar<T>(consulta: PromiseLike<Resposta<T>>): Promise<T> {
  let r: Resposta<T>;
  try {
    r = await consulta;
  } catch (e) {
    throw new SemConexaoError(e instanceof Error ? e.message : String(e));
  }
  if (r.status === 0 || r.status >= 500) throw new SemConexaoError(r.error?.message);
  if (r.error) {
    if (r.error.code === '23P01') throw new ConflitoDeHorarioError();
    throw new Error(r.error.message);
  }
  return r.data as T;
}
