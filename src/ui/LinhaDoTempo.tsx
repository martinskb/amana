import type { CSSProperties, ReactNode } from 'react';
import { resumoNomes } from '../lib/pessoas';
import { abreviaDia, dataLocal, horaLocal, instanteLocal } from '../lib/slots';
import type { AgendamentoCompleto, Status } from '../types';
import { usePrefereMenosMovimento } from './animacao';
import { Circulado, NotaMao } from './Caneta';
import { useConfig } from './contexto';
import { nomesServicos } from '../lib/servicosDoAgendamento';
import LinhaAgora, { noExpediente, posicaoDoAgora, useAgora } from './LinhaAgora';
import { IconeMais } from './icones';
import { juntarLivres, type Item, type ItemSemana } from './semana';

export type ItemLinha = Item | ItemSemana;

interface Props {
  /** O dia desta linha do tempo, "YYYY-MM-DD". */
  data: string;
  itens: readonly ItemLinha[];
  /** Dia: um horário livre por linha. Semana: livres seguidos agrupados ("livre até"). */
  modo: 'dia' | 'semana';
  /** Ids dos agendamentos novos pelo link. */
  novos: Set<string>;
  /** Ids que chegaram com a tela aberta: entram deslizando e a caneta desenha o circulado. */
  chegaram?: ReadonlySet<string>;
  /** Item aberto no painel lateral ("ag:<id>" ou "h:<data>:<hora>"). */
  selecionado?: string | null;
  /** Nome de exibição por id de pessoa: com ele, cada cliente e cada livre (no dia) dizem de quem são. */
  etiquetas?: ReadonlyMap<string, string> | null;
  onItem: (item: ItemLinha) => void;
}

const ESTADO: Record<Status, string> = {
  marcado: 'marcado',
  confirmado: 'confirmado',
  concluido: 'concluído',
  faltou: 'faltou',
  cancelado: 'cancelado',
};
const COM_CHECK = new Set<Status>(['confirmado', 'concluido']);
const RISCADO = new Set<Status>(['faltou', 'cancelado']);

const horaDoItem = (item: ItemLinha) => (item.tipo === 'livres' ? item.de : item.hora);
const ddmm = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const somarMin = (hora: string, min: number) => {
  const t = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5)) + min;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** Linha do tempo de um dia: hora à esquerda, trilho e um ponto por agendamento; livres tracejados. */
