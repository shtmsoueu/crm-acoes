-- =====================================================================
-- 0001 · Fundações: tenants, users, audit_logs com Row Level Security
-- Regra inegociável 1: toda query passa por RLS.
--
-- Papéis:
--   * dono das tabelas = quem roda a migration (superusuário em dev/CI).
--   * crm_app          = papel da aplicação. NÃO é superusuário, NÃO tem BYPASSRLS
--                        e NÃO é dono das tabelas. O login/senha é ativado pelo
--                        runner de migration (APP_DB_PASSWORD), nunca versionado aqui.
--
-- Contexto de tenant: SELECT set_config('app.tenant_id', '<uuid>', true) DENTRO de uma
-- transação (equivale a SET LOCAL; some no COMMIT/ROLLBACK, então o pool não vaza tenant).
-- Sem contexto, app_tenant_id() é NULL e toda política devolve 0 linhas.
-- =====================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    CREATE ROLE crm_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

-- Tenant corrente da transação. NULL quando não definido ('' após um SET LOCAL anterior também vira NULL).
CREATE FUNCTION app_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

-- ---------------------------------------------------------------------
-- tenants (a própria linha é o tenant: id faz o papel de tenant_id)
-- ---------------------------------------------------------------------
CREATE TABLE tenants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razao_social  text NOT NULL,
  nome_fantasia text,
  cnpj          char(14) NOT NULL UNIQUE CHECK (cnpj ~ '^[0-9]{14}$'),
  status        text NOT NULL DEFAULT 'trial'
                CHECK (status IN ('trial', 'ativo', 'inadimplente', 'suspenso', 'cancelado')),
  criado_em     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  email           text NOT NULL CHECK (email = lower(email)),
  nome            text NOT NULL,
  papel           text NOT NULL CHECK (papel IN ('owner', 'admin', 'analista', 'aprovador', 'visualizador')),
  status          text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'ativo', 'bloqueado')),
  senha_hash      text,
  ultimo_login_em timestamptz,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);
CREATE INDEX users_tenant_idx ON users (tenant_id);

-- ---------------------------------------------------------------------
-- audit_logs (somente inserção — log imutável, doc 07 §4)
-- ---------------------------------------------------------------------
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  user_id     uuid REFERENCES users (id) ON DELETE RESTRICT, -- usuário é desativado por status, nunca apagado com histórico
  acao        text NOT NULL,
  entidade    text NOT NULL,
  entidade_id text,
  ip          inet,
  metadados   jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_tenant_data_idx ON audit_logs (tenant_id, criado_em DESC);

CREATE FUNCTION audit_logs_imutavel() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs é somente inserção (% bloqueado)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_logs_sem_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_imutavel();
CREATE TRIGGER audit_logs_sem_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_imutavel();

-- ---------------------------------------------------------------------
-- Row Level Security (ENABLE + FORCE: vale até para o dono da tabela)
-- ---------------------------------------------------------------------
ALTER TABLE tenants    ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants    FORCE  ROW LEVEL SECURITY;
ALTER TABLE users      ENABLE ROW LEVEL SECURITY;
ALTER TABLE users      FORCE  ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolamento ON tenants
  USING (id = app_tenant_id())
  WITH CHECK (id = app_tenant_id());

CREATE POLICY tenant_isolamento ON users
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id());

CREATE POLICY tenant_leitura ON audit_logs
  FOR SELECT USING (tenant_id = app_tenant_id());
CREATE POLICY tenant_insercao ON audit_logs
  FOR INSERT WITH CHECK (tenant_id = app_tenant_id());

-- ---------------------------------------------------------------------
-- Privilégios mínimos do papel da aplicação
-- (criação de tenant é operação privilegiada de onboarding — Fase 1)
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO crm_app;
GRANT EXECUTE ON FUNCTION app_tenant_id() TO crm_app;
GRANT SELECT, UPDATE ON tenants TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO crm_app;
GRANT SELECT, INSERT ON audit_logs TO crm_app;
