// Tipo de ação (Vencimentos | Ativo), régua e ciclo de vida. Regras puras, usadas pela API, worker e web.
import { z } from 'zod';

export const TipoAcao = z.enum(['vencimentos', 'ativo']);
export type TipoAcao = z.infer<typeof TipoAcao>;
export const ROTULO_TIPO_ACAO: Readonly<Record<TipoAcao, string>> = Object.freeze({
  vencimentos: 'Vencimentos',
  ativo: 'Ativo',
});

/** Etapas de Vencimentos. A chave é a mesma da coluna `fase` do texto. */
export const EtapaVencimento = z.enum(['antecipacao', 'preventivo', 'atraso', 'ultimo_aviso']);
export type EtapaVencimento = z.infer<typeof EtapaVencimento>;
export const ROTULO_ETAPA_VENCIMENTO: Readonly<Record<EtapaVencimento, string>> = Object.freeze({
  antecipacao: 'Antecipação',
  preventivo: 'Preventivo',
  atraso: 'Atraso da parcela',
  ultimo_aviso: 'Último aviso',
});

export const ObjetivoAtivo = z.enum(['oferta_desconto', 'quitacao', 'parcelamento', 'reativacao']);
export type ObjetivoAtivo = z.infer<typeof ObjetivoAtivo>;
export const ROTULO_OBJETIVO_ATIVO: Readonly<Record<ObjetivoAtivo, string>> = Object.freeze({
  oferta_desconto: 'Desconto',
  quitacao: 'Quitação',
  parcelamento: 'Parcelamento',
  reativacao: 'Reativação',
});

/** Um degrau da régua: quem tem de `min` a `max` dias de atraso (negativo = ainda não venceu). */
export const DegrauRegua = z
  .object({
    chave: z.string().trim().min(1).max(20),
    min: z.number().int().min(-365).max(36_500),
    max: z.number().int().min(-365).max(36_500).nullable(),
  })
  .refine((d) => d.max === null || d.min <= d.max, {
    message: 'O último dia precisa ser igual ou depois do primeiro.',
    path: ['max'],
  });
export type DegrauRegua = z.infer<typeof DegrauRegua>;

/** Brandbook M3: D-3 a D-1 · D0 · D+1 em diante · véspera da quebra (entrada: D+7). Editável na ação. */
export const REGUA_VENCIMENTOS_PADRAO: readonly DegrauRegua[] = Object.freeze([
  { chave: 'antecipacao', min: -3, max: -1 },
  { chave: 'preventivo', min: 0, max: 0 },
  { chave: 'atraso', min: 1, max: 5 },
  { chave: 'ultimo_aviso', min: 6, max: 6 },
]);

export const REGUA_ATIVO_PADRAO: readonly DegrauRegua[] = Object.freeze([
  { chave: '0-30', min: 0, max: 30 },
  { chave: '31-60', min: 31, max: 60 },
  { chave: '61-90', min: 61, max: 90 },
  { chave: '91-180', min: 91, max: 180 },
  { chave: '181-360', min: 181, max: 360 },
  { chave: '360+', min: 361, max: null },
]);

export const reguaPadrao = (tipo: TipoAcao) =>
  tipo === 'vencimentos' ? REGUA_VENCIMENTOS_PADRAO : REGUA_ATIVO_PADRAO;

export function degrauDoLead(regua: readonly DegrauRegua[], dias: number | null): string | null {
  if (dias === null) return null;
  return regua.find((d) => dias >= d.min && (d.max === null || dias <= d.max))?.chave ?? null;
}

/**
 * Quando a régua filtra o público: vencimentos com mais de uma etapa; ativo com texto por faixa.
 * Com uma etapa só (ou um texto para todas as faixas), quem define o público é o segmento.
 */
export function usaRegua(tipo: TipoAcao, grupos: readonly (string | null)[]): boolean {
  const distintos = new Set(grupos.filter((g): g is string => g !== null));
  return tipo === 'vencimentos' ? distintos.size > 1 : distintos.size > 0;
}

const VARIAVEIS_VENCIMENTOS = ['primeiro_nome', 'cpf_final', 'valor_divida', 'data_limite', 'data', 'link', 'whatsapp', 'banco_origem'];

/** Variáveis que o texto de cada tipo pode usar. Vencimentos cobra a parcela: não há proposta. */
export function variaveisDoTipo(tipo: TipoAcao): string[] {
  return tipo === 'vencimentos' ? [...VARIAVEIS_VENCIMENTOS] : [...VARIAVEIS_VENCIMENTOS, 'valor_proposta'];
}

