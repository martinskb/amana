import { useRef, type PointerEvent, type TouchEvent } from 'react';

const LADO_MIN = 60; // px para o lado até valer como virar a folha
const BORDA = 24; // a beirada da tela é do gesto de voltar do celular
const PUXAR_MIN = 90; // px para baixo até a folha fechar

/** Arrastar com o dedo para o lado: para a esquerda avança (1), para a direita volta (-1). */
export function useArrastarLado(onPasso: (passo: -1 | 1) => void) {
  const inicio = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      const naBorda = t.clientX < BORDA || t.clientX > window.innerWidth - BORDA;
      inicio.current = e.touches.length === 1 && !naBorda ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd(e: TouchEvent) {
      const de = inicio.current;
      inicio.current = null;
      if (!de) return;
      const dx = e.changedTouches[0].clientX - de.x;
      const dy = e.changedTouches[0].clientY - de.y;
      if (Math.abs(dx) >= LADO_MIN && Math.abs(dx) > 2 * Math.abs(dy)) onPasso(dx < 0 ? 1 : -1);
    },
    onTouchCancel() {
      inicio.current = null;
    },
  };
}

/** Puxar a alça para baixo fecha a folha; solta antes da metade do caminho, ela volta. */
export function usePuxarParaFechar(caixa: { current: HTMLElement | null }, onFechar: () => void) {
  const inicio = useRef<number | null>(null);
  const mover = (y: number, solto: boolean) => {
    if (!caixa.current) return;
    caixa.current.style.transition = solto ? 'transform 300ms var(--curva)' : 'none';
    caixa.current.style.transform = y > 0 ? `translateY(${y}px)` : '';
  };
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      inicio.current = e.clientY;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      if (inicio.current !== null) mover(e.clientY - inicio.current, false);
    },
    onPointerUp(e: PointerEvent) {
      if (inicio.current === null) return;
      const y = e.clientY - inicio.current;
      inicio.current = null;
      // fechando, a saída continua de onde o dedo soltou
      if (y >= PUXAR_MIN) onFechar();
      else mover(0, true);
    },
    onPointerCancel() {
      inicio.current = null;
      mover(0, true);
    },
  };
}
