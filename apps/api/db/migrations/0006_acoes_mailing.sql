-- =====================================================================
-- 0006 · Ação, jobs do worker, perfis de exportação, mailing e retorno (Fase 1c)
-- Doc 05 (com §6.1), DC-04 (fase obrigatória), DF-02 (Cod_Modelo), DF-06 (rodízio de
-- WhatsApp), DF-07 (janela por credor). Toda tabela tem tenant_id + RLS ENABLE/FORCE.
-- =====================================================================

-- ---------------------------------------------------------------------
-- DF-07: janela de disparo cadastrada no Brand Kit do credor.
-- Lista de faixas {dias: [1..7] (1 = segunda), inicio: 'HH:MM', fim: 'HH:MM'}. Vazia = sem janela.
-- ---------------------------------------------------------------------
ALTER TABLE brand_kits
  ADD COLUMN janela_disparo jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(janela_disparo) = 'array');

-- ---------------------------------------------------------------------
-- Perfis de exportação (doc 05 §2). Arquiva, não apaga: o manifesto guarda uma cópia do perfil usado.
-- ---------------------------------------------------------------------
CREATE TABLE export_profiles (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  nome              text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 80),
  plataforma        text NOT NULL CHECK (length(btrim(plataforma)) BETWEEN 2 AND 80),
  formato           text NOT NULL DEFAULT 'csv' CHECK (formato IN ('csv', 'txt')),
  delimitador       text NOT NULL DEFAULT ';' CHECK (delimitador IN (';', ',', '|', E'\t')),
  codificacao       text NOT NULL DEFAULT 'utf8' CHECK (codificacao IN ('utf8', 'latin1')),
  cabecalho         boolean NOT NULL DEFAULT true,
  colunas           jsonb NOT NULL CHECK (jsonb_typeof(colunas) = 'array' AND jsonb_array_length(colunas) BETWEEN 1 AND 40),
  formato_telefone  text NOT NULL DEFAULT 'ddi' CHECK (formato_telefone IN ('ddi', 'nacional', 'e164')),
  modo_mensagem     text NOT NULL DEFAULT 'mesclada' CHECK (modo_mensagem IN ('mesclada', 'template')),
  limite_linhas     int NOT NULL DEFAULT 50000 CHECK (limite_linhas BETWEEN 100 AND 1000000),
  nome_arquivo      text NOT NULL DEFAULT '{credor}_{acao}_{data}_{parte}' CHECK (length(nome_arquivo) BETWEEN 3 AND 120),
  -- TODO(confirmar-doc-oficial): SFTP e API de plataforma entram atrás de DispatchPlatform.
  destino           text NOT NULL DEFAULT 'download' CHECK (destino IN ('download')),
  arquivado         boolean NOT NULL DEFAULT false,
  criado_por        uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX export_profiles_nome_unico ON export_profiles (tenant_id, lower(nome)) WHERE NOT arquivado;

-- ---------------------------------------------------------------------
-- acoes: Credor (Brand Kit) + Fase (DC-04) + Público (segmento/snapshot) + Canal + Fraseologia + Perfil
-- ---------------------------------------------------------------------
CREATE TABLE acoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  nome              text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 120),
  fase              text NOT NULL CHECK (fase IN ('antecipacao', 'preventivo', 'atraso', 'ultimo_aviso', 'pos_quebra')),
  canal             text NOT NULL DEFAULT 'sms' CHECK (canal IN ('sms')),
  brand_kit_id      uuid NOT NULL REFERENCES brand_kits (id) ON DELETE RESTRICT,
  segment_id        uuid NOT NULL REFERENCES segments (id) ON DELETE RESTRICT,
  snapshot_id       uuid REFERENCES segment_snapshots (id) ON DELETE RESTRICT,
  export_profile_id uuid REFERENCES export_profiles (id) ON DELETE RESTRICT,
  regra_telefone    text NOT NULL DEFAULT 'melhor_celular' CHECK (regra_telefone IN ('melhor_celular', 'todos_celulares')),
  max_telefones     int NOT NULL DEFAULT 1 CHECK (max_telefones BETWEEN 1 AND 5),
  estratificar_por  text NOT NULL DEFAULT 'faixa_atraso' CHECK (estratificar_por IN ('faixa_atraso', 'nenhum')),
  data_limite       date,
  link              text CHECK (link IS NULL OR link ~ '^https://'),
  status            text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'exportada', 'arquivada')),
  criado_por        uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX acoes_tenant_idx ON acoes (tenant_id, atualizado_em DESC);

-- Variações A/B: cada uma é uma versão APROVADA de fraseologia (a regra é conferida na API e no worker).
CREATE TABLE acao_variacoes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  acao_id        uuid NOT NULL REFERENCES acoes (id) ON DELETE CASCADE,
  rotulo         text NOT NULL CHECK (rotulo ~ '^[A-E]$'),
  fraseologia_id uuid NOT NULL REFERENCES fraseologias (id) ON DELETE RESTRICT,
  UNIQUE (acao_id, rotulo),
  UNIQUE (acao_id, fraseologia_id)
);
CREATE INDEX acao_variacoes_acao_idx ON acao_variacoes (tenant_id, acao_id);

