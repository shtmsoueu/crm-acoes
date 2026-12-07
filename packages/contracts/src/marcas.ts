import { z } from 'zod';
import { JanelaDisparo } from './acoes';

// ---------------------------------------------------------------------------
// Brand Kits (doc 03 §3 e §6.1; DC-02, DC-03, DF-03, DF-04, DT-06)
// ---------------------------------------------------------------------------

/** DC-02: Tenant = a própria assessoria; Credor = a marca de quem contratou a cobrança. */
export const TipoBrandKit = z.enum(['tenant', 'credor']);
export type TipoBrandKit = z.infer<typeof TipoBrandKit>;

/** Fidelidade dos valores de marca ao kit oficial (Q2). Independe da autorização de uso. */
export const StatusMarca = z.enum(['a_confirmar', 'pendente', 'confirmado']);
export type StatusMarca = z.infer<typeof StatusMarca>;

export const ROTULO_STATUS_MARCA: Readonly<Record<StatusMarca, string>> = Object.freeze({
  a_confirmar: 'A confirmar com kit oficial',
  pendente: 'Pendente de decisão',
  confirmado: 'Confirmado com kit oficial',
});

export const PosicaoAssinatura = z.enum(['topo', 'rodape']);
export type PosicaoAssinatura = z.infer<typeof PosicaoAssinatura>;

/** Raio do bloco nas peças: escala 16/24/32 (doc 03 §6.1). */
export const RAIOS_BLOCO = [16, 24, 32] as const;

const data = z.iso.date({ error: 'Use uma data no formato AAAA-MM-DD.' });
const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const Cor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Use uma cor hex de 6 dígitos (#RRGGBB).').transform((c) => c.toUpperCase());
export const NomeCor = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/, 'Nome de cor em minúsculas, sem espaço (ex.: primaria, texto-marca).');

/** Domínio sem esquema e sem caminho (ex.: negocie.exemplo.com.br). */
export const Dominio = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, 'Informe só o domínio, sem http:// e sem caminho.');

/** Domínio igual a um permitido ou subdomínio dele (negocie.serasa.com.br vale para serasa.com.br). */
export function dominioPermitido(dominio: string, permitidos: readonly string[]): boolean {
  const d = dominio.toLowerCase().replace(/\.$/, '');
  return permitidos.some((p) => d === p.toLowerCase() || d.endsWith(`.${p.toLowerCase()}`));
}

/** Domínio de uma URL (https://a.b.com/x → a.b.com); null se não for URL http(s). */
export function dominioDaUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Link (ou URL mesclada) dentro dos domínios oficiais do Brand Kit. Sem domínio cadastrado = fora. */
export function linkNoDominioOficial(url: string, permitidos: readonly string[]): boolean {
  const d = dominioDaUrl(url);
  return d !== null && permitidos.length > 0 && dominioPermitido(d, permitidos);
}

export const BrandKitEntrada = z.object({
  tipo: TipoBrandKit,
  nome: z.string().trim().min(2).max(80),
  cores: z.record(NomeCor, Cor).refine((c) => Object.keys(c).length <= 16, 'No máximo 16 cores.').default({}),
  fonte: opcional(60),
  assinaturaPosicao: PosicaoAssinatura.nullish().transform((v) => v ?? null),
  tomVoz: opcional(300),
  palavrasProibidas: z.array(z.string().trim().min(2).max(60)).max(100).default([]),
  assinaturaPadrao: opcional(160),
  dominiosPermitidos: z.array(Dominio).max(20).default([]),
  diretrizFotografia: opcional(500),
  regraLogo: opcional(200),
  raioBloco: z.union([z.literal(16), z.literal(24), z.literal(32)]).default(24),
  statusMarca: StatusMarca.default('a_confirmar'),
  observacao: opcional(500),
  /** DF-07: janela de disparo do credor. Vazia = sem restrição cadastrada. */
  janelaDisparo: JanelaDisparo.default([]),
  /** Prefixo da carteira no Cod_Modelo (S-ATR-04): 1 a 3 letras, único no tenant. Só para credor. */
  prefixoCodigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,3}$/, 'Use de 1 a 3 letras, sem acento (ex.: S, AR, TW).')
    .nullish()
    .transform((v) => v || null),
});
export type BrandKitEntrada = z.input<typeof BrandKitEntrada>;
export type BrandKitDados = z.output<typeof BrandKitEntrada>;

