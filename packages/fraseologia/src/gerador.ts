import { SIGLA_FASE, SIGLA_OBJETIVO, type Fase, type ObjetivoAtivo } from '@crm/contracts';
import { transliterarPtBr } from '@crm/sms-counter';
import { SaidaLlm, type LlmProvider, type UsoLlm } from './llm';
import { contemDadoDeLead, garantirSemDadosDeLead, montarPrompt, type ContextoGeracao } from './prompt';
import type { ResultadoValidacao } from './validador';

export interface VariacaoGerada {
  texto: string;
  intencao: string;
  validacao: ResultadoValidacao;
}

export interface ResultadoGeracao {
  variacoes: VariacaoGerada[];
  tentativas: number;
  usos: UsoLlm[];
  /** Motivos de tentativas sem resultado utilizável (ex.: JSON inválido). */
  falhas: string[];
}

/** Doc 04 §5: 1 geração + no máximo 2 regenerações com feedback. */
export const MAX_TENTATIVAS = 3;
export const MINIMO_APROVADAS = 3;

const aprovada = (v: VariacaoGerada) => v.validacao.status === 'OK' && v.validacao.alertas.length === 0;
const ordem = (v: VariacaoGerada) => (aprovada(v) ? 0 : v.validacao.status === 'OK' ? 1 : 2);

function extrairJson(texto: string): unknown {
  const semCerca = texto.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const inicio = semCerca.indexOf('{');
  const fim = semCerca.lastIndexOf('}');
  if (inicio < 0 || fim < inicio) throw new Error('resposta sem JSON');
  return JSON.parse(semCerca.slice(inicio, fim + 1));
}

/**
 * Prompt → LLM (JSON) → validador determinístico → se < 3 aprovadas, regenera com o feedback dos erros.
 * A contagem de caracteres vem SEMPRE do validador (código), nunca do LLM.
 */
export async function gerarVariacoes(opcoes: {
  provedor: LlmProvider;
  contexto: ContextoGeracao;
  validar: (texto: string) => ResultadoValidacao;
  maxTentativas?: number;
}): Promise<ResultadoGeracao> {
  const { provedor, contexto, validar } = opcoes;
  const maxTentativas = opcoes.maxTentativas ?? MAX_TENTATIVAS;
  const minimo = Math.min(MINIMO_APROVADAS, contexto.quantidade);
  const porTexto = new Map<string, VariacaoGerada>();
  const usos: UsoLlm[] = [];
  const falhas: string[] = [];
  let feedback: string[] = [];
  let tentativas = 0;

  while (tentativas < maxTentativas) {
    tentativas++;
    // Exemplo aprovado com algo parecido com dado de lead não vai ao LLM (e não trava a geração).
    const ctx = { ...contexto, exemplos: contexto.exemplos.filter((e) => !contemDadoDeLead(e)), feedback };
    const { sistema, usuario } = montarPrompt(ctx);
    garantirSemDadosDeLead(sistema + '\n' + usuario);
    const resposta = await provedor.gerar({ sistema, usuario, contexto: ctx, esquema: SaidaLlm });
    usos.push(resposta.uso);

    let saida: SaidaLlm;
    try {
      saida = SaidaLlm.parse(extrairJson(resposta.texto));
    } catch (e) {
      const motivo = `Tentativa ${tentativas}: saída não é o JSON esperado (${(e as Error).message.slice(0, 120)})`;
      falhas.push(motivo);
      feedback = ['A resposta anterior nao era JSON valido no formato pedido. Responda apenas com o JSON.'];
      continue;
    }

    feedback = [];
    for (const [i, bruto] of saida.variacoes.entries()) {
      const texto = transliterarPtBr(bruto.texto.trim()).replace(/\s+/g, ' ');
      if (!texto || porTexto.has(texto)) continue;
      const variacao = { texto, intencao: bruto.intencao, validacao: validar(texto) };
      porTexto.set(texto, variacao);
      if (!aprovada(variacao)) {
        const motivos = [...variacao.validacao.problemas.map((p) => `${p.status}: ${p.detalhe}`), ...variacao.validacao.alertas.map((a) => `${a.codigo}: ${a.detalhe}`)];
        feedback.push(`Texto ${i + 1} ("${texto.slice(0, 60)}..."): ${motivos.join(' | ')}`);
      }
    }
    if ([...porTexto.values()].filter(aprovada).length >= minimo) break;
    if (feedback.length === 0) feedback = [`Faltam variacoes aprovadas: gere textos diferentes dos anteriores.`];
  }

  const variacoes = [...porTexto.values()].sort((a, b) => ordem(a) - ordem(b)).slice(0, contexto.quantidade);
  return { variacoes, tentativas, usos, falhas };
}

/**
 * Cod_Modelo com o prefixo da carteira: S-ATR-04, C-PRE-02, AR-ATR-01. Sem prefixo no Brand Kit, segue o
 * padrão antigo SMS-ATR-1 (os códigos antigos continuam válidos). `indice` = 1 para o primeiro livre…
 */
export function sugerirCodigo(
  prefixo: string | null,
  chave: Fase | ObjetivoAtivo,
  existentes: readonly string[],
  indice = 1,
): string {
  // Vencimentos usa a sigla da etapa (S-ATR-01); Ativo, a do objetivo (S-QUI-01).
  const sigla = chave in SIGLA_FASE ? SIGLA_FASE[chave as Fase] : SIGLA_OBJETIVO[chave as ObjetivoAtivo];
  const usados = new Set(existentes.map((c) => c.toUpperCase()));
  let livres = 0;
  for (let n = 1; ; n++) {
    const codigo = prefixo ? `${prefixo.toUpperCase()}-${sigla}-${String(n).padStart(2, '0')}` : `SMS-${sigla}-${n}`;
    if (usados.has(codigo)) continue;
    if (++livres === indice) return codigo;
  }
}
