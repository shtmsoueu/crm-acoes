/**
 * Leitura e resolução de docs/11-design-tokens.json (DT-01).
 * O arquivo de tokens é a ÚNICA fonte de cores, tipografia, raios e espaços:
 * nada aqui define valor visual, só transforma o que vem de lá.
 */

export type TokenBruto = string | number | boolean | null | TokenBruto[] | { [k: string]: TokenBruto };
export type ArquivoTokens = { [k: string]: TokenBruto };

const REFERENCIA = /^\{([^}]+)\}$/;

function pegar(raiz: ArquivoTokens, caminho: string): TokenBruto {
  let atual: TokenBruto = raiz;
  for (const parte of caminho.split('.')) {
    if (atual === null || typeof atual !== 'object' || Array.isArray(atual) || !(parte in atual)) {
      throw new Error(`Token não encontrado: {${caminho}}`);
    }
    atual = (atual as Record<string, TokenBruto>)[parte] as TokenBruto;
  }
  return atual;
}

/** Resolve referências `{primitivo.neutro.tinta}` recursivamente (com detecção de ciclo). */
export function resolverTokens(raiz: ArquivoTokens): ArquivoTokens {
  const resolver = (valor: TokenBruto, pilha: string[]): TokenBruto => {
    if (typeof valor === 'string') {
      const m = REFERENCIA.exec(valor);
      if (!m) return valor;
      const caminho = m[1] as string;
      if (pilha.includes(caminho)) throw new Error(`Referência circular: ${[...pilha, caminho].join(' → ')}`);
      return resolver(pegar(raiz, caminho), [...pilha, caminho]);
    }
    if (Array.isArray(valor)) return valor.map((v) => resolver(v, pilha));
    if (valor !== null && typeof valor === 'object') {
      return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, resolver(v, pilha)]));
    }
    return valor;
  };
  return resolver(raiz, []) as ArquivoTokens;
}

/** Obtém um valor já resolvido por caminho com pontos. */
export function token(resolvido: ArquivoTokens, caminho: string): string {
  const v = pegar(resolvido, caminho);
  if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`Token ${caminho} não é valor folha`);
  return String(v);
}

const PREFIXO = '--crm';

const px = (n: TokenBruto) => (typeof n === 'number' ? `${n}px` : String(n));

function folhas(obj: TokenBruto, prefixo: string, saida: Record<string, string>, transformar = (v: TokenBruto) => String(v)) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return;
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || k === 'regras') continue;
    const nome = `${prefixo}-${k}`;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) folhas(v, nome, saida, transformar);
    else if (typeof v === 'string' || typeof v === 'number') saida[nome] = transformar(v);
  }
}

/**
 * Variáveis CSS do SHELL do produto. A coleção `credor` fica de fora de propósito (DV-08):
 * cor de credor nunca vira variável global que controles possam consumir.
 */
