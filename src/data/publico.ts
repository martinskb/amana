import type { CombinacaoPublica, HorariosPublicos, ResultadoPublico } from '../types';
import { executar } from './erros';
import type { SupabaseClient } from './supabase';

/** O que a página /#/agendar vê: só horários livres e os dados públicos do negócio. */
export async function getHorariosPublicos(db: SupabaseClient): Promise<HorariosPublicos> {
  return executar(db.rpc('horarios_publicos'));
}

/** Horários de uma combinação de serviços: duração somada e só quem faz todos (precisa da migração 0011). */
export async function getHorariosServicos(db: SupabaseClient, servicos: string[]): Promise<CombinacaoPublica> {
  return executar(db.rpc('horarios_servicos', { servicos }));
}

/**
 * Pede o horário; o servidor valida tudo de novo e responde ok ou o motivo da recusa.
 * `pessoa` null: Sem preferência (o banco escolhe).
 */
export async function agendarPublico(
  db: SupabaseClient,
  nome: string,
  telefone: string,
  inicio: string,
  servico: string | string[] | null = null,
  pessoa: string | null = null,
): Promise<ResultadoPublico> {
  // só manda o que tem valor: o banco sem a migração 0005/0006/0011 não conhece esses parâmetros.
  // Um serviço só vai em `servico`, como antes; vários vão em `servicos`.
  const params: Record<string, string | string[]> = { nome, telefone, inicio };
  const lista = Array.isArray(servico) ? servico : servico ? [servico] : [];
  if (lista.length === 1) params.servico = lista[0];
  else if (lista.length > 1) params.servicos = lista;
  if (pessoa) params.pessoa = pessoa;
  return executar(db.rpc('agendar_publico', params));
}
