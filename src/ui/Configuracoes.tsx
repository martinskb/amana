import { Link } from 'react-router-dom';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { listServicos, saveServico } from '../data/servicos';
import { supabase } from '../data/supabase';
import { DIAS_SEMANA, horarioDoDia, resumoExpediente } from '../lib/expediente';
import { abreviaDia, dataLocal } from '../lib/slots';
import { telefoneLegivel } from '../lib/whatsapp';
import { ativas, nomeDaPessoa } from '../lib/pessoas';
import type { DiaSemana, Pessoa, Servico } from '../types';
import Chuva from './Chuva';
import Clientes from './Clientes';
import Painel from './Painel';
import SecaoBackup from './SecaoBackup';
import SecaoInstalar, { useEstadoInstalacao } from './SecaoInstalar';
import LinhaAjuste from './ajustes/LinhaAjuste';
import PainelAgenda from './ajustes/PainelAgenda';
import PainelExpediente from './ajustes/PainelExpediente';
import PainelFolgas, { resumoFolgas } from './ajustes/PainelFolgas';
import PainelNegocio from './ajustes/PainelNegocio';
import PainelPessoa, { PainelDesativadas } from './ajustes/PainelPessoa';
import PainelServico from './ajustes/PainelServico';
import Dica from './Dica';
import { formatarPreco } from '../lib/preco';
import SecaoConta from './ajustes/SecaoConta';
import { useConfig } from './contexto';

type Aberto =
  | { tipo: 'negocio'; campo: 'nome' | 'whatsapp' }
  | { tipo: 'agenda'; campo: 'passo' | 'dias' }
  | { tipo: 'expediente'; dias: DiaSemana[] }
  | { tipo: 'folgas' }
  | { tipo: 'servico'; servico?: Servico }
  | { tipo: 'pessoa'; pessoa?: Pessoa }
  | { tipo: 'desativadas' }
  | { tipo: 'backup' }
  | { tipo: 'instalar' };

const ROTULOS: Record<Aberto['tipo'], string> = {
  negocio: 'Negócio',
  agenda: 'Agenda',
  expediente: 'Expediente',
  folgas: 'Folgas',
  servico: 'Serviço',
  pessoa: 'Pessoa',
  desativadas: 'Desativadas',
  backup: 'Backup',
  instalar: 'Tela inicial',
};

/**
 * Identifica a linha aberta. Vai como `key` do conteúdo: o painel continua montado durante a saída,
 * e reabrir outra linha nesse meio-tempo não pode reaproveitar o estado (campos) da anterior.
 */
function chaveDoAberto(a: Aberto): string {
  switch (a.tipo) {
    case 'negocio':
    case 'agenda':
      return `${a.tipo}:${a.campo}`;
    case 'expediente':
      return `expediente:${a.dias.join(',')}`;
    case 'servico':
      return `servico:${a.servico?.id ?? 'novo'}`;
    case 'pessoa':
      return `pessoa:${a.pessoa?.id ?? 'nova'}`;
    default:
      return a.tipo;
  }
}

const INSTALACAO = { instalado: 'já está', disponivel: 'instalar', iphone: 'como pôr', manual: 'como pôr' } as const;

/** Quanto tempo o "salvo! ✓" fica escrito ao lado da linha. */
const SALVO_MS = 1500;

function Capitulo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="cap-ajustes">
      <h2 className="capitulo">{titulo}</h2>
      {children}
    </section>
  );
}

/**
 * Ajustes como um índice de capítulos. Cada linha mostra o valor atual e, ao tocar, abre um painel que
 * salva só o que mostra. Depois de salvar, o painel fecha e "salvo! ✓" aparece à mão perto da linha.
 */
