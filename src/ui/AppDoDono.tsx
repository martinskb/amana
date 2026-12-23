import type { Session } from '@supabase/supabase-js';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ehErroDeConexao } from '../data/auth';
import { getConfig } from '../data/configuracoes';
import { SemAcessoError, SemConexaoError } from '../data/erros';
import { listPessoas } from '../data/pessoas';
import { supabase } from '../data/supabase';
import { apagarAgendaESessao, gravar, ler } from '../lib/cache';
import { lembrarNome } from '../lib/nomeNegocio';
import type { Config, Pessoa } from '../types';
import { ConfigContext } from './contexto';
import { usePrefereMenosMovimento } from './animacao';
import Login from './Login';
import TransicaoRota from './TransicaoRota';
import Esqueleto from './Esqueleto';
import SemConexao from './SemConexao';

const Agenda = lazy(() => import('./Agenda'));
const Configuracoes = lazy(() => import('./Configuracoes'));

/**
 * A config guardada no aparelho, se tiver o formato que esta versão do app espera.
 * Guardada por outra versão (formato diferente): ignorada, como se não houvesse cache.
 */
function configGuardada(): Config | null {
  const c = ler<Config>('config')?.valor as Partial<Config> | null | undefined;
  if (
    !c ||
    typeof c !== 'object' ||
    !c.expediente ||
    typeof c.expediente !== 'object' ||
    typeof c.fuso !== 'string' ||
    typeof c.passo_min !== 'number' ||
    typeof c.nome_negocio !== 'string'
  )
    return null;
  return c as Config;
}

/** As pessoas guardadas no aparelho, se tiverem o formato que esta versão espera; senão, nenhuma. */
function pessoasGuardadas(): Pessoa[] {
  const v = ler<unknown>('pessoas')?.valor;
  if (!Array.isArray(v)) return [];
  const ok = v.every(
    (p: Partial<Pessoa> | null) =>
      !!p &&
      typeof p === 'object' &&
      typeof p.id === 'string' &&
      typeof p.ativo === 'boolean' &&
      typeof p.ordem === 'number' &&
      Array.isArray(p.folgas) &&
      Array.isArray(p.servicos),
  );
  return ok ? (v as Pessoa[]) : [];
}

function Telas() {
  // o que ficou guardado no aparelho aparece na hora; a busca atualiza por baixo
  const [config, setConfig] = useState<Config | null>(() => {
    const guardada = configGuardada();
    if (guardada) document.title = guardada.nome_negocio;
    return guardada;
  });
  const [erro, setErro] = useState<'conexao' | 'acesso' | 'outro' | null>(null);
  const [semConexao, setSemConexao] = useState(false);
  const temCache = useRef(config !== null);
  // sem pessoas (nada guardado ainda), as telas agem como negócio de uma pessoa só
  const [pessoas, setPessoas] = useState<Pessoa[]>(pessoasGuardadas);

  const carregarPessoas = useCallback(async () => {
    try {
      const lista = await listPessoas(supabase);
      setPessoas(lista);
      gravar('pessoas', lista);
    } catch {
      // fica o que estava guardado; a faixa de sem conexão vem da busca da config
    }
  }, []);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const nova = await getConfig(supabase);
      setConfig(nova);
      setSemConexao(false);
      temCache.current = true;
      gravar('config', nova);
      lembrarNome(nova.nome_negocio);
    } catch (e) {
      if (e instanceof SemConexaoError && temCache.current) {
        setSemConexao(true); // mantém o que estava guardado
        return;
      }
      setErro(e instanceof SemConexaoError ? 'conexao' : e instanceof SemAcessoError ? 'acesso' : 'outro');
    }
  }, []);

  const carregarTudo = useCallback(async () => {
    await Promise.all([carregar(), carregarPessoas()]);
  }, [carregar, carregarPessoas]);

  useEffect(() => {
    void carregarTudo();
  }, [carregarTudo]);

  if (erro === 'conexao') return <SemConexao onTentarDeNovo={carregarTudo} />;
  if (erro === 'acesso')
    return (
      <main role="alert">
        <p>Esta conta não tem acesso a esta agenda. Saia e entre com a conta do negócio.</p>
        <button type="button" onClick={() => void supabase.auth.signOut()}>Sair</button>
      </main>
    );
  if (erro === 'outro')
    return (
      <main role="alert">
        <p>Algo deu errado ao carregar a agenda.</p>
        <button type="button" onClick={carregarTudo}>Tentar de novo</button>
      </main>
    );
  if (!config) return <Esqueleto />;

  return (
    <ConfigContext.Provider value={{ config, recarregar: carregar, semConexao, pessoas, recarregarPessoas: carregarPessoas }}>
      <HashRouter>
        <TransicaoRota>
          <Suspense fallback={<Esqueleto />}>
          <Routes>
            <Route path="/" element={<Agenda />} />
            <Route path="/link" element={<Navigate to="/" replace />} />
            <Route path="/config" element={<Configuracoes />} />
            {/* endereços antigos (v1/v2) */}
            <Route path="/livres" element={<Navigate to="/" replace />} />
            <Route path="/lembretes" element={<Navigate to="/" replace />} />
            <Route path="/clientes" element={<Navigate to="/config" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </TransicaoRota>
      </HashRouter>
    </ConfigContext.Provider>
  );
}

