import { dominioPermitido, objetivoCombinaComFase, ROTULO_FASE, ROTULO_OBJETIVO, type Fase, type Objetivo, type TipoOferta } from '@crm/contracts';
import { validarSmsDf01, type Codificacao, type ValoresPiorCaso } from '@crm/sms-counter';
import { contemRisco, contemTermo, LINGUAGEM_DE_RISCO, normalizar, PALAVRAS_PROIBIDAS_GLOBAIS } from './regras';

/** Nomes da gramática do produto (doc 04 §8.1). Qualquer status diferente de OK bloqueia a aprovação. */
export type StatusValidador = 'OK' | 'ACIMA DO LIMITE' | 'CARACTERE INVÁLIDO' | 'MARCADOR SOBRANDO' | 'OFERTA INVÁLIDA';

/** Regras de conteúdo (doc 04 §4): não bloqueiam, mas a aprovação exige justificativa registrada. */
export type CodigoAlerta =
  | 'SEM_REMETENTE'
  | 'LINK_NAO_PERMITIDO'
  | 'PALAVRA_PROIBIDA'
  | 'LINGUAGEM_DE_RISCO'
  | 'DADO_SENSIVEL'
  | 'SEM_OPT_OUT'
  | 'OBJETIVO_FORA_DA_FASE';

export interface ProblemaValidacao {
  status: Exclude<StatusValidador, 'OK'>;
  detalhe: string;
}

export interface AlertaValidacao {
  codigo: CodigoAlerta;
  detalhe: string;
}

export interface OfertaVigente {
  tipo: TipoOferta;
  valor: number | null;
}

export interface ContextoValidacao {
  /** Etapa de vencimentos; null no tipo Ativo. */
  fase: Fase | null;
  /** Objetivo do texto. Quando informado, o validador avisa se não combina com a fase. */
  objetivo?: Objetivo | null;
  /** Nomes que identificam o remetente: credor e/ou assessoria (doc 04 §4). */
  remetentes: string[];
  /** Domínios de link permitidos no Brand Kit (subdomínios incluídos). */
  dominiosPermitidos: string[];
  /** Palavras proibidas do credor + termos "evitar" das regras verbais (DF-04). As globais entram sempre. */
  palavrasProibidas: string[];
  /** Só as ofertas VIGENTES do credor (DF-03). Vencida = não está aqui = barrada. */
  ofertasVigentes: OfertaVigente[];
  /** Variáveis que o segmento oferece. Sem lista, vale o conjunto do pior caso padrão. */
  variaveisDisponiveis?: string[];
  /** Pior caso sobrescrito (ex.: banco_origem = maior nome do mapeamento do tenant). */
  valoresPiorCaso?: ValoresPiorCaso;
  maxSegmentos?: number;
  exigirOptOut?: boolean;
}

export interface ResultadoValidacao {
  status: StatusValidador;
  problemas: ProblemaValidacao[];
  alertas: AlertaValidacao[];
  /** true: não pode ser aprovada nem com justificativa. */
  bloqueante: boolean;
  /** true: só aprova com justificativa registrada. */
  exigeJustificativa: boolean;
  textoPiorCaso: string;
  /** Unidades cobradas (septetos GSM-7) no pior caso. */
  caracteres: number;
  codificacao: Codificacao;
  segmentos: number;
  variaveis: string[];
}

const MARCADOR = /\{([a-z0-9_]+)\}/g;
const GRAVIDADE: ProblemaValidacao['status'][] = ['CARACTERE INVÁLIDO', 'MARCADOR SOBRANDO', 'OFERTA INVÁLIDA', 'ACIMA DO LIMITE'];

