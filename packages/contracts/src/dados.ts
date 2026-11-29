import { z } from 'zod';

// ---------------------------------------------------------------------------
// Conexões (doc 02 §3) — modos A (direta) e C (arquivo). B (agente) é V1.
// ---------------------------------------------------------------------------

export const TipoConexao = z.enum(['postgresql', 'sqlserver', 'arquivo']);
export type TipoConexao = z.infer<typeof TipoConexao>;
export type Dialeto = Exclude<TipoConexao, 'arquivo'>;

export const ROTULO_TIPO_CONEXAO: Readonly<Record<TipoConexao, string>> = Object.freeze({
  postgresql: 'PostgreSQL',
  sqlserver: 'SQL Server',
  arquivo: 'Arquivo (CSV/XLSX)',
});

/** Entrada para criar/editar conexão direta. A senha só entra; nunca é devolvida. */
export const ConexaoBdEntrada = z.object({
  nome: z.string().trim().min(2).max(80),
  tipo: z.enum(['postgresql', 'sqlserver']),
  host: z.string().trim().min(1).max(253),
  porta: z.coerce.number().int().min(1).max(65535),
  banco: z.string().trim().min(1).max(128),
  usuario: z.string().trim().min(1).max(128),
  senha: z.string().min(1).max(512),
  tls: z.boolean().default(true),
  /** Só para certificados autoassinados em homologação. */
  verificarCertificado: z.boolean().default(true),
});
export type ConexaoBdEntrada = z.infer<typeof ConexaoBdEntrada>;

/** O que o frontend vê de uma conexão: nunca credenciais. */
export const ConexaoPublica = z.object({
  id: z.uuid(),
  nome: z.string(),
  tipo: TipoConexao,
  /** host:porta/banco para conexões; nome do arquivo para uploads. */
  descricao: z.string(),
  status: z.enum(['nao_testada', 'ok', 'erro']),
  ultimoTesteEm: z.string().nullable(),
  colunas: z.array(z.string()).nullable(),
  linhas: z.number().int().nullable(),
  /** Item 13: o último mapeamento salvo para esta fonte (modelo para o próximo segmento). */
  modeloMapeamento: z.unknown().nullable().optional(),
  criadoEm: z.string(),
});
export type ConexaoPublica = z.infer<typeof ConexaoPublica>;

export const CategoriaErroConexao = z.enum(['rede', 'credencial', 'permissao', 'timeout', 'tls', 'bloqueado', 'consulta', 'desconhecido']);
export type CategoriaErroConexao = z.infer<typeof CategoriaErroConexao>;

export const ResultadoTesteConexao = z.object({
  ok: z.boolean(),
  categoria: CategoriaErroConexao.optional(),
  mensagem: z.string(),
  latenciaMs: z.number().nullable(),
});
export type ResultadoTesteConexao = z.infer<typeof ResultadoTesteConexao>;

// ---------------------------------------------------------------------------
// Modelo canônico de lead (doc 02 §4 + DF-08)
// ---------------------------------------------------------------------------

/** Campos escalares que podem vir de uma coluna da origem ou de um valor fixo do segmento. */
export const CampoEscalar = z.enum([
  'id_externo',
  'cpf_cnpj',
  'nome_completo',
  'credor',
  'produto',
  'dias_atraso',
  'valor_divida',
  'valor_proposta',
  'link_negociacao',
  'banco_origem',
]);
export type CampoEscalar = z.infer<typeof CampoEscalar>;

export const CAMPOS_OBRIGATORIOS: readonly CampoEscalar[] = Object.freeze(['id_externo', 'cpf_cnpj', 'nome_completo', 'credor']);

export const FlagLead = z.enum(['acordo_ativo', 'opt_out', 'cpc', 'obito', 'judicial']);
export type FlagLead = z.infer<typeof FlagLead>;

/** Flags que suprimem o lead (doc 02 §6). `cpc` é informativo. */
export const FLAGS_SUPRESSAO: readonly FlagLead[] = Object.freeze(['opt_out', 'acordo_ativo', 'obito', 'judicial']);

const nomeColuna = z.string().trim().min(1).max(128);

export const Mapeamento = z.object({
  campos: z.partialRecord(CampoEscalar, nomeColuna).default({}),
  fixos: z.partialRecord(CampoEscalar, z.string().trim().min(1).max(200)).default({}),
  telefones: z.array(nomeColuna).max(10).default([]),
  emails: z.array(nomeColuna).max(5).default([]),
  flags: z.partialRecord(FlagLead, nomeColuna).default({}),
});
export type Mapeamento = z.infer<typeof Mapeamento>;

export const FaixaAtraso = z.object({
  rotulo: z.string().trim().min(1).max(20),
  min: z.number().int().min(0),
  max: z.number().int().min(0).nullable(),
});
export type FaixaAtraso = z.infer<typeof FaixaAtraso>;

export const FAIXAS_ATRASO_PADRAO: readonly FaixaAtraso[] = Object.freeze([
  { rotulo: '0-30', min: 0, max: 30 },
  { rotulo: '31-60', min: 31, max: 60 },
  { rotulo: '61-90', min: 61, max: 90 },
  { rotulo: '91-180', min: 91, max: 180 },
  { rotulo: '181-360', min: 181, max: 360 },
  { rotulo: '360+', min: 361, max: null },
]);

export const Telefone = z.object({ e164: z.string(), celular: z.boolean() });
export type Telefone = z.infer<typeof Telefone>;

