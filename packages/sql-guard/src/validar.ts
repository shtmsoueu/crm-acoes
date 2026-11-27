import nodeSqlParser from 'node-sql-parser';
import type { Dialeto } from '@crm/contracts';
import { substituirParametros } from './parametros';

export type DialetoSql = Dialeto;

export interface ErroSql {
  codigo:
    | 'vazio'
    | 'muito_longo'
    | 'sintaxe'
    | 'multiplas_instrucoes'
    | 'nao_select'
    | 'instrucao_proibida'
    | 'select_into'
    | 'clausula_for'
    | 'bloqueio_linhas'
    | 'funcao_proibida'
    | 'variavel_nao_permitida'
    | 'select_asterisco'
    | 'coluna_sem_alias'
    | 'coluna_duplicada'
    | 'parametros_inconsistentes';
  mensagem: string;
}

export interface ResultadoValidacao {
  ok: boolean;
  erros: ErroSql[];
  /** Parâmetros nomeados (`:nome`) na ordem da primeira aparição. */
  parametros: string[];
  /** Nomes das colunas de saída (para o mapeamento canônico). */
  colunas: string[];
}

export const TAMANHO_MAXIMO_SQL = 20_000;

const BANCO_DO_PARSER: Record<DialetoSql, string> = { postgresql: 'postgresql', sqlserver: 'transactsql' };

/** Tipos de instrução que nunca podem aparecer, nem aninhados. */
const INSTRUCOES_PROIBIDAS = new Set([
  'insert',
  'update',
  'delete',
  'replace',
  'create',
  'drop',
  'alter',
  'truncate',
  'rename',
  'exec',
  'execute',
  'call',
  'merge',
  'grant',
  'revoke',
  'lock',
  'use',
  'set',
  'declare',
  'show',
  'desc',
  'load_data',
  'transaction',
]);

/** Funções com efeito colateral, acesso a arquivo/rede ou bloqueio. Nome sem schema, minúsculo. */
const FUNCOES_PROIBIDAS = new Set([
  'pg_sleep',
  'pg_sleep_for',
  'pg_sleep_until',
  'pg_terminate_backend',
  'pg_cancel_backend',
  'pg_reload_conf',
  'pg_rotate_logfile',
  'pg_switch_wal',
  'pg_promote',
  'pg_notify',
  'set_config',
  'pg_read_file',
  'pg_read_binary_file',
  'pg_ls_dir',
  'pg_stat_file',
  'nextval',
  'setval',
  'query_to_xml',
  'query_to_json',
  'openrowset',
  'openquery',
  'opendatasource',
  'openxml',
]);
const PREFIXOS_PROIBIDOS = ['dblink', 'lo_', 'pg_advisory', 'pg_try_advisory', 'pg_create_', 'pg_drop_', 'pg_logical_', 'pg_replication_', 'xp_', 'sp_'];

function funcaoProibida(nome: string): boolean {
  const n = nome.toLowerCase();
  return FUNCOES_PROIBIDAS.has(n) || PREFIXOS_PROIBIDOS.some((p) => n.startsWith(p));
}

type No = Record<string, unknown>;
const ehNo = (v: unknown): v is No => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Nome final de uma função no AST do node-sql-parser (`{name: [{value}]}`, string, ou `{name: 'x'}`). */
function nomeFuncao(no: No): string | null {
  const nome = no.name;
  if (typeof nome === 'string') return nome;
  if (ehNo(nome)) {
    const partes = nome.name;
    if (Array.isArray(partes) && partes.length > 0) {
      const ultima = partes[partes.length - 1] as unknown;
      if (ehNo(ultima) && typeof ultima.value === 'string') return ultima.value;
    }
    if (typeof nome.value === 'string') return nome.value;
  }
  return null;
}

/** Nome de uma coluna referenciada (`column: 'x'` ou `column: {expr: {value: 'x'}}`). */
function nomeColuna(ref: No): string | null {
  const c = ref.column;
  if (typeof c === 'string') return c;
  if (ehNo(c) && ehNo(c.expr) && typeof c.expr.value === 'string') return c.expr.value;
  return null;
}

function nomeAlias(as: unknown): string | null {
  if (typeof as === 'string') return as;
  if (ehNo(as) && typeof as.value === 'string') return as.value;
  return null;
}

function mensagemSintaxe(erro: unknown): string {
  const loc = ehNo(erro) && ehNo(erro.location) && ehNo(erro.location.start) ? erro.location.start : null;
  // Nunca ecoar o trecho do SQL: pode conter CPF ou outro dado digitado no filtro.
  return loc ? `Não foi possível interpretar o SQL (linha ${String(loc.line)}, coluna ${String(loc.column)}).` : 'Não foi possível interpretar o SQL.';
}

const parser = new nodeSqlParser.Parser();

/**
 * Valida um SQL de segmento usando o parser do dialeto (não regex).
 * Aceita uma única instrução SELECT (com ou sem WITH). Falha fechada: o que não interpreta, recusa.
 */
