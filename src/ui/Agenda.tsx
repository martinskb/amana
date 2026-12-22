import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { criarExtra, fecharHorario, removerAjuste } from '../data/ajustes';
import { mudarStatus } from '../data/agendamentos';
import { ConflitoDeHorarioError } from '../data/erros';
import { listServicos } from '../data/servicos';
import { supabase } from '../data/supabase';
import { gravar, ler } from '../lib/cache';
import { abreviaDia, dataLocal, freeSlots, gerarHorarios, horaLocal, instanteLocal, nomeDiaExtenso, somarDias } from '../lib/slots';
import { ativas, nomeDaPessoa, variasPessoas } from '../lib/pessoas';
import type { AgendamentoCompleto, HorarioAjuste, Pessoa, Servico, Status } from '../types';
import { useConfig } from './contexto';
import BackupBanner from './BackupBanner';
import CabecalhoAgenda from './CabecalhoAgenda';
import CartaoAmanha from './CartaoAmanha';
import DetalhesAgendamento from './DetalhesAgendamento';
import NovoAgendamento from './NovoAgendamento';
import Painel from './Painel';
import { IconeFaltou, IconeMais, IconeX } from './icones';
import ResumoLateral from './ResumoLateral';
import { usePrefereMenosMovimento, useTelaLarga } from './animacao';
import { useArrastarLado } from './gestos';
import Esqueleto from './Esqueleto';
import { agruparLivres, type Item } from './semana';
import BotaoMais from './BotaoMais';
import Chuva from './Chuva';
import DiaVazio from './DiaVazio';
import FaixaSemana from './FaixaSemana';
import LinhaDoTempo, { type ItemLinha } from './LinhaDoTempo';
import { useAgora } from './LinhaAgora';
import { useAoVoltar } from './useAoVoltar';
import { useAgendaSemana } from './useAgendaSemana';
import { useNovosPeloLink } from './useNovosPeloLink';
import FaixaSemConexao from './FaixaSemConexao';
import FiltroPessoas from './FiltroPessoas';
import { useFiltroPessoa } from './useFiltroPessoa';
import { AnuncioNovos, NotaNovosFora } from './NovosNaAgenda';
import { diasDaSemana, segundaDe } from '../lib/semanaCalendario';

/** Sem pessoas carregadas (nada guardado e a busca falhou): a agenda age como negócio de uma pessoa só. */
const UMA_PESSOA: Pessoa = { id: 'unica', nome: null, ativo: true, ordem: 1, folgas: [], servicos: [] };

type EstadoPainel =
  | { tipo: 'novo'; data: string; hora: string }
  | { tipo: 'detalhes'; agendamento: AgendamentoCompleto }
  | { tipo: 'editar'; agendamento: AgendamentoCompleto }
  // extraId: o horário só existe por causa de um extra (fora do expediente) e pode ser removido
  | { tipo: 'livre'; data: string; hora: string; extraId?: string }
  | { tipo: 'fechado'; data: string; hora: string; ajusteId: string; pessoaId: string | null }
  | { tipo: 'extra' }
  | null;


/** Identifica o item da grade aberto no painel (para destacar na tela larga). */
function chaveDoPainel(p: Exclude<EstadoPainel, null>): string | null {
  if (p.tipo === 'detalhes' || p.tipo === 'editar') return `ag:${p.agendamento.id}`;
  if (p.tipo === 'livre' || p.tipo === 'fechado') return `h:${p.data}:${p.hora}`;
  return null;
}

/**
 * Identifica o conteúdo do painel. Vai como `key`: o painel continua montado durante a saída, e abrir
 * outro item nesse meio-tempo (ou trocar de item com o painel lateral aberto) não reaproveita o estado.
 */
function chaveDoConteudo(p: Exclude<EstadoPainel, null>): string {
  switch (p.tipo) {
    case 'novo':
    case 'livre':
      return `${p.tipo}:${p.data}:${p.hora}`;
    case 'detalhes':
    case 'editar':
      return `${p.tipo}:${p.agendamento.id}`;
    case 'fechado':
      return `fechado:${p.ajusteId}`;
    case 'extra':
      return 'extra';
  }
}

