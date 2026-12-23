import { useEffect, useState, type FormEvent } from 'react';
import { ehErroDeConexao } from '../data/auth';
import { supabase } from '../data/supabase';
import Chuva from './Chuva';
import Barco from './Barco';

const SEM_CONEXAO = 'Sem conexão com o servidor. Confira a internet e tente de novo.';

/**
 * O Supabase Auth exige um e-mail: o usuário "joao" vira "joao@dono.agenda", um endereço que
 * nunca recebe mensagens. Quem já digitar um e-mail completo entra com ele como está.
 */
export function emailDoUsuario(usuario: string): string {
  const u = usuario.trim().toLowerCase();
  return u.includes('@') ? u : `${u}@dono.agenda`;
}

/** Entrar no Amana. Com `partindo` (a sessão chegou), o barco cruza a tela e a câmera sobe para a agenda. */
export default function Login({ partindo }: { partindo: boolean }) {
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // o login é do site, não de um negócio
  useEffect(() => {
    document.title = 'Amana';
  }, []);
  // cada letra empurra o barco: metade do caminho é o usuário, metade a senha
  const viagem = Math.min(usuario.trim().length, 5) / 10 + Math.min(senha.length, 6) / 12;

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setOcupado(true);
    const { error } = await supabase.auth.signInWithPassword({ email: emailDoUsuario(usuario), password: senha });
    setOcupado(false);
    if (error) setErro(ehErroDeConexao(error) ? SEM_CONEXAO : 'Usuário ou senha incorretos.');
    // em caso de sucesso, onAuthStateChange no App troca para a agenda
  }

  return (
    <main className={`login-tela${partindo ? ' partindo' : ''}`} inert={partindo} aria-hidden={partindo || undefined}>
      <div className="login-cena">
        <Chuva altura={420} gotas={16} />
        <Barco viagem={viagem} partindo={partindo} />
      </div>
      <div className="login">
      <h1>Entre na sua agenda</h1>
      <p className="frase-mao">chega de "tem horário?"</p>
      <form onSubmit={entrar} className="login-form">
        <label>
          Usuário
          <input
            required
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            required
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </label>
        <button type="submit" className="primario" disabled={ocupado}>
          {ocupado ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      {erro && <p role="alert">{erro}</p>}
      </div>
    </main>
  );
}
