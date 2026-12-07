-- =====================================================================
-- 0007 · Correções da 1c + formatos do Kolmeya (só arquivo, sem integração)
-- Prompt em vigor: docs/prompt-correcoes-1c-kolmeya.md. Formatos: docs/12-integracao-kolmeya.md §3–§6.
-- Toda tabela nova tem tenant_id + RLS ENABLE/FORCE.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tenant: aprovação por outra pessoa (item 3) e preço por SMS para a ficha e o painel (itens 26 e 29).
-- ---------------------------------------------------------------------
ALTER TABLE tenants
  ADD COLUMN aprovacao_outra_pessoa boolean NOT NULL DEFAULT true,
  ADD COLUMN preco_sms numeric(8, 4) NOT NULL DEFAULT 0.047 CHECK (preco_sms >= 0 AND preco_sms < 10);

-- ---------------------------------------------------------------------
-- Brand Kit: prefixo da carteira no Cod_Modelo (item 21). 1 a 3 letras (S, C, AR, AT, B, TW), único no tenant.
-- ---------------------------------------------------------------------
ALTER TABLE brand_kits ADD COLUMN prefixo_codigo text CHECK (prefixo_codigo ~ '^[A-Z]{1,3}$');
CREATE UNIQUE INDEX brand_kits_prefixo_unico ON brand_kits (tenant_id, prefixo_codigo) WHERE prefixo_codigo IS NOT NULL;
UPDATE brand_kits SET prefixo_codigo = CASE semente
    WHEN 'credor:serasa' THEN 'S'
    WHEN 'credor:carrefour' THEN 'C'
    WHEN 'credor:arc4' THEN 'AR'
    WHEN 'credor:atacadao' THEN 'AT'
    WHEN 'credor:btg' THEN 'B'
    WHEN 'credor:twcapital' THEN 'TW'
  END
 WHERE semente LIKE 'credor:%';

-- ---------------------------------------------------------------------
-- Fraseologia: quem editou cada versão (item 3: quem criou ou editou não aprova).
-- O CHECK do código já aceita S-ATR-04 e os antigos SMS-ATR-1.
-- ---------------------------------------------------------------------
ALTER TABLE fraseologias ADD COLUMN editado_por uuid[] NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------
-- Ação: CODACAO (item 23, chave para casar o job do Kolmeya na volta) e dados do disparo (item 27).
-- ---------------------------------------------------------------------
ALTER TABLE acoes
  ADD COLUMN codigo text CHECK (codigo ~ '^A[0-9]{4,6}$'),
  ADD COLUMN data_disparo date,
  ADD COLUMN hora_inicio time,
  ADD COLUMN modo_lote text NOT NULL DEFAULT '1000_min' CHECK (modo_lote IN ('1000_min', 'agendado'));
WITH n AS (
  SELECT id, 'A' || lpad(row_number() OVER (PARTITION BY tenant_id ORDER BY criado_em, id)::text, 4, '0') AS codigo FROM acoes
)
UPDATE acoes a SET codigo = n.codigo FROM n WHERE n.id = a.id;
ALTER TABLE acoes ALTER COLUMN codigo SET NOT NULL;
CREATE UNIQUE INDEX acoes_codigo_unico ON acoes (tenant_id, codigo);

-- ---------------------------------------------------------------------
-- Perfis de exportação fixos do sistema (item 22): só leitura, duplicáveis.
-- ---------------------------------------------------------------------
ALTER TABLE export_profiles
  ADD COLUMN sistema boolean NOT NULL DEFAULT false,
  ADD COLUMN semente text,
  ADD COLUMN padrao boolean NOT NULL DEFAULT false,
  -- Divide o arquivo também por tamanho (Kolmeya: 200 MB por arquivo).
  ADD COLUMN limite_bytes bigint CHECK (limite_bytes IS NULL OR limite_bytes BETWEEN 1048576 AND 1073741824),
  -- Mensagem com o delimitador ou aspas vira exceção em vez de ir entre aspas (o Kolmeya não lê aspas).
  ADD COLUMN sem_aspas boolean NOT NULL DEFAULT false,
  ADD COLUMN aguardando_exemplo boolean NOT NULL DEFAULT false,
  ADD COLUMN layout_kolmeya int;
ALTER TABLE export_profiles ADD CONSTRAINT export_profiles_semente_unica UNIQUE (tenant_id, semente);
ALTER TABLE export_profiles DROP CONSTRAINT export_profiles_limite_linhas_check;
ALTER TABLE export_profiles ADD CONSTRAINT export_profiles_limite_linhas_check CHECK (limite_linhas BETWEEN 100 AND 5000000);
-- "Remover ou arquivar os perfis genéricos de teste": todo perfil criado antes desta migration era de teste.
UPDATE export_profiles SET arquivado = true, atualizado_em = now() WHERE NOT arquivado;

