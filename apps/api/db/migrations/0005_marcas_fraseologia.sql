-- =====================================================================
-- 0005 · Marcas (Brand Kits) e Fraseologia (Fase 1b)
-- Doc 03 §3/§6.1 (DC-02, DC-03, DF-03, DF-04, DT-06) e doc 04 §5/§8.1 (DF-01, DF-02).
-- Toda tabela tem tenant_id + RLS ENABLE/FORCE, como nas anteriores.
-- =====================================================================

-- ---------------------------------------------------------------------
-- brand_kits: Tenant (a assessoria) e Credor. Arquiva, não apaga (histórico das ações).
-- ---------------------------------------------------------------------
CREATE TABLE brand_kits (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  tipo                text NOT NULL CHECK (tipo IN ('tenant', 'credor')),
  -- Identificador estável do kit pré-carregado (coleção "credor" dos tokens); null para kits criados à mão.
  semente             text,
  nome                text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 80),
  cores               jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(cores) = 'object'),
  fonte               text,
  assinatura_posicao  text CHECK (assinatura_posicao IN ('topo', 'rodape')),
  tom_voz             text,
  palavras_proibidas  text[] NOT NULL DEFAULT '{}',
  assinatura_padrao   text,
  dominios_permitidos text[] NOT NULL DEFAULT '{}',
  diretriz_fotografia text,
  regra_logo          text,
  raio_bloco          int NOT NULL DEFAULT 24 CHECK (raio_bloco IN (16, 24, 32)),
  status_marca        text NOT NULL DEFAULT 'a_confirmar' CHECK (status_marca IN ('a_confirmar', 'pendente', 'confirmado')),
  observacao          text,
  arquivado           boolean NOT NULL DEFAULT false,
  criado_por          uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, semente)
);
CREATE INDEX brand_kits_tenant_idx ON brand_kits (tenant_id) WHERE NOT arquivado;
-- DC-02: um único Brand Kit de Tenant ativo por assessoria.
CREATE UNIQUE INDEX brand_kits_um_tenant ON brand_kits (tenant_id) WHERE tipo = 'tenant' AND NOT arquivado;
-- Nome único entre os kits ativos do tenant.
CREATE UNIQUE INDEX brand_kits_nome_unico ON brand_kits (tenant_id, lower(nome)) WHERE NOT arquivado;

-- ---------------------------------------------------------------------
-- Autorização de uso da marca (doc 03 §2): contrato, responsável e vigência.
-- Só pode ser revogada (revogada_em/por); o resto é imutável.
-- ---------------------------------------------------------------------
CREATE TABLE brand_kit_autorizacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id    uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  contrato        text NOT NULL,
  responsavel     text NOT NULL,
  assinada_em     date NOT NULL,
  vigencia_inicio date NOT NULL,
  vigencia_fim    date NOT NULL CHECK (vigencia_fim >= vigencia_inicio),
  observacao      text,
  revogada_em     timestamptz,
  revogada_por    uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_por      uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_kit_autorizacoes_kit_idx ON brand_kit_autorizacoes (tenant_id, brand_kit_id);

-- ---------------------------------------------------------------------
-- Regras verbais "usar/evitar" (DF-04)
-- ---------------------------------------------------------------------
CREATE TABLE brand_kit_regras_verbais (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id uuid NOT NULL REFERENCES brand_kits (id) ON DELETE CASCADE,
  tipo         text NOT NULL CHECK (tipo IN ('usar', 'evitar')),
  termo        text NOT NULL,
  orientacao   text,
  ordem        int NOT NULL DEFAULT 0
);
CREATE INDEX brand_kit_regras_kit_idx ON brand_kit_regras_verbais (tenant_id, brand_kit_id);

