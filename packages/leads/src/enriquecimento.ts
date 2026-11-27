import type { FaixaAtraso } from '@crm/contracts';

export function calcularFaixa(dias: number | null, faixas: readonly FaixaAtraso[]): string | null {
  if (dias === null || dias < 0) return null;
  return faixas.find((f) => dias >= f.min && (f.max === null || dias <= f.max))?.rotulo ?? null;
}

/** Linha da tabela de mapeamento de banco de origem (DF-08), mantida por tenant. */
export interface MapeamentoBancoOrigem {
  codigo: string;
  nome: string;
  /** false = banco conhecido, mas a peça sai sem o nome (decisão do tenant). */
  exibirNome: boolean;
}

/** DC-03: estes códigos nunca levam nome de banco na peça. */
export const BANCOS_SEM_NOME: ReadonlySet<string> = new Set(['GERAL', 'DESENROLA']);

const normalizarCodigo = (c: string) => c.trim().toUpperCase();

/**
 * Nome exibível do banco de origem. null = a peça sai sem nome de banco
 * (código vazio, GERAL/DESENROLA, não mapeado ou mapeado com exibirNome=false). Nunca com logo.
 */
export function resolverBancoOrigem(codigo: string | null | undefined, tabela: readonly MapeamentoBancoOrigem[]): string | null {
  if (!codigo) return null;
  const c = normalizarCodigo(codigo);
  if (c === '' || BANCOS_SEM_NOME.has(c)) return null;
  const linha = tabela.find((t) => normalizarCodigo(t.codigo) === c);
  return linha && linha.exibirNome ? linha.nome : null;
}

/** Maior nome exibível: alimenta o pior caso de contagem do SMS (DF-01 / premissa P9). */
export function maiorNomeBancoOrigem(tabela: readonly MapeamentoBancoOrigem[]): string | null {
  let maior: string | null = null;
  for (const t of tabela) {
    if (!t.exibirNome || BANCOS_SEM_NOME.has(normalizarCodigo(t.codigo))) continue;
    if (maior === null || t.nome.length > maior.length) maior = t.nome;
  }
  return maior;
}
