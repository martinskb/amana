/** "R$ 35,00" a partir de centavos. */
export function formatarPreco(centavos: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100).replace(/\s/g, ' ');
}

/**
 * Lê o que o dono digitou ("35", "35,5", "R$ 35,50"): centavos, null se vazio, undefined se não for um valor.
 * Aceita vírgula ou ponto decimal; sem separador de milhar.
 */
export function lerPreco(texto: string): number | null | undefined {
  const t = texto.replace(/^R\$\s*/i, '').trim();
  if (t === '') return null;
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t.replace(',', '.')) * 100);
}

/** O valor de volta para o campo: 3500 → "35,00". */
export function precoParaCampo(centavos: number | null | undefined): string {
  return centavos == null ? '' : (centavos / 100).toFixed(2).replace('.', ',');
}
