import type {
  DegrauRegua,
  ObjetivoAtivo,
  TipoAcao,
  FaixaJanela,
  JobPublico,
  PerfilExportacao,
  QualidadeLote,
  RegraTelefone,
  Estratificacao,
  StatusAcao,
  EventoRetorno,
  MapeamentoRetorno,
  ModoLote,
  FichaDisparo,
  PendenciaAcao,
} from '@crm/contracts';
import type { Liberacao } from './marcas';

export interface ItemAcao {
  id: string;
  codigo: string;
  nome: string;
  tipo: TipoAcao;
  tipoDescrito: string;
  canal: 'sms';
  status: StatusAcao;
  regrasAntigas: boolean;
  atualizadoEm: string;
  brandKitId: string;
  credor: string;
  credorCores: Record<string, string>;
  segmento: string;
  publico: number | null;
  codModelos: string | null;
  exportadaEm: string | null;
}

export interface VariacaoAcao {
  rotulo: string;
  grupo: string | null;
  fraseologiaId: string;
  codigo: string;
  versao: number;
  texto: string;
  status: string;
  aprovadoPor: string | null;
  aprovadoEm: string | null;
}

export interface Perfil extends PerfilExportacao {
  id: string;
  arquivado: boolean;
  /** Perfil fixo do sistema (Kolmeya): só leitura, duplicável. */
  sistema: boolean;
  padrao: boolean;
  aguardandoExemplo: boolean;
  layoutKolmeya: number | null;
}

export interface ExportacaoResumo {
  id: string;
  status: 'pronta' | 'expirada';
  linhas: number;
  excecoes: number;
  arquivos: number;
  temFicha: boolean;
  regrasAntigas: boolean;
  expiraEm: string;
  criadoEm: string;
  criadoPor: string | null;
}

export interface ResumoRetorno {
  linhas: number;
  eventos: number;
  porEvento: Partial<Record<EventoRetorno, number>>;
  optOutsNovos: number;
  optOutsJaExistentes: number;
  invalidosMarcados: number;
  semTelefone: number;
  statusDesconhecido: number;
  statusNaoReconhecidos?: Record<string, number>;
  foraDoMailing: number;
  cpfDivergente?: number;
  formato?: 'kolmeya_disparos' | 'generico';
  blacklist?: number;
  porCodModelo: Record<string, Partial<Record<EventoRetorno, number>>>;
}

export interface DetalheAcao {
  id: string;
  codigo: string;
  nome: string;
  tipo: TipoAcao;
  objetivo: ObjetivoAtivo | null;
  tipoDescrito: string;
  /** Etapas ou faixas em vigor (as da ação, ou o padrão do tipo). */
  regua: DegrauRegua[];
  disparadaEm: string | null;
  quemSubiu: string | null;
  canal: 'sms';
  brandKitId: string;
  segmentoId: string;
  snapshotId: string | null;
  perfilId: string | null;
  regraTelefone: RegraTelefone;
  maxTelefones: number;
  estratificarPor: Estratificacao;
  dataLimite: string | null;
  link: string | null;
  dataDisparo: string | null;
  horaInicio: string | null;
  modoLote: ModoLote;
  status: StatusAcao;
  criadoEm: string;
  atualizadoEm: string;
  credor: {
    id: string;
    nome: string;
    cores: Record<string, string>;
    liberacao: Liberacao;
    autorizadoAte: string | null;
    janela: FaixaJanela[];
    janelaTexto: string;
    dominios: string[];
    centroCusto: { centroId: number; nome: string } | null;
  };
  segmento: { id: string; nome: string };
  snapshot: { id: string; total: number; criadoEm: string; versaoSegmento: number; truncado: boolean } | null;
  variacoes: VariacaoAcao[];
  perfil: Perfil | null;
  whatsapps: number;
  bloqueiosQualidade: string[];
  bloqueiosExportacao: string[];
  pendencias: PendenciaAcao[];
  jobs: JobPublico[];
  exportacoes: ExportacaoResumo[];
  retornos: {
    id: string;
    nomeArquivo: string;
    resumo: ResumoRetorno | null;
    criadoEm: string;
    criadoPor: string | null;
    jobId: string | null;
    blacklist: { nome: string; linhas: number; disponivel: boolean } | null;
  }[];
  precoSms: number;
}

export interface ArquivoPublico {
  nome: string;
  linhas: number;
  bytes: number;
  sha256: string;
  variacao: string | null;
  codModelo: string | null;
  disponivel: boolean;
}

export interface DetalheExportacao {
  id: string;
  acaoId: string;
  status: 'pronta' | 'expirada';
  disponivel: boolean;
  regrasAntigas: boolean;
  expiraEm: string;
  criadoEm: string;
  manifesto: Record<string, unknown> & {
    contagens: { leads: number; entradas: number; linhas: number; excecoes: number; conferencia: boolean };
  };
  arquivos: ArquivoPublico[];
  excecoes: ArquivoPublico;
  ficha: { dados: FichaDisparo; arquivo: ArquivoPublico } | null;
}

/** Linha do histórico em Operação › Retornos. */
export interface ItemRetorno {
  id: string;
  acaoId: string;
  acaoCodigo: string;
  acaoNome: string;
  nomeArquivo: string;
  resumo: ResumoRetorno | null;
  criadoEm: string;
  blacklist: { nome: string; linhas: number; disponivel: boolean } | null;
}

/** Item 29: painel por variação. */
export interface LinhaResultado {
  variacao: string;
  codModelo: string | null;
  exportadas: number;
  enviados: number;
  entregues: number;
  falhas: number;
  pendentes: number;
  respostas: number;
  optOuts: number;
  cliques: number;
  taxaEntrega: number | null;
  custoReal: number;
}

export interface Resultados {
  precoSms: number;
  foraDoMailing: number;
  porVariacao: LinhaResultado[];
  total: Omit<LinhaResultado, 'variacao' | 'codModelo' | 'pendentes' | 'cliques'>;
}

/**
 * Item 2: pede um link de uso único (15 min) e abre o download na mesma aba.
 * O link só funciona para quem pediu, com a sessão aberta.
 */
export async function baixarArquivo(caminho: string): Promise<void> {
  const { api } = await import('./api');
  const r = await api<{ url: string }>(caminho, { corpo: {} });
  window.location.assign(r.url);
}

export type { JobPublico, QualidadeLote, MapeamentoRetorno, FichaDisparo };

export const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;