export const AutorizacaoEntrada = z
  .object({
    contrato: z.string().trim().min(2).max(120),
    responsavel: z.string().trim().min(2).max(120),
    assinadaEm: data,
    vigenciaInicio: data,
    vigenciaFim: data,
    observacao: opcional(300),
  })
  .refine((a) => a.vigenciaFim >= a.vigenciaInicio, { message: 'O fim da vigência não pode ser antes do início.', path: ['vigenciaFim'] });
export type AutorizacaoEntrada = z.input<typeof AutorizacaoEntrada>;

/** DF-04: regras verbais "usar/evitar" por credor. "evitar" vira termo barrado no validador. */
export const RegraVerbal = z.object({
  tipo: z.enum(['usar', 'evitar']),
  termo: z.string().trim().min(2).max(80),
  orientacao: opcional(200),
});
export type RegraVerbal = z.output<typeof RegraVerbal>;
export const RegrasVerbais = z.object({ itens: z.array(RegraVerbal).max(100) });

/** DF-03: ofertas e selos de campanha são dados com fonte e validade, não visual. */
export const TipoOferta = z.enum(['desconto_percentual', 'parcelas', 'valor_minimo', 'selo']);
export type TipoOferta = z.infer<typeof TipoOferta>;

export const ROTULO_TIPO_OFERTA: Readonly<Record<TipoOferta, string>> = Object.freeze({
  desconto_percentual: 'Desconto de até (%)',
  parcelas: 'Parcelamento em até (x)',
  valor_minimo: 'A partir de (R$)',
  selo: 'Selo de campanha',
});

export const OfertaEntrada = z
  .object({
    tipo: TipoOferta,
    descricao: z.string().trim().min(2).max(120),
    valor: z.number().positive().nullable(),
    fonte: z.string().trim().min(2, 'Informe a fonte (regulamento, e-mail do credor…).').max(200),
    validoDe: data,
    validoAte: data,
  })
  .refine((o) => o.validoAte >= o.validoDe, { message: 'O fim da validade não pode ser antes do início.', path: ['validoAte'] })
  .refine((o) => (o.tipo === 'selo' ? true : o.valor !== null), { message: 'Informe o valor da oferta.', path: ['valor'] })
  .refine((o) => o.tipo !== 'desconto_percentual' || (o.valor ?? 0) <= 100, { message: 'Desconto acima de 100%.', path: ['valor'] })
  .refine((o) => o.tipo !== 'parcelas' || Number.isInteger(o.valor ?? 0), { message: 'Número de parcelas inteiro.', path: ['valor'] });
export type OfertaEntrada = z.input<typeof OfertaEntrada>;

export const TipoCanal = z.enum(['link', 'whatsapp', 'telefone', '0800', 'email', 'app', 'antifraude']);
export type TipoCanal = z.infer<typeof TipoCanal>;

export const ROTULO_TIPO_CANAL: Readonly<Record<TipoCanal, string>> = Object.freeze({
  link: 'Link oficial',
  whatsapp: 'WhatsApp',
  telefone: 'Telefone',
  '0800': '0800',
  email: 'E-mail',
  app: 'Aplicativo',
  antifraude: 'Aviso antifraude (texto literal)',
});

export const CanalEntrada = z
  .object({
    tipo: TipoCanal,
    valor: z.string().trim().min(2).max(400),
    fonte: z.string().trim().min(2).max(200),
    validoDe: data,
    validoAte: data.nullish().transform((v) => v ?? null),
  })
  .refine((c) => c.validoAte === null || c.validoAte >= c.validoDe, { message: 'O fim da validade não pode ser antes do início.', path: ['validoAte'] });
