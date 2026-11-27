import type { DefinicaoParametro, Dialeto, TipoParametro, ValoresParametros } from '@crm/contracts';

export interface Substituicao {
  /** SQL com `:nome` trocado por `$n` (PostgreSQL) ou `@nome` (SQL Server). */
  texto: string;
  /** Nomes na ordem da primeira aparição (= ordem dos `$n`). */
  ordem: string[];
}

const INICIO_NOME = /[A-Za-z_]/;
const RESTO_NOME = /[A-Za-z0-9_]/;

/**
 * Troca parâmetros nomeados por marcadores do driver com um analisador léxico:
 * ignora strings ('…', E'…', $tag$…$tag$), identificadores ("…", […]) e comentários (--, /* *\/),
 * e não confunde `::tipo` (cast do PostgreSQL) com parâmetro.
 * Valores NUNCA são concatenados: vão separados para o driver.
 */
export function substituirParametros(sql: string, dialeto: Dialeto): Substituicao {
  const ordem: string[] = [];
  let saida = '';
  let i = 0;
  const n = sql.length;

  const copiarAte = (fim: number) => {
    saida += sql.slice(i, fim);
    i = fim;
  };

  while (i < n) {
    const c = sql[i]!;
    const prox = sql[i + 1];

    // Comentário de linha
    if (c === '-' && prox === '-') {
      const fim = sql.indexOf('\n', i);
      copiarAte(fim === -1 ? n : fim);
      continue;
    }
    // Comentário de bloco (aninhável no PostgreSQL)
    if (c === '/' && prox === '*') {
      let j = i + 2;
      let profundidade = 1;
      while (j < n && profundidade > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*' && dialeto === 'postgresql') {
          profundidade++;
          j += 2;
        } else if (sql[j] === '*' && sql[j + 1] === '/') {
          profundidade--;
          j += 2;
        } else j++;
      }
      copiarAte(j);
      continue;
    }
    // String com aspas simples ('' escapa; E'…' aceita barra invertida no PostgreSQL)
    if (c === "'") {
      const comBarra = dialeto === 'postgresql' && i > 0 && /[Ee]/.test(sql[i - 1]!) && (i < 2 || !RESTO_NOME.test(sql[i - 2]!));
      let j = i + 1;
      while (j < n) {
        if (comBarra && sql[j] === '\\') {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      copiarAte(j);
      continue;
    }
    // Identificador com aspas duplas
    if (c === '"') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      copiarAte(j);
      continue;
    }
    // Identificador com colchetes (SQL Server)
    if (c === '[' && dialeto === 'sqlserver') {
      const fim = sql.indexOf(']', i + 1);
      copiarAte(fim === -1 ? n : fim + 1);
      continue;
    }
    // Dollar-quoting do PostgreSQL: $$…$$ ou $tag$…$tag$
    if (c === '$' && dialeto === 'postgresql') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const fim = sql.indexOf(tag, i + tag.length);
        copiarAte(fim === -1 ? n : fim + tag.length);
        continue;
      }
    }
    // Cast :: — copia os dois-pontos juntos
    if (c === ':' && prox === ':') {
      copiarAte(i + 2);
      continue;
    }
    // Parâmetro nomeado
    if (c === ':' && prox !== undefined && INICIO_NOME.test(prox) && (i === 0 || sql[i - 1] !== ':')) {
      let j = i + 1;
      while (j < n && RESTO_NOME.test(sql[j]!)) j++;
      const nome = sql.slice(i + 1, j);
      let indice = ordem.indexOf(nome);
      if (indice === -1) {
        ordem.push(nome);
        indice = ordem.length - 1;
      }
      saida += dialeto === 'postgresql' ? `$${indice + 1}` : `@${nome}`;
      i = j;
      continue;
    }
    saida += c;
    i++;
  }
  return { texto: saida, ordem };
}

export type ValorParametro = string | number | boolean | null;

export interface ErroParametro {
  codigo: 'parametro_nao_declarado' | 'parametro_ausente' | 'parametro_tipo';
  mensagem: string;
}

function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(a, me - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === me - 1 && dt.getUTCDate() === d;
}

/** Converte um valor recebido (JSON/formulário) para o tipo declarado. `undefined` = inválido. */
export function converterValor(tipo: TipoParametro, valor: string | number | boolean): ValorParametro | undefined {
  switch (tipo) {
    case 'texto': {
      const s = String(valor);
      return s.length <= 500 ? s : undefined;
    }
    case 'inteiro': {
      if (typeof valor === 'number') return Number.isSafeInteger(valor) ? valor : undefined;
      if (typeof valor === 'string' && /^-?\d{1,15}$/.test(valor.trim())) return Number(valor.trim());
      return undefined;
    }
    case 'decimal': {
      if (typeof valor === 'number') return Number.isFinite(valor) ? valor : undefined;
      if (typeof valor === 'string' && /^-?\d{1,15}([.,]\d{1,6})?$/.test(valor.trim())) return Number(valor.trim().replace(',', '.'));
      return undefined;
    }
    case 'data':
      return typeof valor === 'string' && dataValida(valor.trim()) ? valor.trim() : undefined;
    case 'booleano': {
      if (typeof valor === 'boolean') return valor;
      const s = String(valor).trim().toLowerCase();
      if (['true', 'sim', '1'].includes(s)) return true;
      if (['false', 'nao', 'não', '0'].includes(s)) return false;
      return undefined;
    }
  }
}

/** Resolve os valores dos parâmetros usados no SQL a partir das definições do segmento. */
export function resolverParametros(
  usados: string[],
  definicoes: DefinicaoParametro[],
  valores: ValoresParametros,
): { ok: true; valores: Record<string, ValorParametro>; tipos: Record<string, TipoParametro> } | { ok: false; erros: ErroParametro[] } {
  const erros: ErroParametro[] = [];
  const resolvidos: Record<string, ValorParametro> = {};
  const tipos: Record<string, TipoParametro> = {};
  for (const nome of usados) {
    const def = definicoes.find((d) => d.nome === nome);
    if (!def) {
      erros.push({ codigo: 'parametro_nao_declarado', mensagem: `O parâmetro :${nome} é usado no SQL mas não foi declarado.` });
      continue;
    }
    tipos[nome] = def.tipo;
    const bruto = valores[nome];
    const vazio = bruto === undefined || bruto === null || bruto === '';
    if (vazio) {
      if (def.padrao !== null && def.padrao !== undefined) {
        const v = converterValor(def.tipo, def.padrao);
        if (v === undefined) erros.push({ codigo: 'parametro_tipo', mensagem: `O padrão de :${nome} não é do tipo ${def.tipo}.` });
        else resolvidos[nome] = v;
      } else if (def.obrigatorio) {
        erros.push({ codigo: 'parametro_ausente', mensagem: `Informe o valor de :${nome}.` });
      } else {
        resolvidos[nome] = null;
      }
      continue;
    }
    const v = converterValor(def.tipo, bruto);
    if (v === undefined) erros.push({ codigo: 'parametro_tipo', mensagem: `O valor de :${nome} não é do tipo ${def.tipo}.` });
    else resolvidos[nome] = v;
  }
  return erros.length ? { ok: false, erros } : { ok: true, valores: resolvidos, tipos };
}
