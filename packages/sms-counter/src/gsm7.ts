/**
 * Alfabeto GSM 03.38 (3GPP TS 23.038), tabela padrão (sem "national language shift").
 *
 * Observação: a posição 0x09 é "Ç" (C cedilha MAIÚSCULO). O "ç" minúsculo NÃO existe
 * na tabela básica e força UCS-2. O caractere ESC (0x1B) não é aceito como entrada.
 */
const BASICO =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ' + // 0x00–0x1A (0x1B = ESC, fora)
  'ÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§' +
  '¿abcdefghijklmnopqrstuvwxyzäöñüà';

/** Tabela de extensão: cada caractere ocupa 2 septetos (ESC + código). */
const EXTENSAO = '\f^{}\\[~]|€';

export const GSM7_BASICO: ReadonlySet<string> = new Set(BASICO);
export const GSM7_EXTENSAO: ReadonlySet<string> = new Set(EXTENSAO);

export function ehGsm7(caractere: string): boolean {
  return GSM7_BASICO.has(caractere) || GSM7_EXTENSAO.has(caractere);
}