-- ---------------------------------------------------------------------
-- Ofertas e selos de campanha (DF-03): dados com fonte e validade
-- ---------------------------------------------------------------------
CREATE TABLE ofertas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  tipo         text NOT NULL CHECK (tipo IN ('desconto_percentual', 'parcelas', 'valor_minimo', 'selo')),
  descricao    text NOT NULL,
  valor        numeric(12, 2) CHECK (valor IS NULL OR valor > 0),
  fonte        text NOT NULL CHECK (length(btrim(fonte)) >= 2),
  valido_de    date NOT NULL,
  valido_ate   date NOT NULL CHECK (valido_ate >= valido_de),
  encerrada_em timestamptz,
  criado_por   uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  CHECK (tipo = 'selo' OR valor IS NOT NULL)
);
CREATE INDEX ofertas_kit_idx ON ofertas (tenant_id, brand_kit_id);

-- ---------------------------------------------------------------------
-- Canais oficiais (DF-03): link, WhatsApp, 0800, aviso antifraude literal…
-- ---------------------------------------------------------------------
CREATE TABLE canais_oficiais (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  tipo         text NOT NULL CHECK (tipo IN ('link', 'whatsapp', 'telefone', '0800', 'email', 'app', 'antifraude')),
  valor        text NOT NULL,
  fonte        text NOT NULL CHECK (length(btrim(fonte)) >= 2),
  valido_de    date NOT NULL,
  valido_ate   date CHECK (valido_ate IS NULL OR valido_ate >= valido_de),
  encerrado_em timestamptz,
  criado_por   uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX canais_oficiais_kit_idx ON canais_oficiais (tenant_id, brand_kit_id);

-- ---------------------------------------------------------------------
-- Logos (DT-06): por Brand Kit, com versão, arquivo cifrado fora de pasta pública
-- ---------------------------------------------------------------------
CREATE TABLE brand_kit_logos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  brand_kit_id  uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  variante      text NOT NULL CHECK (variante IN ('horizontal', 'vertical', 'negativo')),
  versao        int NOT NULL CHECK (versao >= 1),
  arquivo_chave text NOT NULL,
  mime          text NOT NULL CHECK (mime IN ('image/png')),
  bytes         int NOT NULL CHECK (bytes > 0),
  sha256        text NOT NULL,
  criado_por    uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_kit_id, variante, versao)
);
CREATE TRIGGER brand_kit_logos_imutavel BEFORE UPDATE OR DELETE ON brand_kit_logos
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- ---------------------------------------------------------------------
-- fraseologias: uma linha por VERSÃO. familia_id agrupa as versões do mesmo código (DF-02).
-- rascunho → em_revisao → aprovada | reprovada (→ rascunho). Aprovada é imutável.
-- ---------------------------------------------------------------------
CREATE TABLE fraseologias (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  familia_id             uuid NOT NULL,
  versao                 int NOT NULL CHECK (versao >= 1),
  codigo                 text NOT NULL CHECK (codigo ~ '^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$' AND length(codigo) BETWEEN 2 AND 24),
  brand_kit_id           uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  canal                  text NOT NULL DEFAULT 'sms' CHECK (canal IN ('sms')),
  fase                   text NOT NULL CHECK (fase IN ('antecipacao', 'preventivo', 'atraso', 'ultimo_aviso', 'pos_quebra')),
  objetivo               text NOT NULL CHECK (objetivo IN ('lembrete', 'oferta_desconto', 'quitacao', 'parcelamento', 'reativacao')),
  segment_id             uuid REFERENCES segments (id) ON DELETE RESTRICT,
  texto                  text NOT NULL,
  origem                 text NOT NULL CHECK (origem IN ('ia', 'manual', 'biblioteca')),
  status                 text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'em_revisao', 'aprovada', 'reprovada')),
  -- Resultado do validador determinístico na última gravação/decisão
  status_validador       text NOT NULL CHECK (status_validador IN ('OK', 'ACIMA DO LIMITE', 'CARACTERE INVÁLIDO', 'MARCADOR SOBRANDO', 'OFERTA INVÁLIDA')),
  validacao              jsonb NOT NULL,
  justificativa          text,
  comentario_decisao     text,
  criado_por             uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em              timestamptz NOT NULL DEFAULT now(),
  atualizado_em          timestamptz NOT NULL DEFAULT now(),
  enviado_revisao_por    uuid REFERENCES users (id) ON DELETE RESTRICT,
  enviado_revisao_em     timestamptz,
  decidido_por           uuid REFERENCES users (id) ON DELETE RESTRICT,
  decidido_em            timestamptz,
  UNIQUE (tenant_id, codigo, versao),
  UNIQUE (familia_id, versao),
  -- Aprovada sempre tem aprovador; com alerta do validador, só com justificativa (doc 04 §8)
  CHECK (status <> 'aprovada' OR (decidido_por IS NOT NULL AND decidido_em IS NOT NULL)),
  CHECK (status <> 'aprovada' OR status_validador = 'OK'),
  CHECK (status <> 'aprovada' OR jsonb_array_length(validacao -> 'alertas') = 0 OR length(btrim(coalesce(justificativa, ''))) >= 10),
  CHECK (status <> 'reprovada' OR length(btrim(coalesce(comentario_decisao, ''))) >= 5)
);
CREATE INDEX fraseologias_biblioteca_idx ON fraseologias (tenant_id, brand_kit_id, objetivo, status);
CREATE INDEX fraseologias_familia_idx ON fraseologias (tenant_id, familia_id);
-- Um código pertence a uma família só.
CREATE UNIQUE INDEX fraseologias_codigo_familia ON fraseologias (tenant_id, codigo) WHERE versao = 1;