export default function Configuracoes() {
  const { config, pessoas, recarregarPessoas } = useConfig();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const ultimo = useRef<Aberto | null>(null);
  if (aberto) ultimo.current = aberto; // o conteúdo continua na tela enquanto o painel sai
  const [salvo, setSalvo] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [servicosCarregados, setServicosCarregados] = useState(false);
  const [erroServicos, setErroServicos] = useState<string | null>(null);
  const instalacao = useEstadoInstalacao();

  useEffect(() => {
    listServicos(supabase).then((lista) => { setServicos(lista); setServicosCarregados(true); }, () => setErroServicos('Não foi possível carregar os serviços.'));
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  function salvou(chave: string) {
    setAberto(null);
    setSalvo(chave);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSalvo(null), SALVO_MS);
  }

  function servicoSalvo(gravado: Servico) {
    // serviço novo: o banco liga a todas as pessoas ativas
    if (!servicos.some((s) => s.id === gravado.id)) void recarregarPessoas();
    setServicos((lista) => (lista.some((s) => s.id === gravado.id) ? lista.map((s) => (s.id === gravado.id ? gravado : s)) : [...lista, gravado]));
    salvou(`servico:${gravado.id}`);
  }

  async function alternarAtivo(s: Servico) {
    setErroServicos(null);
    try {
      servicoSalvo(await saveServico(supabase, { ...s, ativo: !s.ativo }));
    } catch {
      setErroServicos('Não foi possível salvar o serviço.');
    }
  }

  const hoje = dataLocal(new Date(), config.fuso);
  const pessoasAtivas = ativas(pessoas);
  const desativadas = pessoas.length - pessoasAtivas.length;
  const servicosAtivos = servicos.filter((s) => s.ativo);
  const todasAsFolgas = [...config.folgas, ...pessoasAtivas.flatMap((p) => p.folgas)];
  /** "Corte · Escova"; sem serviço ativo no negócio, nada (todo mundo faz tudo). */
  const servicosDe = (p: Pessoa) => {
    if (servicosAtivos.length === 0) return '';
    const nomes = servicosAtivos.filter((s) => p.servicos.includes(s.id)).map((s) => s.nome);
    return nomes.length > 0 ? nomes.join(' · ') : 'nenhum serviço';
  };
  // sem pessoas carregadas ainda, não dá para dizer quem faz o quê
  const ninguemFaz = (s: Servico) => s.ativo && pessoas.length > 0 && !pessoasAtivas.some((p) => p.servicos.includes(s.id));
  const diaSalvo = salvo?.startsWith('exp:') ? Number(salvo.slice(4)) : null;
  let backup = 'nenhum ainda';
  if (config.ultimo_backup) {
    const data = dataLocal(new Date(config.ultimo_backup), config.fuso);
    backup = `${abreviaDia(data)} ${data.slice(8, 10)}/${data.slice(5, 7)}`;
  }

  function conteudoPainel(p: Aberto) {
    switch (p.tipo) {
      case 'negocio':
        return <PainelNegocio campo={p.campo} onSalvo={() => salvou(p.campo)} />;
      case 'agenda':
        return <PainelAgenda campo={p.campo} onSalvo={() => salvou(p.campo)} />;
      case 'expediente':
        return <PainelExpediente dias={p.dias} onSalvo={() => salvou(`exp:${p.dias[0]}`)} />;
      case 'folgas':
        return <PainelFolgas onSalvo={() => salvou('folgas')} />;
      case 'servico':
        return <PainelServico servico={p.servico} onSalvo={servicoSalvo} />;
      case 'pessoa':
        return <PainelPessoa pessoa={p.pessoa} servicos={servicos} onSalvo={salvou} />;
      case 'desativadas':
        return <PainelDesativadas onSalvo={salvou} />;
      case 'backup':
        return (
          <div className="painel-conteudo">
            <SecaoBackup />
          </div>
        );
      case 'instalar':
        return (
          <div className="painel-conteudo">
            <SecaoInstalar />
          </div>
        );
    }
  }

  return (
    <main className="ajustes">
      <Chuva altura={210} />
      <div className="ajustes-corpo" inert={aberto !== null} aria-hidden={aberto !== null || undefined}>
        <Link to="/" className="voltar">
          ‹ agenda
        </Link>
        <h1 className="ajustes-titulo">Ajustes</h1>
        <p role="status" className="so-leitor">
          {salvo ? 'Salvo.' : ''}
        </p>

        <div className="ajustes-colunas">
          <div className="ajustes-coluna">
            <Capitulo titulo="Negócio">
              <ul className="linhas-ajuste">
                <LinhaAjuste rotulo="Nome" valor={config.nome_negocio} salvo={salvo === 'nome'} onAbrir={() => setAberto({ tipo: 'negocio', campo: 'nome' })} />
                <LinhaAjuste
                  rotulo="WhatsApp"
                  valor={config.telefone_negocio ? telefoneLegivel(config.telefone_negocio) : 'nenhum'}
                  salvo={salvo === 'whatsapp'}
                  onAbrir={() => setAberto({ tipo: 'negocio', campo: 'whatsapp' })}
                />
              </ul>
              <Dica id="whatsapp-negocio" ativa={!config.telefone_negocio} rotulo="ponha o WhatsApp do negócio" seta="cima" className="direita">
                ponha o seu WhatsApp
              </Dica>
            </Capitulo>

            <Capitulo titulo="Agenda">
              <ul className="linhas-ajuste">
                <LinhaAjuste
                  rotulo="Duração de cada horário"
                  valor={`${config.passo_min} min`}
                  salvo={salvo === 'passo'}
                  onAbrir={() => setAberto({ tipo: 'agenda', campo: 'passo' })}
                />
                <LinhaAjuste
                  rotulo="Quantos dias o link mostra"
                  valor={`${config.dias_abertos} dias`}
                  salvo={salvo === 'dias'}
                  onAbrir={() => setAberto({ tipo: 'agenda', campo: 'dias' })}
                />
              </ul>
            </Capitulo>

            <Capitulo titulo="Expediente">
              <div className="faixa-expediente" role="group" aria-label="Dias da semana">
                {DIAS_SEMANA.map(({ dia, nome, curto }) => (
                  <button
                    key={dia}
                    type="button"
                    className={config.expediente[dia].length > 0 ? 'aberto' : undefined}
                    aria-label={`${nome}, ${horarioDoDia(config.expediente[dia])}`}
                    onClick={() => setAberto({ tipo: 'expediente', dias: [dia] })}
                  >
                    {curto}
                  </button>
                ))}
              </div>
              <Dica id="expediente" ativa={Object.values(config.expediente).every((d) => d.length === 0)} rotulo="toque num dia e ponha o horário em que você atende" seta="cima" className="direita">
                toque num dia e ponha o horário
              </Dica>
              <ul className="linhas-ajuste">
                {resumoExpediente(config.expediente).map((g) => (
                  <LinhaAjuste
                    key={g.dias.join()}
                    rotulo={g.rotulo}
                    valor={g.horario}
                    salvo={diaSalvo !== null && g.dias.includes(diaSalvo as DiaSemana)}
                    onAbrir={() => setAberto({ tipo: 'expediente', dias: g.dias })}
                  />
                ))}
              </ul>
            </Capitulo>

            <Capitulo titulo="Folgas">
              <ul className="linhas-ajuste">
                <LinhaAjuste rotulo="Folgas" valor={resumoFolgas(todasAsFolgas, hoje)} salvo={salvo === 'folgas'} onAbrir={() => setAberto({ tipo: 'folgas' })} />
              </ul>
            </Capitulo>

            <Capitulo titulo="Serviços">
              <ul className="linhas-ajuste">
                {servicos.map((s) => (
                  <LinhaAjuste
                    key={s.id}
                    rotulo={s.nome}
                    valor={s.preco_centavos == null ? `${s.duracao_min} min` : `${s.duracao_min} min · ${formatarPreco(s.preco_centavos)}`}
                    salvo={salvo === `servico:${s.id}`}
                    onAbrir={() => setAberto({ tipo: 'servico', servico: s })}
                    nota={[ninguemFaz(s) && 'ninguém faz', s.ativo && s.preco_centavos == null && 'falta o preço'].filter(Boolean).join(' · ') || undefined}
                    fim={
                      // o rótulo em volta dá 52 px de toque à chave, que desenhada tem 50×30
                      <label className="chave-toque">
                        <input
                          type="checkbox"
                          className="chave"
                          aria-label={`${s.nome} ativo`}
                          checked={s.ativo}
                          onChange={() => void alternarAtivo(s)}
                        />
                      </label>
                    }
                  />
                ))}
              </ul>
              <Dica id="preco" ativa={servicos.some((s) => s.ativo && s.preco_centavos == null)} rotulo="toque num serviço para pôr o preço" seta="cima" className="direita">
                toque no serviço e ponha o preço
              </Dica>
              <div className="linha-dica">
                <button type="button" className="texto" onClick={() => setAberto({ tipo: 'servico' })}>
                  + novo serviço
                </button>
                <Dica id="servico" ativa={servicosCarregados && servicos.length === 0} rotulo="cadastre seu primeiro serviço" seta="esquerda">
                  cadastre o primeiro
                </Dica>
              </div>
              {erroServicos && <p role="alert">{erroServicos}</p>}
            </Capitulo>

            <Capitulo titulo="Pessoas">
              <ul className="linhas-ajuste">
                {pessoasAtivas.map((p) => (
                  <LinhaAjuste
                    key={p.id}
                    rotulo={nomeDaPessoa(p, pessoas)}
                    valor={servicosDe(p)}
                    salvo={salvo === `pessoa:${p.id}`}
                    onAbrir={() => setAberto({ tipo: 'pessoa', pessoa: p })}
                  />
                ))}
                {desativadas > 0 && (
                  <LinhaAjuste
                    rotulo={`desativadas (${desativadas})`}
                    valor=""
                    salvo={salvo === 'desativadas'}
                    onAbrir={() => setAberto({ tipo: 'desativadas' })}
                  />
                )}
              </ul>
              <div className="linha-dica">
                <button type="button" className="texto" onClick={() => setAberto({ tipo: 'pessoa' })}>
                  + adicionar pessoa
                </button>
                <Dica id="pessoa" ativa={pessoasAtivas.length <= 1} rotulo="adicione quem atende com você" seta="esquerda">
                  tem equipe?
                </Dica>
              </div>
            </Capitulo>
          </div>

          <div className="ajustes-coluna">
            <Capitulo titulo="Clientes">
              <Clientes />
            </Capitulo>

            <Capitulo titulo="Backup">
              <ul className="linhas-ajuste">
                <LinhaAjuste rotulo="Último backup" valor={backup} onAbrir={() => setAberto({ tipo: 'backup' })} />
              </ul>
            </Capitulo>

            <Capitulo titulo="Tela inicial">
              <ul className="linhas-ajuste">
                <LinhaAjuste rotulo="Na tela inicial" valor={INSTALACAO[instalacao]} onAbrir={() => setAberto({ tipo: 'instalar' })} />
              </ul>
            </Capitulo>

            <Capitulo titulo="Conta">
              <SecaoConta />
            </Capitulo>
          </div>
        </div>
      </div>

      <Painel aberto={aberto !== null} onFechar={() => setAberto(null)} rotulo={ultimo.current ? ROTULOS[ultimo.current.tipo] : 'Ajustes'}>
        {ultimo.current && <Fragment key={chaveDoAberto(ultimo.current)}>{conteudoPainel(ultimo.current)}</Fragment>}
      </Painel>
    </main>
  );
}
