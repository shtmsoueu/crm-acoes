// Tipos das respostas de /v1/marcas e /v1/fraseologias, e utilitários de exibição.
import type {
  CanalEntrada,
  Fase,
  Objetivo,
  OfertaEntrada,
  OrigemFraseologia,
  RegraVerbal,
  StatusFraseologia,
  StatusMarca,
  FaixaJanela,
  TipoAcao,
} from '@crm/contracts';
import {
  ROTULO_ETAPA_VENCIMENTO,
  ROTULO_FASE,
  ROTULO_OBJETIVO,
  ROTULO_OBJETIVO_ATIVO,
  type EtapaVencimento,
  type ObjetivoAtivo,
} from '@crm/contracts';
import type { CSSProperties } from 'react';

export interface Situacao {
  situacao: 'autorizado' | 'vencendo' | 'vencida' | 'sem_autorizacao' | 'propria';
  vigenteAte: string | null;
  diasRestantes: number | null;
}

export interface Liberacao {
  liberada: boolean;
  usaLogo: boolean;
  motivo: string;
}

export interface KitResumo {
  id: string;
  tipo: 'tenant' | 'credor';
  semente: string | null;
  nome: string;
  cores: Record<string, string>;
  fonte: string | null;
  assinaturaPosicao: 'topo' | 'rodape' | null;
  tomVoz: string | null;
  palavrasProibidas: string[];
  assinaturaPadrao: string | null;
  dominiosPermitidos: string[];
  diretrizFotografia: string | null;
  regraLogo: string | null;
  raioBloco: 16 | 24 | 32;
  statusMarca: StatusMarca;
  observacao: string | null;
  janelaDisparo: FaixaJanela[];
  /** Prefixo da carteira no Cod_Modelo (S, C, AR, AT, B, TW). */
  prefixoCodigo: string | null;
  arquivado: boolean;
  situacao: Situacao;
  liberacao: Liberacao;
  ofertasAtivas?: number;
}

export interface Autorizacao {
  id: string;
  contrato: string;
  responsavel: string;
  assinadaEm: string;
  vigenciaInicio: string;
  vigenciaFim: string;
  revogadaEm: string | null;
  observacao: string | null;
  criadoPor: string | null;
  vigente: boolean;
}

export interface Oferta {
  id: string;
  tipo: OfertaEntrada['tipo'];
  descricao: string;
  valor: number | null;
  fonte: string;
  validoDe: string;
  validoAte: string;
  encerradaEm: string | null;
  vigente: boolean;
}

export interface Canal {
  id: string;
  tipo: CanalEntrada['tipo'];
  valor: string;
  fonte: string;
  validoDe: string;
  validoAte: string | null;
  encerradoEm: string | null;
  vigente: boolean;
  /** false = veio da ficha de marca e ainda não foi conferido no site oficial: não vai para o devedor. */
  conferido: boolean;
  conferidoEm: string | null;
}

export interface KitCompleto extends KitResumo {
  autorizacoes: Autorizacao[];
  regrasVerbais: RegraVerbal[];
  ofertas: Oferta[];
  canais: Canal[];
  logos: {
    variante: 'horizontal' | 'vertical' | 'negativo';
    versao: number;
    bytes: number;
    criadoEm: string;
  }[];
}

export interface Validacao {
  status: 'OK' | 'ACIMA DO LIMITE' | 'CARACTERE INVÁLIDO' | 'MARCADOR SOBRANDO' | 'OFERTA INVÁLIDA';
  problemas: { status: string; detalhe: string }[];
  alertas: { codigo: string; detalhe: string }[];
  bloqueante: boolean;
  exigeJustificativa: boolean;
  textoPiorCaso: string;
  caracteres: number;
  segmentos: number;
  variaveis: string[];
}

export interface Fraseologia {
  id: string;
  familiaId: string;
  versao: number;
  ultimaVersao: boolean;
  codigo: string;
  brandKitId: string;
  brandKitNome: string;
  tipo: TipoAcao;
  /** Etapa de vencimentos; textos Ativo antigos guardam a fase da época. */
  fase: Fase | null;
  objetivo: Objetivo;
  texto: string;
  origem: OrigemFraseologia;
  status: StatusFraseologia;
  validacao: Validacao;
  justificativa: string | null;
  comentarioDecisao: string | null;
  criadoEm: string;
  criadoPor: string | null;
  enviadoRevisaoEm: string | null;
  decididoEm: string | null;
  decididoPor: string | null;
}

export const ROTULO_SITUACAO: Record<Situacao['situacao'], string> = {
  autorizado: 'Autorizado',
  vencendo: 'Vence em breve',
  vencida: 'Autorização vencida',
  sem_autorizacao: 'Sem autorização',
  propria: 'Marca própria',
};

export const classeSituacao = (s: Situacao['situacao']) =>
  s === 'autorizado' || s === 'propria'
    ? 'crm-selo crm-selo--ok'
    : s === 'vencendo'
      ? 'crm-selo crm-selo--atencao'
      : 'crm-selo crm-selo--barrado';

/** DV-08: a cor do credor só entra pela variável do chip/faixa, nunca em controles. */
export const corCredor = (k: Pick<KitResumo, 'tipo' | 'cores'>): CSSProperties | undefined => {
  const cor = k.tipo === 'credor' ? (k.cores.primaria ?? Object.values(k.cores)[0]) : undefined;
  return cor ? ({ '--crm-credor-cor': cor } as CSSProperties) : undefined;
};

export const classeFase = (f: Fase) => `crm-selo crm-selo--fase-${f.replace('_', '-')}`;

/** Selo e rótulo do que o texto é: "Vencimentos · Preventivo" ou "Ativo · Quitação". */
export const tipoDoTexto = (f: Pick<Fraseologia, 'tipo' | 'fase' | 'objetivo'>) =>
  f.tipo === 'vencimentos' && f.fase
    ? { classe: classeFase(f.fase), rotulo: `Vencimentos · ${ROTULO_ETAPA_VENCIMENTO[f.fase as EtapaVencimento] ?? ROTULO_FASE[f.fase]}` }
    : { classe: 'crm-selo', rotulo: `Ativo · ${ROTULO_OBJETIVO_ATIVO[f.objetivo as ObjetivoAtivo] ?? ROTULO_OBJETIVO[f.objetivo]}` };

export function classeValidacao(v: Pick<Validacao, 'status' | 'alertas'>) {
  if (v.status !== 'OK') return 'crm-selo crm-selo--barrado';
  return v.alertas.length ? 'crm-selo crm-selo--atencao' : 'crm-selo crm-selo--ok';
}

export const rotuloValidacao = (v: Pick<Validacao, 'status' | 'alertas'>) =>
  v.status !== 'OK'
    ? v.status
    : v.alertas.length
      ? `OK com ${v.alertas.length} alerta${v.alertas.length > 1 ? 's' : ''}`
      : 'OK';

export const classeStatusFraseologia = (s: StatusFraseologia) =>
  s === 'aprovada'
    ? 'crm-selo crm-selo--ok'
    : s === 'reprovada'
      ? 'crm-selo crm-selo--barrado'
      : s === 'em_revisao'
        ? 'crm-selo crm-selo--atencao'
        : 'crm-selo';

export const data = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—';
