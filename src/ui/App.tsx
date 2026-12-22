import { lazy, Suspense } from 'react';
import Esqueleto from './Esqueleto';

// o link do cliente não baixa nada da parte do dono (login, rotas, supabase-js), e vice-versa
const AppDoDono = lazy(() => import('./AppDoDono'));
const Agendar = lazy(() => import('./publico/Agendar'));
const AgendaEquipe = lazy(() => import('./publico/AgendaEquipe'));

/** O código do link da equipe no endereço, decodificado e aparado ('' se vier quebrado). */
function codigoDaEquipe(hash: string): string {
  try {
    return decodeURIComponent(hash.slice('#/equipe/'.length)).trim();
  } catch {
    return '';
  }
}

export default function App() {
  // a página pública não pede login
  if (window.location.hash.startsWith('#/agendar')) return <Suspense fallback={<Esqueleto />}><Agendar /></Suspense>;
  // o link da equipe também não pede login: o código está no endereço
  if (window.location.hash.startsWith('#/equipe/')) return <Suspense fallback={<Esqueleto />}><AgendaEquipe codigo={codigoDaEquipe(window.location.hash)} /></Suspense>;
  return <Suspense fallback={<Esqueleto />}><AppDoDono /></Suspense>;
}
