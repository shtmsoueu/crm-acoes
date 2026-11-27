import { describe, expect, it } from 'vitest';
import { validarSql, type DialetoSql } from '../src/index';

const AMBOS: DialetoSql[] = ['postgresql', 'sqlserver'];
const codigos = (sql: string, d: DialetoSql) => validarSql(sql, d).erros.map((e) => e.codigo);

describe('aceita consultas de leitura', () => {
  it.each(AMBOS)('%s: SELECT simples com colunas explícitas', (d) => {
    const r = validarSql('SELECT contrato, cpf, nome FROM carteira WHERE credor = :credor', d);
    expect(r).toMatchObject({ ok: true, erros: [], parametros: ['credor'], colunas: ['contrato', 'cpf', 'nome'] });
  });

  it.each(AMBOS)('%s: WITH (CTE) + subconsulta + UNION', (d) => {
    const r = validarSql(
      `WITH base AS (SELECT contrato, cpf FROM carteira WHERE dias_atraso >= :atraso_min)
       SELECT contrato, cpf FROM base WHERE cpf IN (SELECT cpf FROM ativos)
       UNION SELECT contrato, cpf FROM legado`,
      d,
    );
    expect(r.ok).toBe(true);
    expect(r.parametros).toEqual(['atraso_min']);
  });

  it.each(AMBOS)('%s: count(*) com alias é permitido (não é SELECT *)', (d) => {
    expect(validarSql('SELECT count(*) AS total FROM carteira', d).ok).toBe(true);
  });

  it.each(AMBOS)('%s: ponto e vírgula final e comentários são aceitos', (d) => {
    expect(validarSql('SELECT a FROM t /* ; DROP TABLE t */ -- fim\n;', d).ok).toBe(true);
  });

  it.each(AMBOS)('%s: ";" dentro de string não quebra em duas instruções', (d) => {
    expect(validarSql("SELECT 'a;b' AS x FROM t", d).ok).toBe(true);
  });

  it('sqlserver: TOP, [colchetes], WITH (NOLOCK) e OFFSET/FETCH', () => {
    const r = validarSql(
      'SELECT TOP 100 [c].[nome], c.cpf FROM dbo.carteira c WITH (NOLOCK) WHERE c.credor = :credor ORDER BY c.nome OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY',
      'sqlserver',
    );
    expect(r.ok).toBe(true);
    expect(r.colunas).toEqual(['nome', 'cpf']);
  });

  it('postgresql: ::cast, ILIKE, DISTINCT ON e parâmetro com cast', () => {
    const r = validarSql(
      "SELECT DISTINCT ON (cpf) cpf::text AS cpf, nome FROM carteira WHERE nome ILIKE '%a%' AND vencimento >= :data_ref::date",
      'postgresql',
    );
    expect(r.ok).toBe(true);
    expect(r.parametros).toEqual(['data_ref']);
    expect(r.colunas).toEqual(['cpf', 'nome']);
  });

  it('postgresql: identificador entre aspas vira nome de coluna sem aspas', () => {
    expect(validarSql('SELECT "Nome Completo" FROM t', 'postgresql').colunas).toEqual(['Nome Completo']);
  });

  it('parâmetro repetido aparece uma vez', () => {
    expect(validarSql('SELECT a FROM t WHERE b = :x OR c = :x', 'postgresql').parametros).toEqual(['x']);
  });
});

describe('rejeita escrita, DDL e execução (antes de chegar ao banco)', () => {
  const casos: [string, string][] = [
    ['INSERT', "INSERT INTO t (a) VALUES (1)"],
    ['UPDATE', "UPDATE t SET a = 1"],
    ['DELETE', 'DELETE FROM t'],
    ['DROP', 'DROP TABLE t'],
    ['TRUNCATE', 'TRUNCATE TABLE t'],
    ['ALTER', 'ALTER TABLE t ADD b int'],
    ['CREATE', 'CREATE TABLE x (a int)'],
    ['GRANT', 'GRANT SELECT ON t TO public'],
  ];
  for (const d of AMBOS) {
    it.each(casos)(`${d}: %s`, (_nome, sql) => {
      const r = validarSql(sql, d);
      expect(r.ok).toBe(false);
      expect(r.erros.length).toBeGreaterThan(0);
    });
  }

  it.each(AMBOS)('%s: SELECT seguido de DROP (duas instruções)', (d) => {
    expect(codigos('SELECT a FROM t; DROP TABLE t', d)).toContain('multiplas_instrucoes');
  });

  it.each(AMBOS)('%s: duas consultas de leitura também são rejeitadas', (d) => {
    expect(codigos('SELECT a FROM t; SELECT b FROM u', d)).toContain('multiplas_instrucoes');
  });

  it.each(AMBOS)('%s: SELECT ... INTO cria tabela → rejeitado', (d) => {
    expect(codigos('SELECT a INTO copia FROM t', d)).toContain('select_into');
  });

  it('postgresql: CTE que modifica dados (DELETE ... RETURNING) → rejeitado', () => {
    expect(validarSql('WITH d AS (DELETE FROM t RETURNING a) SELECT a FROM d', 'postgresql').ok).toBe(false);
  });

  it('postgresql: SELECT ... FOR UPDATE (trava linhas) → rejeitado', () => {
    expect(validarSql('SELECT a FROM t FOR UPDATE', 'postgresql').ok).toBe(false);
  });

  it('sqlserver: EXEC / xp_cmdshell → rejeitado', () => {
    expect(validarSql("EXEC xp_cmdshell 'dir'", 'sqlserver').ok).toBe(false);
    expect(validarSql('EXEC sp_who', 'sqlserver').ok).toBe(false);
  });

  it('sqlserver: WAITFOR DELAY → rejeitado', () => {
    expect(validarSql("WAITFOR DELAY '00:00:05'", 'sqlserver').ok).toBe(false);
  });

  it('sqlserver: FOR XML/JSON → rejeitado (fora do formato tabular)', () => {
    expect(codigos("SELECT a FROM t FOR XML PATH('')", 'sqlserver')).toContain('clausula_for');
  });

  it('postgresql: COPY, SHOW, SET e VALUES → rejeitados', () => {
    for (const sql of ["COPY t TO '/tmp/x'", 'SHOW search_path', "SET search_path = x", 'VALUES (1)']) {
      expect(validarSql(sql, 'postgresql').ok, sql).toBe(false);
    }
  });
});

