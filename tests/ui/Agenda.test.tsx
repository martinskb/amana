import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflitoDeHorarioError } from '../../src/data/erros';
import { linkAgendamento } from '../../src/lib/link';
import { mensagemCancelar, mensagemConfirmar } from '../../src/lib/mensagens';
import { waLink } from '../../src/lib/whatsapp';
import { CONFIG_TESTE } from '../helpers/config';
import type { AgendamentoCompleto, Status } from '../../src/types';
import { renderComConfig } from '../helpers/render';
import { gravar, ler } from '../../src/lib/cache';

const m = vi.hoisted(() => ({
  listAgendamentos: vi.fn(),
  criarAgendamento: vi.fn(),
  editarAgendamento: vi.fn(),
  mudarStatus: vi.fn(),
  listNovosPeloLink: vi.fn(),
  findOrCreateCliente: vi.fn(),
  listClientes: vi.fn(),
  listServicos: vi.fn(),
  listAjustes: vi.fn(),
  fecharHorario: vi.fn(),
  criarExtra: vi.fn(),
  removerAjuste: vi.fn(),
}));
vi.mock('../../src/data/supabase', () => ({ supabase: {} }));
vi.mock('../../src/data/agendamentos', () => ({
  listAgendamentos: m.listAgendamentos,
  criarAgendamento: m.criarAgendamento,
  editarAgendamento: m.editarAgendamento,
  mudarStatus: m.mudarStatus,
  listNovosPeloLink: m.listNovosPeloLink,
}));
vi.mock('../../src/data/clientes', () => ({ findOrCreateCliente: m.findOrCreateCliente, listClientes: m.listClientes }));
vi.mock('../../src/data/servicos', () => ({ listServicos: m.listServicos }));
vi.mock('../../src/data/ajustes', () => ({
  listAjustes: m.listAjustes,
  fecharHorario: m.fecharHorario,
  criarExtra: m.criarExtra,
  removerAjuste: m.removerAjuste,
}));

import Agenda from '../../src/ui/Agenda';

const JOAO = { id: 'c1', nome: 'João', telefone: '5511987654321', criado_em: '2026-11-01T00:00:00Z' };
const CORTE = { id: 's1', nome: 'Corte', duracao_min: 30, ativo: true };

function ag(id: string, inicio: string, fim: string, nome: string, status: Status = 'marcado'): AgendamentoCompleto {
  return {
    id,
    cliente_id: nome === 'João' ? 'c1' : 'c2',
    servico_id: 's1',
    inicio,
    fim,
    status,
    observacao: null,
    origem: 'dono',
    criado_em: '2026-11-01T00:00:00Z',
    cliente: { nome, telefone: nome === 'João' ? JOAO.telefone : '5511911112222' },
    pessoa_id: 'p1',
    servico: { nome: 'Corte' },
  };
}

// terça 17/11 10:00–10:30 (13:00Z) e quarta 18/11 15:00–15:30 (18:00Z), hora de São Paulo
const JOAO_TERCA = ag('a1', '2026-11-17T13:00:00+00:00', '2026-11-17T13:30:00+00:00', 'João');
const MARIA_QUARTA = ag('a2', '2026-11-18T18:00:00+00:00', '2026-11-18T18:30:00+00:00', 'Maria');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-17T11:00:00Z')); // terça 08:00 em São Paulo
  for (const f of Object.values(m)) f.mockReset();
  m.listAgendamentos.mockImplementation(async (_db, de: string, ate: string) =>
    [JOAO_TERCA, MARIA_QUARTA].filter((a) => {
      const dia = a.id === 'a1' ? '2026-11-17' : '2026-11-18';
      return dia >= de && dia <= ate;
    }),
  );
  m.listServicos.mockResolvedValue([CORTE]);
  m.listClientes.mockResolvedValue([JOAO]);
  m.criarAgendamento.mockResolvedValue({ id: 'novo' });
  m.editarAgendamento.mockResolvedValue(undefined);
  m.mudarStatus.mockResolvedValue(undefined);
  m.listAjustes.mockResolvedValue([]);
  m.listNovosPeloLink.mockResolvedValue([]);
  localStorage.clear();
  m.fecharHorario.mockResolvedValue(undefined);
  m.criarExtra.mockResolvedValue(undefined);
  m.removerAjuste.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

const abrirNovo = async (rotulo = 'Marcar ter 17/11 às 09:00') => {
  await userEvent.click(await screen.findByRole('button', { name: rotulo }));
  await userEvent.click(screen.getByRole('button', { name: 'Marcar cliente' }));
};
const salvar = () => userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

