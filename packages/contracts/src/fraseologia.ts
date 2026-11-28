import { z } from 'zod';

// ---------------------------------------------------------------------------
// Fraseologia (doc 04 §8.1; DC-04, DC-05, DF-01, DF-02)
// ---------------------------------------------------------------------------

/** DC-04: fases da régua. "Quebra" é só interna e nunca gera texto para o cliente. */
export const Fase = z.enum(['antecipacao', 'preventivo', 'atraso', 'ultimo_aviso', 'pos_quebra']);
export type Fase = z.infer<typeof Fase>;

export const ROTULO_FASE: Readonly<Record<Fase, string>> = Object.freeze({
  antecipacao: 'Antecipação',
  preventivo: 'Preventivo',
  atraso: 'Atraso',
  ultimo_aviso: 'Último aviso',
  pos_quebra: 'Pós-quebra',
});

/** Sigla da fase no código do texto (DF-02: SMS-PRE-1). */
export const SIGLA_FASE: Readonly<Record<Fase, string>> = Object.freeze({
  antecipacao: 'ANT',
  preventivo: 'PRE',
  atraso: 'ATR',
  ultimo_aviso: 'ULT',
  pos_quebra: 'POS',
});

/** DC-05: voz fixa, tom por fase (M3 §08). Entra no prompt do motor. */
export const TOM_FASE: Readonly<Record<Fase, string>> = Object.freeze({
  antecipacao: 'lembrete gentil, antes do vencimento',
  preventivo: 'pratico e direto, facilitando o pagamento',
  atraso: 'acolhedor, oferecendo caminho para regularizar',
  ultimo_aviso: 'claro e firme, com o prazo real',
  pos_quebra: 'recomeco, convidando a retomar o acordo',
});

export const Objetivo = z.enum(['lembrete', 'oferta_desconto', 'quitacao', 'parcelamento', 'reativacao']);
export type Objetivo = z.infer<typeof Objetivo>;

export const ROTULO_OBJETIVO: Readonly<Record<Objetivo, string>> = Object.freeze({
  lembrete: 'Lembrete de vencimento',
  oferta_desconto: 'Oferta com desconto',
  quitacao: 'Quitação à vista',
  parcelamento: 'Parcelamento',
  reativacao: 'Reativação de contato',
});

/** DF-02: SMS-PRE-1, S01, A01, C01, EML-ULT… Maiúsculas, segmentos separados por hífen. */
export const CodigoModelo = z
  .string()
  .trim()
  .toUpperCase()
  .max(24, 'Código com no máximo 24 caracteres.')
  .regex(/^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$/, 'Use letras sem acento, números e hífen (ex.: SMS-PRE-1, S01).')
  .refine((c) => c.length >= 2, 'Código com pelo menos 2 caracteres.');

export const StatusFraseologia = z.enum(['rascunho', 'em_revisao', 'aprovada', 'reprovada']);
export type StatusFraseologia = z.infer<typeof StatusFraseologia>;

export const ROTULO_STATUS_FRASEOLOGIA: Readonly<Record<StatusFraseologia, string>> = Object.freeze({
  rascunho: 'Rascunho',
  em_revisao: 'Em revisão',
  aprovada: 'Aprovada',
  reprovada: 'Reprovada',
});

export const OrigemFraseologia = z.enum(['ia', 'manual', 'biblioteca']);
export type OrigemFraseologia = z.infer<typeof OrigemFraseologia>;

const TextoSms = z.string().trim().min(10, 'Texto muito curto.').max(1000);

export const GerarFraseologia = z.object({
  brandKitId: z.uuid(),
  fase: Fase,
  objetivo: Objetivo,
  segmentoId: z.uuid().nullish().transform((v) => v ?? null),
  quantidade: z.number().int().min(3).max(5).default(5),
});
export type GerarFraseologia = z.input<typeof GerarFraseologia>;

export const ValidarFraseologia = z.object({
  brandKitId: z.uuid(),
  fase: Fase,
  texto: z.string().max(1000),
  segmentoId: z.uuid().nullish().transform((v) => v ?? null),
});

export const NovaFraseologia = z.object({
  brandKitId: z.uuid(),
  fase: Fase,
  objetivo: Objetivo,
  codigo: CodigoModelo,
  texto: TextoSms,
  origem: OrigemFraseologia.default('manual'),
  segmentoId: z.uuid().nullish().transform((v) => v ?? null),
});
export type NovaFraseologia = z.input<typeof NovaFraseologia>;

export const EditarFraseologia = z.object({ texto: TextoSms });

export const AprovarFraseologia = z.object({
  /** Obrigatória quando o validador deixou alertas (doc 04 §8: aprovação só com justificativa registrada). */
  justificativa: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => (v ? v : null)),
});

export const ReprovarFraseologia = z.object({ comentario: z.string().trim().min(5, 'Explique o motivo em poucas palavras.').max(500) });
