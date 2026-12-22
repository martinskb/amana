import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG_TESTE } from '../helpers/config';
import { renderComConfig } from '../helpers/render';

vi.mock('../../src/data/supabase', () => ({ supabase: {} }));
vi.mock('../../src/data/configuracoes', () => ({ saveConfig: vi.fn(), getConfig: vi.fn() }));

import CabecalhoAgenda from '../../src/ui/CabecalhoAgenda';
import Dica from '../../src/ui/Dica';

const VAZIO = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
const COM_EXPEDIENTE = { ...VAZIO, 2: [{ inicio: '09:00', fim: '12:00' }] };

beforeEach(() => localStorage.clear());

describe('dicas de primeiro uso', () => {
  it('conta zerada: a agenda aponta para os Ajustes; com expediente, passa para copiar o link', () => {
    const { unmount } = renderComConfig(<CabecalhoAgenda />, { ...CONFIG_TESTE, expediente: VAZIO });
    expect(screen.getByRole('button', { name: /comece pelos Ajustes/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copie o link e mande/ })).toBeNull();
    unmount();

    renderComConfig(<CabecalhoAgenda />, { ...CONFIG_TESTE, expediente: COM_EXPEDIENTE });
    expect(screen.queryByRole('button', { name: /comece pelos Ajustes/ })).toBeNull();
    expect(screen.getByRole('button', { name: /copie o link e mande/ })).toBeInTheDocument();
  });

  it('tocar na dica a dispensa e ela não volta ao reabrir', async () => {
    const { unmount } = renderComConfig(<Dica id="x" seta="cima" ativa rotulo="faça isto">faça isto →</Dica>);
    await userEvent.click(screen.getByRole('button', { name: 'Dica: faça isto. Toque para dispensar.' }));
    expect(screen.queryByRole('button', { name: /Dica/ })).toBeNull();
    unmount();
    renderComConfig(<Dica id="x" seta="cima" ativa rotulo="faça isto">faça isto →</Dica>);
    expect(screen.queryByRole('button', { name: /Dica/ })).toBeNull();
  });

  it('passo feito (ativa falso) não mostra a dica, e outra dica não é dispensada junto', async () => {
    renderComConfig(<><Dica id="a" seta="cima" ativa={false} rotulo="a">a</Dica><Dica id="b" seta="cima" ativa rotulo="b">b</Dica></>);
    expect(screen.queryByRole('button', { name: /Dica: a\./ })).toBeNull();
    expect(screen.getByRole('button', { name: /Dica: b\./ })).toBeInTheDocument();
  });
});
