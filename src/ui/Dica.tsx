import { useState, type ReactNode } from 'react';
import { gravar, ler } from '../lib/cache';
import { NotaMao, SetaMao } from './Caneta';

const CHAVE = 'dicas-dispensadas';
const dispensadas = () => ler<string[]>(CHAVE)?.valor ?? [];

/** Guarda no aparelho que a dica já cumpriu o papel dela. */
export function dispensarDica(id: string) {
  if (!dispensadas().includes(id)) gravar(CHAVE, [...dispensadas(), id]);
}

interface Props {
  id: string;
  ativa: boolean;
  /** O texto para o leitor de tela. */
  rotulo: string;
  /** Para onde a caneta aponta: o botão está acima (seta no fim do texto) ou à esquerda (seta antes dele). */
  seta: 'cima' | 'esquerda';
  className?: string;
  children: ReactNode;
}

/**
 * Dica de primeiro uso: uma anotação à mão, do mesmo tipo do "1 novo pelo link →", com uma seta de caneta
 * apontando para o botão ou campo do próximo passo. Some quando o passo foi feito (`ativa` falso, calculado
 * pelos dados) ou quando o dono toca nela (fica guardado no aparelho).
 */
export default function Dica({ id, ativa, rotulo, seta, className = '', children }: Props) {
  const [dispensada, setDispensada] = useState(() => dispensadas().includes(id));
  if (!ativa || dispensada) return null;
  return (
    <button
      type="button"
      className={`dica ${className}`.trim()}
      aria-label={`Dica: ${rotulo}. Toque para dispensar.`}
      onClick={() => {
        dispensarDica(id);
        setDispensada(true);
      }}
    >
      {seta === 'esquerda' && <SetaMao para="esquerda" />}
      <NotaMao atraso={0}>{children}</NotaMao>
      {seta === 'cima' && <SetaMao para="cima" />}
    </button>
  );
}