-- Texto aprovado não muda (vira nova versão); aprovada não volta de status; nada é apagado.
CREATE FUNCTION fraseologia_proteger() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fraseologias não podem ser apagadas' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status = 'aprovada' THEN
    RAISE EXCEPTION 'fraseologia aprovada é imutável (edite criando nova versão)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.familia_id <> OLD.familia_id OR NEW.versao <> OLD.versao OR NEW.codigo <> OLD.codigo OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'identidade da fraseologia é imutável' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER fraseologias_protecao BEFORE UPDATE OR DELETE ON fraseologias
  FOR EACH ROW EXECUTE FUNCTION fraseologia_proteger();

-- ---------------------------------------------------------------------
-- usage_events: registro de uso/custo (doc 04 §9.3). Metering do plano usa na Fase 3.
-- ---------------------------------------------------------------------
CREATE TABLE usage_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    uuid REFERENCES users (id) ON DELETE RESTRICT,
  tipo       text NOT NULL CHECK (tipo IN ('llm_fraseologia')),
  provedor   text NOT NULL,
  modelo     text NOT NULL,
  quantidade int NOT NULL DEFAULT 1,
  tokens_entrada int NOT NULL DEFAULT 0,
  tokens_saida   int NOT NULL DEFAULT 0,
  metadados  jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_events_tenant_idx ON usage_events (tenant_id, criado_em);
CREATE TRIGGER usage_events_imutavel BEFORE UPDATE OR DELETE ON usage_events
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['brand_kits', 'brand_kit_autorizacoes', 'brand_kit_regras_verbais', 'ofertas',
                           'canais_oficiais', 'brand_kit_logos', 'fraseologias', 'usage_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolamento ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE ON brand_kits TO crm_app;
GRANT SELECT, INSERT ON brand_kit_autorizacoes TO crm_app;
GRANT UPDATE (revogada_em, revogada_por) ON brand_kit_autorizacoes TO crm_app;
GRANT SELECT, INSERT, DELETE ON brand_kit_regras_verbais TO crm_app;
GRANT SELECT, INSERT ON ofertas TO crm_app;
GRANT UPDATE (encerrada_em) ON ofertas TO crm_app;
GRANT SELECT, INSERT ON canais_oficiais TO crm_app;
GRANT UPDATE (encerrado_em) ON canais_oficiais TO crm_app;
GRANT SELECT, INSERT ON brand_kit_logos TO crm_app;
GRANT SELECT, INSERT, UPDATE ON fraseologias TO crm_app;
GRANT SELECT, INSERT ON usage_events TO crm_app;