-- ---------------------------------------------------------------------
-- Centros de custo do Kolmeya (item 25), digitados à mão e vinculados ao Brand Kit da carteira.
-- Sem integração: o id é o mesmo que o operador vê na tela do Kolmeya.
-- ---------------------------------------------------------------------
CREATE TABLE kolmeya_centros_custo (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id          uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  centro_id             int NOT NULL CHECK (centro_id > 0),
  nome                  text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 80),
  produto               text NOT NULL DEFAULT 'sms-score-short-code' CHECK (produto IN (
                          'sms-short-code', 'sms-short-code-link-shortener', 'sms-short-code-whatsapp-shortener', 'sms-plus',
                          'sms-score-short-code', 'sms-score-short-code-link-shortener', 'sms-score-short-code-whatsapp-shortener')),
  faixa_score           int NOT NULL DEFAULT 3 CHECK (faixa_score IN (2, 3)),
  remover_nao_perturbe  boolean NOT NULL DEFAULT false,
  -- Semente fictícia nasce inativa: só exporta depois que alguém confere o id no Kolmeya e ativa.
  ativo                 boolean NOT NULL DEFAULT true,
  -- Semente com id fictício: deixa de ser fictício quando alguém digita o id/nome conferidos no Kolmeya.
  ficticio              boolean NOT NULL DEFAULT false,
  semente               text,
  criado_por            uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em             timestamptz NOT NULL DEFAULT now(),
  atualizado_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, semente)
);
CREATE UNIQUE INDEX kolmeya_centros_kit_ativo ON kolmeya_centros_custo (tenant_id, brand_kit_id) WHERE ativo;

-- ---------------------------------------------------------------------
-- Download (item 2): token de uso único, 15 min, só para o usuário logado que o pediu. Só o hash fica no banco.
-- ---------------------------------------------------------------------
CREATE TABLE download_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  token_hash  bytea NOT NULL UNIQUE,
  usuario_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- O que baixar: arquivo de uma exportação ('0', '1', …, 'excecoes', 'ficha') ou o arquivo de blacklist de um retorno.
  export_id   uuid REFERENCES action_exports (id) ON DELETE CASCADE,
  retorno_id  uuid,
  arquivo     text NOT NULL CHECK (arquivo ~ '^([0-9]{1,3}|excecoes|ficha|blacklist)$'),
  expira_em   timestamptz NOT NULL,
  usado_em    timestamptz,
  usado_ip    inet,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  CHECK ((export_id IS NULL) <> (retorno_id IS NULL))
);
CREATE INDEX download_tokens_tenant_idx ON download_tokens (tenant_id, criado_em DESC);

-- ---------------------------------------------------------------------
-- Exportação: ficha de disparo (item 26) guardada com o manifesto (sem dado de lead).
-- ---------------------------------------------------------------------
ALTER TABLE action_exports ADD COLUMN ficha jsonb;
GRANT UPDATE (ficha) ON action_exports TO crm_app;

-- ---------------------------------------------------------------------
-- Retorno (itens 5 e 28): status "enviado" e "tentando enviar" do Kolmeya; arquivo de blacklist telefone;cpf.
-- ---------------------------------------------------------------------
ALTER TABLE retorno_eventos DROP CONSTRAINT retorno_eventos_evento_check;
ALTER TABLE retorno_eventos ADD CONSTRAINT retorno_eventos_evento_check
  CHECK (evento IN ('entregue', 'enviado', 'pendente', 'nao_entregue', 'invalido', 'clique', 'resposta', 'opt_out'));
ALTER TABLE retornos
  ADD COLUMN blacklist jsonb,
  ADD COLUMN blacklist_expira_em timestamptz;
ALTER TABLE download_tokens ADD CONSTRAINT download_tokens_retorno_fk FOREIGN KEY (retorno_id) REFERENCES retornos (id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------
-- Segmento: modelo de mapeamento salvo por fonte (item 13).
-- ---------------------------------------------------------------------
ALTER TABLE data_sources ADD COLUMN modelo_mapeamento jsonb;

-- ---------------------------------------------------------------------
-- RLS e permissões
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kolmeya_centros_custo', 'download_tokens'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolamento ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE ON kolmeya_centros_custo TO crm_app;
GRANT SELECT, INSERT ON download_tokens TO crm_app;
GRANT UPDATE (usado_em, usado_ip) ON download_tokens TO crm_app;

-- Arquivos de blacklist vencidos (o worker remove dentro de cada tenant), como em exportacoes_expiradas.
CREATE POLICY funcoes_auth ON retornos TO crm_auth USING (true);
GRANT SELECT ON retornos TO crm_auth;
CREATE FUNCTION retornos_blacklist_expirados(p_limite int DEFAULT 100)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT r.id, r.tenant_id FROM retornos r WHERE r.blacklist IS NOT NULL AND r.blacklist ->> 'chave' IS NOT NULL
          AND r.blacklist_expira_em < now() ORDER BY r.blacklist_expira_em LIMIT p_limite $$;
GRANT CREATE ON SCHEMA public TO crm_auth;
ALTER FUNCTION retornos_blacklist_expirados(int) OWNER TO crm_auth;
REVOKE CREATE ON SCHEMA public FROM crm_auth;
REVOKE EXECUTE ON FUNCTION retornos_blacklist_expirados(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retornos_blacklist_expirados(int) TO crm_app;
