import type { CampoEscalar, Mapeamento } from '@crm/contracts';

/** Variáveis que vêm da Ação (não do lead): sempre disponíveis. {link} é o link oficial da ação. */
export const VARIAVEIS_DA_ACAO: readonly string[] = Object.freeze(['data_limite', 'data', 'whatsapp', 'link']);

/** Lead canônico → placeholder. primeiro_nome e cpf_final vêm de campos obrigatórios do mapeamento. */
const DO_LEAD: Partial<Record<CampoEscalar, string>> = {
  valor_divida: 'valor_divida',
  valor_proposta: 'valor_proposta',
  link_negociacao: 'link',
  banco_origem: 'banco_origem',
};

/** Doc 04 §4: "todas as variáveis usadas existem no segmento". */
export function variaveisDoMapeamento(m: Pick<Mapeamento, 'campos' | 'fixos'>): string[] {
  const mapeados = new Set([...Object.keys(m.campos ?? {}), ...Object.keys(m.fixos ?? {})] as CampoEscalar[]);
  const doLead = [...mapeados].map((c) => DO_LEAD[c]).filter((v): v is string => Boolean(v));
  return [...new Set(['primeiro_nome', 'cpf_final', ...doLead, ...VARIAVEIS_DA_ACAO])];
}
