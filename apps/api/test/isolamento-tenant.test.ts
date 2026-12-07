// Regra inegociável 1: isolamento de tenant por RLS.
// Todas as consultas de "app" rodam como crm_app (sem superusuário, sem BYPASSRLS, não-dono)
// e SEM cláusula WHERE tenant_id — quem filtra é a política, não a query.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { Banco } from '../src/db/banco.js';

// Dados 100% fictícios.
const TENANT_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const TENANT_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const USUARIO_A1 = 'aaaaaaaa-1111-4000-8000-000000000001';
const USUARIO_B1 = 'bbbbbbbb-1111-4000-8000-000000000001';

// SQLSTATE 42501 (insufficient_privilege) não depende do idioma do servidor (lc_messages pode ser pt_BR).
const NEGADO = { code: '42501' };
const NEGADO_POR_RLS = {
  code: '42501',
  message: expect.stringMatching(/row-level security|segurança (em|no) nível de linha/),
};

let admin: pg.Client;
let banco: Banco;

beforeAll(async () => {
  admin = new pg.Client({ connectionString: inject('urlAdmin') });
  await admin.connect();
  await admin.query(`
    INSERT INTO tenants (id, razao_social, cnpj) VALUES
      ('${TENANT_A}', 'Assessoria Alfa Ficticia Ltda', '00000000000101'),
      ('${TENANT_B}', 'Assessoria Beta Ficticia Ltda', '00000000000202');
    INSERT INTO users (id, tenant_id, email, nome, papel) VALUES
      ('${USUARIO_A1}', '${TENANT_A}', 'ana.teste@alfa.exemplo', 'Ana Teste', 'owner'),
      (gen_random_uuid(), '${TENANT_A}', 'caio.teste@alfa.exemplo', 'Caio Teste', 'analista'),
      ('${USUARIO_B1}', '${TENANT_B}', 'bia.exemplo@beta.exemplo', 'Bia Exemplo', 'owner');
    INSERT INTO audit_logs (tenant_id, user_id, acao, entidade) VALUES
      ('${TENANT_A}', '${USUARIO_A1}', 'login', 'user'),
      ('${TENANT_B}', '${USUARIO_B1}', 'login', 'user');
  `);
  // max 1: garante que testes consecutivos reutilizam a MESMA conexão do pool.
  banco = new Banco(inject('urlApp'), { max: 1 });
});

afterAll(async () => {
  await banco?.fechar();
  await admin?.end();
});

