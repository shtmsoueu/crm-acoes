-- =====================================================================
-- 0002 · Identidade: cadastro da empresa, login, sessões, tokens de uso único,
-- aceites legais. MFA: colunas prontas (Fase 3).
--
-- Login e links de e-mail chegam SEM tenant. Para resolver o tenant sem abrir o RLS
-- para a aplicação, existem funções SECURITY DEFINER pequenas e de propósito único,
-- cujo dono é o papel crm_auth (NOLOGIN, sem BYPASSRLS). As tabelas têm uma política
-- explícita TO crm_auth; isso funciona igual em dev/CI e em produção, onde quem roda a
-- migration pode não ser superusuário.
-- crm_app só executa as funções; não pode assumir o papel crm_auth.
-- =====================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_auth') THEN
    CREATE ROLE crm_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO crm_auth;

-- ---------------------------------------------------------------------
-- tenants: CNPJ alfanumérico (Receita Federal, 2026) + dados do cadastro
-- ---------------------------------------------------------------------
ALTER TABLE tenants DROP CONSTRAINT tenants_cnpj_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_cnpj_check CHECK (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$');

-- ---------------------------------------------------------------------
-- users: e-mail único na plataforma (o login não pede empresa), confirmação,
-- bloqueio progressivo e MFA (Fase 3)
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX users_email_global_uidx ON users (email);
ALTER TABLE users
  ADD COLUMN email_confirmado_em timestamptz,
  ADD COLUMN tentativas_falhas   int NOT NULL DEFAULT 0 CHECK (tentativas_falhas >= 0),
  ADD COLUMN bloqueado_ate       timestamptz,
  ADD COLUMN senha_alterada_em   timestamptz,
  ADD COLUMN mfa_ativo           boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_segredo_cifrado bytea;

-- ---------------------------------------------------------------------
-- legal_acceptances: Termos, Política de Privacidade e DPA com versão, data e IP
-- ---------------------------------------------------------------------
CREATE TABLE legal_acceptances (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  user_id   uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  documento text NOT NULL CHECK (documento IN ('termos_uso', 'politica_privacidade', 'dpa')),
  versao    text NOT NULL,
  aceito_em timestamptz NOT NULL DEFAULT now(),
  ip        inet
);
CREATE INDEX legal_acceptances_tenant_idx ON legal_acceptances (tenant_id);

-- ---------------------------------------------------------------------
-- auth_tokens: links de uso único (confirmação, redefinição, definição de senha).
-- Só o hash SHA-256 é guardado.
-- ---------------------------------------------------------------------
CREATE TABLE auth_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tipo       text NOT NULL CHECK (tipo IN ('confirmacao_email', 'redefinir_senha', 'definir_senha')),
  token_hash bytea NOT NULL UNIQUE,
  expira_em  timestamptz NOT NULL,
  usado_em   timestamptz,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_tokens_usuario_idx ON auth_tokens (tenant_id, user_id, tipo);

-- ---------------------------------------------------------------------
-- sessions: refresh token rotativo. Reuso de token já trocado revoga a família inteira.
-- ---------------------------------------------------------------------
CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  familia         uuid NOT NULL,
  refresh_hash    bytea NOT NULL UNIQUE,
  expira_em       timestamptz NOT NULL,
  revogada_em     timestamptz,
  substituida_por uuid REFERENCES sessions (id) ON DELETE SET NULL,
  ip              inet,
  user_agent      text,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_usuario_idx ON sessions (tenant_id, user_id);
CREATE INDEX sessions_familia_idx ON sessions (familia);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal_acceptances FORCE  ROW LEVEL SECURITY;
ALTER TABLE auth_tokens       ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens       FORCE  ROW LEVEL SECURITY;
ALTER TABLE sessions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions          FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolamento ON legal_acceptances
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
CREATE POLICY tenant_isolamento ON auth_tokens
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
CREATE POLICY tenant_isolamento ON sessions
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

-- Políticas do dono das funções de autenticação (só alcançáveis via SECURITY DEFINER).
CREATE POLICY funcoes_auth ON tenants           TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON users             TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON audit_logs        TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON legal_acceptances TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON auth_tokens       TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON sessions          TO crm_auth USING (true) WITH CHECK (true);

GRANT SELECT, INSERT ON tenants TO crm_auth;
GRANT SELECT, INSERT ON users TO crm_auth;
GRANT INSERT ON audit_logs TO crm_auth;
GRANT INSERT ON legal_acceptances TO crm_auth;
GRANT SELECT ON auth_tokens TO crm_auth;
GRANT SELECT ON sessions TO crm_auth;

GRANT SELECT, INSERT ON legal_acceptances TO crm_app;
GRANT SELECT, INSERT, UPDATE ON auth_tokens TO crm_app;
GRANT SELECT, INSERT, UPDATE ON sessions TO crm_app;

-- ---------------------------------------------------------------------
-- Funções SECURITY DEFINER (dono crm_auth, search_path fixo, sem EXECUTE para PUBLIC)
-- ---------------------------------------------------------------------

-- Login: e-mail → (tenant, usuário). O resto (hash, status, bloqueio) é lido já dentro do tenant.
CREATE FUNCTION auth_localizar_login(p_email text)
  RETURNS TABLE (tenant_id uuid, user_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT u.tenant_id, u.id FROM users u WHERE u.email = lower(p_email) LIMIT 1 $$;

-- Link de e-mail (confirmação/redefinição): hash do token → tenant.
CREATE FUNCTION auth_resolver_token(p_hash bytea)
  RETURNS TABLE (tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT t.tenant_id FROM auth_tokens t WHERE t.token_hash = p_hash $$;

-- Renovação de sessão: hash do refresh token → tenant.
CREATE FUNCTION auth_resolver_sessao(p_hash bytea)
  RETURNS TABLE (tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT s.tenant_id FROM sessions s WHERE s.refresh_hash = p_hash $$;

-- Onboarding: cria tenant + Owner (pendente de confirmação) + aceites + auditoria, numa transação.
CREATE FUNCTION onboarding_criar_empresa(
  p_razao_social text, p_nome_fantasia text, p_cnpj text,
  p_nome text, p_email text, p_senha_hash text,
  p_versoes jsonb, p_ip inet
) RETURNS TABLE (tenant_id uuid, user_id uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid;
  v_user uuid;
  v_doc text;
BEGIN
  INSERT INTO tenants (razao_social, nome_fantasia, cnpj, status)
    VALUES (p_razao_social, nullif(p_nome_fantasia, ''), p_cnpj, 'trial')
    RETURNING id INTO v_tenant;
  INSERT INTO users (tenant_id, email, nome, papel, status, senha_hash, senha_alterada_em)
    VALUES (v_tenant, lower(p_email), p_nome, 'owner', 'pendente', p_senha_hash, now())
    RETURNING id INTO v_user;
  FOREACH v_doc IN ARRAY ARRAY['termos_uso', 'politica_privacidade', 'dpa'] LOOP
    IF p_versoes ->> v_doc IS NULL THEN
      RAISE EXCEPTION 'aceite ausente: %', v_doc USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO legal_acceptances (tenant_id, user_id, documento, versao, ip)
      VALUES (v_tenant, v_user, v_doc, p_versoes ->> v_doc, p_ip);
  END LOOP;
  INSERT INTO audit_logs (tenant_id, user_id, acao, entidade, entidade_id, ip, metadados)
    VALUES (v_tenant, v_user, 'empresa.cadastrada', 'tenant', v_tenant::text, p_ip, jsonb_build_object('versoes', p_versoes));
  RETURN QUERY SELECT v_tenant, v_user;
END
$$;

ALTER FUNCTION auth_localizar_login(text) OWNER TO crm_auth;
ALTER FUNCTION auth_resolver_token(bytea) OWNER TO crm_auth;
ALTER FUNCTION auth_resolver_sessao(bytea) OWNER TO crm_auth;
ALTER FUNCTION onboarding_criar_empresa(text, text, text, text, text, text, jsonb, inet) OWNER TO crm_auth;

REVOKE EXECUTE ON FUNCTION auth_localizar_login(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION auth_resolver_token(bytea) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION auth_resolver_sessao(bytea) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION onboarding_criar_empresa(text, text, text, text, text, text, jsonb, inet) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION auth_localizar_login(text) TO crm_app;
GRANT EXECUTE ON FUNCTION auth_resolver_token(bytea) TO crm_app;
GRANT EXECUTE ON FUNCTION auth_resolver_sessao(bytea) TO crm_app;
GRANT EXECUTE ON FUNCTION onboarding_criar_empresa(text, text, text, text, text, text, jsonb, inet) TO crm_app;
