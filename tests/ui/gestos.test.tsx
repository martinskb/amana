import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useArrastarLado } from '../../src/ui/gestos';
import Painel from '../../src/ui/Painel';

function Folha({ onPasso }: { onPasso: (p: -1 | 1) => void }) {
  return <div data-testid="folha" {...useArrastarLado(onPasso)} />;
}

function arrastar(de: [number, number], ate: [number, number]) {
  const el = screen.getByTestId('folha');
  fireEvent.touchStart(el, { touches: [{ clientX: de[0], clientY: de[1] }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: ate[0], clientY: ate[1] }] });
}

describe('arrastar para o lado', () => {
  it('para a esquerda avança, para a direita volta', () => {
    const onPasso = vi.fn();
    render(<Folha onPasso={onPasso} />);
    arrastar([300, 200], [200, 210]);
    arrastar([200, 200], [300, 210]);
    expect(onPasso.mock.calls).toEqual([[1], [-1]]);
  });

  it('ignora rolagem na vertical, toque curto e o gesto de voltar na beirada', () => {
    const onPasso = vi.fn();
    render(<Folha onPasso={onPasso} />);
    arrastar([300, 200], [220, 400]);
    arrastar([300, 200], [270, 200]);
    arrastar([5, 200], [200, 200]);
    expect(onPasso).not.toHaveBeenCalled();
  });
});

describe('puxar a alça do painel', () => {
  const puxar = (y: number) => {
    const alca = document.querySelector('.alca-toque')!;
    fireEvent.pointerDown(alca, { clientY: 100 });
    fireEvent.pointerMove(alca, { clientY: 100 + y });
    fireEvent.pointerUp(alca, { clientY: 100 + y });
  };

  it('puxou bastante fecha; pouco, a folha volta ao lugar', () => {
    const onFechar = vi.fn();
    render(<Painel aberto onFechar={onFechar} rotulo="Teste"><button>x</button></Painel>);
    puxar(40);
    expect(onFechar).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').style.transform).toBe('');
    puxar(140);
    expect(onFechar).toHaveBeenCalledTimes(1);
  });
});
