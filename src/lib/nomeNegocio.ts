import { gravar } from './cache';

/** Guarda o nome no aparelho e o põe no título da aba. */
export function lembrarNome(nome: string): void {
  gravar('nome', nome);
  document.title = nome;
}
