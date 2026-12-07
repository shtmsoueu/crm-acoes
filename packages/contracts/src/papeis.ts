import { z } from 'zod';

/** Papéis do RBAC (doc 01 §2.3). */
export const Papel = z.enum(['owner', 'admin', 'analista', 'aprovador', 'visualizador']);
export type Papel = z.infer<typeof Papel>;

/** Colunas da tabela do doc 01 §2.3. */
export const Permissao = z.enum(['faturamento', 'usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']);
export type Permissao = z.infer<typeof Permissao>;

export const ROTULO_PAPEL: Readonly<Record<Papel, string>> = Object.freeze({
  owner: 'Owner',
  admin: 'Admin',
  analista: 'Analista',
  aprovador: 'Aprovador',
  visualizador: 'Visualizador',
});

const congelar = (lista: Permissao[]) => Object.freeze(new Set(lista)) as ReadonlySet<Permissao>;

/**
 * Matriz de permissões. Observação da tabela: o Analista só exporta ações já aprovadas —
 * essa condição é verificada no módulo de exportação (Fase 1c), não aqui.
 */
export const PERMISSOES_POR_PAPEL: Readonly<Record<Papel, ReadonlySet<Permissao>>> = Object.freeze({
  owner: congelar(['faturamento', 'usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']),
  admin: congelar(['usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']),
  analista: congelar(['criar_acao', 'exportar', 'ver']),
  aprovador: congelar(['aprovar', 'ver']),
  visualizador: congelar(['ver']),
});

export function pode(papel: Papel, permissao: Permissao): boolean {
  return PERMISSOES_POR_PAPEL[papel].has(permissao);
}

// ---------------------------------------------------------------------------
// Auditoria legível (item 17 das correções 1c)
// ---------------------------------------------------------------------------

export const ROTULO_EVENTO_AUDITORIA: Readonly<Record<string, string>> = Object.freeze({
  'auth.login': 'Entrou no sistema',
  'auth.logout': 'Saiu do sistema',
  'auth.login_falhou': 'Tentativa de login com senha errada',
  'auth.login_bloqueado': 'Login bloqueado por tentativas',
  'auth.email_confirmado': 'Confirmou o e-mail',
  'auth.recuperacao_solicitada': 'Pediu para redefinir a senha',
  'auth.senha_alterada': 'Alterou a senha',
  'auth.senha_definida': 'Definiu a primeira senha',
  'auth.senha_redefinida': 'Redefiniu a senha',
  'empresa.cadastrada': 'Cadastrou a empresa',
  'auth.sessao_reuso': 'Sessão reutilizada (encerrada por segurança)',
  'usuario.criado': 'Criou um usuário',
  'usuario.alterado': 'Alterou um usuário',
  'empresa.configuracoes_alteradas': 'Alterou as configurações da empresa',
  'conexao.criada': 'Criou uma conexão de dados',
  'conexao.alterada': 'Alterou uma conexão de dados',
  'conexao.removida': 'Removeu uma conexão de dados',
  'conexao.testada': 'Testou uma conexão de dados',
  'arquivo.enviado': 'Enviou um arquivo de carteira',
  'banco_origem.alterado': 'Alterou os bancos de origem',
  'segmento.criado': 'Criou um segmento',
  'segmento.versao_criada': 'Salvou nova versão de segmento',
  'segmento.previa': 'Gerou a prévia de um segmento',
  'segmento.snapshot_solicitado': 'Pediu o retrato do público',
  'segmento.snapshot': 'Retrato do público pronto',
  'supressao.adicionada': 'Adicionou à lista de supressão',
  'supressao.removida': 'Removeu da lista de supressão',
  'marca.kits_iniciais': 'Marcas iniciais carregadas',
  'marca.criada': 'Criou uma marca',
  'marca.alterada': 'Alterou uma marca',
  'marca.arquivada': 'Arquivou uma marca',
  'marca.autorizacao_registrada': 'Registrou autorização de marca',
  'marca.autorizacao_revogada': 'Revogou autorização de marca',
  'marca.regras_alteradas': 'Alterou as regras de texto da marca',
  'marca.oferta_criada': 'Cadastrou uma oferta',
  'marca.oferta_encerrada': 'Encerrou uma oferta',
  'marca.canal_criado': 'Cadastrou um canal oficial',
  'marca.canal_encerrado': 'Encerrou um canal oficial',
  'marca.canal_conferido': 'Conferiu um canal oficial no site do credor',
  'marca.canais_semente': 'Canais das fichas de marca carregados (a confirmar)',
  'marca.logo_enviado': 'Enviou um logo',
  'fraseologia.gerada': 'Gerou sugestões de texto',
  'fraseologia.criada': 'Salvou um texto',
  'fraseologia.editada': 'Editou um texto',
  'fraseologia.nova_versao': 'Criou nova versão de texto',
  'fraseologia.enviada_revisao': 'Enviou texto para aprovação',
  'fraseologia.aprovada': 'Aprovou um texto',
  'fraseologia.reprovada': 'Reprovou um texto',
  'acao.criada': 'Criou uma ação',
  'acao.alterada': 'Alterou uma ação',
  'acao.arquivada': 'Arquivou uma ação',
  'acao.pronta': 'Ação conferida e pronta',
  'acao.arquivo_gerado': 'Ação com arquivo gerado',
  'acao.disparada': 'Marcou a ação como disparada',
  'acao.retorno_importado': 'Retorno registrado na ação',
  'acao.concluida': 'Concluiu a ação',
  'acao.exportacao_solicitada': 'Pediu a geração do arquivo',
  'acao.exportada': 'Arquivo de disparo gerado',
  'download.link_gerado': 'Pediu link de download',
  'exportacao.baixada': 'Baixou um arquivo',
  'exportacao.arquivos_removidos': 'Arquivos vencidos removidos',
  'perfil_exportacao.criado': 'Criou um formato de arquivo',
  'perfil_exportacao.duplicado': 'Duplicou um formato de arquivo',
  'perfil_exportacao.alterado': 'Alterou um formato de arquivo',
  'perfil_exportacao.arquivado': 'Arquivou um formato de arquivo',
  'retorno.enviado': 'Enviou um relatório de retorno',
  'retorno.importado': 'Retorno importado',
  'retorno.blacklist_baixada': 'Baixou o arquivo de blacklist',
  'kolmeya.centro_criado': 'Cadastrou centro de custo do Kolmeya',
  'kolmeya.centro_alterado': 'Alterou centro de custo do Kolmeya',
  'job.falhou': 'Um processamento falhou',
});

/** Rótulo do evento; desconhecido vira o próprio código com espaços. */
export function rotuloEventoAuditoria(acao: string): string {
  return ROTULO_EVENTO_AUDITORIA[acao] ?? acao.replace(/[._]/g, ' ');
}

export const FiltroAuditoria = z.object({
  evento: z.string().trim().max(60).regex(/^[a-z_.]*$/).optional(),
  usuario: z.uuid().optional(),
  de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type FiltroAuditoria = z.output<typeof FiltroAuditoria>;