describe('papel da aplicação', () => {
  it('crm_app não é superusuário, não tem BYPASSRLS e não é dono das tabelas', async () => {
    const { rows } = await banco.consultaTecnica<{ rolsuper: boolean; rolbypassrls: boolean }>(
      'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const donos = await banco.consultaTecnica<{ dono: string }>(
      "SELECT DISTINCT pg_get_userbyid(relowner) AS dono FROM pg_class WHERE relname IN ('tenants','users','audit_logs')",
    );
    expect(donos.rows.map((r) => r.dono)).not.toContain('crm_app');
  });

  it('toda tabela do schema public (exceto schema_migrations) tem RLS habilitado e forçado', async () => {
    const { rows } = await banco.consultaTecnica<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const t of rows) {
      expect(t, t.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    }
  });

  it('GRANTs: crm_app conecta, usa o schema, lê toda tabela, mas não cria objetos nem é dono de nada', async () => {
    const { rows } = await banco.consultaTecnica<{
      conecta: boolean;
      usa: boolean;
      cria: boolean;
      donos: number;
      sem_select: string[];
    }>(
      `SELECT has_database_privilege(current_database(), 'CONNECT') AS conecta,
              has_schema_privilege('public', 'USAGE') AS usa,
              has_schema_privilege('public', 'CREATE') AS cria,
              (SELECT count(*)::int FROM pg_class WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) AS donos,
              ARRAY(SELECT c.relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
                       AND NOT has_table_privilege(c.oid, 'SELECT')) AS sem_select`,
    );
    expect(rows[0]).toEqual({ conecta: true, usa: true, cria: false, donos: 0, sem_select: [] });
    await expect(banco.consultaTecnica('CREATE TABLE intrusa (x int)')).rejects.toMatchObject(NEGADO);
  });

  it('toda tabela de dados tem coluna tenant_id (tenants usa o próprio id)', async () => {
    const { rows } = await banco.consultaTecnica<{ relname: string }>(
      `SELECT c.relname
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relname NOT IN ('schema_migrations', 'tenants')
          AND NOT EXISTS (SELECT 1 FROM pg_attribute a
                           WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });
});

describe('sem contexto de tenant', () => {
  it.each(['tenants', 'users', 'audit_logs'])('SELECT * FROM %s devolve 0 linhas', async (tabela) => {
    const { rowCount } = await banco.consultaTecnica(`SELECT * FROM ${tabela}`);
    expect(rowCount).toBe(0);
  });
});

describe('com contexto do tenant A', () => {
  it('SELECT * FROM users (sem WHERE) devolve só os usuários do A', async () => {
    const linhas = await banco.comTenant(TENANT_A, async (c) => (await c.query('SELECT * FROM users')).rows);
    expect(linhas).toHaveLength(2);
    expect(new Set(linhas.map((l) => l.tenant_id))).toEqual(new Set([TENANT_A]));
  });

  it('SELECT * FROM tenants devolve só o próprio tenant', async () => {
    const linhas = await banco.comTenant(
      TENANT_A,
      async (c) => (await c.query('SELECT id FROM tenants')).rows,
    );
    expect(linhas).toEqual([{ id: TENANT_A }]);
  });

  it('SELECT * FROM audit_logs devolve só os eventos do A', async () => {
    const linhas = await banco.comTenant(
      TENANT_A,
      async (c) => (await c.query('SELECT * FROM audit_logs')).rows,
    );
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.tenant_id).toBe(TENANT_A);
  });

  it('buscar usuário do B pelo id devolve vazio', async () => {
    const r = await banco.comTenant(TENANT_A, (c) =>
      c.query('SELECT * FROM users WHERE id = $1', [USUARIO_B1]),
    );
    expect(r.rowCount).toBe(0);
  });

  it('INSERT de usuário no tenant B é rejeitado pela política (WITH CHECK)', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query(
          "INSERT INTO users (tenant_id, email, nome, papel) VALUES ($1, 'x@beta.exemplo', 'Intruso Ficticio', 'admin')",
          [TENANT_B],
        ),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });

  it('UPDATE em usuário do B não afeta nenhuma linha', async () => {
    const r = await banco.comTenant(TENANT_A, (c) =>
      c.query("UPDATE users SET nome = 'Alterado' WHERE id = $1", [USUARIO_B1]),
    );
    expect(r.rowCount).toBe(0);
    const { rows } = await admin.query('SELECT nome FROM users WHERE id = $1', [USUARIO_B1]);
    expect(rows[0].nome).toBe('Bia Exemplo');
  });

  it('DELETE de usuário do B não afeta nenhuma linha', async () => {
    const r = await banco.comTenant(TENANT_A, (c) =>
      c.query('DELETE FROM users WHERE id = $1', [USUARIO_B1]),
    );
    expect(r.rowCount).toBe(0);
  });

  it('mover um usuário do A para o B é rejeitado (WITH CHECK no UPDATE)', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query('UPDATE users SET tenant_id = $1 WHERE id = $2', [TENANT_B, USUARIO_A1]),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });

  it('INSERT em audit_logs do próprio tenant funciona; do B é rejeitado', async () => {
    const ok = await banco.comTenant(TENANT_A, (c) =>
      c.query("INSERT INTO audit_logs (tenant_id, acao, entidade) VALUES ($1, 'teste', 'isolamento')", [
        TENANT_A,
      ]),
    );
    expect(ok.rowCount).toBe(1);
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query("INSERT INTO audit_logs (tenant_id, acao, entidade) VALUES ($1, 'teste', 'isolamento')", [
          TENANT_B,
        ]),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });
});

describe('audit_logs é imutável', () => {
  it('crm_app não pode alterar nem apagar', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) => c.query("UPDATE audit_logs SET acao = 'x'")),
    ).rejects.toMatchObject(NEGADO);
    await expect(banco.comTenant(TENANT_A, (c) => c.query('DELETE FROM audit_logs'))).rejects.toMatchObject(
      NEGADO,
    );
  });

  it('nem o dono das tabelas consegue alterar, apagar ou truncar (trigger)', async () => {
    await expect(admin.query("UPDATE audit_logs SET acao = 'x'")).rejects.toThrow(/somente inserção/);
    await expect(admin.query('DELETE FROM audit_logs')).rejects.toThrow(/somente inserção/);
    await expect(admin.query('TRUNCATE audit_logs')).rejects.toThrow(/somente inserção/);
  });

  it('usuário com histórico de auditoria não pode ser apagado (FK RESTRICT)', async () => {
    await expect(admin.query('DELETE FROM users WHERE id = $1', [USUARIO_B1])).rejects.toThrow(/foreign key/);
  });
});

describe('pool não vaza contexto de tenant', () => {
  it('depois de comTenant(A), a mesma conexão sem contexto volta a ver 0 linhas', async () => {
    await banco.comTenant(TENANT_A, (c) => c.query('SELECT 1'));
    const { rowCount } = await banco.consultaTecnica('SELECT * FROM users');
    expect(rowCount).toBe(0);
  });

  it('após erro dentro de comTenant, o contexto também não vaza', async () => {
    await expect(banco.comTenant(TENANT_A, (c) => c.query('SELECT 1/0'))).rejects.toThrow();
    const { rowCount } = await banco.consultaTecnica('SELECT * FROM users');
    expect(rowCount).toBe(0);
  });

  it('tenant B vê só o B logo depois do A, na mesma conexão', async () => {
    await banco.comTenant(TENANT_A, (c) => c.query('SELECT 1'));
    const linhas = await banco.comTenant(
      TENANT_B,
      async (c) => (await c.query('SELECT tenant_id FROM users')).rows,
    );
    expect(linhas).toEqual([{ tenant_id: TENANT_B }]);
  });

  it('tenantId malformado é recusado antes de chegar ao banco', async () => {
    await expect(banco.comTenant("x' OR 1=1 --", (c) => c.query('SELECT 1'))).rejects.toThrow(
      /tenantId inválido/,
    );
  });
});

describe('funções de autenticação (SECURITY DEFINER)', () => {
  it('crm_auth não tem login, superusuário nem BYPASSRLS; crm_app não consegue assumir crm_auth', async () => {
    const { rows } = await admin.query<{ rolcanlogin: boolean; rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolcanlogin, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'crm_auth'",
    );
    expect(rows[0]).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false });
    await expect(banco.consultaTecnica('SET ROLE crm_auth')).rejects.toMatchObject(NEGADO);
  });

  it('funções definer têm search_path fixo, dono crm_auth e não são executáveis por PUBLIC', async () => {
    const { rows } = await admin.query<{
      proname: string;
      dono: string;
      config: string[] | null;
      publico: boolean;
    }>(
      `SELECT p.proname, pg_get_userbyid(p.proowner) AS dono, p.proconfig AS config,
              has_function_privilege('public', p.oid, 'EXECUTE') AS publico
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef`,
    );
    // Inventário fechado: função definer nova só entra aqui de propósito (0006: reserva de jobs e limpeza do worker).
    expect(rows.map((r) => r.proname).sort()).toEqual([
      'auth_localizar_login',
      'auth_resolver_sessao',
      'auth_resolver_token',
      'exportacoes_expiradas',
      'jobs_encerrar_abandonados',
      'jobs_reservar',
      'onboarding_criar_empresa',
      'retornos_blacklist_expirados',
    ]);
    for (const r of rows) {
      expect(r.dono, r.proname).toBe('crm_auth');
      expect(r.config, r.proname).toContain('search_path=public, pg_temp');
      expect(r.publico, r.proname).toBe(false);
    }
  });

  it('a função de login devolve só (tenant, usuário) — nunca hash de senha', async () => {
    const { fields } = await banco.consultaTecnica(
      "SELECT * FROM auth_localizar_login('ana.teste@alfa.exemplo')",
    );
    expect(fields.map((f) => f.name)).toEqual(['tenant_id', 'user_id']);
  });
});

describe('isolamento nas tabelas da Fase 1a', () => {
  const tabelas = [
    'legal_acceptances',
    'auth_tokens',
    'sessions',
    'data_sources',
    'bancos_origem',
    'suppression_list',
    'segments',
    'segment_versions',
    'segment_snapshots',
    'snapshot_leads',
  ];

  beforeAll(async () => {
    await admin.query(`
      INSERT INTO bancos_origem (tenant_id, codigo, nome) VALUES ('${TENANT_A}', '001', 'Banco Ficticio A'), ('${TENANT_B}', '002', 'Banco Ficticio B');
      INSERT INTO data_sources (id, tenant_id, nome, tipo, descricao, arquivo_chave) VALUES
        ('aaaaaaaa-2222-4000-8000-000000000001', '${TENANT_A}', 'Arquivo A', 'arquivo', 'a.csv', 'a.bin'),
        ('bbbbbbbb-2222-4000-8000-000000000001', '${TENANT_B}', 'Arquivo B', 'arquivo', 'b.csv', 'b.bin');
      INSERT INTO segments (id, tenant_id, data_source_id, nome) VALUES
        ('aaaaaaaa-3333-4000-8000-000000000001', '${TENANT_A}', 'aaaaaaaa-2222-4000-8000-000000000001', 'Segmento A'),
        ('bbbbbbbb-3333-4000-8000-000000000001', '${TENANT_B}', 'bbbbbbbb-2222-4000-8000-000000000001', 'Segmento B');
      INSERT INTO segment_versions (tenant_id, segment_id, numero, definicao) VALUES
        ('${TENANT_A}', 'aaaaaaaa-3333-4000-8000-000000000001', 1, '{}'),
        ('${TENANT_B}', 'bbbbbbbb-3333-4000-8000-000000000001', 1, '{}');
    `);
  });

  it.each(tabelas)('%s: sem contexto devolve 0 linhas', async (t) => {
    expect((await banco.consultaTecnica(`SELECT * FROM ${t}`)).rowCount).toBe(0);
  });

  it.each(['bancos_origem', 'data_sources', 'segments', 'segment_versions'])(
    '%s: tenant A só vê o A',
    async (t) => {
      const linhas = await banco.comTenant(
        TENANT_A,
        async (c) => (await c.query(`SELECT tenant_id FROM ${t}`)).rows,
      );
      expect(linhas.length).toBeGreaterThan(0);
      expect(new Set(linhas.map((l) => l.tenant_id))).toEqual(new Set([TENANT_A]));
    },
  );

  it('tenant A não cria segmento apontando para a conexão do B', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query(
          "INSERT INTO segments (tenant_id, data_source_id, nome) VALUES ($1, 'bbbbbbbb-2222-4000-8000-000000000001', 'x')",
          [TENANT_B],
        ),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });

  it('versões de segmento são imutáveis (nem o dono altera)', async () => {
    await expect(admin.query('UPDATE segment_versions SET definicao = \'{"x":1}\'')).rejects.toThrow(
      /imutável/,
    );
    await expect(admin.query('DELETE FROM segment_versions')).rejects.toThrow(/imutável/);
  });
});

describe('isolamento nas tabelas da Fase 1c (ação, jobs, mailing, retorno)', () => {
  const tabelas = [
    'export_profiles',
    'acoes',
    'acao_variacoes',
    'jobs',
    'action_exports',
    'export_linhas',
    'retornos',
    'retorno_eventos',
    'telefones_invalidos',
  ];
  const KIT_A = 'aaaaaaaa-4444-4000-8000-000000000001';
  const KIT_B = 'bbbbbbbb-4444-4000-8000-000000000001';
  const ACAO_A = 'aaaaaaaa-5555-4000-8000-000000000001';
  const ACAO_B = 'bbbbbbbb-5555-4000-8000-000000000001';
  const JOB_B = 'bbbbbbbb-6666-4000-8000-000000000001';

  beforeAll(async () => {
    await admin.query(`
      INSERT INTO brand_kits (id, tenant_id, tipo, nome) VALUES ('${KIT_A}', '${TENANT_A}', 'credor', 'Credor A'), ('${KIT_B}', '${TENANT_B}', 'credor', 'Credor B');
      INSERT INTO export_profiles (tenant_id, nome, plataforma, colunas) VALUES
        ('${TENANT_A}', 'Perfil A', 'Plataforma X', '[{"titulo":"t","campo":"telefone"}]'), ('${TENANT_B}', 'Perfil B', 'Plataforma X', '[{"titulo":"t","campo":"telefone"}]');
      INSERT INTO acoes (id, tenant_id, nome, tipo_acao, brand_kit_id, segment_id, codigo) VALUES
        ('${ACAO_A}', '${TENANT_A}', 'Acao A', 'ativo', '${KIT_A}', 'aaaaaaaa-3333-4000-8000-000000000001', 'A0001'),
        ('${ACAO_B}', '${TENANT_B}', 'Acao B', 'ativo', '${KIT_B}', 'bbbbbbbb-3333-4000-8000-000000000001', 'A0001');
      INSERT INTO jobs (tenant_id, tipo, acao_id) VALUES ('${TENANT_A}', 'qualidade', '${ACAO_A}');
      INSERT INTO jobs (id, tenant_id, tipo, acao_id, criado_em) VALUES ('${JOB_B}', '${TENANT_B}', 'qualidade', '${ACAO_B}', now() - interval '1 hour');
      INSERT INTO telefones_invalidos (tenant_id, telefone_hash) VALUES ('${TENANT_A}', '\\x01'), ('${TENANT_B}', '\\x01');
    `);
  });

  it.each(tabelas)('%s: sem contexto devolve 0 linhas', async (t) => {
    expect((await banco.consultaTecnica(`SELECT * FROM ${t}`)).rowCount).toBe(0);
  });

  it.each(['export_profiles', 'acoes', 'jobs', 'telefones_invalidos'])(
    '%s: tenant A só vê o A',
    async (t) => {
      const linhas = await banco.comTenant(
        TENANT_A,
        async (c) => (await c.query(`SELECT tenant_id FROM ${t}`)).rows,
      );
      expect(linhas.length).toBeGreaterThan(0);
      expect(new Set(linhas.map((l) => l.tenant_id))).toEqual(new Set([TENANT_A]));
    },
  );

  it('tenant A não altera job nem ação do B (0 linhas) e não cria ação no B', async () => {
    const r = await banco.comTenant(TENANT_A, (c) =>
      c.query("UPDATE jobs SET status = 'falhou' WHERE id = $1", [JOB_B]),
    );
    expect(r.rowCount).toBe(0);
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query(
          "INSERT INTO acoes (tenant_id, nome, tipo_acao, brand_kit_id, segment_id, codigo) VALUES ($1, 'x', 'ativo', $2, 'bbbbbbbb-3333-4000-8000-000000000001', 'A0002')",
          [TENANT_B, KIT_B],
        ),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });

  it('jobs_reservar devolve só (id, tenant, tipo) e reserva cada job uma vez', async () => {
    const { rows, fields } = await banco.consultaTecnica('SELECT * FROM jobs_reservar($1)', [JOB_B]);
    expect(fields.map((f) => f.name)).toEqual(['id', 'tenant_id', 'tipo']);
    expect(rows[0]).toEqual({ id: JOB_B, tenant_id: TENANT_B, tipo: 'qualidade' });
    expect((await banco.consultaTecnica('SELECT * FROM jobs_reservar($1)', [JOB_B])).rowCount).toBe(0);
  });

  it('crm_app não assume o papel dono das funções de job', async () => {
    await expect(banco.consultaTecnica('SET ROLE crm_auth')).rejects.toMatchObject(NEGADO);
  });

  it('CODACAO é único por tenant (índice em tenant_id + codigo), e o mesmo número existe em outro tenant', async () => {
    const { rows } = await admin.query("SELECT pg_get_indexdef('acoes_codigo_unico'::regclass) AS def");
    expect(rows[0].def).toMatch(/UNIQUE INDEX .* \(tenant_id, codigo\)/);
    const codigos = await admin.query('SELECT codigo FROM acoes WHERE id = ANY($1)', [[ACAO_A, ACAO_B]]);
    expect(codigos.rows.map((r) => r.codigo)).toEqual(['A0001', 'A0001']);
  });
});

describe('isolamento nas tabelas das correções 1c + Kolmeya (centros de custo e downloads)', () => {
  const KIT_A = 'aaaaaaaa-4444-4000-8000-000000000001';
  const KIT_B = 'bbbbbbbb-4444-4000-8000-000000000001';

  beforeAll(async () => {
    const usuarioA = (
      await admin.query<{ id: string }>('SELECT id FROM users WHERE tenant_id = $1 LIMIT 1', [TENANT_A])
    ).rows[0]!.id;
    const usuarioB = (
      await admin.query<{ id: string }>('SELECT id FROM users WHERE tenant_id = $1 LIMIT 1', [TENANT_B])
    ).rows[0]!.id;
    await admin.query(
      `INSERT INTO kolmeya_centros_custo (tenant_id, brand_kit_id, centro_id, nome) VALUES ($1, $2, 900001, 'CENTRO A'), ($3, $4, 900002, 'CENTRO B')`,
      [TENANT_A, KIT_A, TENANT_B, KIT_B],
    );
    await admin.query(
      `INSERT INTO retornos (id, tenant_id, acao_id, nome_arquivo, mapeamento) VALUES
         ('aaaaaaaa-7777-4000-8000-000000000001', $1, 'aaaaaaaa-5555-4000-8000-000000000001', 'a.csv', '{}'),
         ('bbbbbbbb-7777-4000-8000-000000000001', $2, 'bbbbbbbb-5555-4000-8000-000000000001', 'b.csv', '{}')`,
      [TENANT_A, TENANT_B],
    );
    await admin.query(
      `INSERT INTO download_tokens (tenant_id, token_hash, usuario_id, retorno_id, arquivo, expira_em) VALUES
         ($1, '\\xa1', $2, 'aaaaaaaa-7777-4000-8000-000000000001', 'blacklist', now() + interval '15 minutes'),
         ($3, '\\xb1', $4, 'bbbbbbbb-7777-4000-8000-000000000001', 'blacklist', now() + interval '15 minutes')`,
      [TENANT_A, usuarioA, TENANT_B, usuarioB],
    );
  });

  it.each(['kolmeya_centros_custo', 'download_tokens'])(
    '%s: sem contexto devolve 0 linhas; tenant A só vê o A',
    async (t) => {
      expect((await banco.consultaTecnica(`SELECT * FROM ${t}`)).rowCount).toBe(0);
      const linhas = await banco.comTenant(
        TENANT_A,
        async (c) => (await c.query(`SELECT tenant_id FROM ${t}`)).rows,
      );
      expect(linhas.length).toBeGreaterThan(0);
      expect(new Set(linhas.map((l) => l.tenant_id))).toEqual(new Set([TENANT_A]));
    },
  );

  it('tenant A não usa o token do B nem cria centro de custo no B', async () => {
    const r = await banco.comTenant(TENANT_A, (c) =>
      c.query("UPDATE download_tokens SET usado_em = now() WHERE token_hash = '\\xb1'"),
    );
    expect(r.rowCount).toBe(0);
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query(
          "INSERT INTO kolmeya_centros_custo (tenant_id, brand_kit_id, centro_id, nome) VALUES ($1, $2, 1, 'x')",
          [TENANT_B, KIT_B],
        ),
      ),
    ).rejects.toMatchObject(NEGADO_POR_RLS);
  });

  it('o app não apaga token (só marca o uso)', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) => c.query('DELETE FROM download_tokens')),
    ).rejects.toMatchObject(NEGADO);
  });
});
