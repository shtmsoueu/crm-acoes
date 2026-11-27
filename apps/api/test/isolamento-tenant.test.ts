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
    const { rows } = await banco.consultaTecnica<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const t of rows) {
      expect(t, t.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    }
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
    const linhas = await banco.comTenant(TENANT_A, async (c) => (await c.query('SELECT id FROM tenants')).rows);
    expect(linhas).toEqual([{ id: TENANT_A }]);
  });

  it('SELECT * FROM audit_logs devolve só os eventos do A', async () => {
    const linhas = await banco.comTenant(TENANT_A, async (c) => (await c.query('SELECT * FROM audit_logs')).rows);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.tenant_id).toBe(TENANT_A);
  });

  it('buscar usuário do B pelo id devolve vazio', async () => {
    const r = await banco.comTenant(TENANT_A, (c) => c.query('SELECT * FROM users WHERE id = $1', [USUARIO_B1]));
    expect(r.rowCount).toBe(0);
  });

  it('INSERT de usuário no tenant B é rejeitado pela política (WITH CHECK)', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query("INSERT INTO users (tenant_id, email, nome, papel) VALUES ($1, 'x@beta.exemplo', 'Intruso Ficticio', 'admin')", [
          TENANT_B,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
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
    const r = await banco.comTenant(TENANT_A, (c) => c.query('DELETE FROM users WHERE id = $1', [USUARIO_B1]));
    expect(r.rowCount).toBe(0);
  });

  it('mover um usuário do A para o B é rejeitado (WITH CHECK no UPDATE)', async () => {
    await expect(
      banco.comTenant(TENANT_A, (c) => c.query('UPDATE users SET tenant_id = $1 WHERE id = $2', [TENANT_B, USUARIO_A1])),
    ).rejects.toThrow(/row-level security/);
  });

  it('INSERT em audit_logs do próprio tenant funciona; do B é rejeitado', async () => {
    const ok = await banco.comTenant(TENANT_A, (c) =>
      c.query("INSERT INTO audit_logs (tenant_id, acao, entidade) VALUES ($1, 'teste', 'isolamento')", [TENANT_A]),
    );
    expect(ok.rowCount).toBe(1);
    await expect(
      banco.comTenant(TENANT_A, (c) =>
        c.query("INSERT INTO audit_logs (tenant_id, acao, entidade) VALUES ($1, 'teste', 'isolamento')", [TENANT_B]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('audit_logs é imutável', () => {
  it('crm_app não pode alterar nem apagar', async () => {
    await expect(banco.comTenant(TENANT_A, (c) => c.query("UPDATE audit_logs SET acao = 'x'"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(banco.comTenant(TENANT_A, (c) => c.query('DELETE FROM audit_logs'))).rejects.toThrow(/permission denied/);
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
    const linhas = await banco.comTenant(TENANT_B, async (c) => (await c.query('SELECT tenant_id FROM users')).rows);
    expect(linhas).toEqual([{ tenant_id: TENANT_B }]);
  });

  it('tenantId malformado é recusado antes de chegar ao banco', async () => {
    await expect(banco.comTenant("x' OR 1=1 --", (c) => c.query('SELECT 1'))).rejects.toThrow(/tenantId inválido/);
  });
});
