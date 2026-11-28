import type {
  Fase,
  FaixaJanela,
  JobPublico,
  PerfilExportacao,
  QualidadeLote,
  RegraTelefone,
  Estratificacao,
  StatusAcao,
  EventoRetorno,
  MapeamentoRetorno,
} from '@crm/contracts';
import type { Liberacao } from './marcas';

export interface ItemAcao {
  id: string;
  nome: string;
  fase: Fase;
  canal: 'sms';
  status: StatusAcao;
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
}

export interface ExportacaoResumo {
  id: string;
  status: 'pronta' | 'expirada';
  linhas: number;
  excecoes: number;
  arquivos: number;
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
  foraDoMailing: number;
  porCodModelo: Record<string, Partial<Record<EventoRetorno, number>>>;
}

export interface DetalheAcao {
  id: string;
  nome: string;
  fase: Fase;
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
  };
  segmento: { id: string; nome: string };
  snapshot: { id: string; total: number; criadoEm: string; versaoSegmento: number; truncado: boolean } | null;
  variacoes: VariacaoAcao[];
  perfil: Perfil | null;
  whatsapps: number;
  bloqueiosQualidade: string[];
  bloqueiosExportacao: string[];
  jobs: JobPublico[];
  exportacoes: ExportacaoResumo[];
  retornos: {
    id: string;
    nomeArquivo: string;
    resumo: ResumoRetorno | null;
    criadoEm: string;
    criadoPor: string | null;
    jobId: string | null;
  }[];
}

export interface ArquivoPublico {
  nome: string;
  linhas: number;
  bytes: number;
  sha256: string;
}

export interface DetalheExportacao {
  id: string;
  acaoId: string;
  status: 'pronta' | 'expirada';
  disponivel: boolean;
  expiraEm: string;
  criadoEm: string;
  manifesto: Record<string, unknown> & {
    contagens: { leads: number; entradas: number; linhas: number; excecoes: number; conferencia: boolean };
  };
  arquivos: ArquivoPublico[];
  excecoes: ArquivoPublico;
}

export interface LinksExportacao {
  expiraEm: string;
  arquivos: (Omit<ArquivoPublico, 'bytes'> & { url: string })[];
  excecoes: Omit<ArquivoPublico, 'bytes'> & { url: string };
}

export type { JobPublico, QualidadeLote, MapeamentoRetorno };

export const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;