export type CanalEntrada = z.input<typeof CanalEntrada>;

// ---------------------------------------------------------------------------
// Regras de vigência (funções puras: mesmas no front e no back)
// ---------------------------------------------------------------------------

/** Data de hoje (AAAA-MM-DD) no fuso de Brasília. */
export function hojeBr(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

export function vigenteEm(item: { validoDe: string; validoAte: string | null }, hoje: string): boolean {
  return item.validoDe <= hoje && (item.validoAte === null || item.validoAte >= hoje);
}

export interface AutorizacaoVigencia {
  vigenciaInicio: string;
  vigenciaFim: string;
  revogadaEm: string | null;
}

export type SituacaoAutorizacao = 'autorizado' | 'vencendo' | 'vencida' | 'sem_autorizacao';

export const ROTULO_SITUACAO_AUTORIZACAO: Readonly<Record<SituacaoAutorizacao | 'propria', string>> = Object.freeze({
  autorizado: 'Autorizado',
  vencendo: 'Autorização vencendo',
  vencida: 'Autorização vencida',
  sem_autorizacao: 'Sem autorização',
  propria: 'Marca própria',
});

export interface ResultadoSituacao {
  situacao: SituacaoAutorizacao;
  vigenteAte: string | null;
  diasRestantes: number | null;
}

/** Dias de antecedência para avisar que a autorização vai vencer. */
export const DIAS_AVISO_AUTORIZACAO = 30;

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/**
 * DC-03 / doc 03 §2: logo e exportação só com autorização vigente (início ≤ hoje ≤ fim, não revogada).
 * "vencendo" ainda libera; serve para avisar com antecedência.
 */
export function situacaoAutorizacao(autorizacoes: readonly AutorizacaoVigencia[], hoje: string, diasAviso = DIAS_AVISO_AUTORIZACAO): ResultadoSituacao {
  const validas = autorizacoes.filter((a) => a.revogadaEm === null);
  const vigentes = validas.filter((a) => a.vigenciaInicio <= hoje && a.vigenciaFim >= hoje);
  if (vigentes.length > 0) {
    const fim = vigentes.map((a) => a.vigenciaFim).sort().at(-1)!;
    const dias = diasEntre(hoje, fim);
    return { situacao: dias <= diasAviso ? 'vencendo' : 'autorizado', vigenteAte: fim, diasRestantes: dias };
  }
  const venceu = validas.some((a) => a.vigenciaFim < hoje);
  return { situacao: venceu ? 'vencida' : 'sem_autorizacao', vigenteAte: null, diasRestantes: null };
}

export interface LiberacaoExportacao {
  liberada: boolean;
  /** Logo do credor na peça: só com autorização vigente (DC-03). Sem isso, nome por escrito. */
  usaLogo: boolean;
  motivo: string | null;
}

/** Doc 03 §6: "Ação com Brand Kit sem autorização válida não exporta." */
export function liberacaoExportacao(kit: { tipo: TipoBrandKit; arquivado: boolean }, situacao: ResultadoSituacao): LiberacaoExportacao {
  if (kit.arquivado) return { liberada: false, usaLogo: false, motivo: 'Brand Kit arquivado.' };
  if (kit.tipo === 'tenant') return { liberada: true, usaLogo: true, motivo: null };
  if (situacao.situacao === 'autorizado' || situacao.situacao === 'vencendo') return { liberada: true, usaLogo: true, motivo: null };
  return {
    liberada: false,
    usaLogo: false,
    motivo:
      situacao.situacao === 'vencida'
        ? 'A autorização de uso da marca venceu. Registre uma nova autorização para exportar.'
        : 'Não há autorização de uso da marca registrada. Registre a autorização (contrato e vigência) para exportar.',
  };
}
