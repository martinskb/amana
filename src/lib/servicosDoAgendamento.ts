import type { AgendamentoCompleto } from '../types';

/** "Cabelo + Barba" (os serviços marcados pelo link, na ordem) ou o serviço único; null sem serviço. */
export function nomesServicos(a: Pick<AgendamentoCompleto, 'servico' | 'itens'>): string | null {
  const nomes = (a.itens ?? [])
    .slice()
    .sort((x, y) => x.ordem - y.ordem)
    .map((i) => i.servico?.nome)
    .filter((n): n is string => !!n);
  return nomes.length > 1 ? nomes.join(' + ') : (a.servico?.nome ?? nomes[0] ?? null);
}

/** Soma dos preços guardados na marcação; null se não há itens ou algum está sem preço. */
export function totalServicos(a: Pick<AgendamentoCompleto, 'itens'>): number | null {
  const itens = a.itens ?? [];
  if (itens.length === 0 || itens.some((i) => i.preco_centavos == null)) return null;
  return itens.reduce((soma, i) => soma + (i.preco_centavos ?? 0), 0);
}
