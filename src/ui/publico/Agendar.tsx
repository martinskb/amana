import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { agendarPublico, getHorariosPublicos, getHorariosServicos } from '../../data/publico';
import { supabasePublico } from '../../data/supabasePublico';
import { apagar, gravar, ler } from '../../lib/cache';
import { linkCalendario } from '../../lib/calendario';
import { abreviaDia, dataLocal, diaDaSemana, FUSO, horaCurta, horaLocal } from '../../lib/slots';
import { MSG_WHATSAPP_INVALIDO, normalizePhone, waLink } from '../../lib/whatsapp';
import type { CombinacaoPublica, ErroPublico, HorariosPublicos, ServicoPublico } from '../../types';
import Esqueleto from '../Esqueleto';
import { Circulado } from '../Caneta';
import Chuva from '../Chuva';
import { IconeDireita, IconeEsquerda } from '../icones';
import Letreiro from '../Letreiro';
import MarcaAmana from '../MarcaAmana';
import { formatarPreco } from '../../lib/preco';
import { usePrefereMenosMovimento } from '../animacao';

type Passo = 'quem' | 'dia' | 'horario' | 'dados';

const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const MENSAGENS: Record<ErroPublico, string> = {
  horario_indisponivel: 'Esse horário acabou de ser ocupado. Escolha outro.',
  // três limites (IP, WhatsApp, teto geral) com a mesma mensagem: não revela qual foi nem se o número tem horários
  limite: 'Não foi possível marcar pelo link agora. Chame no WhatsApp para marcar seu horário.',
  link_fechado: 'Agendamento online fechado no momento.',
  dados_invalidos: 'Confira o nome e o WhatsApp.',
  servico_invalido: 'Esse serviço não está mais disponível. Escolha outro.',
};

/** "qua 18/11 às 9h" a partir de um instante. */
function descrever(iso: string) {
  const d = new Date(iso);
  const data = dataLocal(d, FUSO);
  return { dia: abreviaDia(data), ddmm: `${data.slice(8, 10)}/${data.slice(5, 7)}`, hora: horaCurta(horaLocal(d, FUSO)) };
}

/** "Quarta, 18/11 às 9h": resumo do horário escolhido, acima do formulário. */
function resumo(iso: string) {
  const { ddmm, hora } = descrever(iso);
  return `${DIAS_LONGOS[diaDaSemana(dataLocal(new Date(iso), FUSO))]}, ${ddmm} às ${hora}`;
}

/** Quem já marcou neste aparelho: nome, WhatsApp e serviços da última vez. */
type Conhecido = { nome: string; whats: string; servicos: string[] };
const CHAVE_CONHECIDO = 'cliente-link';
function lerConhecido(): Conhecido | null {
  const v = ler<Conhecido>(CHAVE_CONHECIDO)?.valor;
  return typeof v?.nome === 'string' && typeof v.whats === 'string' && Array.isArray(v.servicos) ? v : null;
}

/** Título de um passo: o número circulado à caneta e a régua que se risca. */
function Passo({ n, children, ref }: { n: number; children: string; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <p className="capitulo passo" ref={ref}>
      <span className="passo-num">
        {n}
        <Circulado desenhar />
      </span>{' '}
      {children}
    </p>
  );
}