export default function LinhaDoTempo({ data, itens, modo, novos, chegaram, selecionado = null, etiquetas = null, onItem }: Props) {
  const { config } = useConfig();
  const menos = usePrefereMenosMovimento();
  // o mesmo instante decide se é hoje e onde fica a linha: na meia-noite, o dia seguinte vira hoje
  const instante = useAgora(true);
  const ehHoje = dataLocal(instante, config.fuso) === data;
  const agora = Date.now();
  const juntos = modo === 'dia' ? juntarLivres(itens, config.passo_min) : itens.map((i) => [i]);
  // a linha do agora: só hoje, dentro do expediente, antes do primeiro item que ainda não começou
  const horaAgora = horaLocal(instante, config.fuso);
  const posAgora = ehHoje && noExpediente(config, data, horaAgora) ? posicaoDoAgora(juntos.map((g) => horaDoItem(g[0])), horaAgora) : -1;
  const dia = `${abreviaDia(data)} ${ddmm(data)}`;

  // o próximo cliente de hoje leva o amarelo do agora
  const proximo = ehHoje
    ? itens.find((i) => i.tipo === 'agendamento' && (i.agendamento.status === 'marcado' || i.agendamento.status === 'confirmado') && new Date(i.agendamento.inicio).getTime() > agora)
    : undefined;

  /** No dia, livres seguidos com as mesmas pessoas viram uma linha só, com um botão por horário. */
  function livresJuntos(grupo: Extract<Item, { tipo: 'livre' }>[]): ReactNode {
    const quem = etiquetas && grupo[0].pessoas ? grupo[0].pessoas.map((id) => etiquetas.get(id) ?? '') : [];
    return (
      <div className="lt-item lt-juntos">
        <span className="lt-hora">{grupo[0].hora}</span>{' '}
        <div className="lt-texto">
          <span>{quem.length ? `livre · ${resumoNomes(quem)}` : 'livre'}</span>
          <div className="lt-horas">
            {grupo.map((l) => (
              <button
                key={l.hora}
                type="button"
                className={selecionado === `h:${data}:${l.hora}` ? 'selecionado' : undefined}
                aria-current={selecionado === `h:${data}:${l.hora}` || undefined}
                aria-label={`Marcar ${dia} às ${l.hora}`}
                onClick={() => onItem(l)}
              >
                {l.hora}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  function linha(item: ItemLinha): { passado: boolean; no: ReactNode; chegou?: boolean } {
    if (item.tipo === 'agendamento') return agendamento(item.agendamento, item.hora);
    const hora = horaDoItem(item);
    const chave = `h:${data}:${hora}`;
    const atual = selecionado === chave;
    const comum = { type: 'button' as const, 'aria-current': atual || undefined, onClick: () => onItem(item) };

    if (item.tipo === 'fechado')
      return {
        passado: instanteLocal(data, hora, config.fuso).getTime() < agora,
        no: (
          <button {...comum} className={`lt-item lt-fechado${atual ? ' selecionado' : ''}`}>
            <s className="lt-hora">{hora}</s>{' '}
            <s className="lt-texto">{etiquetas && item.pessoa_id ? `fechado · ${etiquetas.get(item.pessoa_id) ?? ''}` : 'fechado'}</s>
          </button>
        ),
      };

    const grupo = item.tipo === 'livres' && item.de !== item.ate;
    const rotulo = grupo ? `Marcar ${dia} entre ${item.de} e ${item.ate}` : `Marcar ${dia} às ${hora}`;
    // "livre · Ana · João": quem está livre nesse bloco
    const quem = etiquetas && item.tipo === 'livre' && item.pessoas ? item.pessoas.map((id) => etiquetas.get(id) ?? '') : [];
    const texto = grupo ? `livre até ${somarMin(item.ate, config.passo_min)}` : quem.length ? `livre · ${resumoNomes(quem)}` : 'livre';
    return {
      passado: false,
      no: (
        <button {...comum} className={`lt-item lt-livre${atual ? ' selecionado' : ''}`} aria-label={rotulo}>
          <span className="lt-hora">{hora}</span>{' '}
          <span className="lt-texto">
            {texto} <IconeMais tamanho={14} />
          </span>
        </button>
      ),
    };
  }

  function agendamento(a: AgendamentoCompleto, hora: string): { passado: boolean; no: ReactNode; chegou: boolean } {
    const atual = selecionado === `ag:${a.id}`;
    const nome = <span className="lt-nome">{a.cliente.nome}</span>;
    const novo = novos.has(a.id);
    const desenhar = chegaram?.has(a.id) ?? false;
    return {
      passado: new Date(a.fim).getTime() <= agora,
      chegou: desenhar && !menos,
      no: (
        <button
          type="button"
          className={`lt-item lt-ag ${a.status}${proximo?.tipo === 'agendamento' && proximo.agendamento.id === a.id ? ' proximo-cliente' : ''}${atual ? ' selecionado' : ''}${etiquetas ? ' com-pessoa' : ''}`}
          aria-current={atual || undefined}
          // no dia, a altura segue a duração (30 min = a linha normal; de 2 h em diante não cresce mais)
          style={modo === 'dia' ? { minHeight: Math.min(120, Math.round((new Date(a.fim).getTime() - new Date(a.inicio).getTime()) / 60_000)) * 2.1 } : undefined}
          onClick={() => onItem({ tipo: 'agendamento', hora, agendamento: a })}
        >
          <span className={`lt-ponto ${a.status}`} aria-hidden="true" />
          <span className="lt-hora">{hora}</span>{' '}
          <span className={`lt-corpo${novo ? ' com-caneta' : ''}`}>
            {/* o circulado abraça só o nome e o estado; a nota fica ao lado ou, sem espaço, logo abaixo */}
            <span className="lt-linha-nome">
              <span className="lt-circulavel">
                {novo && <Circulado desenhar={desenhar} />}
                <span className="lt-cima">
                  {RISCADO.has(a.status) ? <s>{nome}</s> : nome}{' '}
                  <span className="lt-estado">
                    {COM_CHECK.has(a.status) && <span aria-hidden="true">✓ </span>}
                    {ESTADO[a.status]}
                  </span>
                </span>
              </span>
              {novo && <NotaMao atraso={desenhar ? 700 : undefined}>marcou sozinho!</NotaMao>}
            </span>{' '}
            <span className="lt-sub">
              {nomesServicos(a) ?? 'sem serviço'}
              {a.origem === 'link' && ' · pelo link'}
            </span>
            {novo && <span className="so-leitor">, novo, marcado pelo link</span>}
          </span>
          {etiquetas && <span className="lt-pessoa">{etiquetas.get(a.pessoa_id) ?? ''}</span>}
        </button>
      ),
    };
  }

  const linhas = juntos.map((grupo, i) => {
    const item = grupo[0];
    if (grupo.length > 1)
      return (
        <li key={`livre-${horaDoItem(item)}`} style={{ '--i': Math.min(i, 8) } as CSSProperties}>
          {livresJuntos(grupo as Extract<Item, { tipo: 'livre' }>[])}
        </li>
      );
    const { passado, no, chegou } = linha(item);
    // um horário pode ter fechados de mais de uma pessoa
    const chave = item.tipo === 'agendamento' ? item.agendamento.id : item.tipo === 'fechado' ? `fechado-${item.ajusteId}` : `${item.tipo}-${horaDoItem(item)}`;
    const classe = [passado && 'passado', chegou && 'chegou'].filter(Boolean).join(' ');
    // a cascata para no 8º item: os seguintes entram juntos
    return (
      <li key={chave} className={classe || undefined} style={{ '--i': Math.min(i, 8) } as CSSProperties}>
        {no}
      </li>
    );
  });
  if (posAgora >= 0) linhas.splice(posAgora, 0, <LinhaAgora key="agora" agora={instante} fuso={config.fuso} />);

  return <ol className={`linha-tempo ${modo}`}>{linhas}</ol>;
}
