// Regras puras do mailing (doc 05). Sem banco e sem rede: o gerador da API/worker orquestra.
import {
  VALORES_RETORNO_PADRAO,
  type EventoRetorno,
  type FormatoTelefone,
  type MotivoExcecao,
} from '@crm/contracts';
import { transliterarPtBr, validarSmsDf01 } from '@crm/sms-counter';

// ---------------------------------------------------------------------------
// Formatos
// ---------------------------------------------------------------------------

/** Perfil de exportação: 5511999998888 (ddi), 11999998888 (nacional) ou +5511999998888 (e164). */
export function formatarTelefone(e164: string, formato: FormatoTelefone): string {
  const digitos = e164.replace(/\D/g, '');
  if (formato === 'e164') return `+${digitos}`;
  if (formato === 'nacional') return digitos.startsWith('55') ? digitos.slice(2) : digitos;
  return digitos;
}

/** (11) 99999-9999, o formato do pior caso de {whatsapp}. */
export function formatarTelefoneVisivel(e164: string): string {
  const n = formatarTelefone(e164, 'nacional');
  const ddd = n.slice(0, 2);
  const resto = n.slice(2);
  const corte = resto.length - 4;
  return `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

/** R$ 1.234,56 com espaço comum: o espaço inquebrável do Intl não é GSM-7. */
export function formatarMoeda(valor: number): string {
  const [inteiro, centavos] = Math.abs(valor).toFixed(2).split('.') as [string, string];
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${valor < 0 ? '-' : ''}R$ ${milhar},${centavos}`;
}

/** AAAA-MM-DD → dd/mm (pior caso de {data_limite}: 31/12). */
export function formatarDataCurta(iso: string): string {
  const [, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}`;
}

/** Últimos 5 dígitos do documento no formato do pior caso de {cpf_final} (999-99). */
export function cpfFinal(documento: string): string {
  const d = documento.replace(/\D/g, '').slice(-5);
  return `${d.slice(0, 3)}-${d.slice(3)}`;
}

// ---------------------------------------------------------------------------
// Merge e recontagem por linha (doc 05 §3.4, DF-01)
// ---------------------------------------------------------------------------

const MARCADOR = /\{([a-z0-9_]+)\}/g;

/** Substitui os marcadores. Valores são transliterados (sem acento); o texto aprovado não muda. */
export function mesclarTexto(
  modelo: string,
  valores: Readonly<Record<string, string | null | undefined>>,
): { texto: string; semValor: string[] } {
  const semValor = new Set<string>();
  const texto = modelo.replace(MARCADOR, (bruto, nome: string) => {
    const v = valores[nome];
    if (v === undefined || v === null || v === '') {
      semValor.add(nome);
      return bruto;
    }
    return transliterarPtBr(v);
  });
  return { texto, semValor: [...semValor] };
}

/** Marcadores usados no texto (para saber se precisa decifrar o CPF, rodar o WhatsApp etc.). */
export function marcadoresDoTexto(modelo: string): Set<string> {
  return new Set([...modelo.matchAll(MARCADOR)].map((m) => m[1]!));
}

/** Recontagem da mensagem JÁ mesclada. Linha que estoura vai para exceção, nunca é cortada. */
export function avaliarMensagem(texto: string): {
  motivo: Extract<MotivoExcecao, 'acima_do_limite' | 'caractere_invalido'> | null;
  unidades: number;
} {
  const v = validarSmsDf01(texto, { valores: {} });
  const unidades = v.analise.unidades;
  if (v.problemas.some((p) => p.status === 'CARACTERE INVÁLIDO' || p.status === 'MARCADOR SOBRANDO'))
    return { motivo: 'caractere_invalido', unidades };
  if (v.problemas.some((p) => p.status === 'ACIMA DO LIMITE')) return { motivo: 'acima_do_limite', unidades };
  return { motivo: null, unidades };
}

// ---------------------------------------------------------------------------
// A/B estratificado (doc 05 §3.5) e rodízio de WhatsApp (DF-06)
// ---------------------------------------------------------------------------

/** PRNG determinístico (mulberry32) a partir de uma semente em texto: o sorteio é reproduzível. */
export function geradorAleatorio(semente: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < semente.length; i++) h = Math.imul(h ^ semente.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Aleatorização em blocos por estrato: a cada k linhas de um estrato, cada variação sai uma vez, em ordem
 * sorteada. Funciona em streaming e garante partes iguais (diferença máxima 1) em cada estrato.
 */
export function criarDistribuidorAB(rotulos: readonly string[], semente: string) {
  if (rotulos.length === 0) throw new Error('Sem variações.');
  const aleatorio = geradorAleatorio(semente);
  const blocos = new Map<string, string[]>();
  const embaralhar = () => {
    const b = [...rotulos];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(aleatorio() * (i + 1));
      [b[i], b[j]] = [b[j]!, b[i]!];
    }
    return b;
  };
  return {
    atribuir(estrato: string | null): string {
      const chave = estrato ?? '';
      let bloco = blocos.get(chave);
      if (!bloco || bloco.length === 0) {
        bloco = embaralhar();
        blocos.set(chave, bloco);
      }
      return bloco.shift()!;
    },
  };
}

/** Rodízio em partes iguais, na ordem cadastrada. */
export function criarRodizio<T>(itens: readonly T[]) {
  let i = 0;
  return {
    proximo(): T | null {
      if (itens.length === 0) return null;
      const v = itens[i % itens.length]!;
      i++;
      return v;
    },
  };
}

// ---------------------------------------------------------------------------
// CSV do perfil
// ---------------------------------------------------------------------------

/** Começo de célula que o Excel/LibreOffice interpreta como fórmula (CSV injection). */
const INICIO_FORMULA = /^[=+\-@\t\r]/;

/**
 * Uma linha CSV terminada em CRLF. Aspas só quando precisa. Células que começariam fórmula ganham
 * apóstrofo, exceto as colunas indicadas em `semProtecao` (ex.: telefone E.164 com +).
 */
export function linhaCsv(
  valores: readonly string[],
  delimitador: string,
  opcoes: { semProtecao?: readonly number[] } = {},
): string {
  const livres = new Set(opcoes.semProtecao ?? []);
  const celulas = valores.map((bruto, i) => {
    let v = bruto;
    if (!livres.has(i) && INICIO_FORMULA.test(v)) v = `'${v}`;
    return v.includes(delimitador) || v.includes('"') || v.includes('\n') || v.includes('\r')
      ? `"${v.replace(/"/g, '""')}"`
      : v;
  });
  return `${celulas.join(delimitador)}\r\n`;
}

