import { describe, expect, it } from 'vitest';
import { prepararConsulta, substituirParametros } from '../src/index';
import type { DefinicaoParametro } from '@crm/contracts';

const def = (nome: string, tipo: DefinicaoParametro['tipo'], extra: Partial<DefinicaoParametro> = {}): DefinicaoParametro => ({
  nome,
  tipo,
  obrigatorio: true,
  padrao: null,
  ...extra,
});

describe('substituirParametros (léxico, respeita strings, comentários e ::cast)', () => {
  it('postgresql: :nome → $n, reaproveitando o índice de nomes repetidos', () => {
    const r = substituirParametros('SELECT a FROM t WHERE b = :x AND c = :y OR d = :x', 'postgresql');
    expect(r.texto).toBe('SELECT a FROM t WHERE b = $1 AND c = $2 OR d = $1');
    expect(r.ordem).toEqual(['x', 'y']);
  });

  it('sqlserver: :nome → @nome', () => {
    expect(substituirParametros('SELECT a FROM t WHERE b = :credor', 'sqlserver').texto).toBe('SELECT a FROM t WHERE b = @credor');
  });

  it('não confunde ::cast com parâmetro', () => {
    expect(substituirParametros('SELECT a::text AS a FROM t WHERE d >= :ref::date', 'postgresql').texto).toBe(
      'SELECT a::text AS a FROM t WHERE d >= $1::date',
    );
  });

  it('ignora :nome dentro de string, identificador entre aspas e comentários', () => {
    const sql = `SELECT ':x' AS a, "col:x" AS b FROM t -- :x\n/* :x */ WHERE e = :y`;
    const r = substituirParametros(sql, 'postgresql');
    expect(r.ordem).toEqual(['y']);
    expect(r.texto).toContain("':x'");
    expect(r.texto).toContain('-- :x');
    expect(r.texto.endsWith('e = $1')).toBe(true);
  });

  it('sqlserver: ignora :nome dentro de [colchetes]', () => {
    expect(substituirParametros('SELECT [c:x] AS c FROM t WHERE e = :y', 'sqlserver').ordem).toEqual(['y']);
  });

  it("respeita aspas escapadas ('') e dollar-quoting do PostgreSQL", () => {
    const r = substituirParametros("SELECT 'it''s :x' AS a, $$ :x $$ AS b FROM t WHERE c = :y", 'postgresql');
    expect(r.ordem).toEqual(['y']);
  });
});

describe('prepararConsulta (validação + tipos dos parâmetros)', () => {
  const sql = 'SELECT contrato, cpf FROM carteira WHERE credor = :credor AND dias >= :atraso_min AND vencimento >= :data_ref';
  const defs = [def('credor', 'texto'), def('atraso_min', 'inteiro', { padrao: 30 }), def('data_ref', 'data')];

  it('postgresql: devolve texto posicional e valores tipados na ordem', () => {
    const r = prepararConsulta(sql, 'postgresql', defs, { credor: 'Credor Ficticio', data_ref: '2026-11-27' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.texto).toContain('credor = $1 AND dias >= $2 AND vencimento >= $3');
    expect(r.valores).toEqual(['Credor Ficticio', 30, '2026-11-27']);
  });

  it('sqlserver: devolve valores nomeados', () => {
    const r = prepararConsulta(sql, 'sqlserver', defs, { credor: 'Credor Ficticio', atraso_min: '45', data_ref: '2026-11-27' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.nomeados).toEqual({ credor: 'Credor Ficticio', atraso_min: 45, data_ref: '2026-11-27' });
  });

  it('SQL inválido não é preparado', () => {
    const r = prepararConsulta('DELETE FROM t', 'postgresql', [], {});
    expect(r.ok).toBe(false);
  });

  it('parâmetro usado no SQL e não declarado → erro', () => {
    const r = prepararConsulta('SELECT a FROM t WHERE b = :nao_declarado', 'postgresql', [], {});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros.map((e) => e.codigo)).toContain('parametro_nao_declarado');
  });

  it('parâmetro obrigatório sem valor e sem padrão → erro', () => {
    const r = prepararConsulta(sql, 'postgresql', defs, { data_ref: '2026-11-27' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros.map((e) => e.codigo)).toContain('parametro_ausente');
  });

  it.each([
    ['inteiro', 'abc'],
    ['inteiro', 1.5],
    ['decimal', 'x'],
    ['data', '27/11/2026'],
    ['data', '2026-02-30'],
    ['booleano', 'talvez'],
  ] as const)('tipo %s rejeita %s', (tipo, valor) => {
    const r = prepararConsulta('SELECT a FROM t WHERE b = :p', 'postgresql', [def('p', tipo)], { p: valor });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros.map((e) => e.codigo)).toContain('parametro_tipo');
  });

  it('valor de texto com aspas e "; DROP" é só um valor (vai como parâmetro, nunca concatenado)', () => {
    const r = prepararConsulta('SELECT a FROM t WHERE b = :p', 'postgresql', [def('p', 'texto')], { p: "x'; DROP TABLE t; --" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.texto).toBe('SELECT a FROM t WHERE b = $1');
    expect(r.valores).toEqual(["x'; DROP TABLE t; --"]);
  });
});