/** Página pública /#/agendar: o cliente escolhe um horário livre e informa nome e WhatsApp. Sem login. */
export default function Agendar() {
  const [dados, setDados] = useState<HorariosPublicos | null>(null);
  const [falhaCarga, setFalhaCarga] = useState(false);
  // o cliente pode marcar mais de um serviço: a duração é a soma e quem atende faz todos
  const [servicoIds, setServicoIds] = useState<string[]>([]);
  const [combinacao, setCombinacao] = useState<{ chave: string; dados: CombinacaoPublica | null } | null>(null);
  // null = Sem preferência
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [dia, setDia] = useState<string | null>(null);
  const [horario, setHorario] = useState<string | null>(null);
  const [conhecido, setConhecido] = useState(lerConhecido);
  const [nome, setNome] = useState(conhecido?.nome ?? '');
  const [whats, setWhats] = useState(conhecido?.whats ?? '');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [fechado, setFechado] = useState(false);
  const [marcado, setMarcado] = useState<{ nome: string; inicio: string; servico: string | null; pessoa: string | null; minutos: number } | null>(null);
  const fichas = useRef<HTMLDivElement>(null);
  const rolarDias = (sentido: -1 | 1) => fichas.current?.scrollBy({ left: sentido * 3 * 70, behavior: 'smooth' });

  // depois de cada escolha a tela desce sozinha para o passo seguinte (o passo só existe depois de renderizar)
  const menosMovimento = usePrefereMenosMovimento();
  const passos = useRef<Partial<Record<Passo, HTMLElement | null>>>({});
  const [rolar, setRolar] = useState<{ alvo: Passo; n: number } | null>(null);
  const irPara = (alvo: Passo) => setRolar((r) => ({ alvo, n: (r?.n ?? 0) + 1 }));
  useEffect(() => {
    if (rolar) passos.current[rolar.alvo]?.scrollIntoView?.({ behavior: menosMovimento ? 'auto' : 'smooth', block: 'start' });
  }, [rolar, menosMovimento]);

  const primeiraCarga = useRef(true);
  const carregar = useCallback(async () => {
    setFalhaCarga(false);
    try {
      const novos = await getHorariosPublicos(supabasePublico);
      setDados(novos);
      // quem volta encontra "o de sempre" marcado, se os serviços ainda têm horário; só na primeira carga
      if (primeiraCarga.current)
        setServicoIds((lerConhecido()?.servicos ?? []).filter((id) => novos.servicos?.some((s) => s.id === id && s.horarios.length > 0)));
      primeiraCarga.current = false;
    } catch {
      setFalhaCarga(true); // sem internet ou projeto pausado
    }
  }, []);

  // na aba do navegador o cliente vê o nome do negócio, não o da Amana
  useEffect(() => {
    if (dados) document.title = dados.nome_negocio;
  }, [dados]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function naoSouEu() {
    apagar(CHAVE_CONHECIDO);
    setConhecido(null);
    setNome('');
    setWhats('');
    setServicoIds([]);
    setPessoaId(null);
    setHorario(null);
  }

  // dois ou mais serviços: pede ao banco os horários em que a soma cabe, só de quem faz todos
  useEffect(() => {
    if (servicoIds.length < 2) return;
    const chaveAtual = servicoIds.join(',');
    let atual = true;
    getHorariosServicos(supabasePublico, servicoIds).then(
      (dados) => atual && setCombinacao({ chave: chaveAtual, dados }),
      () => atual && setCombinacao({ chave: chaveAtual, dados: null }),
    );
    return () => {
      atual = false;
    };
  }, [servicoIds]);

  // Com serviços ativos, o cliente escolhe um e os horários são os em que ele cabe inteiro.
  // Sem nenhum (ou banco sem a 0005), segue como antes: blocos simples, sem serviço.
  const servicos = dados?.servicos ?? [];
  const comServico = servicos.length > 0;
  const selecionados = servicoIds.map((id) => servicos.find((s) => s.id === id)).filter((s): s is ServicoPublico => !!s);
  const varios = selecionados.length > 1;
  const chave = servicoIds.join(',');
  // um serviço: os horários já vieram no link; dois ou mais: o banco calcula a combinação (null = não deu)
  const combinada = varios && combinacao?.chave === chave ? combinacao.dados : undefined;
  const calculando = varios && combinacao?.chave !== chave;
  const servico: Pick<ServicoPublico, 'horarios' | 'pessoas' | 'com_escolha'> | null = !selecionados.length
    ? null
    : !varios
      ? selecionados[0]
      : combinada?.ok
        ? { horarios: combinada.horarios ?? [], pessoas: combinada.pessoas, com_escolha: combinada.com_escolha }
        : null;
  const duracaoEscolha = varios ? (combinada?.duracao_min ?? 0) : (selecionados[0]?.duracao_min ?? 0);
  const nomeEscolha = selecionados.map((s) => s.nome).join(' + ');
  const comPreco = selecionados.filter((s) => s.preco_centavos != null);
  const totalEscolha = comPreco.reduce((soma, s) => soma + (s.preco_centavos ?? 0), 0);
  const semPreco = selecionados.filter((s) => s.preco_centavos == null).map((s) => s.nome);
  const textoTotal = comPreco.length ? `Total: ${formatarPreco(totalEscolha)}${semPreco.length ? ` (${semPreco.join(', ')} sem preço)` : ''}` : null;
  // passo "com quem": o banco diz quando há escolha (alguém com nome e mais de uma pessoa faz o serviço)
  const comEscolha = !!servico?.com_escolha && (servico.pessoas?.length ?? 0) > 0;
  const nomes = new Map((dados?.pessoas ?? []).map((p) => [p.id, p.nome]));
  const daPessoa = comEscolha && pessoaId ? servico!.pessoas!.find((p) => p.id === pessoaId) : undefined;
  const nomePessoa = daPessoa ? (nomes.get(daPessoa.id) ?? null) : null;
  // os horários da pessoa escolhida; em Sem preferência, os de todas que fazem o serviço
  const horariosVisiveis = comServico ? (daPessoa?.horarios ?? servico?.horarios ?? []) : (dados?.horarios ?? []);
  // números dos passos: o "com quem" empurra os seguintes
  const passoDia = !comServico ? 1 : comEscolha ? 3 : 2;
  const temHorario = comServico ? servicos.some((s) => s.horarios.length > 0) : (dados?.horarios.length ?? 0) > 0;

  const porDia = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const h of horariosVisiveis) {
      const d = dataLocal(new Date(h), FUSO);
      mapa.set(d, [...(mapa.get(d) ?? []), h]);
    }
    return mapa;
  }, [horariosVisiveis]);

  async function confirmar(e: FormEvent) {
    e.preventDefault();
    if (enviando || !horario) return;
    setErro(null);
    const nomeLimpo = nome.trim();
    if (!nomeLimpo) return setErro('Informe seu nome.');
    const tel = normalizePhone(whats);
    if (!tel) return setErro(MSG_WHATSAPP_INVALIDO);

    setEnviando(true);
    try {
      // com "+": o servidor normaliza de novo e um número estrangeiro não vira brasileiro
      // Sem preferência não manda a pessoa: o banco escolhe
      const enviarServicos = servicoIds.length > 1 ? servicoIds : (servicoIds[0] ?? null);
      const r = daPessoa
        ? await agendarPublico(supabasePublico, nomeLimpo, `+${tel}`, horario, enviarServicos, daPessoa.id)
        : await agendarPublico(supabasePublico, nomeLimpo, `+${tel}`, horario, enviarServicos);
      if (r.ok) {
        // shortcut: sem serviço o link não diz a duração, 30 min no calendário; trocar se o banco mandar passo_min
        setMarcado({ nome: nomeLimpo, inicio: r.inicio, servico: nomeEscolha || null, pessoa: r.pessoa ?? null, minutos: duracaoEscolha || 30 });
        gravar<Conhecido>(CHAVE_CONHECIDO, { nome: nomeLimpo, whats, servicos: servicoIds });
      } else if (r.erro === 'link_fechado') {
        setFechado(true);
      } else {
        setErro(MENSAGENS[r.erro]);
        if (r.erro === 'servico_invalido') {
          setServicoIds([]);
          setPessoaId(null);
          setDia(null);
        }
        if (r.erro === 'horario_indisponivel' || r.erro === 'servico_invalido') {
          setHorario(null);
          void carregar();
        }
      }
    } catch {
      setErro('Não foi possível carregar. Tente de novo em instantes.');
    } finally {
      setEnviando(false);
    }
  }

  const telNegocio = dados?.telefone_negocio ?? null;
  const falar = (texto: string) =>
    telNegocio ? (
      <a className="botao" href={waLink(telNegocio, texto)} target="_blank" rel="noreferrer">
        Falar no WhatsApp
      </a>
    ) : null;

  if (falhaCarga)
    return (
      <main className="publico">
        <Chuva altura={220} gotas={14} />
        <p role="alert" className="cartao aviso-publico">
          Não foi possível carregar. Tente de novo em instantes.
        </p>
        <button type="button" onClick={carregar}>
          Tentar de novo
        </button>
      </main>
    );
  if (!dados)
    return (
      <main className="publico">
        <Chuva altura={220} gotas={14} />
        <Esqueleto />
      </main>
    );

  // no PC, o topo vira um painel fixo à esquerda, como o casco pintado, e os passos ocupam o resto
  const topo = (frase: ReactNode = null, soLargo = false) => (
    <header className={`publico-topo${soLargo ? ' so-largo' : ''}`} aria-hidden={soLargo || undefined}>
      <Chuva altura={260} gotas={14} />
      <Letreiro>{dados.nome_negocio}</Letreiro>
      {frase}
    </header>
  );
  const assinatura = (
    <footer className="assinatura">
      agendado com <MarcaAmana tamanho={14} />
    </footer>
  );

  if (marcado) {
    const { dia: d, ddmm, hora } = descrever(marcado.inicio);
    const com = marcado.pessoa ? ` com ${marcado.pessoa}` : '';
    return (
      <>
        <main className="publico">
          {/* o nome já está no cartão; aqui é só o painel do PC */}
          {topo(null, true)}
          <Chuva altura={260} gotas={14} />
          <div role="status" className="sucesso">
            <h2>Pronto, {marcado.nome}!</h2>
            {/* o cartãozinho de horário, para o cliente tirar print; a gota cai no canto e vira o carimbo ✓ */}
            <div className="cartao-horario">
              <Letreiro>{dados.nome_negocio}</Letreiro>
              <p className="ch-quando">
                {d} {ddmm} às {hora}
              </p>
              {(marcado.servico || marcado.pessoa) && (
                <p className="ch-que">
                  {marcado.servico}
                  {marcado.servico && marcado.pessoa && <br />}
                  {marcado.pessoa && ` com ${marcado.pessoa}`}
                </p>
              )}
              <span className="carimbo" aria-hidden="true">
                <svg className="gota-pouso" viewBox="0 0 20 26" width="20" height="26">
                  <path d="M10 1C10 1 2 12 2 17a8 8 0 0 0 16 0C18 12 10 1 10 1Z" />
                </svg>
                <span className="onda" />
                <span className="onda" />
                <svg className="check" width="64" height="64" viewBox="0 0 96 96">
                  <circle className="check-circulo" cx="48" cy="48" r="44" />
                  <path className="check-traco" d="M30 49l12 12 24-26" />
                </svg>
              </span>
            </div>
          </div>
          <a
            className="botao calendario"
            href={linkCalendario({ titulo: `${marcado.servico ?? 'Horário'} · ${dados.nome_negocio}`, inicio: marcado.inicio, minutos: marcado.minutos })}
            download="horario.ics"
            target="_blank"
            rel="noreferrer"
          >
            Pôr no calendário
          </a>
          {falar(
            marcado.servico
              ? `Oi! Marquei ${marcado.servico} ${d} ${ddmm} às ${hora}${com} pelo link.`
              : `Oi! Marquei ${d} ${ddmm} às ${hora}${com} pelo link.`,
          )}
        </main>
        {assinatura}
      </>
    );
  }

  if (fechado || !dados.link_ativo || !temHorario)
    return (
      <>
        <main className="publico">
          {topo()}
          <p className="aviso-publico">
            {fechado || !dados.link_ativo ? 'Agendamento online fechado no momento.' : 'Sem horários livres nos próximos dias.'}
          </p>
          {falar('Oi! Quero marcar um horário.')}
        </main>
        {assinatura}
      </>
    );

  return (
    <>
      <main className="publico">
        {topo(
          conhecido ? (
            <p className="sutil lead">
              Oi de novo, {conhecido.nome.split(' ')[0]}!{' '}
              <button type="button" className="texto" onClick={naoSouEu}>
                não sou eu
              </button>
            </p>
          ) : (
            <p className="sutil lead">Escolha e pronto: o horário é seu.</p>
          ),
        )}
        {comServico && (
          <>
            <Passo n={1}>serviço</Passo>
            <div className="servicos" role="group" aria-label="Serviços">
              {servicos.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={servicoIds.includes(s.id)}
                  disabled={s.horarios.length === 0}
                  onClick={() => {
                    setServicoIds((ids) => (ids.includes(s.id) ? ids.filter((x) => x !== s.id) : [...ids, s.id]));
                    setHorario(null);
                    setPessoaId(null); // a combinação muda quem faz tudo
                    setErro(null);
                  }}
                >
                  <span className="servico-nome">
                    {servicoIds.includes(s.id) && (
                      <span className="servico-ok" aria-hidden="true">
                        ✓{' '}
                      </span>
                    )}
                    {s.nome}
                  </span>{' '}
                  <span className="servico-duracao">
                    {s.horarios.length === 0 ? 'sem horário' : `${s.duracao_min} min`}
                    {s.preco_centavos != null && <strong className="servico-preco"> · {formatarPreco(s.preco_centavos)}</strong>}
                  </span>
                </button>
              ))}
            </div>
            {varios && (
              <p className="total-servicos" role="status">
                {calculando
                  ? 'Calculando horários…'
                  : combinada?.ok
                    ? <span key={chave} className="valor-novo">{`${textoTotal ?? nomeEscolha} · ${duracaoEscolha} min`}</span>
                    : 'Nenhum horário cabe nessa combinação. Tire um serviço.'}
              </p>
            )}
            {servico && (
              <button type="button" className="contorno continuar" onClick={() => irPara(comEscolha ? 'quem' : 'dia')}>
                Continuar
              </button>
            )}
          </>
        )}

        {comEscolha && (
          <>
            <Passo n={2} ref={(el) => void (passos.current.quem = el)}>com quem</Passo>
            <div className="servicos com-quem" role="group" aria-label="Com quem">
              <button
                type="button"
                aria-pressed={!daPessoa}
                onClick={() => {
                  setPessoaId(null);
                  setHorario(null);
                  irPara('dia');
                }}
              >
                <span className="servico-nome">
                  {!daPessoa && (
                    <span className="servico-ok" aria-hidden="true">
                      ✓{' '}
                    </span>
                  )}
                  Sem preferência
                </span>
              </button>
              {servico!.pessoas!.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={daPessoa?.id === p.id}
                  disabled={p.horarios.length === 0}
                  onClick={() => {
                    setPessoaId(p.id);
                    setHorario(null);
                    irPara('dia');
                  }}
                >
                  <span className="servico-nome">
                    {daPessoa?.id === p.id && (
                      <span className="servico-ok" aria-hidden="true">
                        ✓{' '}
                      </span>
                    )}
                    {nomes.get(p.id) ?? ''}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {(!comServico || servico) && (
          <Passo n={passoDia} ref={(el) => void (passos.current.dia = el)}>dia</Passo>
        )}
        {(!comServico || servico) && (
        <div className="dias-faixa">
          <button type="button" className="red seta" aria-label="Dias anteriores" onClick={() => rolarDias(-1)}>
            <IconeEsquerda />
          </button>
          <div className="dias" role="group" aria-label="Dias" ref={fichas}>
            {[...porDia.keys()].map((d) => (
              <button
                key={d}
                type="button"
                className="ficha"
                aria-pressed={dia === d}
                onClick={() => {
                  setDia(d);
                  setHorario(null);
                  irPara('horario');
                }}
              >
                <span className="ficha-dia">{abreviaDia(d)}</span> <span className="ficha-num">{d.slice(8, 10)}</span>
              </button>
            ))}
          </div>
          <button type="button" className="red seta" aria-label="Mais dias" onClick={() => rolarDias(1)}>
            <IconeDireita />
          </button>
        </div>
        )}

        {dia && porDia.has(dia) && (
          <Passo n={passoDia + 1} ref={(el) => void (passos.current.horario = el)}>horário</Passo>
        )}
        {dia && porDia.has(dia) && (
          <div key={dia} className="horarios" role="group" aria-label="Horários">
            {porDia.get(dia)!.map((h) => (
              <button
                key={h}
                type="button"
                aria-pressed={horario === h}
                onClick={() => {
                  setHorario(h);
                  irPara('dados');
                }}
              >
                {horaCurta(horaLocal(new Date(h), FUSO))}
              </button>
            ))}
          </div>
        )}

        {horario && (
          <form onSubmit={confirmar} className="formulario" ref={(el) => void (passos.current.dados = el)}>
            <Passo n={passoDia + 2}>seus dados</Passo>
            <p className="resumo-escolha">
              {varios &&
                selecionados.map((s) => (
                  <span key={s.id}>
                    {s.nome}
                    {s.preco_centavos != null && ` · ${formatarPreco(s.preco_centavos)}`}
                    <br />
                  </span>
                ))}
              {varios ? (
                <strong>
                  {textoTotal ? `${textoTotal} · ` : ''}
                  {duracaoEscolha} min{nomePessoa ? ` · com ${nomePessoa}` : ''}
                </strong>
              ) : selecionados.length ? (
                `${nomeEscolha} · ${duracaoEscolha} min${nomePessoa ? ` · com ${nomePessoa}` : ''}`
              ) : null}
              {selecionados.length ? <br /> : null}
              {resumo(horario)}
              {!varios && textoTotal && (
                <>
                  <br />
                  <strong>{textoTotal}</strong>
                </>
              )}
            </p>
            <label>
              Nome
              <input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" maxLength={80} />
            </label>
            <label>
              WhatsApp com DDD
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={whats}
                onChange={(e) => setWhats(e.target.value)}
                placeholder="(91) 98765-4321"
              />
            </label>
            <p className="sutil">
              Seu nome e WhatsApp ficam só com {dados.nome_negocio}, para marcar e lembrar seus horários.
            </p>
            <details className="privacidade sutil" aria-label="Como usamos seus dados">
              <summary>Como usamos seus dados</summary>
              <ul>
                <li>
                  Guardamos seu nome, WhatsApp e os horários que você marcar, para confirmar o atendimento e mandar
                  lembretes. Isso não é vendido nem repassado a ninguém.
                </li>
                <li>
                  Os dados ficam em serviços de nuvem usados pela agenda (banco de dados e cópia de segurança no
                  Google Drive). Seu cadastro (nome e WhatsApp) é apagado uma semana depois do último atendimento, e o histórico de cada horário, 3 meses depois.
                </li>
                <li>Este aparelho lembra seu nome, WhatsApp e serviço para a próxima vez. Toque em “não sou eu”, no começo da página, para apagar.</li>
                <li>
                  Para ver, corrigir ou apagar seus dados, é só{' '}
                  {telNegocio ? (
                    <a
                      href={waLink(telNegocio, 'Oi! Quero ver, corrigir ou apagar meus dados da agenda.')}
                      target="_blank"
                      rel="noreferrer"
                    >
                      pedir pelo WhatsApp
                    </a>
                  ) : (
                    <>falar com {dados.nome_negocio}</>
                  )}
                  .
                </li>
              </ul>
            </details>
            <button type="submit" className="primario" disabled={enviando}>
              {enviando ? 'Marcando…' : 'Confirmar horário'}
            </button>
          </form>
        )}

        {erro && <p role="alert">{erro}</p>}
        {erro === MENSAGENS.limite && falar('Oi! Quero marcar um horário.')}
      </main>
      {assinatura}
    </>
  );
}