/**
 * {codacao}_{carteira}_{fase}_{codmodelo}_{data}_{seq} (ou {credor}_{acao}_{data}_{parte}) → nome seguro: sem
 * acento, sem barra, sem espaço. O "_" dentro de um VALOR vira "-", para o nome continuar separável por "_"
 * na volta (o Kolmeya devolve o nome do arquivo como nome do job). {parte} é sinônimo de {seq}.
 */
export function nomeArquivo(
  modelo: string,
  variaveis: Readonly<Record<string, string>>,
  extensao: string,
  opcoes: { maiusculas?: boolean } = {},
): string {
  const limpo = (s: string) =>
    transliterarPtBr(s)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  const valor = (nome: string) =>
    limpo((variaveis[nome] ?? (nome === 'parte' ? variaveis.seq : nome === 'seq' ? variaveis.parte : '') ?? '').replace(/_/g, '-'));
  const base = limpo(modelo.replace(/\{([a-z]+)\}/g, (_m, nome: string) => valor(nome))).slice(0, 150) || 'mailing';
  return `${opcoes.maiusculas ? base.toUpperCase() : base}.${extensao}`;
}

/** Cabeçalhos limpos e únicos: vazio vira coluna_N; repetido ganha _2, _3… (o "produto" duplicado do Kolmeya). */
export function normalizarCabecalhosRetorno(brutos: readonly unknown[]): string[] {
  const vistos = new Map<string, number>();
  return brutos.map((b, i) => {
    let nome = String(b ?? '').replace(/\s+/g, ' ').trim() || `coluna_${i + 1}`;
    const chave = nome.toLowerCase();
    const n = (vistos.get(chave) ?? 0) + 1;
    vistos.set(chave, n);
    if (n > 1) nome = `${nome}_${n}`;
    return nome;
  });
}

export function codificar(texto: string, codificacao: 'utf8' | 'latin1'): Buffer {
  return Buffer.from(texto, codificacao);
}

// ---------------------------------------------------------------------------
// Retorno da plataforma (doc 05 §5)
// ---------------------------------------------------------------------------

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "SAIR" e afins: a resposta começa com o pedido de saída, ou pede explicitamente para não receber mais. */
const OPT_OUT =
  /^(sair|pare|parar|stop|cancelar|cancela|descadastrar|descadastre|remover|remova|bloquear)\b|\bnao quero (mais|receber)\b|\bnao me (mande|envie)\b/;

export function ehOptOut(resposta: string | null | undefined): boolean {
  return Boolean(resposta) && OPT_OUT.test(semAcento(resposta!));
}

/** Status + resposta da plataforma → evento. Opt-out vence qualquer status; resposta sem status também conta. */
export function normalizarEvento(
  status: string | null | undefined,
  resposta: string | null | undefined,
): EventoRetorno | null {
  if (ehOptOut(resposta)) return 'opt_out';
  if (resposta && semAcento(resposta)) return 'resposta';
  const s = semAcento(status ?? '');
  if (!s) return null;
  for (const [evento, valores] of Object.entries(VALORES_RETORNO_PADRAO) as [
    EventoRetorno,
    readonly string[],
  ][]) {
    if (valores.includes(s)) return evento;
  }
  if (s === 'sair' || s === 'opt out' || s === 'optout') return 'opt_out';
  if (s === 'resposta' || s === 'respondeu') return 'resposta';
  return null;
}

export * from './kolmeya';