export const LeadCanonico = z.object({
  id_externo: z.string(),
  cpf_cnpj: z.string(),
  nome_completo: z.string(),
  primeiro_nome: z.string(),
  telefones: z.array(Telefone),
  emails: z.array(z.string()),
  credor: z.string(),
  produto: z.string().nullable(),
  dias_atraso: z.number().int().nullable(),
  faixa_atraso: z.string().nullable(),
  valor_divida: z.number().nullable(),
  valor_proposta: z.number().nullable(),
  link_negociacao: z.string().nullable(),
  /** DF-08: código do banco de origem como veio da carteira. */
  banco_origem: z.string().nullable(),
  /** DF-08/DC-03: nome exibível pela tabela de mapeamento; null = peça sai sem nome de banco. */
  banco_origem_nome: z.string().nullable(),
  flags: z.partialRecord(FlagLead, z.boolean()),
});
export type LeadCanonico = z.infer<typeof LeadCanonico>;

/** Lead para tela: CPF, telefones, e-mails e nome mascarados. */
export const LeadMascarado = LeadCanonico.extend({ nome_completo: z.string() });
export type LeadMascarado = z.infer<typeof LeadMascarado>;

// ---------------------------------------------------------------------------
// Segmentos (doc 02 §5)
// ---------------------------------------------------------------------------

export const TipoParametro = z.enum(['texto', 'inteiro', 'decimal', 'data', 'booleano']);
export type TipoParametro = z.infer<typeof TipoParametro>;

export const DefinicaoParametro = z.object({
  nome: z.string().regex(/^[a-z_][a-z0-9_]{0,40}$/, 'Use letras minúsculas, números e _'),
  tipo: TipoParametro,
  obrigatorio: z.boolean().default(true),
  padrao: z.union([z.string(), z.number(), z.boolean()]).nullable().default(null),
});
export type DefinicaoParametro = z.infer<typeof DefinicaoParametro>;

export const ValoresParametros = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]));
export type ValoresParametros = z.infer<typeof ValoresParametros>;

/** Filtros visuais (no-code), aplicados sobre o lead já canônico. */
export const FiltrosSegmento = z.object({
  credores: z.array(z.string().trim().min(1)).default([]),
  faixas: z.array(z.string()).default([]),
  diasAtrasoMin: z.number().int().min(0).nullable().default(null),
  diasAtrasoMax: z.number().int().min(0).nullable().default(null),
  valorMin: z.number().min(0).nullable().default(null),
  valorMax: z.number().min(0).nullable().default(null),
  exigirCelular: z.boolean().default(false),
  exigirEmail: z.boolean().default(false),
});
export type FiltrosSegmento = z.infer<typeof FiltrosSegmento>;

export const DefinicaoSegmento = z.object({
  /** null para conexões de arquivo (o arquivo inteiro é a origem). */
  sql: z.string().max(20_000).nullable().default(null),
  parametros: z.array(DefinicaoParametro).max(20).default([]),
  mapeamento: Mapeamento,
  filtros: FiltrosSegmento.default(FiltrosSegmento.parse({})),
  faixasAtraso: z.array(FaixaAtraso).min(1).max(20).default([...FAIXAS_ATRASO_PADRAO]),
});
export type DefinicaoSegmento = z.infer<typeof DefinicaoSegmento>;

export const CriarSegmento = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional(),
  conexaoId: z.uuid(),
  definicao: DefinicaoSegmento,
});

export const NovaVersaoSegmento = z.object({
  definicao: DefinicaoSegmento,
  comentario: z.string().trim().max(300).optional(),
});

export const ExecutarSegmento = z.object({
  parametros: ValoresParametros.default({}),
  versao: z.number().int().positive().optional(),
});

export const ValidarSql = z.object({ sql: z.string().max(20_000), dialeto: z.enum(['postgresql', 'sqlserver']) });

export const ResultadoValidacaoSql = z.object({
  ok: z.boolean(),
  erros: z.array(z.object({ codigo: z.string(), mensagem: z.string() })),
  parametros: z.array(z.string()),
  colunas: z.array(z.string()),
});
export type ResultadoValidacaoSql = z.infer<typeof ResultadoValidacaoSql>;

// ---------------------------------------------------------------------------
// Funil de higienização (doc 02 §6): entrada − descartes = saída, por etapa.
// ---------------------------------------------------------------------------

export const EtapaFunil = z.enum([
  'extrair',
  'mapear',
  'normalizar',
  'validar',
  'enriquecer',
  'filtrar',
  'suprimir',
  'deduplicar',
]);
export type EtapaFunil = z.infer<typeof EtapaFunil>;

export const ROTULO_ETAPA: Readonly<Record<EtapaFunil, string>> = Object.freeze({
  extrair: 'Extrair',
  mapear: 'Mapear',
  normalizar: 'Normalizar',
  validar: 'Validar',
  enriquecer: 'Enriquecer',
  filtrar: 'Filtros do segmento',
  suprimir: 'Supressões',
  deduplicar: 'Deduplicar',
});

export const RegistroEtapa = z.object({
  etapa: EtapaFunil,
  entrada: z.number().int().min(0),
  saida: z.number().int().min(0),
  descartes: z.record(z.string(), z.number().int().min(0)),
  /** Ocorrências que não descartam o registro (ex.: telefone inválido removido da lista). Não entram na conta. */
  avisos: z.record(z.string(), z.number().int().min(0)).default({}),
});
export type RegistroEtapa = z.infer<typeof RegistroEtapa>;

export const Funil = z.object({
  entrada: z.number().int().min(0),
  saida: z.number().int().min(0),
  etapas: z.array(RegistroEtapa),
});
export type Funil = z.infer<typeof Funil>;

export const ResultadoPreview = z.object({
  total: z.number().int(),
  amostra: z.array(LeadMascarado),
  funil: Funil,
  /** true quando a extração parou no limite de linhas do plano. */
  truncado: z.boolean(),
  limiteLinhas: z.number().int(),
  versao: z.number().int(),
});
export type ResultadoPreview = z.infer<typeof ResultadoPreview>;
