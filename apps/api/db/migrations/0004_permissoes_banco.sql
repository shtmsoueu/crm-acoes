-- =====================================================================
-- 0004 · Permissões de banco e schema do crm_app, explícitas.
-- Com PostgreSQL nativo, o banco e o papel podem ter sido criados à mão (sem docker-compose),
-- então não confiamos nos padrões do servidor:
--   * CONNECT no banco atual (o PUBLIC pode ter tido o CONNECT revogado pelo DBA)
--   * USAGE no schema public, mas NUNCA CREATE (a aplicação não cria objetos)
-- Os GRANTs de tabela/função continuam em cada migration, junto da tabela que criam.
-- =====================================================================

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO crm_app', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO crm_auth', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO crm_app;
REVOKE CREATE ON SCHEMA public FROM crm_app;
REVOKE CREATE ON SCHEMA public FROM crm_auth;
