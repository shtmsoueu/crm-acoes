import { GSM7_EXTENSAO, ehGsm7 } from './gsm7';

export type Codificacao = 'GSM-7' | 'UCS-2';

export interface AnaliseSms {
  codificacao: Codificacao;
  /** Septetos (GSM-7) ou unidades UTF-16 (UCS-2). É o que a operadora cobra. */
  unidades: number;
  /** Caracteres percebidos (code points). */
  caracteres: number;
  segmentos: number;
  /** 160/153 (GSM-7) ou 70/67 (UCS-2), conforme a mensagem seja simples ou concatenada. */
  limitePorSegmento: number;
  /** Unidades livres no último segmento. */
  restantes: number;
  /** Caracteres (sem repetição) que forçaram UCS-2. */
  foraDoGsm: string[];
  /** Caracteres de extensão GSM-7 (sem repetição), que contam 2. */
  extensao: string[];
}

export const LIMITES = {
  'GSM-7': { simples: 160, concatenado: 153 },
  'UCS-2': { simples: 70, concatenado: 67 },
} as const;

/**
 * Empacota os tamanhos em segmentos sem partir nenhum item
 * (par de escape GSM-7 ou par substituto UTF-16 ficam inteiros).
 */
function contarSegmentos(tamanhos: number[], limiteConcatenado: number): { segmentos: number; ultimo: number } {
  let segmentos = 1;
  let usado = 0;
  for (const t of tamanhos) {
    if (usado + t > limiteConcatenado) {
      segmentos += 1;
      usado = 0;
    }
    usado += t;
  }
  return { segmentos, ultimo: usado };
}

export function analisarSms(texto: string): AnaliseSms {
  const caracteres = Array.from(texto);
  const foraDoGsm = [...new Set(caracteres.filter((c) => !ehGsm7(c)))];
  const codificacao: Codificacao = foraDoGsm.length === 0 ? 'GSM-7' : 'UCS-2';
  const extensao = codificacao === 'GSM-7' ? [...new Set(caracteres.filter((c) => GSM7_EXTENSAO.has(c)))] : [];

  const tamanhos = caracteres.map((c) =>
    codificacao === 'GSM-7' ? (GSM7_EXTENSAO.has(c) ? 2 : 1) : c.length, // c.length = 2 para pares substitutos
  );
  const unidades = tamanhos.reduce((s, t) => s + t, 0);
  const { simples, concatenado } = LIMITES[codificacao];

  if (unidades === 0) {
    return { codificacao, unidades, caracteres: 0, segmentos: 0, limitePorSegmento: simples, restantes: simples, foraDoGsm, extensao };
  }
  if (unidades <= simples) {
    return {
      codificacao,
      unidades,
      caracteres: caracteres.length,
      segmentos: 1,
      limitePorSegmento: simples,
      restantes: simples - unidades,
      foraDoGsm,
      extensao,
    };
  }
  const { segmentos, ultimo } = contarSegmentos(tamanhos, concatenado);
  return {
    codificacao,
    unidades,
    caracteres: caracteres.length,
    segmentos,
    limitePorSegmento: concatenado,
    restantes: concatenado - ultimo,
    foraDoGsm,
    extensao,
  };
}