export function variaveisCss(resolvido: ArquivoTokens): Record<string, string> {
  const v: Record<string, string> = {};
  const g = (c: string) => pegar(resolvido, c);

  folhas(g('primitivo.neutro'), `${PREFIXO}-neutro`, v);
  folhas(g('primitivo.fase'), `${PREFIXO}-fase`, v);
  folhas(g('primitivo.estado'), `${PREFIXO}-estado`, v);
  folhas(g('primitivo.canal-fundo'), `${PREFIXO}-canal`, v);
  folhas(g('primitivo.carteira'), `${PREFIXO}-carteira`, v);

  folhas(g('semantico.texto'), `${PREFIXO}-texto`, v);
  folhas(g('semantico.superficie'), `${PREFIXO}-superficie`, v);
  folhas(g('semantico.acao'), `${PREFIXO}-acao`, v);
  folhas(g('semantico.fase-texto'), `${PREFIXO}-fase-texto`, v);

  const tipo = g('tipografia') as Record<string, TokenBruto>;
  const familia = tipo.familia as Record<string, TokenBruto>;
  const fallback = (familia.fallback as string[]).map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ');
  const emailStack = (familia.email as string[]).join(', ');
  v[`${PREFIXO}-fonte-produto`] = `"${familia.produto}", ${fallback}`;
  v[`${PREFIXO}-fonte-titulos`] = `"${familia.titulos}", "${familia.produto}", ${fallback}`;
  v[`${PREFIXO}-fonte-email`] = emailStack;
  folhas(tipo.pesos as TokenBruto, `${PREFIXO}-peso`, v);
  folhas(tipo['escala-px'] as TokenBruto, `${PREFIXO}-fs`, v, px);

  folhas(g('forma.raio-px'), `${PREFIXO}-raio`, v, px);
  v[`${PREFIXO}-borda`] = px(g('forma.borda-px'));
  v[`${PREFIXO}-faixa-credor`] = px(g('forma.faixa-contexto-credor-px'));
  folhas(g('espaco-px'), `${PREFIXO}-esp`, v, px);
  folhas(g('elevacao'), `${PREFIXO}-elevacao`, v);

  const comp = g('componente') as Record<string, Record<string, TokenBruto>>;
  v[`${PREFIXO}-botao-altura`] = px(comp['botao-primario']?.altura ?? 40);
  v[`${PREFIXO}-botao-padding-x`] = px(comp['botao-primario']?.['padding-x'] ?? 16);
  v[`${PREFIXO}-campo-altura`] = px(comp.campo?.altura ?? 40);
  // "11/700 caixa alta" → tamanho do selo de fase
  const fonteSelo = String(comp['selo-fase']?.fonte ?? '').split('/')[0];
  if (fonteSelo) v[`${PREFIXO}-selo-fs`] = px(Number(fonteSelo));
  return v;
}

export function gerarCss(variaveis: Record<string, string>): string {
  const linhas = Object.entries(variaveis).map(([k, val]) => `  ${k}: ${val};`);
  return `/* Gerado de docs/11-design-tokens.json — não edite à mão. */\n:root {\n${linhas.join('\n')}\n}\n`;
}

/** Preset Tailwind que aponta para as variáveis CSS (uma fonte só). */
export function presetTailwind(resolvido: ArquivoTokens) {
  const v = variaveisCss(resolvido);
  const ref = (nome: string) => `var(${PREFIXO}-${nome})`;
  const grupo = (prefixo: string) =>
    Object.fromEntries(
      Object.keys(v)
        .filter((k) => k.startsWith(`${PREFIXO}-${prefixo}-`))
        .map((k) => [k.slice(`${PREFIXO}-${prefixo}-`.length), `var(${k})`]),
    );
  const faseTexto = grupo('fase-texto');
  const fase = Object.fromEntries(Object.entries(grupo('fase')).filter(([k]) => !k.startsWith('texto-')));

  // DV-06: a escala de espaço do Tailwind é SUBSTITUÍDA (não estendida) pela base 4 dos tokens.
  // A chave segue o valor em px/4 (p-4 = 16 px), então p-5 (20 px) ou gap-2.5 (10 px) simplesmente não existem.
  const esp = grupo('esp');
  const spacing: Record<string, string> = { 0: '0px', px: '1px' };
  for (const [n, chave] of Object.entries(esp)) {
    const pxs = Number(String(v[`${PREFIXO}-esp-${n}`]).replace('px', ''));
    spacing[String(pxs / 4)] = chave;
  }

  return {
    theme: {
      spacing,
      extend: {
        colors: {
          tinta: ref('neutro-tinta'),
          apoio: ref('neutro-apoio'),
          linha: ref('neutro-linha'),
          fundo: ref('neutro-fundo'),
          'cinza-20': ref('neutro-cinza-20'),
          texto: grupo('texto'),
          superficie: grupo('superficie'),
          acao: { DEFAULT: ref('acao-fundo'), texto: ref('acao-texto') },
          fase,
          'fase-texto': faseTexto,
          estado: grupo('estado'),
          canal: grupo('canal'),
          carteira: grupo('carteira'),
        },
        fontFamily: {
          sans: [ref('fonte-produto')],
          display: [ref('fonte-titulos')],
        },
        fontSize: grupo('fs'),
        fontWeight: grupo('peso'),
        borderRadius: grupo('raio'),
        boxShadow: {
          foco: ref('acao-foco'),
          sobreposicao: ref('elevacao-sobreposicao'),
          menu: ref('elevacao-menu'),
        },
      },
    },
  };
}
