import { ROTULO_FASE, ROTULO_OBJETIVO, TOM_FASE, type Fase, type Objetivo, type TipoOferta } from '@crm/contracts';

export interface OfertaPrompt {
  tipo: TipoOferta;
  valor: number | null;
  descricao: string;
}

/**
 * Tudo o que o LLM recebe. Só dados de configuração (credor, regras, ofertas) e NOMES de variáveis:
 * nenhum dado de lead (regra inegociável 3).
 */
export interface ContextoGeracao {
  credor: string;
  assessoria: string | null;
  /** Etapa de vencimentos; null no tipo Ativo. */
  fase: Fase | null;
  objetivo: Objetivo;
  quantidade: number;
  tomVoz: string | null;
  palavrasProibidas: string[];
  regrasVerbais: { tipo: 'usar' | 'evitar'; termo: string; orientacao: string | null }[];
  ofertasVigentes: OfertaPrompt[];
  variaveis: string[];
  /** Fraseologias aprovadas do mesmo credor e objetivo (few-shot, doc 04 §5). */
  exemplos: string[];
  /** Erros do validador na tentativa anterior. */
  feedback?: string[];
}

const TOM_ATIVO = 'acolhedor, oferecendo caminho para regularizar';

const SISTEMA = `Voce escreve SMS de cobranca para uma assessoria, em portugues do Brasil, em nome do credor.

Regras fixas (nao negociaveis):
- Ate 160 caracteres no pior caso das variaveis (ex.: {primeiro_nome} pode ter 12 letras, valores ate "R$ 99.999,99", {link} tem 39 caracteres). Prefira textos de 110 a 140 caracteres.
- SMS sem acento, sem cedilha e sem emoji. Nao use ^ { } [ ] ~ \\ | fora das variaveis.
- Use SOMENTE as variaveis listadas, sempre entre chaves, exatamente como escritas. Nunca invente dados de pessoas, CPF, telefones ou valores.
- Anatomia: remetente (credor primeiro) -> nome -> objeto (parcela, valor) -> momento (dd/mm ou "hoje") -> UM verbo de acao -> canal ({link}).
- Identifique quem cobra (credor e/ou assessoria) e termine com a instrucao de descadastro "SAIR p/ cancelar".
- Sem ameaca, constrangimento ou exposicao (CDC arts. 42 e 71). Nunca cite policia, processo, acao judicial ou "nome sujo".
- Ofertas: so as vigentes listadas; sempre "ate" no desconto e no parcelamento, e "a partir de" no valor minimo. Sem oferta listada, nao cite percentual nem parcelas.
- Links: apenas a variavel {link}.

Responda APENAS com JSON no formato {"variacoes":[{"texto":"...","variaveis":["..."],"intencao":"..."}]}.`;

const formatarOferta = (o: OfertaPrompt) => {
  if (o.tipo === 'desconto_percentual') return `ate ${o.valor}% de desconto (${o.descricao})`;
  if (o.tipo === 'parcelas') return `parcelamento em ate ${o.valor}x (${o.descricao})`;
  if (o.tipo === 'valor_minimo') return `a partir de R$ ${(o.valor ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (${o.descricao})`;
  return `selo de campanha: ${o.descricao}`;
};

export function montarPrompt(ctx: ContextoGeracao): { sistema: string; usuario: string } {
  const linhas = [
    `Gere ${ctx.quantidade} variacoes diferentes de SMS.`,
    `Credor: ${ctx.credor}${ctx.assessoria ? ` | Assessoria: ${ctx.assessoria}` : ''}`,
    ctx.fase
      ? `Tipo: cobranca de parcela de acordo. Etapa: ${ROTULO_FASE[ctx.fase]}. Tom: ${TOM_FASE[ctx.fase]}.`
      : `Tipo: cobranca ativa de divida em atraso. Tom: ${TOM_ATIVO}.`,
    `Objetivo: ${ROTULO_OBJETIVO[ctx.objetivo]}.`,
    ctx.tomVoz ? `Tom de voz do credor: ${ctx.tomVoz}` : null,
    `Variaveis disponiveis: ${ctx.variaveis.map((v) => `{${v}}`).join(', ')}`,
    `Ofertas vigentes: ${ctx.ofertasVigentes.length ? ctx.ofertasVigentes.map(formatarOferta).join('; ') : 'nenhuma (nao cite desconto, parcelas nem valor minimo)'}`,
    ctx.palavrasProibidas.length ? `Palavras proibidas pelo credor: ${ctx.palavrasProibidas.join(', ')}` : null,
    ...ctx.regrasVerbais.map((r) => `Regra verbal (${r.tipo === 'usar' ? 'usar' : 'evitar'}): ${r.termo}${r.orientacao ? ` - ${r.orientacao}` : ''}`),
    ctx.exemplos.length ? `Textos ja aprovados para este credor e objetivo (use como referencia de estilo, sem copiar):\n${ctx.exemplos.map((e) => `- ${e}`).join('\n')}` : null,
    ctx.feedback?.length ? `A tentativa anterior foi barrada pelo validador. Corrija:\n${ctx.feedback.map((f) => `- ${f}`).join('\n')}` : null,
  ];
  return { sistema: SISTEMA, usuario: linhas.filter((l): l is string => l !== null).join('\n') };
}

const PADROES_LEAD: [string, RegExp][] = [
  ['CPF', /(^|\D)(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})(?!\d)/],
  ['CNPJ', /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/],
  ['e-mail', /[\w.+-]+@[\w-]+\.[\w.-]+/],
  ['telefone', /\(?\b\d{2}\)?\s?9\d{4}-?\d{4}\b/],
];

/** true se o texto tem algo com cara de dado de lead (CPF/CNPJ, e-mail, telefone). */
export function contemDadoDeLead(texto: string): boolean {
  return PADROES_LEAD.some(([, padrao]) => padrao.test(texto));
}

/** Regra inegociável 3: barra o pedido ao LLM se aparecer algo com cara de dado de lead. */
export function garantirSemDadosDeLead(texto: string): void {
  for (const [nome, padrao] of PADROES_LEAD) {
    if (padrao.test(texto)) throw new Error(`Pedido ao LLM recusado: possível dado de lead (${nome}). Use só placeholders.`);
  }
}