const ddmm = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

export default function Agenda() {
  const { config, recarregar: recarregarConfig, semConexao: configSemConexao, pessoas } = useConfig();
  const [filtro, setFiltro] = useFiltroPessoa(pessoas);
  const varias = variasPessoas(pessoas);
  // quem atende na agenda; sem pessoas carregadas, uma pessoa só que fica com tudo
  const daAgenda = useMemo(() => (ativas(pessoas).length > 0 ? pessoas : [UMA_PESSOA]), [pessoas]);
  const semPessoas = daAgenda[0] === UMA_PESSOA;
  const primeira = ativas(daAgenda)[0].id;
  /** De quem é o agendamento. Guardado por uma versão antiga (sem pessoa_id): da primeira ativa, como no banco. */
  const pessoaDe = useCallback(
    (a: { pessoa_id?: string | null }) => (semPessoas ? UMA_PESSOA.id : (a.pessoa_id ?? primeira)),
    [semPessoas, primeira],
  );
  const doFiltro = useCallback((a: { pessoa_id?: string | null }) => filtro === null || pessoaDe(a) === filtro, [filtro, pessoaDe]);
  // nome de cada pessoa nos itens: só com 2+ ativas e o filtro em todos
  const etiquetas = useMemo(
    () => (varias && filtro === null ? new Map(pessoas.map((p) => [p.id, nomeDaPessoa(p, pessoas)])) : null),
    [varias, filtro, pessoas],
  );
  const hoje = dataLocal(new Date(), config.fuso);
  const [modo, setModo] = useState<'dia' | 'semana'>('dia');
  const [diaSelecionado, setDiaSelecionado] = useState(hoje);
  // a semana do calendário (seg–dom) do dia escolhido; o hook sempre busca a semana inteira
  const segunda = segundaDe(diaSelecionado);
  const {
    agendamentos,
    ajustes,
    atualizando,
    salvoEm,
    semConexao,
    erro: erroAgenda,
    recarregar: carregar,
  } = useAgendaSemana(segunda);
  // como a grade entra: desliza para o lado do dia escolhido, ou fade ao trocar dia ↔ semana
  const [transicao, setTransicao] = useState<'esq' | 'dir' | 'modo' | null>(null);
  const menosMovimento = usePrefereMenosMovimento();
  // a cascata dos horários só acontece na primeira vez que a grade aparece
  const primeiraCarga = useRef(true);
  useEffect(() => {
    if (agendamentos) primeiraCarga.current = false;
  }, [agendamentos]);
  /** Vai para um dia; a linha do tempo desliza para o lado de onde ele está. */
  function irPara(d: string) {
    setTransicao(d < diaSelecionado ? 'esq' : d > diaSelecionado ? 'dir' : null);
    setDiaSelecionado(d);
  }
  /** Tocar num dia (faixa, nota dos novos): no modo dia desliza; da semana, volta ao modo dia. */
  function escolherDia(d: string) {
    if (modo === 'dia') return irPara(d);
    setDiaSelecionado(d);
    trocarModo('dia');
  }
  // as setas da faixa andam uma semana e mantêm o dia da semana escolhido (quinta → quinta)
  const andarSemana = (passo: -1 | 1) => irPara(somarDias(diaSelecionado, passo * 7));
  // arrastar a lista para o lado passa o dia (ou a semana), como virar a folha
  const arrastar = useArrastarLado((passo) => (modo === 'dia' ? irPara(somarDias(diaSelecionado, passo)) : andarSemana(passo)));
  function trocarModo(m: 'dia' | 'semana') {
    if (m === modo) return;
    setTransicao('modo');
    setModo(m);
  }
  // os serviços guardados aparecem na hora (e servem sem conexão); a busca atualiza por baixo
  const [servicos, setServicos] = useState<Servico[]>(() => {
    const guardados = ler<Servico[]>('servicos')?.valor;
    return Array.isArray(guardados) ? guardados : [];
  });
  const temServicosGuardados = useRef(Array.isArray(ler<Servico[]>('servicos')?.valor));
  const [painel, setPainel] = useState<EstadoPainel>(null);
  const [erroServicos, setErroServicos] = useState(false);
  const erro = erroAgenda || erroServicos;

  const larga = useTelaLarga();
  // muda quando a agenda grava algo: o resumo lateral recarrega o próximo cliente
  const [versao, setVersao] = useState(0);
  // o resto da tela fica inerte só quando o painel é uma janela por cima (celular e telas médias)
  const modal = painel !== null && !larga;
  // na tela larga, o item aberto no painel lateral fica destacado na grade
  const selecionado = larga && painel !== null ? chaveDoPainel(painel) : null;

  // agendamentos novos pelo link, vistos por agendamento (busca a cada 30 s e ao voltar, como a semana)
  const { novos: todosNovos, chegaramAgora, ver, verTodos, verEstes, buscar: buscarNovos } = useNovosPeloLink();
  // os novos também seguem o filtro
  const novos = useMemo(() => (filtro === null ? todosNovos : todosNovos.filter(doFiltro)), [todosNovos, filtro, doFiltro]);
  const idsNovos = useMemo(() => new Set(novos.map((a) => a.id)), [novos]);
  const diasComNovo = useMemo(() => new Set(novos.map((a) => dataLocal(new Date(a.inicio), config.fuso))), [novos, config.fuso]);
  // trocou de semana: busca os novos junto com a semana nova (o hook já busca ao montar)
  const semanaAnterior = useRef(segunda);
  useEffect(() => {
    if (semanaAnterior.current === segunda) return;
    semanaAnterior.current = segunda;
    void buscarNovos();
  }, [segunda, buscarNovos]);

  const ate = somarDias(segunda, 6);

  const carregarServicos = useCallback(() => {
    setErroServicos(false);
    listServicos(supabase).then(
      (lista) => {
        setServicos(lista);
        gravar('servicos', lista);
        temServicosGuardados.current = true;
      },
      // com serviços guardados, a falha não é erro: a faixa "sem conexão" da semana já avisa
      () => setErroServicos(!temServicosGuardados.current),
    );
  }, []);

  useEffect(() => {
    carregarServicos();
  }, [carregarServicos]);

  // ao reabrir o app ou na virada de cada minuto (o app aberto passando da meia-noite): se virou o dia e a
  // tela estava em "hoje", vai para o novo hoje (talvez numa semana nova).
  // A agenda em si e os novos pelo link são buscados de novo pelos seus hooks.
  const voltas = useAoVoltar();
  const minuto = useAgora(true);
  const hojeAnterior = useRef(hoje);
  useEffect(() => {
    const novoHoje = dataLocal(new Date(), config.fuso);
    if (novoHoje !== hojeAnterior.current) {
      const antigo = hojeAnterior.current;
      hojeAnterior.current = novoHoje;
      setDiaSelecionado((atual) => (atual === antigo ? novoHoje : atual));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voltas, minuto]);

  // a semana inteira (seg–dom); o modo dia mostra só o dia escolhido
  const { porDia, comExpediente } = useMemo(() => {
    const mapa = new Map<string, Item[]>();
    const comExpediente = new Set<string>();
    for (const d of diasDaSemana(segunda)) mapa.set(d, []);
    if (!agendamentos) return { porDia: mapa, comExpediente };
    const visiveis = agendamentos.filter((a) => a.status !== 'cancelado');
    for (const a of visiveis.filter(doFiltro)) {
      const ini = new Date(a.inicio);
      mapa.get(dataLocal(ini, config.fuso))?.push({ tipo: 'agendamento', hora: horaLocal(ini, config.fuso), agendamento: a });
    }
    // ajustes guardados por uma versão antiga, sem pessoa: extra da primeira, fechado do negócio todo
    const ajustesComPessoa: HorarioAjuste[] = ajustes.map((a) => ({
      ...a,
      pessoa_id: semPessoas ? (a.tipo === 'extra' ? UMA_PESSOA.id : null) : (a.pessoa_id ?? (a.tipo === 'extra' ? primeira : null)),
    }));
    const pessoaDoFiltro = filtro === null ? undefined : daAgenda.find((p) => p.id === filtro);
    const livres = freeSlots({
      config: { ...config, antecedencia_min: 0 },
      agendamentos: visiveis.map((a) => ({ ...a, pessoa_id: pessoaDe(a) })),
      ajustes: ajustesComPessoa,
      pessoas: pessoaDoFiltro ? [pessoaDoFiltro] : daAgenda,
      de: segunda,
      ate,
      agora: new Date(),
    });
    // um livre por horário, com quem está livre nele (já vem pela ordem das pessoas)
    const livresPorHora = new Map<string, { data: string; hora: string; pessoas: string[] }>();
    for (const s of livres) {
      const chave = `${s.data} ${s.hora}`;
      const l = livresPorHora.get(chave);
      if (l) l.pessoas.push(s.pessoa_id);
      else livresPorHora.set(chave, { data: s.data, hora: s.hora, pessoas: [s.pessoa_id] });
    }
    for (const l of livresPorHora.values()) mapa.get(l.data)?.push({ tipo: 'livre', hora: l.hora, pessoas: l.pessoas });
    const passo = config.passo_min * 60_000;
    // com o filtro, só os fechados do negócio e os dela
    const ajustesVistos = pessoaDoFiltro
      ? ajustesComPessoa.filter((a) => a.pessoa_id === null || a.pessoa_id === pessoaDoFiltro.id)
      : ajustesComPessoa;
    const fechados = ajustesVistos.filter((a) => a.tipo === 'fechado');
    for (const h of gerarHorarios({ config, ajustes: ajustesVistos, de: segunda, ate, pessoa: pessoaDoFiltro })) {
      comExpediente.add(h.data);
      if (!h.fechado) continue;
      const ini = h.inicio.getTime();
      // um item por fechado que cobre o horário (do negócio ou de cada pessoa)
      for (const f of fechados) {
        const fi = new Date(f.inicio).getTime();
        if (ini < fi + passo && fi < ini + passo) mapa.get(h.data)?.push({ tipo: 'fechado', hora: h.hora, ajusteId: f.id, pessoa_id: f.pessoa_id });
      }
    }
    for (const itens of mapa.values()) itens.sort((x, y) => x.hora.localeCompare(y.hora));
    return { porDia: mapa, comExpediente };
  }, [agendamentos, ajustes, config, segunda, ate, doFiltro, pessoaDe, filtro, daAgenda, semPessoas, primeira]);
  // quantos clientes cada dia tem, para a bolinha e o nome da faixa
  const contagem = useMemo(
    () => Object.fromEntries([...porDia].map(([d, itens]) => [d, itens.filter((i) => i.tipo === 'agendamento').length])),
    [porDia],
  );

  /** O extra que sozinho cria este horário (fora do expediente); undefined se o horário é do expediente. */
  function extraQueCria(data: string, hora: string): string | undefined {
    const ini = instanteLocal(data, hora, config.fuso).getTime();
    const extra = ajustes.find((a) => a.tipo === 'extra' && new Date(a.inicio).getTime() === ini);
    if (!extra) return undefined;
    const doExpediente = gerarHorarios({ config, ajustes: [], de: data, ate: data }).some((h) => h.inicio.getTime() === ini);
    return doExpediente ? undefined : extra.id;
  }

  const [erroAjuste, setErroAjuste] = useState<string | null>(null);
  const [extraData, setExtraData] = useState(hoje);
  const [extraHora, setExtraHora] = useState('');
  // com 2+ pessoas: para quem fechar (null = o negócio todo) e de quem é o extra
  const [fecharPara, setFecharPara] = useState<string | null>(null);
  const [extraDe, setExtraDe] = useState<string | null>(null);
  const agsComPessoa = useMemo(() => (agendamentos ?? []).map((a) => ({ ...a, pessoa_id: pessoaDe(a) })), [agendamentos, pessoaDe]);
  const servicosAtivos = servicos.filter((s) => s.ativo).length;
  const nomeDe = (id: string | null) => {
    const p = id ? pessoas.find((x) => x.id === id) : undefined;
    return p ? nomeDaPessoa(p, pessoas) : '';
  };

  /** Abre o horário extra já no dia que está na tela. */
  function abrirExtra(data = diaSelecionado) {
    setExtraData(data);
    setExtraDe(filtro ?? ativas(pessoas)[0]?.id ?? null);
    setPainel({ tipo: 'extra' });
  }

  /** Tocar numa linha da linha do tempo abre o painel daquele item. */
  function abrirItem(data: string, item: ItemLinha) {
    if (item.tipo === 'agendamento') {
      ver(item.agendamento);
      setPainel({ tipo: 'detalhes', agendamento: item.agendamento });
    } else if (item.tipo === 'fechado') {
      setPainel({ tipo: 'fechado', data, hora: item.hora, ajusteId: item.ajusteId, pessoaId: item.pessoa_id ?? null });
    } else {
      const hora = item.tipo === 'livres' ? item.de : item.hora;
      setFecharPara(filtro);
      setPainel({ tipo: 'livre', data, hora, extraId: extraQueCria(data, hora) });
    }
  }

  async function ajustar(acao: () => Promise<void>) {
    setErroAjuste(null);
    try {
      await acao();
      depoisDeSalvar();
    } catch {
      setErroAjuste('Não foi possível salvar. Confira a internet e tente de novo.');
    }
  }

  function recarregarTudo() {
    setVersao((v) => v + 1);
    void carregar();
    void buscarNovos();
  }
  function depoisDeSalvar() {
    setPainel(null);
    recarregarTudo();
  }

  // depois de Concluir ou Faltou, um aviso por alguns segundos deixa voltar atrás (sem `voltar`, é só o erro)
  const [aviso, setAviso] = useState<{ texto: string; voltar?: { id: string; status: Status } } | null>(null);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(t);
  }, [aviso]);
  async function desfazer({ id, status }: { id: string; status: Status }) {
    setAviso(null);
    try {
      await mudarStatus(supabase, id, status);
      recarregarTudo();
    } catch (e) {
      setAviso({ texto: e instanceof ConflitoDeHorarioError ? 'Esse horário já foi ocupado.' : 'Não foi possível desfazer. Confira a internet.' });
    }
  }

  // durante a animação de saída o painel já é null: continua mostrando o último conteúdo
  const ultimoPainel = useRef<Exclude<EstadoPainel, null> | null>(null);
  if (painel) ultimoPainel.current = painel;
  const ROTULOS: Record<Exclude<EstadoPainel, null>['tipo'], string> = {
    novo: 'Novo agendamento',
    editar: 'Editar agendamento',
    detalhes: 'Agendamento',
    livre: 'Horário livre',
    fechado: 'Horário fechado',
    extra: 'Horário extra',
  };

  /** Conteúdo do painel aberto (o Painel em volta é o diálogo). */
  function conteudoPainel(p: Exclude<EstadoPainel, null>) {
    if (p.tipo === 'novo' || p.tipo === 'editar')
      return (
        <NovoAgendamento
          inicial={p.tipo === 'novo' ? { data: p.data, hora: p.hora } : undefined}
          agendamento={p.tipo === 'editar' ? p.agendamento : undefined}
          servicos={servicos}
          agendamentos={agsComPessoa}
          filtro={filtro}
          onSalvo={depoisDeSalvar}
          onFechar={() => setPainel(null)}
        />
      );

    if (p.tipo === 'livre')
      return (
        <div className="painel-conteudo">
          <h3 className="painel-titulo">
            {abreviaDia(p.data)} {ddmm(p.data)} às {p.hora}
          </h3>
          <p className="painel-resumo">{p.extraId ? 'Horário extra, livre' : 'Horário livre'}</p>
          <button type="button" className="primario larga" onClick={() => setPainel({ tipo: 'novo', data: p.data, hora: p.hora })}>
            <IconeMais /> Marcar cliente
          </button>
          <ul className="acoes">
            <li>
              {p.extraId ? (
                <button type="button" className="acao-linha" onClick={() => ajustar(() => removerAjuste(supabase, p.extraId!))}>
                  <IconeX /> Remover horário extra
                </button>
              ) : (
                <>
                  {varias && (
                    <label className="campo-linha">
                      Para
                      <select value={fecharPara ?? ''} onChange={(e) => setFecharPara(e.target.value || null)}>
                        <option value="">o negócio todo</option>
                        {ativas(pessoas).map((x) => (
                          <option key={x.id} value={x.id}>
                            {nomeDaPessoa(x, pessoas)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    className="acao-linha"
                    onClick={() =>
                      ajustar(() => fecharHorario(supabase, instanteLocal(p.data, p.hora, config.fuso).toISOString(), varias ? fecharPara : null))
                    }
                  >
                    <IconeFaltou /> Fechar este horário
                  </button>
                </>
              )}
            </li>
          </ul>
          {erroAjuste && <p role="alert">{erroAjuste}</p>}
          <button type="button" className="texto fechar-texto" onClick={() => setPainel(null)}>
            Voltar
          </button>
        </div>
      );

    if (p.tipo === 'fechado')
      return (
        <div className="painel-conteudo">
          <h3 className="painel-titulo">
            {abreviaDia(p.data)} {ddmm(p.data)} às {p.hora} — fechado{varias && p.pessoaId ? ` · ${nomeDe(p.pessoaId)}` : ''}
          </h3>
          <p className="painel-resumo">Este horário não aparece no link de agendamento.</p>
          <button type="button" className="primario larga" onClick={() => ajustar(() => removerAjuste(supabase, p.ajusteId))}>
            Reabrir
          </button>
          {erroAjuste && <p role="alert">{erroAjuste}</p>}
          <button type="button" className="texto fechar-texto" onClick={() => setPainel(null)}>
            Voltar
          </button>
        </div>
      );

    if (p.tipo === 'extra')
      return (
        <div className="painel-conteudo">
          <h3 className="painel-titulo">Abrir horário extra</h3>
          <p className="painel-resumo">Um horário fora do expediente, que aparece no link.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!extraData || !extraHora) return setErroAjuste('Escolha a data e a hora.');
              void ajustar(() => criarExtra(supabase, instanteLocal(extraData, extraHora, config.fuso).toISOString(), varias ? extraDe : null));
            }}
          >
            {varias && (
              <label>
                Com quem
                <select value={extraDe ?? ''} onChange={(e) => setExtraDe(e.target.value)}>
                  {ativas(pessoas).map((x) => (
                    <option key={x.id} value={x.id}>
                      {nomeDaPessoa(x, pessoas)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="linha">
              <label>
                Data
                <input type="date" value={extraData} onChange={(e) => setExtraData(e.target.value)} />
              </label>
              <label>
                Hora
                <input type="time" step={300} value={extraHora} onChange={(e) => setExtraHora(e.target.value)} />
              </label>
            </div>
            {erroAjuste && <p role="alert">{erroAjuste}</p>}
            <div className="botoes-painel">
              <button type="submit" className="primario larga">
                Abrir horário
              </button>
              <button type="button" className="texto" onClick={() => setPainel(null)}>
                Voltar
              </button>
            </div>
          </form>
        </div>
      );

    if (p.tipo === 'detalhes')
      return (
        <DetalhesAgendamento
          agendamento={p.agendamento}
          agendamentos={agsComPessoa}
          servicosAtivos={servicosAtivos}
          onEditar={() => setPainel({ tipo: 'editar', agendamento: p.agendamento })}
          onMudou={(mudanca) => {
            ver(p.agendamento);
            setAviso(mudanca ? { texto: mudanca.texto, voltar: mudanca } : null);
            depoisDeSalvar();
          }}
          onFechar={() => setPainel(null)}
        />
      );

    return null;
  }

  // com menos movimento, nada anima: a grade já aparece no lugar
  const classeTransicao = menosMovimento
    ? ''
    : `${transicao === 'modo' ? ' troca-modo' : transicao ? ` entra-${transicao}` : ''}${primeiraCarga.current ? ' cascata' : ''}`;
  const ehHoje = modo === 'dia' ? diaSelecionado === hoje : segunda === segundaDe(hoje);
  const itensDoDia = porDia.get(diaSelecionado) ?? [];

  /** O dia escolhido: fechado, dia livre (sem agendamento) ou a linha do tempo. */
  function dia() {
    if (itensDoDia.length === 0 && !comExpediente.has(diaSelecionado))
      return <DiaVazio fechado hoje={diaSelecionado === hoje} onExtra={() => abrirExtra(diaSelecionado)} />;
    const semAgendamento = !itensDoDia.some((i) => i.tipo === 'agendamento');
    return (
      <>
        {semAgendamento && itensDoDia.some((i) => i.tipo === 'livre') && <DiaVazio fechado={false} onExtra={() => abrirExtra()} />}
        {itensDoDia.length === 0 ? (
          <p className="sutil">nenhum cliente</p>
        ) : (
          <LinhaDoTempo
            data={diaSelecionado}
            itens={itensDoDia}
            modo="dia"
            novos={idsNovos}
            chegaram={chegaramAgora}
            selecionado={selecionado}
            etiquetas={etiquetas}
            onItem={(item) => abrirItem(diaSelecionado, item)}
          />
        )}
      </>
    );
  }

  return (
    <main className="agenda">
      <Chuva altura={larga ? 280 : 230} />
      <AnuncioNovos novos={novos} chegaram={chegaramAgora} fuso={config.fuso} />
      <div className={`agenda-layout ${modo}`}>
        <div className="agenda-coluna" inert={modal} aria-hidden={modal || undefined}>
          {/* no PC isto é a lateral esquerda, e a agenda fica com o meio */}
          <div className="agenda-lado">
          <CabecalhoAgenda linkUsado={!agendamentos || agendamentos.some((a) => a.origem === 'link')} />
          {/* na tela larga, a lista do resumo faz esse papel */}
          {(!larga || modo === 'semana') && (
            <NotaNovosFora novos={novos} chegaram={chegaramAgora} de={segunda} ate={ate} fuso={config.fuso} onIr={escolherDia} />
          )}
          <div className="agenda-titulo">
            <div className="titulo-sup">
              <span className="negocio">{config.nome_negocio}</span>
              <div role="group" aria-label="Visão" className="alterna">
                <button type="button" aria-pressed={modo === 'dia'} onClick={() => trocarModo('dia')}>
                  dia
                </button>
                <button type="button" aria-pressed={modo === 'semana'} onClick={() => trocarModo('semana')}>
                  semana
                </button>
              </div>
            </div>
            <div className="titulo-dia">
              <h1 key={`${modo}-${modo === 'dia' ? diaSelecionado : segunda}`} className={`${modo === 'semana' ? 'semana' : ''}${menosMovimento || !transicao ? '' : ' troca-titulo'}`.trim() || undefined}>
                {modo === 'dia' ? nomeDiaExtenso(diaSelecionado) : `${ddmm(segunda)} a ${ddmm(ate)}`}
              </h1>
              {!ehHoje && (
                <button type="button" className="texto" onClick={() => irPara(hoje)}>
                  hoje
                </button>
              )}
              {atualizando && <span className="sutil atualizando">atualizando…</span>}
            </div>
          </div>
          {varias && <FiltroPessoas pessoas={pessoas} escolhida={filtro} onEscolher={setFiltro} />}
          {larga && (
            <div className="acoes-topo">
              <button type="button" className="texto" onClick={() => setPainel({ tipo: 'novo', data: diaSelecionado, hora: '' })}>
                + Novo
              </button>
              <button type="button" className="texto" onClick={() => abrirExtra()}>
                + Horário extra
              </button>
            </div>
          )}
          <FaixaSemana
            dias={diasDaSemana(segunda)}
            selecionado={diaSelecionado}
            contagem={contagem}
            comNovo={diasComNovo}
            onEscolher={escolherDia}
            onSemana={andarSemana}
          />

          {(semConexao || configSemConexao) && salvoEm && (
            <FaixaSemConexao
              salvoEm={salvoEm}
              onTentar={() => {
                void carregar();
                if (configSemConexao) void recarregarConfig();
              }}
            />
          )}

          {erro && (
            <p role="alert">
              Não foi possível carregar a agenda.{' '}
              <button
                type="button"
                onClick={() => {
                  if (erroAgenda) void carregar();
                  if (erroServicos) carregarServicos();
                }}
              >
                Tentar de novo
              </button>
            </p>
          )}
          </div>
          {!agendamentos && !erro && <Esqueleto linhas={6} />}

          {agendamentos && (
            <div
              key={`${modo}-${modo === 'dia' ? diaSelecionado : segunda}`}
              className={`dias-grade${modo === 'semana' ? ' semana' : ''}${classeTransicao}`}
              {...arrastar}
            >
              {modo === 'dia'
                ? dia()
                : [...porDia].map(([data, itens]) => (
                    <section key={data} className={`dia${data === hoje ? ' hoje' : ''}`}>
                      <h3>
                        {abreviaDia(data)} {ddmm(data)}
                      </h3>
                      {itens.length === 0 ? (
                        <p className="sutil">{comExpediente.has(data) ? 'nenhum cliente' : 'Fechado'}</p>
                      ) : (
                        <LinhaDoTempo
                          data={data}
                          itens={agruparLivres(itens, config.passo_min)}
                          modo="semana"
                          novos={idsNovos}
                          chegaram={chegaramAgora}
                          selecionado={selecionado}
                          etiquetas={etiquetas}
                          onItem={(item) => abrirItem(data, item)}
                        />
                      )}
                    </section>
                  ))}
            </div>
          )}

          {!larga && <CartaoAmanha pessoa={filtro} />}
          <BackupBanner />
        </div>
        {larga && modo === 'dia' && painel === null && <ResumoLateral novos={novos} onEntendi={filtro === null ? verTodos : () => verEstes(novos)} versao={versao} pessoa={filtro} />}
        {/* sempre aqui, nos dois modos: trocar a largura não desmonta o que está aberto */}
        <Painel
          aberto={painel !== null}
          onFechar={() => setPainel(null)}
          rotulo={ultimoPainel.current ? ROTULOS[ultimoPainel.current.tipo] : ''}
          modo={larga ? 'lateral' : 'sobreposto'}
        >
          {ultimoPainel.current && <Fragment key={chaveDoConteudo(ultimoPainel.current)}>{conteudoPainel(ultimoPainel.current)}</Fragment>}
        </Painel>
      </div>
      <div aria-live="polite">
        {aviso && (
          <div className="aviso-desfazer">
            <span>{aviso.texto}</span>
            {aviso.voltar && (
              <button type="button" className="texto" onClick={() => void desfazer(aviso.voltar!)}>
                Desfazer
              </button>
            )}
          </div>
        )}
      </div>
      {!larga && (
        <div inert={modal} aria-hidden={modal || undefined}>
          <BotaoMais onNovo={() => setPainel({ tipo: 'novo', data: diaSelecionado, hora: '' })} onExtra={() => abrirExtra()} />
        </div>
      )}
    </main>
  );
}
