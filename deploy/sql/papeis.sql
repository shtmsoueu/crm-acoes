-- Papéis e banco do ambiente de TESTE. Roda como superusuário no cluster dedicado (nunca no do dev).
-- Variáveis do psql: senha_migracao, senha_app. Pode rodar de novo (atualiza as senhas).
--
-- crm_app e crm_auth são os papéis que as migrations citam pelo nome. Aqui são só "papéis de grupo"
-- (NOLOGIN): quem entra são os dois papéis crm_teste_*.

SELECT format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', r)
  FROM unnest(ARRAY['crm_app', 'crm_auth', 'crm_teste_migracao', 'crm_teste_app']) AS r
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE crm_teste_migracao WITH LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'senha_migracao';
ALTER ROLE crm_teste_app      WITH LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'senha_app';

-- A aplicação herda os GRANTs que as migrations dão ao crm_app, sem poder "virar" crm_app.
GRANT crm_app TO crm_teste_app WITH INHERIT TRUE, SET FALSE;
-- A 0002 passa funções SECURITY DEFINER para o crm_auth: quem migra precisa ser membro dele,
-- com herança (senão o REVOKE EXECUTE ... FROM PUBLIC seguinte não teria efeito).
GRANT crm_auth TO crm_teste_migracao WITH INHERIT TRUE, SET TRUE;

SELECT $$CREATE DATABASE crm_acoes_teste OWNER crm_teste_migracao ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'$$
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'crm_acoes_teste')
\gexec

REVOKE CONNECT, TEMPORARY ON DATABASE crm_acoes_teste FROM PUBLIC;

\connect crm_acoes_teste

-- ALTER FUNCTION ... OWNER TO crm_auth exige CREATE no schema para o novo dono. Só antes da primeira
-- migration; a 0004 revoga.
SELECT 'GRANT CREATE ON SCHEMA public TO crm_auth'
 WHERE to_regclass('public.schema_migrations') IS NULL
\gexec