export function validarSql(sql: string, dialeto: DialetoSql): ResultadoValidacao {
  const erros: ErroSql[] = [];
  const falha = (codigo: ErroSql['codigo'], mensagem: string): ResultadoValidacao => ({
    ok: false,
    erros: [{ codigo, mensagem }],
    parametros: [],
    colunas: [],
  });

  if (sql.length > TAMANHO_MAXIMO_SQL) return falha('muito_longo', `O SQL passa de ${TAMANHO_MAXIMO_SQL} caracteres.`);
  if (sql.trim() === '') return falha('vazio', 'Escreva uma consulta SELECT.');

  let ast: unknown;
  try {
    ast = parser.astify(sql, { database: BANCO_DO_PARSER[dialeto] });
  } catch (erro) {
    return falha('sintaxe', mensagemSintaxe(erro));
  }

  const instrucoes = (Array.isArray(ast) ? ast : [ast]).filter(ehNo);
  if (instrucoes.length === 0) return falha('vazio', 'Escreva uma consulta SELECT.');
  if (instrucoes.length > 1) {
    return falha('multiplas_instrucoes', 'Envie uma única consulta. Mais de uma instrução não é permitida.');
  }
  const raiz = instrucoes[0]!;
  if (raiz.type !== 'select') {
    return falha('nao_select', 'Só consultas de leitura (SELECT ou WITH … SELECT) são permitidas.');
  }

  const parametros: string[] = [];
  const marcar = (codigo: ErroSql['codigo'], mensagem: string) => {
    if (!erros.some((e) => e.codigo === codigo && e.mensagem === mensagem)) erros.push({ codigo, mensagem });
  };

  const visitar = (valor: unknown): void => {
    if (Array.isArray(valor)) {
      for (const item of valor) visitar(item);
      return;
    }
    if (!ehNo(valor)) return;
    const tipo = typeof valor.type === 'string' ? valor.type.toLowerCase() : null;

    if (tipo && INSTRUCOES_PROIBIDAS.has(tipo)) marcar('instrucao_proibida', `Instrução ${tipo.toUpperCase()} não é permitida.`);
    // Subconsulta embrulhada: { tableList, columnList, ast }
    if (ehNo(valor.ast) && valor.ast.type !== 'select') marcar('nao_select', 'Subconsultas também precisam ser SELECT.');

    if (tipo === 'select') {
      const into = valor.into;
      if (ehNo(into) && (into.position != null || into.expr != null)) {
        marcar('select_into', 'SELECT … INTO cria tabela e não é permitido.');
      }
      if (valor.for != null) marcar('clausula_for', 'Cláusulas FOR (XML, JSON, UPDATE) não são permitidas.');
      if (valor.locking_read != null) marcar('bloqueio_linhas', 'Travas de linha (FOR UPDATE/SHARE) não são permitidas.');
    }
    if (tipo === 'function' || tipo === 'aggr_func') {
      const nome = nomeFuncao(valor);
      if (nome && funcaoProibida(nome)) marcar('funcao_proibida', `A função ${nome.toLowerCase()} não é permitida.`);
    }
    const refVariavel = tipo === 'column_ref' && (nomeColuna(valor) ?? '').startsWith('@');
    if (tipo === 'var' || refVariavel) {
      marcar('variavel_nao_permitida', 'Variáveis (@x, $1) não são permitidas. Use parâmetros nomeados, como :credor.');
    }
    if (tipo === 'column_ref' && nomeColuna(valor) === '*') {
      marcar('select_asterisco', 'SELECT * não é permitido (LGPD: mínimo necessário). Liste as colunas.');
    }
    if (tipo === 'param' && typeof valor.value === 'string' && !parametros.includes(valor.value)) {
      parametros.push(valor.value);
    }
    for (const [k, v] of Object.entries(valor)) {
      if (k === 'tableList' || k === 'columnList') continue;
      visitar(v);
    }
  };
  visitar(raiz);

  // Colunas de saída da consulta principal.
  const colunas: string[] = [];
  const itens = Array.isArray(raiz.columns) ? raiz.columns : [];
  for (const item of itens) {
    if (!ehNo(item)) continue;
    const alias = nomeAlias(item.as);
    const expr = ehNo(item.expr) ? item.expr : null;
    let nome = alias;
    if (!nome && expr?.type === 'column_ref') nome = nomeColuna(expr);
    if (nome === '*') continue; // já marcado como select_asterisco
    if (!nome) {
      marcar('coluna_sem_alias', 'Toda expressão calculada precisa de um alias (… AS nome) para ser mapeada.');
      continue;
    }
    if (colunas.some((c) => c.toLowerCase() === nome!.toLowerCase())) {
      marcar('coluna_duplicada', `A coluna "${nome}" aparece mais de uma vez. Use aliases diferentes.`);
      continue;
    }
    colunas.push(nome);
  }

  // Defesa em profundidade: o léxico que fará a substituição precisa enxergar os mesmos parâmetros.
  if (erros.length === 0) {
    const lexico = substituirParametros(sql, dialeto).ordem;
    const iguais = lexico.length === parametros.length && lexico.every((p) => parametros.includes(p));
    if (!iguais) marcar('parametros_inconsistentes', 'Não foi possível identificar os parâmetros com segurança.');
  }

  return { ok: erros.length === 0, erros, parametros, colunas };
}
