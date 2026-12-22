import type { CSSProperties } from 'react';

/**
 * Chuva do topo da tela: riscos finos na diagonal e, por cima, algumas gotas que caem de verdade.
 * Só decoração, nunca atrás de listas. A agenda fica com poucas gotas (o dono a vê o dia todo).
 */
export default function Chuva({ altura, gotas = 5 }: { altura: number; gotas?: number }) {
  return (
    <div className="chuva" aria-hidden="true" style={{ height: altura, '--queda': `${altura + 70}px` } as CSSProperties}>
      {Array.from({ length: gotas }, (_, i) => (
        // espalhadas por conta fixa (não sorteio): cada gota com seu lugar, ritmo e tamanho
        <span
          key={i}
          className="gota-chuva"
          style={{ left: `${8 + ((i * 37 + 11) % 100)}%`, height: 16 + ((i * 7) % 5) * 6, animationDuration: `${1.5 + ((i * 3) % 7) * 0.32}s`, animationDelay: `${-((i * 1.37) % 4)}s` }}
        />
      ))}
    </div>
  );
}
