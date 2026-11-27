import type { DefinicaoParametro, Dialeto, TipoParametro, ValoresParametros } from '@crm/contracts';
import { resolverParametros, substituirParametros, type ErroParametro, type ValorParametro } from './parametros';
import { validarSql, type ErroSql } from './validar';

export { converterValor, resolverParametros, substituirParametros, type ErroParametro, type Substituicao, type ValorParametro } from './parametros';
export { TAMANHO_MAXIMO_SQL, validarSql, type DialetoSql, type ErroSql, type ResultadoValidacao } from './validar';

export type ConsultaPreparada =
  | {
      ok: true;
      /** SQL pronto para o driver (marcadores $n ou @nome). */
      texto: string;
      /** PostgreSQL: valores na ordem de $1..$n. */
      valores: ValorParametro[];
      /** SQL Server: valores por nome. */
      nomeados: Record<string, ValorParametro>;
      tipos: Record<string, TipoParametro>;
      colunas: string[];
    }
  | { ok: false; erros: (ErroSql | ErroParametro)[] };

/** Valida o SQL e prepara texto + valores tipados para o driver. Nada é executado aqui. */
export function prepararConsulta(
  sql: string,
  dialeto: Dialeto,
  definicoes: DefinicaoParametro[],
  valores: ValoresParametros,
): ConsultaPreparada {
  const validacao = validarSql(sql, dialeto);
  if (!validacao.ok) return { ok: false, erros: validacao.erros };
  const { texto, ordem } = substituirParametros(sql, dialeto);
  const resolvidos = resolverParametros(ordem, definicoes, valores);
  if (!resolvidos.ok) return { ok: false, erros: resolvidos.erros };
  return {
    ok: true,
    texto,
    valores: ordem.map((nome) => resolvidos.valores[nome] ?? null),
    nomeados: resolvidos.valores,
    tipos: resolvidos.tipos,
    colunas: validacao.colunas,
  };
}