const CPF = /(^|\D)(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})(?!\d)/;
const DOMINIO = /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?=$|[\s/:?#),;!]|\.(?:\s|$))/gi;

const formatarNumero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

function variaveisDoTexto(texto: string): string[] {
  return [...new Set([...texto.matchAll(MARCADOR)].map((m) => m[1]!))];
}

function verificarOfertas(textoNormalizado: string, ofertas: OfertaVigente[]): ProblemaValidacao[] {
  const problemas: ProblemaValidacao[] = [];
  const maximo = (tipo: TipoOferta) => {
    const valores = ofertas.filter((o) => o.tipo === tipo && o.valor !== null).map((o) => o.valor!);
    return valores.length ? Math.max(...valores) : null;
  };
  const minimo = (tipo: TipoOferta) => {
    const valores = ofertas.filter((o) => o.tipo === tipo && o.valor !== null).map((o) => o.valor!);
    return valores.length ? Math.min(...valores) : null;
  };
  const barrar = (detalhe: string) => problemas.push({ status: 'OFERTA INVÁLIDA', detalhe });

  for (const m of textoNormalizado.matchAll(/(ate\s+)?(\d{1,3}(?:,\d+)?)\s?%/g)) {
    const valor = Number(m[2]!.replace(',', '.'));
    const teto = maximo('desconto_percentual');
    if (teto === null) barrar(`Desconto de ${m[2]}% sem oferta de desconto vigente para este credor.`);
    else if (valor > teto) barrar(`Desconto de ${m[2]}% acima do publicado (até ${formatarNumero(teto)}%).`);
    else if (!m[1]) barrar(`Use "até" no desconto: "até ${m[2]}%".`);
  }

  for (const m of textoNormalizado.matchAll(/(ate\s+)?(\d{1,3})\s?x(?![a-z0-9])/g)) {
    const valor = Number(m[2]);
    const teto = maximo('parcelas');
    if (teto === null) barrar(`Parcelamento em ${valor}x sem oferta de parcelamento vigente.`);
    else if (valor > teto) barrar(`Parcelamento em ${valor}x acima do publicado (até ${teto}x).`);
    else if (!m[1]) barrar(`Use "até" no parcelamento: "em até ${valor}x".`);
  }

  for (const m of textoNormalizado.matchAll(/(a partir de\s+)?r\$\s?(\d{1,3}(?:\.\d{3})*,\d{2})/g)) {
    const valor = Number(m[2]!.replace(/\./g, '').replace(',', '.'));
    const piso = minimo('valor_minimo');
    if (!m[1]) {
      barrar(`Valor mínimo escrito sem "a partir de" (R$ ${m[2]}). Valores do lead vão por variável.`);
      continue;
    }
    if (piso === null) barrar(`"A partir de R$ ${m[2]}" sem oferta de valor mínimo vigente.`);
    else if (valor < piso) barrar(`"A partir de R$ ${m[2]}" abaixo do mínimo publicado (R$ ${formatarNumero(piso)}).`);
  }
  return problemas;
}

/**
 * Validador determinístico de SMS (doc 04 §4 + §8.1). Roda DEPOIS da geração; a contagem é sempre por código
 * (@crm/sms-counter), no pior caso. Problemas (status ≠ OK) bloqueiam; alertas exigem justificativa.
 */
export function validarFraseologia(texto: string, ctx: ContextoValidacao): ResultadoValidacao {
  const variaveis = variaveisDoTexto(texto);
  const problemas: ProblemaValidacao[] = [];

  // Variáveis: só as que o segmento oferece (doc 04 §4).
  if (ctx.variaveisDisponiveis) {
    const disponiveis = new Set(ctx.variaveisDisponiveis);
    const fora = variaveis.filter((v) => !disponiveis.has(v));
    if (fora.length > 0) {
      problemas.push({ status: 'MARCADOR SOBRANDO', detalhe: `Variáveis que o segmento não tem: ${fora.map((v) => `{${v}}`).join(', ')}` });
    }
  }
  const df01 = validarSmsDf01(texto, { maxSegmentos: ctx.maxSegmentos ?? 1, valores: ctx.valoresPiorCaso });
  for (const p of df01.problemas) {
    if (p.status === 'MARCADOR SOBRANDO' && problemas.some((x) => x.status === 'MARCADOR SOBRANDO')) continue;
    problemas.push(p);
  }

  // Regras de oferta e de conteúdo olham o texto do modelo SEM as variáveis (valores do lead não são oferta).
  const semVariaveis = normalizar(texto.replace(MARCADOR, ' '));
  problemas.push(...verificarOfertas(semVariaveis, ctx.ofertasVigentes));

  const alertas: AlertaValidacao[] = [];
  const alertar = (codigo: CodigoAlerta, detalhe: string) => alertas.push({ codigo, detalhe });

  const remetentes = ctx.remetentes.filter((r) => r.trim());
  if (!remetentes.some((r) => contemTermo(semVariaveis, r))) {
    alertar('SEM_REMETENTE', remetentes.length ? `Identifique quem cobra: ${remetentes.join(' ou ')}.` : 'Identifique quem cobra (credor ou assessoria).');
  }

  const dominios = [...texto.replace(MARCADOR, ' ').matchAll(DOMINIO)].map((m) => m[1]!).filter((d) => /[a-z]/i.test(d.split('.').at(-1)!));
  const proibidosLink = [...new Set(dominios.filter((d) => !dominioPermitido(d, ctx.dominiosPermitidos)))];
  if (proibidosLink.length > 0) {
    alertar('LINK_NAO_PERMITIDO', `Domínio fora dos permitidos no Brand Kit: ${proibidosLink.join(', ')}. Prefira a variável {link}.`);
  }

  const globais = PALAVRAS_PROIBIDAS_GLOBAIS.filter((p) => !(p === 'urgente' && ctx.fase === 'ultimo_aviso'));
  const proibidas = [...new Set([...globais, ...ctx.palavrasProibidas].filter((p) => contemTermo(semVariaveis, p)))];
  if (proibidas.length > 0) alertar('PALAVRA_PROIBIDA', `Palavras proibidas: ${proibidas.join(', ')}.`);

  const risco = LINGUAGEM_DE_RISCO.filter((p) => contemRisco(semVariaveis, p));
  if (risco.length > 0) alertar('LINGUAGEM_DE_RISCO', `Linguagem de ameaça ou exposição (CDC arts. 42 e 71): ${risco.map((r) => r.replace('*', '')).join(', ')}.`);

  if (CPF.test(texto.replace(MARCADOR, ' '))) alertar('DADO_SENSIVEL', 'CPF completo no texto. Use {cpf_final}.');

  if ((ctx.exigirOptOut ?? true) && !/(^|[^a-z])sair([^a-z]|$)/.test(semVariaveis)) {
    alertar('SEM_OPT_OUT', 'Inclua a instrução de descadastro (ex.: "SAIR p/ cancelar").');
  }

  if (ctx.fase && ctx.objetivo && !objetivoCombinaComFase(ctx.objetivo, ctx.fase)) {
    alertar(
      'OBJETIVO_FORA_DA_FASE',
      `"${ROTULO_OBJETIVO[ctx.objetivo]}" não combina com a fase ${ROTULO_FASE[ctx.fase]}. Confira a fase ou o objetivo.`,
    );
  }

  const status = GRAVIDADE.find((g) => problemas.some((p) => p.status === g)) ?? 'OK';
  return {
    status,
    problemas,
    alertas,
    bloqueante: status !== 'OK',
    exigeJustificativa: alertas.length > 0,
    textoPiorCaso: df01.textoPiorCaso,
    caracteres: df01.analise.unidades,
    codificacao: df01.analise.codificacao,
    segmentos: df01.analise.segmentos,
    variaveis,
  };
}
