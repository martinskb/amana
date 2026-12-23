import type { CSSProperties } from 'react';

/**
 * O popopô, barco de madeira dos rios do Pará, com "amana" pintado no casco. É a marca na tela de entrar.
 * `viagem` (0 a 1) é o quanto ele já andou com o que a pessoa preencheu; `partindo`, ele cruza a tela.
 */
export default function Barco({ viagem, partindo }: { viagem: number; partindo: boolean }) {
  return (
    <svg className="barco" viewBox="0 0 400 200" role="img" aria-label="Amana">
      <g className={`barco-navega${partindo ? ' partindo' : ''}`} style={{ '--viagem': viagem } as CSSProperties}>
      <g className="barco-balanca">
        {/* toldo, colunas e meia parede da cabine */}
        <path d="M66 26C130 18 226 18 288 24L300 38H56Z" fill="var(--marca)" />
        <path d="M56 38H300V44H56Z" fill="var(--agora)" />
        <path d="M70 44V84M112 44V84M154 44V84M196 44V84" stroke="var(--papel)" strokeWidth="5" />
        <path d="M62 72H222V98H62Z" fill="#cf9cf0" />
        <path d="M62 72H222V77H62Z" fill="var(--papel)" />
        {/* casa do leme */}
        <path d="M222 44H284L292 98H222Z" fill="var(--papel)" />
        <path d="M234 54H274L278 74H234Z" fill="#3a2247" />
        <path d="M222 86H290L292 98H222Z" fill="#7a35a8" />
        {/* casco: faixa roxa em cima, papel no meio, amarelo e roxo no fundo */}
        <path d="M14 88C110 100 290 100 392 70C384 112 360 146 334 156H62C36 146 20 118 14 88Z" fill="var(--papel)" />
        <path d="M14 88C110 100 290 100 392 70L389 80C290 109 110 109 17 98Z" fill="#7a35a8" />
        <path d="M36 138H358C351 147 343 153 334 156H62C52 153 43 147 36 138Z" fill="#7a35a8" />
        <path d="M32 133H362L358 138H36Z" fill="var(--agora)" />
        <text x="186" y="130" fill="var(--agora)">amana</text>
        <text x="184" y="128" fill="#7a35a8">amana</text>
      </g>
      </g>
      {/* o rio, a caneta, passa na frente do casco; comprido para atravessar a tela do PC */}
      <path className="rio" d={`M-180 151q15-9 30 0${'t30 0'.repeat(60)}V260H-180Z`} />
      <path className="rio fundo" d={`M-140 176q20-9 40 0${'t40 0'.repeat(45)}V260H-140Z`} />
    </svg>
  );
}
