/** Trocas que não saem com a remoção de diacríticos (NFD). */
const TROCAS: Record<string, string> = {
  '“': '"',
  '”': '"',
  '„': '"',
  '«': '"',
  '»': '"',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '´': "'",
  '`': "'",
  '…': '...',
  '–': '-',
  '—': '-',
  '‐': '-',
  '‑': '-',
  '−': '-',
  'º': 'o',
  'ª': 'a',
  '°': 'o',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  '•': '-',
  'ß': 'ss',
};

const DIACRITICOS = /\p{M}/gu;

/**
 * Transliteração PT-BR para SMS sem acento (DF-01).
 * Remove TODOS os acentos (inclusive os que o GSM-7 aceitaria, como "é"),
 * a cedilha e troca pontuação tipográfica pela equivalente ASCII.
 * O que não sabe converter (ex.: emoji) é mantido para o validador barrar.
 */
export function transliterarPtBr(texto: string): string {
  let saida = '';
  for (const c of texto) {
    const troca = TROCAS[c];
    if (troca !== undefined) {
      saida += troca;
      continue;
    }
    const semAcento = c.normalize('NFD').replace(DIACRITICOS, '');
    saida += semAcento.length > 0 ? semAcento : c;
  }
  return saida;
}

const TITULOS = new Set(['sr', 'sra', 'srta', 'dr', 'dra', 'prof', 'profa', 'd', 'dona', 'seu']);
const MAX_LETRAS_NOME = 12;

/**
 * Primeiro nome para SMS (DF-01): sem título, sem acento, só letras,
 * capitalizado, no máximo 12 letras. Vazio → "Cliente".
 */
export function normalizarPrimeiroNome(nomeCompleto: string | null | undefined): string {
  const partes = transliterarPtBr(nomeCompleto ?? '')
    .split(/\s+/)
    .map((p) => p.replace(/[^A-Za-z]/g, ''))
    .filter((p) => p.length > 0 && !TITULOS.has(p.toLowerCase()));
  const primeiro = partes[0];
  if (!primeiro) return 'Cliente';
  const cortado = primeiro.slice(0, MAX_LETRAS_NOME).toLowerCase();
  return cortado.charAt(0).toUpperCase() + cortado.slice(1);
}