-- O acao_id previsto na 0003: snapshot gerado pela Ação já nasce ligado a ela (o snapshot é imutável).
ALTER TABLE segment_snapshots
  ADD CONSTRAINT segment_snapshots_acao_fk FOREIGN KEY (acao_id) REFERENCES acoes (id) ON DELETE RESTRICT;
CREATE INDEX segment_snapshots_acao_idx ON segment_snapshots (tenant_id, acao_id) WHERE acao_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- jobs: estado, progresso e resultado dos trabalhos do worker (fila durável no banco).
-- O transporte é BullMQ (Redis) quando houver REDIS_URL; sem Redis, em desenvolvimento, o worker
-- consulta esta tabela. O estado vive aqui nos dois casos: a tela lê o progresso do banco.
-- ---------------------------------------------------------------------
CREATE TABLE jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  tipo         text NOT NULL CHECK (tipo IN ('snapshot', 'qualidade', 'exportacao', 'retorno')),
  status       text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'executando', 'concluido', 'falhou')),
  progresso    int NOT NULL DEFAULT 0 CHECK (progresso BETWEEN 0 AND 100),
  etapa        text,
  entrada      jsonb NOT NULL DEFAULT '{}'::jsonb,
  resultado    jsonb,
  erro         text,
  tentativas   int NOT NULL DEFAULT 0,
  acao_id      uuid REFERENCES acoes (id) ON DELETE CASCADE,
  segment_id   uuid REFERENCES segments (id) ON DELETE CASCADE,
  criado_por   uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  iniciado_em  timestamptz,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz
);
CREATE INDEX jobs_pendentes_idx ON jobs (criado_em) WHERE status IN ('pendente', 'executando');
CREATE INDEX jobs_acao_idx ON jobs (tenant_id, acao_id, criado_em DESC);

-- ---------------------------------------------------------------------
-- action_exports (doc 05 §4): manifesto guardado; arquivos expiram (minimização, LGPD).
-- ---------------------------------------------------------------------
CREATE TABLE action_exports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  acao_id         uuid NOT NULL REFERENCES acoes (id) ON DELETE RESTRICT,
  job_id          uuid REFERENCES jobs (id) ON DELETE SET NULL,
  status          text NOT NULL CHECK (status IN ('pronta', 'expirada')),
  manifesto       jsonb NOT NULL,
  -- [{nome, chave, linhas, bytes, sha256}]; chave vira null quando o arquivo é removido
  arquivos        jsonb NOT NULL,
  excecoes        jsonb NOT NULL,
  total_linhas    int NOT NULL CHECK (total_linhas >= 0),
  total_excecoes  int NOT NULL CHECK (total_excecoes >= 0),
  expira_em       timestamptz NOT NULL,
  removido_em     timestamptz,
  criado_por      uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX action_exports_acao_idx ON action_exports (tenant_id, acao_id, criado_em DESC);
CREATE INDEX action_exports_expira_idx ON action_exports (expira_em) WHERE status = 'pronta';