/** Tudo o que pede login: a agenda e os Ajustes do dono. */
export default function AppDoDono() {
  // undefined = carregando; 'sem-conexao' = não deu para ler/renovar a sessão
  const [sessao, setSessao] = useState<Session | null | 'sem-conexao' | undefined>(undefined);

  const lerSessao = useCallback(async (semEsqueleto = false) => {
    if (!semEsqueleto) setSessao(undefined);
    const { data, error } = await supabase.auth.getSession();
    // sem internet ou projeto pausado: não mandar para o login (a sessão pode estar guardada)
    setSessao(error && ehErroDeConexao(error) ? 'sem-conexao' : data.session);
  }, []);

  useEffect(() => {
    void lerSessao();
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === 'SIGNED_OUT') apagarAgendaESessao();
      setSessao(s);
    });
    return () => data.subscription.unsubscribe();
  }, [lerSessao]);

  // depois de entrar, o login fica por cima da agenda até o barco passar e a câmera subir
  const menosMovimento = usePrefereMenosMovimento();
  const [loginNaTela, setLoginNaTela] = useState(false);
  if (sessao === null && !loginNaTela) setLoginNaTela(true);
  const partindo = loginNaTela && !!sessao && !menosMovimento;
  useEffect(() => {
    if (!partindo) return;
    const t = setTimeout(() => setLoginNaTela(false), 2000); // o fim de camera-login, no estilo.css
    return () => clearTimeout(t);
  }, [partindo]);

  const semConexao = sessao === 'sem-conexao';
  useEffect(() => {
    if (!semConexao) return;
    // a sessão não pôde ser lida/renovada: tenta de novo quando a internet voltar (e a cada 30 s)
    const tentar = () => {
      if (document.visibilityState === 'visible') void lerSessao(true);
    };
    const intervalo = setInterval(tentar, 30_000);
    window.addEventListener('online', tentar);
    document.addEventListener('visibilitychange', tentar);
    return () => {
      clearInterval(intervalo);
      window.removeEventListener('online', tentar);
      document.removeEventListener('visibilitychange', tentar);
    };
  }, [semConexao, lerSessao]);

  if (sessao === undefined) return <Esqueleto />;
  if (sessao === 'sem-conexao') {
    // com dado guardado, SemConexao nem aparece: a agenda guardada abre com a faixa fina
    // (as buscas falham); quando a sessão for lida de novo, as Telas remontam e buscam
    if (configGuardada()) return <Telas key="guardado" />;
    return <SemConexao onTentarDeNovo={() => void lerSessao()} />;
  }
  return (
    <>
      {sessao && (
        <div key="sessao" className={partindo ? 'chegada' : undefined}>
          <Telas />
        </div>
      )}
      {(!sessao || partindo) && <Login key="login" partindo={partindo} />}
    </>
  );
}