describe('funções com efeito colateral', () => {
  it.each([
    'SELECT pg_sleep(10) AS x',
    'SELECT pg_catalog.pg_sleep(1) AS x',
    'SELECT PG_SLEEP(1) AS x',
    "SELECT set_config('app.tenant_id', 'x', false) AS x",
    'SELECT pg_terminate_backend(1) AS x',
    "SELECT pg_read_file('/etc/passwd') AS x",
    "SELECT lo_import('/etc/passwd') AS x",
    "SELECT a FROM dblink('host=x', 'select 1') AS t(a int)",
    "SELECT nextval('seq') AS x",
    'SELECT pg_advisory_lock(1) AS x',
  ])('postgresql: %s', (sql) => {
    const r = validarSql(sql, 'postgresql');
    expect(r.ok).toBe(false);
  });

  it.each([
    "SELECT a FROM OPENROWSET('SQLNCLI', 'Server=x', 'select 1') AS r",
    "SELECT a FROM OPENQUERY(srv, 'select 1') AS r",
    "SELECT a FROM OPENDATASOURCE('SQLNCLI', 'x').db.dbo.t",
  ])('sqlserver: %s', (sql) => {
    expect(validarSql(sql, 'sqlserver').ok).toBe(false);
  });

  it('função comum (upper, coalesce, date_trunc) é permitida', () => {
    expect(validarSql("SELECT upper(nome) AS nome, coalesce(a, 0) AS a, date_trunc('day', d) AS d FROM t", 'postgresql').ok).toBe(true);
  });
});

describe('LGPD: mínimo necessário', () => {
  it.each(AMBOS)('%s: SELECT * é rejeitado', (d) => {
    expect(codigos('SELECT * FROM carteira', d)).toContain('select_asterisco');
  });

  it.each(AMBOS)('%s: tabela.* é rejeitado', (d) => {
    expect(codigos('SELECT c.* FROM carteira c', d)).toContain('select_asterisco');
  });

  it.each(AMBOS)('%s: SELECT * dentro de CTE também é rejeitado', (d) => {
    expect(codigos('WITH x AS (SELECT * FROM t) SELECT a FROM x', d)).toContain('select_asterisco');
  });
});

describe('nomes de colunas e parâmetros', () => {
  it.each(AMBOS)('%s: expressão sem alias é rejeitada (o mapeamento precisa de nome)', (d) => {
    expect(codigos('SELECT upper(nome) FROM t', d)).toContain('coluna_sem_alias');
  });

  it.each(AMBOS)('%s: colunas de saída duplicadas são rejeitadas', (d) => {
    expect(codigos('SELECT a.cpf, b.cpf FROM a JOIN b ON a.id = b.id', d)).toContain('coluna_duplicada');
  });

  it('sqlserver: variável @x é rejeitada (use :x)', () => {
    expect(codigos('SELECT a FROM t WHERE b = @credor', 'sqlserver')).toContain('variavel_nao_permitida');
  });

  it('postgresql: parâmetro posicional $1 é rejeitado (use :nome)', () => {
    expect(validarSql('SELECT a FROM t WHERE x = $1', 'postgresql').ok).toBe(false);
  });
});

describe('entradas degeneradas', () => {
  it.each(['', '   ', ';', '-- só comentário'])('"%s" é rejeitado', (sql) => {
    expect(validarSql(sql, 'postgresql').ok).toBe(false);
  });

  it('SQL com sintaxe inválida é rejeitado (falha fechada, sem fallback por regex)', () => {
    expect(codigos('SELEC a FRM t', 'postgresql')).toContain('sintaxe');
  });

  it('a mensagem de erro de sintaxe não ecoa o SQL inteiro', () => {
    const r = validarSql("SELEC '123.456.789-09' FRM t", 'postgresql');
    expect(JSON.stringify(r.erros)).not.toContain('123.456.789-09');
  });
});