-- Uma linha por contato exportado: liga o retorno ao Cod_Modelo e à variação (DF-02, doc 06).
-- Telefone só como HMAC. Imutável.
CREATE TABLE export_linhas (
  -- DEFERRABLE: o gerador grava as linhas em streaming e só insere a exportação no fim, na mesma transação.
  export_id     uuid NOT NULL REFERENCES action_exports (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  ordem         int NOT NULL,
  lead_ordem    int NOT NULL,
  telefone_hash bytea NOT NULL,
  variacao      text NOT NULL,
  cod_modelo    text NOT NULL,
  estrato       text,
  PRIMARY KEY (export_id, ordem)
);
CREATE INDEX export_linhas_telefone_idx ON export_linhas (tenant_id, telefone_hash);
CREATE TRIGGER export_linhas_imutavel BEFORE UPDATE OR DELETE ON export_linhas
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- ---------------------------------------------------------------------
-- Retorno da plataforma (doc 05 §5)
-- ---------------------------------------------------------------------
CREATE TABLE retornos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  acao_id       uuid NOT NULL REFERENCES acoes (id) ON DELETE RESTRICT,
  job_id        uuid REFERENCES jobs (id) ON DELETE SET NULL,
  nome_arquivo  text NOT NULL,
  arquivo_chave text,
  mapeamento    jsonb NOT NULL,
  resumo        jsonb,
  criado_por    uuid REFERENCES users (id) ON DELETE RESTRICT,
  criado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retornos_acao_idx ON retornos (tenant_id, acao_id, criado_em DESC);

CREATE TABLE retorno_eventos (
  retorno_id    uuid NOT NULL REFERENCES retornos (id) ON DELETE CASCADE,
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  linha         int NOT NULL,
  telefone_hash bytea NOT NULL,
  evento        text NOT NULL CHECK (evento IN ('entregue', 'nao_entregue', 'invalido', 'clique', 'resposta', 'opt_out')),
  cod_modelo    text,
  variacao      text,
  PRIMARY KEY (retorno_id, linha)
);
CREATE INDEX retorno_eventos_cod_idx ON retorno_eventos (tenant_id, cod_modelo);
CREATE TRIGGER retorno_eventos_imutavel BEFORE UPDATE OR DELETE ON retorno_eventos
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao();

-- Telefones inválidos recorrentes: higienizam as próximas ações (doc 05 §5).
CREATE TABLE telefones_invalidos (
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  telefone_hash bytea NOT NULL,
  ocorrencias   int NOT NULL DEFAULT 1 CHECK (ocorrencias >= 1),
  ultimo_em     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, telefone_hash)
);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['export_profiles', 'acoes', 'acao_variacoes', 'jobs', 'action_exports', 'export_linhas',
                           'retornos', 'retorno_eventos', 'telefones_invalidos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolamento ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE ON export_profiles TO crm_app;
GRANT SELECT, INSERT, UPDATE ON acoes TO crm_app;
GRANT SELECT, INSERT, DELETE ON acao_variacoes TO crm_app;
GRANT SELECT, INSERT, UPDATE ON jobs TO crm_app;
GRANT SELECT, INSERT ON action_exports TO crm_app;
GRANT UPDATE (status, arquivos, excecoes, removido_em) ON action_exports TO crm_app;
GRANT SELECT, INSERT ON export_linhas TO crm_app;
GRANT SELECT, INSERT, UPDATE ON retornos TO crm_app;
GRANT SELECT, INSERT ON retorno_eventos TO crm_app;
GRANT SELECT, INSERT, UPDATE ON telefones_invalidos TO crm_app;

-- ---------------------------------------------------------------------
-- O worker precisa achar trabalho SEM saber o tenant. Como no login (P22): funções SECURITY DEFINER
-- de dono crm_auth (NOLOGIN, sem BYPASSRLS), com política TO crm_auth só no que precisam.
-- O resto do job roda como crm_app, dentro do tenant devolvido.
-- ---------------------------------------------------------------------
CREATE POLICY funcoes_auth ON jobs           TO crm_auth USING (true) WITH CHECK (true);
CREATE POLICY funcoes_auth ON action_exports TO crm_auth USING (true);
GRANT SELECT, UPDATE ON jobs TO crm_auth;
GRANT SELECT ON action_exports TO crm_auth;

-- Reserva um job: o indicado (BullMQ) ou o mais antigo disponível (sem Redis). Um job "executando" sem
-- sinal de vida há 10 minutos (worker caiu) volta a ser elegível, até 3 tentativas.
CREATE FUNCTION jobs_reservar(p_id uuid DEFAULT NULL)
  RETURNS TABLE (id uuid, tenant_id uuid, tipo text)
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  UPDATE jobs j
     SET status = 'executando', tentativas = j.tentativas + 1, iniciado_em = now(), atualizado_em = now(), erro = NULL
   WHERE j.id = (
     SELECT x.id FROM jobs x
      WHERE (p_id IS NULL OR x.id = p_id)
        AND x.tentativas < 3
        AND (x.status = 'pendente' OR (x.status = 'executando' AND x.atualizado_em < now() - interval '10 minutes'))
      ORDER BY x.criado_em
      LIMIT 1
      FOR UPDATE SKIP LOCKED)
  RETURNING j.id, j.tenant_id, j.tipo
$$;

-- Job que esgotou as tentativas sem concluir vira "falhou" (para a tela não ficar girando).
CREATE FUNCTION jobs_encerrar_abandonados()
  RETURNS int
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  WITH f AS (
    UPDATE jobs SET status = 'falhou', erro = 'O processamento foi interrompido três vezes. Tente de novo.', atualizado_em = now()
     WHERE status = 'executando' AND tentativas >= 3 AND atualizado_em < now() - interval '10 minutes'
    RETURNING 1)
  SELECT count(*)::int FROM f
$$;

-- Exportações com arquivos vencidos (para o worker remover os arquivos dentro de cada tenant).
CREATE FUNCTION exportacoes_expiradas(p_limite int DEFAULT 100)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT e.id, e.tenant_id FROM action_exports e WHERE e.status = 'pronta' AND e.expira_em < now() ORDER BY e.expira_em LIMIT p_limite $$;

-- ALTER ... OWNER TO crm_auth exige CREATE no schema para o novo dono (a 0004 revogou). Concedido só aqui.
GRANT CREATE ON SCHEMA public TO crm_auth;
ALTER FUNCTION jobs_reservar(uuid) OWNER TO crm_auth;
ALTER FUNCTION jobs_encerrar_abandonados() OWNER TO crm_auth;
ALTER FUNCTION exportacoes_expiradas(int) OWNER TO crm_auth;
REVOKE CREATE ON SCHEMA public FROM crm_auth;

REVOKE EXECUTE ON FUNCTION jobs_reservar(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION jobs_encerrar_abandonados() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION exportacoes_expiradas(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jobs_reservar(uuid) TO crm_app;
GRANT EXECUTE ON FUNCTION jobs_encerrar_abandonados() TO crm_app;
GRANT EXECUTE ON FUNCTION exportacoes_expiradas(int) TO crm_app;