export function descreverTipo(a: { tipo: TipoAcao; objetivo: string | null; grupos: readonly (string | null)[] }): string {
  const base = ROTULO_TIPO_ACAO[a.tipo];
  if (a.tipo === 'ativo') {
    const o = ROTULO_OBJETIVO_ATIVO[a.objetivo as ObjetivoAtivo];
    return o ? `${base} · ${o}` : base;
  }
  const etapas = EtapaVencimento.options.filter((e) => a.grupos.includes(e)).map((e) => ROTULO_ETAPA_VENCIMENTO[e]);
  return etapas.length ? `${base} · ${etapas.join(', ')}` : base;
}

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------

export const StatusAcao = z.enum([
  'rascunho',
  'pronta',
  'arquivo_gerado',
  'disparada',
  'retorno_importado',
  'concluida',
  'arquivada',
]);
export type StatusAcao = z.infer<typeof StatusAcao>;

export const ROTULO_STATUS_ACAO: Readonly<Record<StatusAcao, string>> = Object.freeze({
  rascunho: 'Rascunho',
  pronta: 'Pronta',
  arquivo_gerado: 'Arquivo gerado',
  disparada: 'Disparada',
  retorno_importado: 'Retorno importado',
  concluida: 'Concluída',
  arquivada: 'Arquivada',
});

const TRANSICOES: Readonly<Record<StatusAcao, readonly StatusAcao[]>> = Object.freeze({
  rascunho: ['pronta', 'arquivada'],
  pronta: ['rascunho', 'arquivo_gerado', 'arquivada'],
  arquivo_gerado: ['rascunho', 'disparada', 'retorno_importado', 'arquivada'],
  disparada: ['retorno_importado', 'arquivada'],
  retorno_importado: ['concluida', 'arquivada'],
  concluida: ['arquivada'],
  arquivada: [],
});

export const podeTransitar = (de: StatusAcao, para: StatusAcao) => TRANSICOES[de].includes(para);

/** Só se edita antes do disparo: depois, a ação é registro do que saiu. */
export const podeEditarAcao = (s: StatusAcao) => s === 'rascunho' || s === 'pronta' || s === 'arquivo_gerado';

const PROXIMO: Readonly<Record<StatusAcao, string | null>> = Object.freeze({
  rascunho: 'Conferir',
  pronta: 'Gerar arquivo',
  arquivo_gerado: 'Marcar como disparada',
  disparada: 'Importar retorno',
  retorno_importado: 'Concluir',
  concluida: null,
  arquivada: null,
});
export const proximoPasso = (s: StatusAcao) => PROXIMO[s];

export const MarcarDisparada = z.object({
  disparadaEm: z.iso.datetime({ offset: true, message: 'Informe a data e a hora do disparo.' }),
  quemSubiu: z.string().trim().min(2, 'Informe quem subiu o arquivo.').max(120),
});
export type MarcarDisparada = z.infer<typeof MarcarDisparada>;

// ---------------------------------------------------------------------------
// Credor pronto para disparo
// ---------------------------------------------------------------------------

export type ItemProntidao = 'autorizacao' | 'dominio' | 'horario' | 'centro_custo';

export function prontidaoCredor(
  kitId: string,
  s: { autorizado: boolean; dominio: boolean; horario: boolean; centroCusto: boolean },
) {
  const marca = `/marcas/${kitId}`;
  const itens: { id: ItemProntidao; titulo: string; ok: boolean; falta: string; href: string }[] = [
    { id: 'autorizacao', titulo: 'Autorização de uso da marca', ok: s.autorizado, falta: 'Sem autorização vigente.', href: marca },
    { id: 'dominio', titulo: 'Domínio oficial', ok: s.dominio, falta: 'Sem domínio cadastrado: não dá para usar link.', href: marca },
    { id: 'horario', titulo: 'Horário de disparo', ok: s.horario, falta: 'Sem horário entre 08:00 e 20:00.', href: marca },
    { id: 'centro_custo', titulo: 'Centro de custo', ok: s.centroCusto, falta: 'Sem centro de custo conferido e ativo.', href: '/configuracoes/kolmeya' },
  ];
  return { pronto: itens.every((i) => i.ok), itens };
}

export type ProntidaoCredor = ReturnType<typeof prontidaoCredor>;
