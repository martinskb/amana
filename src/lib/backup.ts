import { COLUNAS_CONFIG, saveConfig } from '../data/configuracoes';
import { executar } from '../data/erros';
import type { SupabaseClient } from '../data/supabase';
import type { Agendamento, Cliente, Config, HorarioAjuste, Pessoa, Servico } from '../types';
import { dataLocal, FUSO } from './slots';

/**
 * Uma linha da tabela `pessoas` (sem os serviços, que vêm em `pessoa_servicos`). Backups novos não
 * trazem `link_codigo`; os de antes da 0008 trazem, e a restauração ignora.
 */
export type LinhaPessoa = Omit<Pessoa, 'servicos'> & { criado_em?: string };

export interface BackupFile {
  /** 1: antes das pessoas; 2: com `pessoas` e `pessoa_servicos`. */
  versao: 1 | 2;
  gerado_em: string;
  clientes: Cliente[];
  servicos: Servico[];
  /** Backups de antes das pessoas não têm `pessoa_id`. */
  agendamentos: (Omit<Agendamento, 'pessoa_id'> & { pessoa_id?: string })[];
  /** sem backup_ativo (coluna gerada) e sem o hash da chave */
  configuracoes: Omit<Config, 'backup_ativo'>[];
  /** v2: horários fechados e extras. Ausente nos backups da v1. */
  horarios_ajuste?: (Omit<HorarioAjuste, 'pessoa_id'> & { pessoa_id?: string | null })[];
  /** v2: quem atende. */
  pessoas?: LinhaPessoa[];
  /** v2: quem faz cada serviço. */
  pessoa_servicos?: { pessoa_id: string; servico_id: string }[];
  /** Os serviços de cada agendamento marcado com vários (a partir da 0011). Ausente nos backups antigos. */
  agendamento_servicos?: { agendamento_id: string; servico_id: string; ordem: number; preco_centavos: number | null }[];
}

const SETE_DIAS = 7 * 24 * 60 * 60 * 1000;
/** O Supabase devolve no máximo 1000 linhas por requisição; o backup busca em páginas. */
const PAGINA = 1000;

export function backupIsStale(ultimo: string | null, agora: Date): boolean {
  if (!ultimo) return true;
  return agora.getTime() - new Date(ultimo).getTime() > SETE_DIAS;
}

export async function exportBackup(db: SupabaseClient): Promise<BackupFile> {
  // ordem estável para paginar: pelo id, ou pelas chaves quando a tabela não tem id
  async function tudo<T>(tabela: string, colunas = '*', ordem: string[] = ['id']): Promise<T[]> {
    const linhas: T[] = [];
    for (let de = 0; ; de += PAGINA) {
      let consulta = db.from(tabela).select(colunas);
      for (const c of ordem) consulta = consulta.order(c);
      const pagina = await executar(consulta.range(de, de + PAGINA - 1).returns<T[]>());
      linhas.push(...pagina);
      if (pagina.length < PAGINA) return linhas;
    }
  }
  const [clientes, servicos, agendamentos, configuracoes, horarios_ajuste, pessoas, pessoa_servicos, agendamento_servicos] = await Promise.all([
    tudo<Cliente>('clientes'),
    tudo<Servico>('servicos'),
    tudo<Agendamento>('agendamentos'),
    tudo<Omit<Config, 'backup_ativo'>>('configuracoes', COLUNAS_CONFIG), // sem o hash da chave de backup
    tudo<HorarioAjuste>('horarios_ajuste'),
    // sem link_codigo: quem pegar o arquivo não abre a agenda das pessoas
    tudo<LinhaPessoa>('pessoas', 'id, nome, ativo, ordem, folgas, link_whatsapp, criado_em'),
    tudo<{ pessoa_id: string; servico_id: string }>('pessoa_servicos', '*', ['pessoa_id', 'servico_id']),
    tudo<NonNullable<BackupFile['agendamento_servicos']>[number]>('agendamento_servicos', '*', ['agendamento_id', 'servico_id']),
  ]);
  return {
    versao: 2,
    gerado_em: new Date().toISOString(),
    clientes,
    servicos,
    agendamentos,
    configuracoes,
    horarios_ajuste,
    pessoas,
    pessoa_servicos,
    agendamento_servicos,
  };
}

/**
 * Entrega o arquivo ao usuário: menu de compartilhar do iPhone (salvar no iCloud/Drive)
 * ou download. Só registra `ultimo_backup` se o arquivo saiu. Devolve se salvou.
 */
export async function salvarBackup(arquivo: BackupFile, db: SupabaseClient): Promise<boolean> {
  const agora = new Date();
  const nome = `backup-agenda-${dataLocal(agora, FUSO)}.json`;
  const json = JSON.stringify(arquivo, null, 2);
  const file = new File([json], nome, { type: 'application/json' });

  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nome });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false; // o usuário cancelou
      throw e; // outro erro (ex.: o Safari exige um toque recente): a tela avisa
    }
  } else {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  await saveConfig(db, { ultimo_backup: agora.toISOString() });
  return true;
}