describe('Agenda', () => {
  // tela larga (≥ 1280px): stub de matchMedia
  const larga = (sim = true) =>
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: sim && q === '(min-width: 1280px)',
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

  it('na tela larga, o resumo mostra o próximo cliente com o WhatsApp', async () => {
    larga();
    renderComConfig(<Agenda />);
    const resumo = await screen.findByRole('complementary', { name: 'Resumo' });
    await within(resumo).findByText('João');
    expect(resumo).toHaveTextContent('10:00');
    expect(resumo).toHaveTextContent('em 2 h');
    expect(within(resumo).getByRole('link', { name: 'WhatsApp de João' })).toHaveAttribute('href', 'https://wa.me/5511987654321?text=');
    vi.unstubAllGlobals();
  });

  it('na tela larga, sem próximo hoje, o resumo avisa', async () => {
    larga();
    m.listAgendamentos.mockResolvedValue([]);
    renderComConfig(<Agenda />);
    const resumo = await screen.findByRole('complementary', { name: 'Resumo' });
    expect(await within(resumo).findByText('Nenhum cliente até o fim do dia.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('na tela larga, o cartão Amanhã fica no resumo e não acima da grade', async () => {
    larga();
    renderComConfig(<Agenda />);
    const resumo = await screen.findByRole('complementary', { name: 'Resumo' });
    expect(within(resumo).getByRole('complementary', { name: 'Amanhã' })).toBeInTheDocument();
    expect(screen.getAllByRole('complementary', { name: 'Amanhã' })).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('na tela larga, clicar num agendamento mostra os detalhes na região, sem diálogo nem histórico', async () => {
    larga();
    const push = vi.spyOn(history, 'pushState');
    renderComConfig(<Agenda />);
    const joao = await screen.findByRole('button', { name: /10:00 João/ });
    await userEvent.click(joao);
    expect(screen.getByRole('region', { name: 'Agendamento' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(joao).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByRole('complementary', { name: 'Resumo' })).toBeNull();
    push.mockRestore();
    vi.unstubAllGlobals();
  });

  it('na tela larga, a grade continua usável com o painel lateral aberto', async () => {
    larga();
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Marcar ter 17/11 às 09:00' }));
    expect(screen.getByRole('region', { name: 'Horário livre' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('na tela larga, "Fechar painel" volta ao resumo e devolve o foco ao horário', async () => {
    larga();
    renderComConfig(<Agenda />);
    const joao = await screen.findByRole('button', { name: /10:00 João/ });
    await userEvent.click(joao);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar painel' }));
    expect(await screen.findByRole('complementary', { name: 'Resumo' })).toBeInTheDocument();
    expect(joao).toHaveFocus();
    expect(joao).not.toHaveAttribute('aria-current');
    vi.unstubAllGlobals();
  });

  it('na tela larga, "+ Novo" abre na região e, ao fechar, o foco volta ao botão', async () => {
    larga();
    renderComConfig(<Agenda />);
    const novo = await screen.findByRole('button', { name: '+ Novo' });
    await userEvent.click(novo);
    expect(screen.getByRole('region', { name: 'Novo agendamento' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fechar painel' }));
    expect(novo).toHaveFocus();
    vi.unstubAllGlobals();
  });

  it('na tela larga, "+ Horário extra" fica como texto no topo e não há o botão "+"', async () => {
    larga();
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Horário extra' }));
    expect(screen.getByRole('region', { name: 'Horário extra' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar' })).toBeNull();
    vi.unstubAllGlobals();
  });

  it('mudar a largura com o novo agendamento aberto mantém o nome digitado', async () => {
    let ehLarga = true;
    const ouvintes = new Set<(e: { matches: boolean }) => void>();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return ehLarga && q === '(min-width: 1280px)';
      },
      media: q,
      addEventListener: (_: string, f: (e: { matches: boolean }) => void) => ouvintes.add(f),
      removeEventListener: (_: string, f: (e: { matches: boolean }) => void) => ouvintes.delete(f),
    }));
    vi.spyOn(history, 'back').mockImplementation(() => {});
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Novo' }));
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    act(() => {
      ehLarga = false;
      ouvintes.forEach((f) => f({ matches: false }));
    });
    const dialogo = await screen.findByRole('dialog', { name: 'Novo agendamento' });
    expect(within(dialogo).getByLabelText('Cliente')).toHaveValue('Jo');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('abaixo de 1280px não há resumo lateral', async () => {
    larga(false);
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    expect(screen.queryByRole('complementary', { name: 'Resumo' })).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Amanhã' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('com um painel aberto, a grade continua na tela', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    expect(screen.getByRole('dialog', { name: 'Agendamento' })).toBeInTheDocument();
    // a grade continua montada, mas inerte e oculta para leitores de tela enquanto o painel está aberto
    expect(screen.getByRole('button', { name: 'Marcar ter 17/11 às 09:00', hidden: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar ter 17/11 às 09:00' })).toBeNull();
  });

  it('Esc fecha o painel de horário livre', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 09:00' }));
    expect(screen.getByRole('dialog', { name: 'Horário livre' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ações dos detalhes ficam agrupadas e Cancelar fica fora do grupo', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Agendamento' });
    const acoes = dialogo.querySelector('.acoes') as HTMLElement;
    expect(acoes).not.toBeNull();
    for (const nome of ['Concluir', 'Faltou', 'Editar']) expect(within(acoes).getByRole('button', { name: nome })).toBeInTheDocument();
    expect(within(acoes).getByRole('link', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(within(acoes).queryByRole('button', { name: 'Cancelar agendamento' })).toBeNull();
    expect(within(dialogo).getByRole('button', { name: 'Cancelar agendamento' })).toBeInTheDocument();
  });

  it('visão de dia mostra só hoje, mas busca a semana inteira (seg–dom)', async () => {
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /15:00 Maria/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'terça, 17' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /quarta/ })).toBeNull();
    expect(m.listAgendamentos).toHaveBeenCalledWith({}, '2026-11-16', '2026-11-22');
  });

  it('visão de semana mostra os agendamentos da semana na grade', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'semana' }));
    expect(await screen.findByRole('button', { name: /15:00 Maria/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
    expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-16', '2026-11-22');
    // a semana do calendário: de segunda a domingo
    const dias = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(dias).toEqual(['seg 16/11', 'ter 17/11', 'qua 18/11', 'qui 19/11', 'sex 20/11', 'sáb 21/11', 'dom 22/11']);
    await userEvent.click(screen.getByRole('button', { name: 'dia' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /15:00 Maria/ })).not.toBeInTheDocument());
  });

  it('na semana, livres seguidos aparecem agrupados e abrem o primeiro horário', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'semana' }));
    const grupo = await screen.findByRole('button', { name: 'Marcar ter 17/11 entre 09:00 e 09:30' });
    expect(grupo).toHaveTextContent('livre até 10:00');
    expect(screen.queryByRole('button', { name: 'Marcar ter 17/11 às 09:00' })).toBeNull();
    await userEvent.click(grupo);
    const painel = screen.getByRole('dialog', { name: 'Horário livre' });
    expect(within(painel).getByRole('heading', { name: 'ter 17/11 às 09:00' })).toBeInTheDocument();
  });

  // o nome digitado no link não gera aviso: vários clientes podem usar o mesmo WhatsApp
  it('agendamento pelo link com nome digitado diferente do cadastro não mostra aviso', async () => {
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link', nome_informado: 'Fulano' }]);
    renderComConfig(<Agenda />);
    const botao = await screen.findByRole('button', { name: /10:00 João/ });
    expect(botao).not.toHaveTextContent('digitou');
    await userEvent.click(botao);
    const painel = screen.getByRole('dialog', { name: 'Agendamento' });
    expect(within(painel).queryByRole('note')).toBeNull();
    expect(painel).not.toHaveTextContent('Fulano');
  });

  it('agendamento de cliente apagado abre com o nome, sem WhatsApp e sem Editar', async () => {
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, cliente_id: null, cliente: { nome: 'João', telefone: null } }]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    const painel = screen.getByRole('dialog', { name: 'Agendamento' });
    expect(within(painel).getByRole('heading', { name: 'João' })).toBeInTheDocument();
    expect(within(painel).queryByRole('link')).toBeNull();
    expect(within(painel).queryByRole('button', { name: /WhatsApp/ })).toBeNull();
    expect(within(painel).queryByRole('button', { name: /Editar/ })).toBeNull();
    expect(within(painel).getByRole('button', { name: /Concluir/ })).toBeInTheDocument();
  });

  it('a agenda começa pelo cabeçalho, sem o título "Agenda"', async () => {
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: 'Copiar link' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Agenda' })).toBeNull();
  });

  it('com backup atrasado, o banner aparece depois do cabeçalho', async () => {
    renderComConfig(<Agenda />, { ...CONFIG_TESTE, ultimo_backup: null });
    const copiar = await screen.findByRole('button', { name: 'Copiar link' });
    const banner = screen.getByText('Você ainda não fez nenhum backup.');
    expect(copiar.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('agendamento mostra o status como texto', async () => {
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: /10:00 João/ })).toHaveTextContent('marcado');
  });

  it('horário ocupado não aparece como livre', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    expect(screen.queryByRole('button', { name: 'Marcar ter 17/11 às 10:00' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar ter 17/11 às 10:30' })).toBeInTheDocument();
  });

  it('tocar num horário livre abre o formulário com data e hora preenchidas', async () => {
    renderComConfig(<Agenda />);
    await abrirNovo();
    expect(screen.getByLabelText('Data')).toHaveValue('2026-11-17');
    expect(screen.getByLabelText('Hora')).toHaveValue('09:00');
  });

  it('buscar "Jo" lista o João e selecionar não cria cliente novo', async () => {
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    await waitFor(() => expect(m.listClientes).toHaveBeenLastCalledWith({}, 'Jo'));
    await userEvent.click(await screen.findByRole('button', { name: /João/ }));
    await salvar();
    expect(m.findOrCreateCliente).not.toHaveBeenCalled();
    expect(m.criarAgendamento).toHaveBeenCalledWith({}, {
      cliente_id: 'c1',
      servico_id: null,
      inicio: '2026-11-17T12:00:00.000Z',
      fim: '2026-11-17T12:30:00.000Z',
      status: 'marcado',
      observacao: null,
      origem: 'dono',
    }, []);
  });

  it('cliente novo é cadastrado com o telefone normalizado', async () => {
    m.listClientes.mockResolvedValue([]);
    m.findOrCreateCliente.mockResolvedValue({ ...JOAO, id: 'c9', nome: 'Pedro' });
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Pedro');
    await userEvent.type(screen.getByLabelText('Telefone'), '(11) 97777-6666');
    await salvar();
    expect(m.findOrCreateCliente).toHaveBeenCalledWith({}, 'Pedro', '5511977776666');
    expect(m.criarAgendamento).toHaveBeenCalledWith({}, expect.objectContaining({ cliente_id: 'c9' }), []);
  });

  it('salvar com telefone inválido mostra "WhatsApp inválido" e não grava', async () => {
    m.listClientes.mockResolvedValue([]);
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Pedro');
    await userEvent.type(screen.getByLabelText('Telefone'), '1234');
    await salvar();
    expect(screen.getByRole('alert')).toHaveTextContent('WhatsApp inválido. Use DDD + número, ou + e o código do país.');
    expect(m.criarAgendamento).not.toHaveBeenCalled();
  });

  it('conflito mostra "Esse horário já está ocupado."', async () => {
    m.criarAgendamento.mockRejectedValue(new ConflitoDeHorarioError());
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    await userEvent.click(await screen.findByRole('button', { name: /João/ }));
    await salvar();
    expect(await screen.findByRole('alert')).toHaveTextContent('Esse horário já está ocupado.');
  });

  it('editar o horário chama editarAgendamento com inicio e fim novos', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '11:00' } });
    await salvar();
    expect(m.editarAgendamento).toHaveBeenCalledWith({}, 'a1', {
      inicio: '2026-11-17T14:00:00.000Z',
      fim: '2026-11-17T14:30:00.000Z',
      observacao: null,
    });
  });

  it('agendamento com vários serviços: mostra os nomes e o total, e editar a hora mantém serviços e duração', async () => {
    const combo = {
      ...ag('a1', '2026-11-17T13:00:00+00:00', '2026-11-17T14:00:00+00:00', 'João'),
      servico: { nome: 'Cabelo' },
      itens: [
        { ordem: 1, preco_centavos: 2000, servico: { nome: 'Cabelo' } },
        { ordem: 2, preco_centavos: 2000, servico: { nome: 'Barba' } },
      ],
    };
    m.listAgendamentos.mockImplementation(async (_db, de: string) => (de <= '2026-11-17' ? [combo] : []));
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    expect(screen.getAllByText(/Cabelo \+ Barba/).length).toBeGreaterThan(0);
    expect(screen.getByText(/R\$ 40,00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '11:00' } });
    await salvar();
    // sem servico_id (a lista de serviços não muda) e com a duração de 60 minutos
    expect(m.editarAgendamento).toHaveBeenCalledWith({}, 'a1', {
      inicio: '2026-11-17T14:00:00.000Z',
      fim: '2026-11-17T15:00:00.000Z',
      observacao: null,
    });
  });

  it('conflito na edição mostra a mesma mensagem', async () => {
    m.editarAgendamento.mockRejectedValue(new ConflitoDeHorarioError());
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await salvar();
    expect(await screen.findByRole('alert')).toHaveTextContent('Esse horário já está ocupado.');
  });

  it.each([
    ['Concluir', 'concluido'],
    ['Faltou', 'faltou'],
    ['Cancelar agendamento', 'cancelado'],
  ])('botão %s chama mudarStatus com %s', async (botao, status) => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: botao }));
    if (status === 'cancelado') await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }));
    expect(m.mudarStatus).toHaveBeenCalledWith({}, 'a1', status);
  });

  it('Cancelar agendamento pede confirmação antes de gravar', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));
    expect(m.mudarStatus).not.toHaveBeenCalled();
    expect(screen.getByText('Cancelar o horário de João?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Não' }));
    expect(m.mudarStatus).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancelar agendamento' })).toBeInTheDocument();
  });

  it('depois de cancelar, o horário volta a aparecer livre', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, status: 'cancelado' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Fechar' }));
    expect(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 10:00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /10:00 João/ })).not.toBeInTheDocument();
  });

  it('botão WhatsApp do agendamento abre a conversa com o cliente', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    const detalhes = screen.getByRole('dialog');
    expect(within(detalhes).getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/5511987654321?text=',
    );
  });

  it('ao voltar para o app no dia seguinte, mostra o novo dia', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    vi.setSystemTime(new Date('2026-11-18T11:00:00Z')); // quarta 08:00
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('heading', { name: 'quarta, 18' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /15:00 Maria/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'terça, 17' })).toBeNull();
  });

  it('virada de domingo para segunda, com a tela em "hoje", vai para a semana nova', async () => {
    vi.setSystemTime(new Date('2026-11-22T11:00:00Z')); // domingo 08:00
    renderComConfig(<Agenda />);
    await screen.findByRole('heading', { name: 'domingo, 22' });
    vi.setSystemTime(new Date('2026-11-23T11:00:00Z')); // segunda 08:00
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('heading', { name: 'segunda, 23' })).toBeInTheDocument();
    await waitFor(() => expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-23', '2026-11-29'));
  });

  it('com o app aberto em "hoje", passar da meia-noite vai para o novo dia sem voltar ao app', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-18T02:58:30Z')); // terça 23:58:30 em São Paulo
    renderComConfig(<Agenda />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('heading', { name: 'terça, 17' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
    expect(screen.getByRole('heading', { name: 'quarta, 18' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'hoje' })).toBeNull();
    // o cartão Amanhã passa a buscar a quinta
    expect(m.listAgendamentos).toHaveBeenCalledWith({}, '2026-11-19', '2026-11-19');
  });

  it('com o app aberto num domingo, a meia-noite leva para a segunda e a semana nova', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T02:59:00Z')); // domingo 22, 23:59 em São Paulo
    renderComConfig(<Agenda />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('heading', { name: 'domingo, 22' })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
    expect(screen.getByRole('heading', { name: 'segunda, 23' })).toBeInTheDocument();
    expect(m.listAgendamentos).toHaveBeenCalledWith({}, '2026-11-23', '2026-11-29');
  });

  it('virada de dia com a tela em outro dia não muda o dia escolhido', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    await userEvent.click(screen.getByRole('button', { name: /^segunda, 16 de novembro/ }));
    await screen.findByRole('heading', { name: 'segunda, 16' });
    vi.setSystemTime(new Date('2026-11-18T11:00:00Z'));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(m.listAgendamentos.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByRole('heading', { name: 'segunda, 16' })).toBeInTheDocument();
  });

  it('na semana, as setas andam uma semana do calendário e "hoje" volta para a semana atual', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'semana' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima semana' }));
    expect(await screen.findByRole('heading', { name: 'seg 23/11' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'dom 29/11' })).toBeInTheDocument();
    await waitFor(() => expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-23', '2026-11-29'));
    await userEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await userEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    expect(await screen.findByRole('heading', { name: 'seg 09/11' })).toBeInTheDocument();
    await waitFor(() => expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-09', '2026-11-15'));
    await userEvent.click(screen.getByRole('button', { name: 'hoje' }));
    expect(await screen.findByRole('heading', { name: 'seg 16/11' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /15:00 Maria/ })).toBeInTheDocument();
    // "hoje" seleciona o dia de hoje: no modo dia aparece terça
    await userEvent.click(screen.getByRole('button', { name: 'dia' }));
    expect(screen.getByRole('heading', { name: 'terça, 17' })).toBeInTheDocument();
  });

  it('no modo dia, tocar num dia da faixa mostra esse dia sem buscar de novo', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    const antes = m.listAgendamentos.mock.calls.length;
    const quarta = screen.getByRole('button', { name: /^quarta, 18 de novembro/ });
    await userEvent.click(quarta);
    expect(quarta).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('button', { name: /15:00 Maria/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'quarta, 18' })).toBeInTheDocument();
    expect(m.listAgendamentos.mock.calls.length).toBe(antes);
  });

  it('no modo dia, trocar de semana mantém o mesmo dia da semana e busca a semana nova', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    await userEvent.click(screen.getByRole('button', { name: /^quinta, 19 de novembro/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima semana' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'quinta, 26' })).toBeInTheDocument();
    await waitFor(() => expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-23', '2026-11-29'));
    await userEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await userEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'quinta, 12' })).toBeInTheDocument();
  });

  it('o título é o dia por extenso, com o nome do negócio pequeno; "hoje" só aparece fora de hoje', async () => {
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('heading', { level: 1, name: 'terça, 17' })).toBeInTheDocument();
    expect(screen.getByText(CONFIG_TESTE.nome_negocio)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'hoje' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^sexta, 20 de novembro/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'sexta, 20' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'hoje' }));
    expect(screen.getByRole('heading', { level: 1, name: 'terça, 17' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'hoje' })).toBeNull();
  });

  it('dia sem agendamento mostra "dia livre." e os horários livres', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    expect(screen.queryByText('dia livre.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^quinta, 19 de novembro/ }));
    expect(screen.getByText('dia livre.')).toBeInTheDocument();
    expect(screen.getByText('aproveita a chuva')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar qui 19/11 às 09:00' })).toBeInTheDocument();
  });

  it('dia sem expediente mostra "fechado hoje" e "+ abrir horário extra" naquele dia', async () => {
    vi.setSystemTime(new Date('2026-11-21T13:00:00Z')); // sábado 10:00, sem expediente
    renderComConfig(<Agenda />);
    expect(await screen.findByText('fechado hoje')).toBeInTheDocument();
    expect(screen.queryByText('dia livre.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '+ abrir horário extra' }));
    const painel = screen.getByRole('dialog', { name: 'Horário extra' });
    expect(within(painel).getByLabelText('Data')).toHaveValue('2026-11-21');
  });

  it('no celular, o "+" abre o menu: "Novo agendamento" abre o formulário no dia escolhido', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    expect(screen.queryByRole('button', { name: '+ Novo' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^quinta, 19 de novembro/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Novo agendamento' }));
    const painel = screen.getByRole('dialog', { name: 'Novo agendamento' });
    expect(within(painel).getByLabelText('Data')).toHaveValue('2026-11-19');
  });

  it('com a semana guardada, mostra o guardado na hora, sem esqueleto', async () => {
    gravar('agenda:2026-11-16', { agendamentos: [JOAO_TERCA], ajustes: [] });
    m.listAgendamentos.mockReturnValue(new Promise(() => {}));
    renderComConfig(<Agenda />);
    expect(screen.getByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
  });

  it('se a busca falha e havia semana guardada, mostra a faixa "sem conexão" com a hora salva', async () => {
    vi.setSystemTime(new Date('2026-11-17T10:00:00Z')); // 07:00 em São Paulo
    gravar('agenda:2026-11-16', { agendamentos: [JOAO_TERCA], ajustes: [] });
    vi.setSystemTime(new Date('2026-11-17T11:00:00Z'));
    m.listAgendamentos.mockRejectedValue(new Error('rede'));
    renderComConfig(<Agenda />);
    expect(await screen.findByText('sem conexão · mostrando o que estava salvo às 07:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar a agenda.')).toBeNull();
    m.listAgendamentos.mockResolvedValue([JOAO_TERCA]);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.queryByText(/sem conexão/)).toBeNull());
  });

  it('fechar o novo agendamento e logo abrir outro horário mostra o horário novo (o painel ainda saindo não reaproveita os campos)', async () => {
    renderComConfig(<Agenda />);
    await abrirNovo('Marcar ter 17/11 às 09:00');
    expect(within(screen.getByRole('dialog')).getByLabelText('Hora')).toHaveValue('09:00');
    await userEvent.keyboard('{Escape}');
    await abrirNovo('Marcar ter 17/11 às 09:30');
    expect(within(screen.getByRole('dialog')).getByLabelText('Hora')).toHaveValue('09:30');
  });

  it('fechar os detalhes com o "Cancelar?" aberto e logo abrir outro agendamento não reaproveita a pergunta', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'semana' }));
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));
    expect(screen.getByText('Cancelar o horário de João?')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: /15:00 Maria/ }));
    const painel = screen.getByRole('dialog');
    expect(within(painel).queryByText(/Cancelar o horário de/)).toBeNull();
    expect(within(painel).getByRole('button', { name: 'Cancelar agendamento' })).toBeInTheDocument();
  });

  it('sem conexão, com semana e serviços guardados: só a faixa fina, sem o erro, e o novo agendamento tem os serviços', async () => {
    gravar('agenda:2026-11-16', { agendamentos: [JOAO_TERCA, MARIA_QUARTA], ajustes: [] });
    gravar('servicos', [CORTE]);
    m.listAgendamentos.mockRejectedValue(new Error('rede'));
    m.listServicos.mockRejectedValue(new Error('rede'));
    m.listNovosPeloLink.mockRejectedValue(new Error('rede'));
    renderComConfig(<Agenda />);
    expect(await screen.findByText(/sem conexão · mostrando o que estava salvo/)).toBeInTheDocument();
    expect(screen.queryByText(/Não foi possível carregar a agenda/)).toBeNull();
    // o cartão Amanhã usa a semana guardada (quarta 18 está nela)
    const amanha = screen.getByRole('complementary', { name: 'Amanhã' });
    expect(await within(amanha).findByText('1 cliente pra lembrar')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar os clientes de amanhã.')).toBeNull();
    await abrirNovo();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Corte' })).toBeInTheDocument();
  });

  it('serviços buscados ficam guardados no aparelho', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    await waitFor(() => expect(ler('servicos')?.valor).toEqual([CORTE]));
  });

  it('na tela larga, sem conexão e com a semana guardada, o próximo cliente vem do guardado', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q === '(min-width: 1280px)',
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    gravar('agenda:2026-11-16', { agendamentos: [JOAO_TERCA, MARIA_QUARTA], ajustes: [] });
    m.listAgendamentos.mockRejectedValue(new Error('rede'));
    m.listServicos.mockRejectedValue(new Error('rede'));
    renderComConfig(<Agenda />);
    const resumo = await screen.findByRole('complementary', { name: 'Resumo' });
    expect(await within(resumo).findByText('João')).toBeInTheDocument();
    expect(within(resumo).queryByText('Nenhum cliente até o fim do dia.')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('sem semana guardada, falha mostra o erro com "Tentar de novo"', async () => {
    m.listAgendamentos.mockRejectedValue(new Error('rede'));
    renderComConfig(<Agenda />);
    expect(await screen.findByText(/Não foi possível carregar a agenda/)).toBeInTheDocument();
    m.listAgendamentos.mockResolvedValue([JOAO_TERCA]);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
  });

  it('com a semana guardada há mais de 1 min, mostra "atualizando…" enquanto busca', async () => {
    vi.setSystemTime(new Date('2026-11-17T10:00:00Z'));
    gravar('agenda:2026-11-16', { agendamentos: [JOAO_TERCA], ajustes: [] });
    vi.setSystemTime(new Date('2026-11-17T11:00:00Z'));
    let terminar: (v: AgendamentoCompleto[]) => void = () => {};
    m.listAgendamentos.mockReturnValue(new Promise((r) => (terminar = r)));
    renderComConfig(<Agenda />);
    expect(await screen.findByText('atualizando…')).toBeInTheDocument();
    await act(async () => terminar([JOAO_TERCA]));
    expect(screen.queryByText('atualizando…')).toBeNull();
  });

  it('ao voltar para o app, recarrega mesmo no mesmo dia', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    const antes = m.listAgendamentos.mock.calls.length;
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(m.listAgendamentos.mock.calls.length).toBeGreaterThan(antes));
  });

  it('tocar num horário livre oferece "Marcar cliente" e "Fechar este horário"', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 09:00' }));
    expect(screen.getByRole('button', { name: 'Marcar cliente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fechar este horário' })).toBeInTheDocument();
  });

  it('Fechar este horário grava o fechado e recarrega', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 09:00' }));
    const antes = m.listAjustes.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Fechar este horário' }));
    expect(m.fecharHorario).toHaveBeenCalledWith({}, '2026-11-17T12:00:00.000Z', null);
    await waitFor(() => expect(m.listAjustes.mock.calls.length).toBeGreaterThan(antes));
  });

  it('horário fechado aparece como "fechado" e pode ser reaberto', async () => {
    m.listAjustes.mockResolvedValue([{ id: 'f1', tipo: 'fechado', inicio: '2026-11-17T12:00:00.000Z' }]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /09:00 fechado/ }));
    expect(screen.queryByRole('button', { name: 'Marcar ter 17/11 às 09:00' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reabrir' }));
    expect(m.removerAjuste).toHaveBeenCalledWith({}, 'f1');
  });

  it('+ Horário extra abre um horário fora do expediente', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Horário extra' }));
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-17' } });
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '19:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Abrir horário' }));
    expect(m.criarExtra).toHaveBeenCalledWith({}, '2026-11-17T22:00:00.000Z', null);
  });

  it('o horário extra aparece livre na grade', async () => {
    m.listAjustes.mockResolvedValue([{ id: 'e1', tipo: 'extra', inicio: '2026-11-17T22:00:00.000Z' }]);
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 19:00' })).toBeInTheDocument();
    expect(m.listAjustes).toHaveBeenCalledWith({}, '2026-11-16', '2026-11-22');
  });

  it('num horário extra fora do expediente, "Remover horário extra" apaga o extra', async () => {
    m.listAjustes.mockResolvedValue([{ id: 'e1', tipo: 'extra', inicio: '2026-11-17T22:00:00.000Z' }]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 19:00' }));
    expect(screen.queryByRole('button', { name: 'Fechar este horário' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remover horário extra' }));
    expect(m.removerAjuste).toHaveBeenCalledWith({}, 'e1');
    expect(m.fecharHorario).not.toHaveBeenCalled();
  });

  it('um extra que cai dentro do expediente continua com "Fechar este horário"', async () => {
    m.listAjustes.mockResolvedValue([{ id: 'e1', tipo: 'extra', inicio: '2026-11-17T12:00:00.000Z' }]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar ter 17/11 às 09:00' }));
    expect(screen.queryByRole('button', { name: 'Remover horário extra' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fechar este horário' }));
    expect(m.fecharHorario).toHaveBeenCalledWith({}, '2026-11-17T12:00:00.000Z', null);
  });

  it('o formulário começa em "Sem serviço" e ocupa um horário (30 min)', async () => {
    renderComConfig(<Agenda />);
    await abrirNovo();
    const grupo = screen.getByRole('group', { name: 'Serviços' });
    expect(within(grupo).getByRole('button', { name: 'Corte' })).toHaveAttribute('aria-pressed', 'false');
    expect(grupo).toHaveTextContent('Sem serviço · 30 min');
  });

  it('com o serviço "Corte e barba" (60 min) ocupa 60 min', async () => {
    m.listServicos.mockResolvedValue([CORTE, { id: 's2', nome: 'Corte e barba', duracao_min: 60, ativo: true }]);
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    await userEvent.click(await screen.findByRole('button', { name: /João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Corte e barba' }));
    await salvar();
    expect(m.criarAgendamento).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ servico_id: 's2', inicio: '2026-11-17T12:00:00.000Z', fim: '2026-11-17T13:00:00.000Z' }),
      [expect.objectContaining({ id: 's2' })],
    );
  });

  it('marcar dois serviços soma a duração e o preço e manda os dois', async () => {
    const corte = { ...CORTE, preco_centavos: 3500 };
    const barba = { id: 's2', nome: 'Barba', duracao_min: 20, ativo: true, preco_centavos: 2000 };
    m.listServicos.mockResolvedValue([corte, barba]);
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    await userEvent.click(await screen.findByRole('button', { name: /João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Barba' }));
    await userEvent.click(screen.getByRole('button', { name: 'Corte' }));
    expect(screen.getByRole('group', { name: 'Serviços' })).toHaveTextContent(/50 min · R\$\s55,00/);
    await salvar();
    expect(m.criarAgendamento).toHaveBeenCalledWith({}, expect.objectContaining({ servico_id: 's2', fim: '2026-11-17T12:50:00.000Z' }), [barba, corte]);
  });

  it('Faltou mostra o aviso e Desfazer volta à situação de antes', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Faltou' }));
    expect(await screen.findByText('João: faltou')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(m.mudarStatus).toHaveBeenLastCalledWith({}, 'a1', 'marcado');
    expect(screen.queryByText('João: faltou')).not.toBeInTheDocument();
  });

  it('Desfazer cancelamento avisa quando outro cliente já pegou o horário', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }));
    m.mudarStatus.mockRejectedValue(new ConflitoDeHorarioError());
    await userEvent.click(await screen.findByRole('button', { name: 'Desfazer cancelamento' }));
    expect(m.mudarStatus).toHaveBeenLastCalledWith({}, 'a1', 'marcado');
    expect(await screen.findByRole('alert')).toHaveTextContent('Esse horário já foi ocupado por outro cliente.');
  });

  it('agendamento feito pelo link mostra a etiqueta "pelo link"', async () => {
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link' }]);
    renderComConfig(<Agenda />);
    const botao = await screen.findByRole('button', { name: /10:00 João/ });
    expect(botao).toHaveTextContent('pelo link');
  });

  it('na primeira abertura grava o corte = agora e não mostra aviso', async () => {
    m.listNovosPeloLink.mockResolvedValue([{ ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' }]);
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    await waitFor(() => expect(m.listNovosPeloLink).toHaveBeenCalledWith({}, '2026-11-17T11:00:00.000Z'));
    expect(ler('corte-novos')?.valor).toBe('2026-11-17T11:00:00.000Z');
    expect(screen.queryByText(/novos? pelo link/)).not.toBeInTheDocument();
  });

  it('no celular, o cartão "N agendamentos novos pelo link" não existe mais: o novo é marcado na linha do tempo e na faixa', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link' }, MARIA_QUARTA]);
    m.listNovosPeloLink.mockResolvedValue([
      { ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' },
      { ...JOAO_TERCA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' },
    ]);
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: /^10:00 João.*, novo, marcado pelo link$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'quarta, 18 de novembro, 1 cliente, com novo pelo link' })).toBeInTheDocument();
    expect(screen.queryByText(/agendamentos? novos? pelo link/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entendi' })).toBeNull();
  });

  it('na tela larga, mostra quantos agendamentos chegaram pelo link desde o corte e some ao tocar', async () => {
    larga();
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listNovosPeloLink.mockResolvedValue([
      { ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' },
      { ...JOAO_TERCA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' },
    ]);
    renderComConfig(<Agenda />);
    expect(await screen.findByText('2 agendamentos novos pelo link')).toBeInTheDocument();
    expect(m.listNovosPeloLink).toHaveBeenCalledWith({}, '2026-11-16T10:00:00.000Z');
    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByText(/novos? pelo link/)).not.toBeInTheDocument();
    // o corte vira o criado_em mais recente buscado (relógio do servidor), não a hora do celular
    expect(ler('corte-novos')?.valor).toBe('2026-11-17T10:30:00+00:00');
    expect(ler('vistos')?.valor).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('na tela larga, um só usa o singular', async () => {
    larga();
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listNovosPeloLink.mockResolvedValue([{ ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' }]);
    renderComConfig(<Agenda />);
    expect(await screen.findByText('1 agendamento novo pelo link')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('abrir um agendamento novo pelo link tira a marca de novo dele e guarda em vistos', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link' }]);
    m.listNovosPeloLink.mockResolvedValue([
      { ...JOAO_TERCA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' },
      { ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' },
    ]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /^10:00 João.*, novo, marcado pelo link$/ }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: /^10:00 João/ }).textContent).not.toContain('novo');
    expect(screen.getByRole('button', { name: /^terça, 17 de novembro/ })).not.toHaveAccessibleName(/novo pelo link/);
    expect(screen.getByRole('button', { name: /^quarta, 18 de novembro/ })).toHaveAccessibleName(/com novo pelo link/);
    expect(ler('vistos')?.valor).toEqual(['a1']);
  });

  it('na tela larga, abrir um agendamento novo pelo link tira ele da lista', async () => {
    larga();
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link' }]);
    m.listNovosPeloLink.mockResolvedValue([
      { ...JOAO_TERCA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' },
      { ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' },
    ]);
    renderComConfig(<Agenda />);
    expect(await screen.findByText('2 agendamentos novos pelo link')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Fechar painel' }));
    expect(await screen.findByText('1 agendamento novo pelo link')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('abrir um pelo link que a busca de novos ainda não trouxe: a busca seguinte não o lista como novo', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    const novo = { ...JOAO_TERCA, origem: 'link' as const, criado_em: '2026-11-17T10:55:00+00:00' };
    m.listAgendamentos.mockResolvedValue([novo]);
    m.listNovosPeloLink.mockResolvedValue([]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    expect(ler('vistos')?.valor).toEqual(['a1']);
    m.listNovosPeloLink.mockResolvedValue([novo]);
    const antes = m.listNovosPeloLink.mock.calls.length;
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(m.listNovosPeloLink.mock.calls.length).toBeGreaterThan(antes));
    await act(async () => {});
    // o painel continua aberto: o fundo está oculto do leitor, por isso hidden
    expect(screen.getByRole('button', { name: /^10:00 João/, hidden: true }).textContent).not.toContain('novo');
    expect(screen.getByRole('button', { name: /^terça, 17 de novembro/, hidden: true })).not.toHaveAccessibleName(/novo pelo link/);
  });

  it('trocar de semana busca os novos pelo link junto', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    const antes = m.listNovosPeloLink.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Próxima semana' }));
    await waitFor(() => expect(m.listNovosPeloLink.mock.calls.length).toBe(antes + 1));
  });

  it('mudar o status de um novo pelo link tira a marca de novo', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, origem: 'link' }]);
    const novo = { ...JOAO_TERCA, origem: 'link' as const, criado_em: '2026-11-16T22:00:00+00:00' };
    m.listNovosPeloLink.mockResolvedValue([novo]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /^10:00 João.*, novo, marcado pelo link$/ }));
    // marcado como visto ao abrir; mudar o status também chama ver (e a busca seguinte não o traz de volta)
    m.listNovosPeloLink.mockResolvedValue([{ ...novo, status: 'confirmado' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar no WhatsApp' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(m.listNovosPeloLink.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByRole('button', { name: /^10:00 João/ }).textContent).not.toContain('novo');
    expect(screen.getByRole('button', { name: /^terça, 17 de novembro/ })).not.toHaveAccessibleName(/novo pelo link/);
  });

  it('na tela larga, o "Entendi" do resumo marca todos como vistos', async () => {
    larga();
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    m.listNovosPeloLink.mockResolvedValue([
      { ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:30:00+00:00' },
      { ...JOAO_TERCA, origem: 'link', criado_em: '2026-11-16T22:00:00+00:00' },
    ]);
    renderComConfig(<Agenda />);
    const resumo = await screen.findByRole('complementary', { name: 'Resumo' });
    expect(await within(resumo).findByText('2 agendamentos novos pelo link')).toBeInTheDocument();
    await userEvent.click(within(resumo).getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByText(/novos? pelo link/)).not.toBeInTheDocument();
    expect(ler('corte-novos')?.valor).toBe('2026-11-17T10:30:00+00:00');
    vi.unstubAllGlobals();
  });

  it('com os detalhes abertos, a busca de 30 s (com um novo chegando) não fecha o painel', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T11:00:00Z'));
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    renderComConfig(<Agenda />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByRole('button', { name: /10:00 João/ }));
    expect(screen.getByRole('button', { name: 'Confirmar no WhatsApp' })).toBeInTheDocument();
    const buscasSemana = m.listAgendamentos.mock.calls.length;
    const buscasNovos = m.listNovosPeloLink.mock.calls.length;
    m.listNovosPeloLink.mockResolvedValue([{ ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T11:00:10+00:00' }]);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(m.listAgendamentos.mock.calls.length).toBeGreaterThan(buscasSemana);
    expect(m.listNovosPeloLink.mock.calls.length).toBeGreaterThan(buscasNovos);
    // a faixa atrás do painel já marca a quarta (o fundo fica oculto do leitor enquanto o painel está aberto)
    expect(screen.getByRole('button', { name: /^quarta, 18 de novembro.*com novo pelo link$/, hidden: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar no WhatsApp' })).toBeInTheDocument();
  });

  it('localStorage indisponível não quebra a Agenda', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('button', { name: /10:00 João/ })).toBeInTheDocument();
    getItem.mockRestore();
  });

  it('depois de cancelar, "Avisar no WhatsApp" usa a mensagem pronta de cancelamento', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }));
    const aviso = await screen.findByRole('link', { name: 'Avisar no WhatsApp' });
    const msg = mensagemCancelar({ nome: 'João', inicio: JOAO_TERCA.inicio, fuso: CONFIG_TESTE.fuso }, linkAgendamento());
    expect(msg).toContain('não vou conseguir te atender terça-feira (17/11) às 10h');
    expect(aviso).toHaveAttribute('href', waLink('5511987654321', msg));
    expect(screen.getByText(/Cancelado/)).toBeInTheDocument();
  });

  it('num marcado, "Confirmar no WhatsApp" grava e só depois mostra "Abrir WhatsApp"', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Abrir WhatsApp' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar no WhatsApp' }));
    expect(m.mudarStatus).toHaveBeenCalledWith({}, 'a1', 'confirmado');
    expect(await screen.findByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute(
      'href',
      waLink('5511987654321', mensagemConfirmar({ nome: 'João', inicio: JOAO_TERCA.inicio, fuso: CONFIG_TESTE.fuso })),
    );
  });

  it('se a confirmação falhar, mostra o erro e não oferece o WhatsApp', async () => {
    m.mudarStatus.mockRejectedValue(new Error('rede'));
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar no WhatsApp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível atualizar');
    expect(screen.queryByRole('link', { name: 'Abrir WhatsApp' })).not.toBeInTheDocument();
  });

  it('dois toques em "Confirmar no WhatsApp" gravam uma vez só', async () => {
    let terminar: () => void = () => {};
    m.mudarStatus.mockReturnValue(new Promise<void>((r) => (terminar = r)));
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    const botao = screen.getByRole('button', { name: 'Confirmar no WhatsApp' });
    await userEvent.click(botao);
    expect(botao).toBeDisabled();
    await userEvent.click(botao);
    terminar();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    expect(m.mudarStatus).toHaveBeenCalledTimes(1);
  });

  it('num confirmado, não há "Confirmar no WhatsApp"', async () => {
    m.listAgendamentos.mockResolvedValue([{ ...JOAO_TERCA, status: 'confirmado' }]);
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    expect(screen.queryByRole('button', { name: 'Confirmar no WhatsApp' })).not.toBeInTheDocument();
  });

  it('depois de marcar um cliente existente, aparece "Mandar confirmação no WhatsApp"', async () => {
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Jo');
    await userEvent.click(await screen.findByRole('button', { name: /João/ }));
    await salvar();
    expect(await screen.findByRole('heading', { name: 'Agendamento marcado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mandar confirmação no WhatsApp' })).toHaveAttribute(
      'href',
      waLink('5511987654321', mensagemConfirmar({ nome: 'João', inicio: '2026-11-17T12:00:00.000Z', fuso: CONFIG_TESTE.fuso })),
    );
    const antes = m.listAgendamentos.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(m.listAgendamentos.mock.calls.length).toBeGreaterThan(antes));
    expect(screen.queryByRole('heading', { name: 'Agendamento marcado' })).not.toBeInTheDocument();
  });

  it('depois de marcar um cliente novo, a confirmação vai para o telefone dele', async () => {
    m.listClientes.mockResolvedValue([]);
    m.findOrCreateCliente.mockResolvedValue({ id: 'c9', nome: 'Pedro', telefone: '5511977776666', criado_em: '2026-11-01T00:00:00Z' });
    renderComConfig(<Agenda />);
    await abrirNovo();
    await userEvent.type(screen.getByLabelText('Cliente'), 'Pedro');
    await userEvent.type(screen.getByLabelText('Telefone'), '(11) 97777-6666');
    await salvar();
    expect(await screen.findByRole('link', { name: 'Mandar confirmação no WhatsApp' })).toHaveAttribute(
      'href',
      waLink('5511977776666', mensagemConfirmar({ nome: 'Pedro', inicio: '2026-11-17T12:00:00.000Z', fuso: CONFIG_TESTE.fuso })),
    );
  });

  it('editar um agendamento não mostra o painel "Agendamento marcado"', async () => {
    renderComConfig(<Agenda />);
    await userEvent.click(await screen.findByRole('button', { name: /10:00 João/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await salvar();
    await waitFor(() => expect(m.editarAgendamento).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Agendamento marcado' })).not.toBeInTheDocument();
  });

  it('ao voltar para o app, busca de novo os agendamentos novos pelo link', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /10:00 João/ });
    expect(screen.getByRole('button', { name: /^quarta, 18 de novembro/ })).not.toHaveAccessibleName(/novo pelo link/);
    m.listNovosPeloLink.mockResolvedValue([{ ...MARIA_QUARTA, origem: 'link', criado_em: '2026-11-17T10:50:00+00:00' }]);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('button', { name: /^quarta, 18 de novembro.*com novo pelo link$/ })).toBeInTheDocument();
  });

  it('a Agenda mostra o cartão Amanhã', async () => {
    renderComConfig(<Agenda />);
    expect(await screen.findByRole('complementary', { name: 'Amanhã' })).toBeInTheDocument();
  });
});

describe('Agenda: caneta, linha do agora e animações', () => {
  const ANIMANDO = '.desenhando, .escrevendo, .anima, .entra-dir, .entra-esq, .cascata, .troca-modo, .chegou';
  const midia = ({ menos = false, larga = false }) =>
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: (menos && q === '(prefers-reduced-motion: reduce)') || (larga && q === '(min-width: 1280px)'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  afterEach(() => vi.unstubAllGlobals());

  // sábado 21/11 10:00 em São Paulo, pelo link, criado depois do corte
  const ANA_SABADO = {
    ...ag('a9', '2026-11-21T13:00:00+00:00', '2026-11-21T13:30:00+00:00', 'Ana'),
    origem: 'link' as const,
    criado_em: '2026-11-17T11:00:10+00:00',
  };

  it('um agendamento novo pelo link aparece circulado à caneta com "marcou sozinho!", já desenhado', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    const novo = { ...JOAO_TERCA, origem: 'link' as const, criado_em: '2026-11-16T22:00:00+00:00' };
    m.listAgendamentos.mockResolvedValue([novo]);
    m.listNovosPeloLink.mockResolvedValue([novo]);
    renderComConfig(<Agenda />);
    const botao = await screen.findByRole('button', { name: /^10:00 João.*, novo, marcado pelo link$/ });
    const circulado = botao.querySelector('svg.circulado');
    expect(circulado).toHaveAttribute('aria-hidden', 'true');
    expect(circulado).not.toHaveClass('desenhando');
    expect(within(botao).getByText('marcou sozinho!')).toHaveAttribute('aria-hidden', 'true');
    // o rótulo acessível não lê a nota à mão
    expect(botao).not.toHaveAccessibleName(/marcou sozinho/);
  });

  it('um agendamento que não é novo não tem caneta', async () => {
    renderComConfig(<Agenda />);
    const botao = await screen.findByRole('button', { name: /^10:00 João/ });
    expect(botao.querySelector('svg.circulado')).toBeNull();
    expect(screen.queryByText('marcou sozinho!')).toBeNull();
  });

  it('um novo que chega com a tela aberta é desenhado e anunciado ao leitor de tela', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T11:00:00Z'));
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    renderComConfig(<Agenda />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const anuncio = document.querySelector('[aria-live="polite"]')!;
    expect(anuncio).toBeInTheDocument();
    expect(anuncio).toHaveTextContent('');

    m.listAgendamentos.mockResolvedValue([JOAO_TERCA, ANA_SABADO]);
    m.listNovosPeloLink.mockResolvedValue([ANA_SABADO]);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(anuncio).toHaveTextContent('Novo agendamento pelo link: Ana, sábado às 10h');

    fireEvent.click(screen.getByRole('button', { name: /^sábado, 21 de novembro/ }));
    const botao = screen.getByRole('button', { name: /^10:00 Ana.*, novo, marcado pelo link$/ });
    expect(botao.querySelector('svg.circulado')).toHaveClass('desenhando');
    expect(within(botao).getByText('marcou sozinho!')).toHaveClass('escrevendo');
    expect(botao.closest('li')).toHaveClass('chegou');
  });

  it('a linha do agora aparece hoje, dentro do expediente, entre os itens certos', async () => {
    vi.setSystemTime(new Date('2026-11-17T13:12:00Z')); // terça 10:12
    renderComConfig(<Agenda />);
    const joao = (await screen.findByRole('button', { name: /^10:00 João/ })).closest('li')!;
    const agora = screen.getByText('Agora, 10:12').closest('li')!;
    expect(joao.nextElementSibling).toBe(agora);
    expect(within(agora.nextElementSibling as HTMLElement).getAllByRole('button')[0]).toHaveAccessibleName('Marcar ter 17/11 às 10:30');
    fireEvent.click(screen.getByRole('button', { name: /^quarta, 18 de novembro/ }));
    expect(screen.queryByText(/^Agora, /)).toBeNull();
  });

  it('antes do expediente não há linha do agora', async () => {
    renderComConfig(<Agenda />); // terça 08:00
    await screen.findByRole('button', { name: /^10:00 João/ });
    expect(screen.queryByText(/^Agora, /)).toBeNull();
  });

  it('no celular, "N novos pelo link →" aparece com novos fora da semana e leva ao primeiro', async () => {
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    const quinta27 = { ...ag('n2', '2026-11-27T13:00:00+00:00', '2026-11-27T13:30:00+00:00', 'Bia'), origem: 'link' as const, criado_em: '2026-11-17T10:00:00+00:00' };
    const quarta25 = { ...ag('n1', '2026-11-25T17:00:00+00:00', '2026-11-25T17:30:00+00:00', 'Caio'), origem: 'link' as const, criado_em: '2026-11-17T10:10:00+00:00' };
    // um novo nesta semana não conta na nota (a faixa já mostra o risco)
    const nestaSemana = { ...MARIA_QUARTA, origem: 'link' as const, criado_em: '2026-11-17T10:20:00+00:00' };
    m.listNovosPeloLink.mockResolvedValue([quinta27, nestaSemana, quarta25]);
    renderComConfig(<Agenda />);
    const nota = await screen.findByRole('button', { name: '2 novos pelo link em outra semana: ver o primeiro' });
    expect(within(nota).getByText('2 novos pelo link →')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(nota);
    expect(screen.getByRole('heading', { level: 1, name: 'quarta, 25' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^quarta, 25 de novembro/ })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(m.listAgendamentos).toHaveBeenLastCalledWith({}, '2026-11-23', '2026-11-29'));
    // agora a semana visível tem os dois; o da semana passada (18/11) fica de fora: "1 novo"
    expect(screen.getByRole('button', { name: '1 novo pelo link em outra semana: ver o primeiro' })).toBeInTheDocument();
  });

  it('na tela larga, a nota "novos pelo link →" não aparece (a lista do resumo faz esse papel)', async () => {
    midia({ larga: true });
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    const quarta25 = { ...ag('n1', '2026-11-25T17:00:00+00:00', '2026-11-25T17:30:00+00:00', 'Caio'), origem: 'link' as const, criado_em: '2026-11-17T10:10:00+00:00' };
    m.listNovosPeloLink.mockResolvedValue([quarta25]);
    renderComConfig(<Agenda />);
    expect(await screen.findByText('1 agendamento novo pelo link')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pelo link em outra semana/ })).toBeNull();
  });

  it('tocar num dia da faixa desliza a linha do tempo; dia ↔ semana troca com fade', async () => {
    renderComConfig(<Agenda />);
    await screen.findByRole('button', { name: /^10:00 João/ });
    fireEvent.click(screen.getByRole('button', { name: /^quarta, 18 de novembro/ }));
    expect(document.querySelector('.dias-grade')).toHaveClass('entra-dir');
    fireEvent.click(screen.getByRole('button', { name: /^segunda, 16 de novembro/ }));
    expect(document.querySelector('.dias-grade')).toHaveClass('entra-esq');
    fireEvent.click(screen.getByRole('button', { name: 'semana' }));
    expect(document.querySelector('.dias-grade')).toHaveClass('troca-modo');
    // da semana, tocar num dia volta ao modo dia com o fade
    fireEvent.click(screen.getByRole('button', { name: /^sexta, 20 de novembro/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'sexta, 20' })).toBeInTheDocument();
    expect(document.querySelector('.dias-grade')).toHaveClass('troca-modo');
  });

  it('com menos movimento, nada fica com classe de animação', async () => {
    midia({ menos: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T13:12:00Z')); // terça 10:12: com a linha do agora
    gravar('corte-novos', '2026-11-16T10:00:00.000Z');
    const { container } = renderComConfig(<Agenda />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Agora, 10:12')).toBeInTheDocument();
    const anaTerca = { ...ANA_SABADO, inicio: '2026-11-17T18:00:00+00:00', fim: '2026-11-17T18:30:00+00:00' };
    const anaLonge = { ...ANA_SABADO, id: 'a10', inicio: '2026-11-25T18:00:00+00:00', fim: '2026-11-25T18:30:00+00:00' };
    m.listAgendamentos.mockResolvedValue([JOAO_TERCA, anaTerca]);
    m.listNovosPeloLink.mockResolvedValue([anaTerca, anaLonge]);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByRole('button', { name: /^15:00 Ana.*, novo, marcado pelo link$/ }).querySelector('svg.circulado')).not.toBeNull();
    expect(screen.getByText('1 novo pelo link →')).toBeInTheDocument();
    expect(container.querySelector(ANIMANDO)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^quarta, 18 de novembro/ }));
    expect(container.querySelector(ANIMANDO)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'semana' }));
    expect(container.querySelector(ANIMANDO)).toBeNull();
  });
});
