import type { AgendamentoCompleto } from '../types';

/** "Cabelo + Barba" (os serviços marcados, na ordem) ou o serviço único; null sem serviço. */
export function nomesServicos(a: Pick<AgendamentoCompleto, 'servico' | 'itens'>): string | null {
  const nomes = (a.itens ?? [])
    .slice()
    .sort((x, y) => x.ordem - y.ordem)
    .map((i) => i.servico?.nome)
    .filter((n): n is string => !!n);
  return nomes.length > 1 ? nomes.join(' + ') : (a.servico?.nome ?? nomes[0] ?? null);
}

/** Os ids dos serviços, na ordem; sem itens (ou guardados sem id por uma versão antiga), o serviço único. */
export function idsServicos(a: Pick<AgendamentoCompleto, 'servico_id' | 'itens'>): string[] {
  const ids = (a.itens ?? []).slice().sort((x, y) => x.ordem - y.ordem).map((i) => i.servico_id);
  return ids.length > 0 && ids.every((id) => id !== undefined) ? ids : a.servico_id ? [a.servico_id] : [];
}

/** Soma dos preços guardados na marcação; null se não há itens ou algum está sem preço. */
export function totalServicos(a: Pick<AgendamentoCompleto, 'itens'>): number | null {
  const itens = a.itens ?? [];
  if (itens.length === 0 || itens.some((i) => i.preco_centavos == null)) return null;
  return itens.reduce((soma, i) => soma + (i.preco_centavos ?? 0), 0);
}
