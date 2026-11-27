-- =====================================================================
-- 0003 · Dados: conexões (direta e arquivo), mapeamento de banco de origem (DF-08),
-- lista de supressão, segmentos versionados e snapshots imutáveis.
-- Credenciais e CPF ficam cifrados (AES-256-GCM na aplicação, AAD = tenant).
-- CPF/telefone/e-mail para busca e dedupe ficam como HMAC-SHA256 com chave secreta.
-- =====================================================================

-- Bloqueio genérico de UPDATE/DELETE para tabelas append-only.
CREATE FUNCTION bloquear_alteracao() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION '% é imutável (% bloqueado)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'insufficient_privilege';
END
$$;

-- ---------------------------------------------------------------------
-- data_sources
-- ---------------------------------------------------------------------
CREATE TABLE data_sources (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  nome                 text NOT NULL,
  tipo                 text NOT NULL CHECK (tipo IN ('postgresql', 'sqlserver', 'arquivo')),
  descricao            text NOT NULL,
  credenciais_cifradas bytea,
  arquivo_chave        text,
  arquivo_meta         jsonb,
  status               text NOT NULL DEFAULT 'nao_testada' CHECK (status IN ('nao_testada', 'ok', 'erro')),
  ultimo_teste_em      timestamptz,
  colunas              jsonb,
  linhas               int,
  ativo                boolean NOT NULL DEFAULT true,
  criado_por           uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em            timestamptz NOT NULL DEFAULT now(),
  atualizado_em        timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo = 'arquivo') = (arquivo_chave IS NOT NULL)),
  CHECK ((tipo <> 'arquivo') = (credenciais_cifradas IS NOT NULL))
);
CREATE INDEX data_sources_tenant_idx ON data_sources (tenant_id) WHERE ativo;

-- ---------------------------------------------------------------------
-- bancos_origem (DF-08): código da carteira → nome exibível (DC-03)
-- ---------------------------------------------------------------------
CREATE TABLE bancos_origem (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  codigo      text NOT NULL CHECK (codigo = upper(btrim(codigo)) AND codigo <> ''),
  nome        text NOT NULL,
  exibir_nome boolean NOT NULL DEFAULT true,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, codigo)
);

-- ---------------------------------------------------------------------
-- suppression_list: blacklist do tenant (opt-out do retorno entra aqui na Fase 1c)
-- ---------------------------------------------------------------------
CREATE TABLE suppression_list (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  tipo       text NOT NULL CHECK (tipo IN ('documento', 'telefone', 'email')),
  valor_hash bytea NOT NULL,
  motivo     text NOT NULL,
  criado_por uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo, valor_hash)
);

-- ---------------------------------------------------------------------
-- segments + segment_versions (imutável: toda alteração vira nova versão)
-- ---------------------------------------------------------------------
CREATE TABLE segments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  data_source_id uuid NOT NULL REFERENCES data_sources (id) ON DELETE RESTRICT,
  nome           text NOT NULL,
  descricao      text,
  versao_atual   int NOT NULL DEFAULT 1 CHECK (versao_atual >= 1),
  arquivado      boolean NOT NULL DEFAULT false,
  criado_por     uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX segments_tenant_idx ON segments (tenant_id);

CREATE TABLE segment_versions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  segment_id uuid NOT NULL REFERENCES segments (id) ON DELETE RESTRICT,
  numero     int NOT NULL CHECK (numero >= 1),
  definicao  jsonb NOT NULL,
  sql_sha256 text,
  comentario text,
  criado_por uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (segment_id, numero)
);
CREATE TRIGGER segment_versions_imutavel BEFORE UPDATE OR DELETE ON segment_versions
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- ---------------------------------------------------------------------
-- segment_snapshots + snapshot_leads: resultado congelado ("para quem foi enviado em 27/11?")
-- acao_id é preenchido quando a Ação existir (Fase 1b/1c).
-- ---------------------------------------------------------------------
CREATE TABLE segment_snapshots (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  segment_version_id uuid NOT NULL REFERENCES segment_versions (id) ON DELETE RESTRICT,
  acao_id            uuid,
  parametros         jsonb NOT NULL DEFAULT '{}'::jsonb,
  funil              jsonb NOT NULL,
  total              int NOT NULL CHECK (total >= 0),
  truncado           boolean NOT NULL,
  criado_por         uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX segment_snapshots_versao_idx ON segment_snapshots (tenant_id, segment_version_id);
CREATE TRIGGER segment_snapshots_imutavel BEFORE UPDATE OR DELETE ON segment_snapshots
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

CREATE TABLE snapshot_leads (
  snapshot_id      uuid NOT NULL REFERENCES segment_snapshots (id) ON DELETE RESTRICT,
  tenant_id        uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  ordem            int NOT NULL,
  cpf_cnpj_hash    bytea NOT NULL,
  cpf_cnpj_cifrado bytea NOT NULL,
  -- lead canônico SEM o CPF/CNPJ em claro
  lead             jsonb NOT NULL,
  PRIMARY KEY (snapshot_id, ordem)
);
CREATE INDEX snapshot_leads_hash_idx ON snapshot_leads (tenant_id, cpf_cnpj_hash);
CREATE TRIGGER snapshot_leads_imutavel BEFORE UPDATE OR DELETE ON snapshot_leads
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['data_sources', 'bancos_origem', 'suppression_list', 'segments',
                           'segment_versions', 'segment_snapshots', 'snapshot_leads'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolamento ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE ON data_sources TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON bancos_origem TO crm_app;
GRANT SELECT, INSERT, DELETE ON suppression_list TO crm_app;
GRANT UPDATE (motivo) ON suppression_list TO crm_app;
GRANT SELECT, INSERT, UPDATE ON segments TO crm_app;
GRANT SELECT, INSERT ON segment_versions TO crm_app;
GRANT SELECT, INSERT ON segment_snapshots TO crm_app;
GRANT SELECT, INSERT ON snapshot_leads TO crm_app;
