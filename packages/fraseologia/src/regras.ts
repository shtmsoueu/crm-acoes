/** Normaliza para comparação: sem acento, minúsculas, espaços simples. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Casa o termo como palavra (ou expressão) inteira, sem acento e sem diferenciar maiúsculas. */
export function contemTermo(textoNormalizado: string, termo: string): boolean {
  const t = normalizar(termo);
  if (!t) return false;
  return new RegExp(`(^|[^a-z0-9])${escapar(t)}($|[^a-z0-9])`).test(textoNormalizado);
}

/** Doc 04 §8.1: palavras proibidas globais. "urgente" é liberada só no último aviso. */
export const PALAVRAS_PROIBIDAS_GLOBAIS: readonly string[] = Object.freeze(['urgente', 'processo', 'acao judicial', 'nome sujo', 'gratis']);

/**
 * Linguagem de ameaça, constrangimento ou exposição (CDC art. 42: o consumidor não será exposto a ridículo
 * nem submetido a constrangimento ou ameaça; art. 71: crime). Prefixos (terminados em *) pegam variações.
 */
export const LINGUAGEM_DE_RISCO: readonly string[] = Object.freeze([
  'policia',
  'delegacia',
  'prisao',
  'preso',
  'cadeia',
  'penhor*',
  'bloqueio de bens',
  'oficial de justica',
  'mandado',
  'constrang*',
  'vergonha',
  'humilh*',
  'vizinho*',
  'empregador',
  'seu chefe',
  'seus parentes',
  'cobrador ira',
  'visita em sua casa',
]);

export function contemRisco(textoNormalizado: string, padrao: string): boolean {
  if (!padrao.endsWith('*')) return contemTermo(textoNormalizado, padrao);
  const raiz = escapar(normalizar(padrao.slice(0, -1)));
  return new RegExp(`(^|[^a-z0-9])${raiz}[a-z]*($|[^a-z0-9])`).test(textoNormalizado);
}
