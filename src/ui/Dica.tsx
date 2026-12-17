import { useState, type ReactNode } from 'react';
import { gravar, ler } from '../lib/cache';
import { NotaMao } from './Caneta';

const CHAVE = 'dicas-dispensadas';

/**
 * Dica de primeiro uso: uma anotação à mão, do mesmo tipo do "1 novo pelo link →", apontando para o botão
 * ou campo do próximo passo. Some quando o passo foi feito (`ativa` falso, calculado pelos dados) ou quando
 * o dono toca nela (fica guardado no aparelho). `rotulo` é o texto para o leitor de tela.
 */
export default function Dica({ id, ativa, rotulo, className = '', children }: { id: string; ativa: boolean; rotulo: string; className?: string; children: ReactNode }) {
  const [dispensada, setDispensada] = useState(() => (ler<string[]>(CHAVE)?.valor ?? []).includes(id));
  if (!ativa || dispensada) return null;
  return (
    <button
      type="button"
      className={`dica ${className}`.trim()}
      aria-label={`Dica: ${rotulo}. Toque para dispensar.`}
      onClick={() => {
        gravar(CHAVE, [...(ler<string[]>(CHAVE)?.valor ?? []), id]);
        setDispensada(true);
      }}
    >
      <NotaMao atraso={0}>{children}</NotaMao>
    </button>
  );
}
