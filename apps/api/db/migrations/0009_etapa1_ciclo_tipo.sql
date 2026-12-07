-- =====================================================================
-- 0009 · Etapa 1 (docs/13): ciclo de vida da ação, tipo de ação (Vencimentos | Ativo),
-- bloqueio de arquivos gerados com regras antigas e sinal de vida do worker.
-- Nada é apagado: as colunas fase/objetivo antigas ficam como estavam.
-- =====================================================================

-- A migração de dados precisa enxergar todos os tenants, mesmo que o papel de migration não tenha BYPASSRLS.
ALTER TABLE acoes NO FORCE ROW LEVEL SECURITY;
ALTER TABLE acao_variacoes NO FORCE ROW LEVEL SECURITY;
ALTER TABLE fraseologias NO FORCE ROW LEVEL SECURITY;
ALTER TABLE retornos NO FORCE ROW LEVEL SECURITY;
ALTER TABLE action_exports NO FORCE ROW LEVEL SECURITY;
ALTER TABLE brand_kits NO FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- Textos: o tipo vem do que já estava gravado. Lembrete (fora do pós-quebra) = Vencimentos; o resto = Ativo.
-- ---------------------------------------------------------------------
ALTER TABLE fraseologias ADD COLUMN tipo_acao text CHECK (tipo_acao IN ('vencimentos', 'ativo'));
-- Texto aprovado é imutável (trigger). Só a coluna nova é preenchida: o conteúdo não muda.
ALTER TABLE fraseologias DISABLE TRIGGER fraseologias_protecao;
UPDATE fraseologias SET tipo_acao = CASE WHEN objetivo = 'lembrete' AND fase <> 'pos_quebra' THEN 'vencimentos' ELSE 'ativo' END;
ALTER TABLE fraseologias ENABLE TRIGGER fraseologias_protecao;
ALTER TABLE fraseologias ALTER COLUMN tipo_acao SET NOT NULL;
-- Texto Ativo novo não tem etapa.
ALTER TABLE fraseologias ALTER COLUMN fase DROP NOT NULL;
ALTER TABLE fraseologias ADD CONSTRAINT fraseologias_vencimentos_tem_etapa CHECK (tipo_acao <> 'vencimentos' OR fase IS NOT NULL);

-- ---------------------------------------------------------------------
-- Ações: tipo, objetivo, régua e ciclo de vida
-- ---------------------------------------------------------------------
ALTER TABLE acoes
  ADD COLUMN tipo_acao text CHECK (tipo_acao IN ('vencimentos', 'ativo')),
  ADD COLUMN objetivo text CHECK (objetivo IN ('lembrete', 'oferta_desconto', 'quitacao', 'parcelamento', 'reativacao')),
  ADD COLUMN regua jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(regua) = 'array'),
  ADD COLUMN disparada_em timestamptz,
  ADD COLUMN disparo_quem_subiu text,
  ADD COLUMN disparo_registrado_por uuid REFERENCES users (id) ON DELETE RESTRICT;
ALTER TABLE acoes ALTER COLUMN fase DROP NOT NULL;

UPDATE acoes a SET tipo_acao = CASE
    WHEN a.fase <> 'pos_quebra' AND NOT EXISTS (
      SELECT 1 FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id
       WHERE v.acao_id = a.id AND f.tipo_acao = 'ativo')
    THEN 'vencimentos' ELSE 'ativo' END;
UPDATE acoes a SET objetivo = (
    SELECT f.objetivo FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id
     WHERE v.acao_id = a.id ORDER BY v.rotulo LIMIT 1)
 WHERE a.tipo_acao = 'ativo';
ALTER TABLE acoes ALTER COLUMN tipo_acao SET NOT NULL;

ALTER TABLE acoes DROP CONSTRAINT acoes_status_check;
UPDATE acoes a SET status = CASE
    WHEN EXISTS (SELECT 1 FROM retornos r WHERE r.acao_id = a.id AND r.resumo IS NOT NULL) THEN 'retorno_importado'
    ELSE 'arquivo_gerado' END
 WHERE a.status = 'exportada';
ALTER TABLE acoes ADD CONSTRAINT acoes_status_check CHECK (status IN (
  'rascunho', 'pronta', 'arquivo_gerado', 'disparada', 'retorno_importado', 'concluida', 'arquivada'));

-- ---------------------------------------------------------------------
-- Textos da ação: grupo (etapa ou faixa) e até 12 variações
-- ---------------------------------------------------------------------
ALTER TABLE acao_variacoes ADD COLUMN grupo text CHECK (length(grupo) BETWEEN 1 AND 20);
ALTER TABLE acao_variacoes DROP CONSTRAINT acao_variacoes_rotulo_check;
ALTER TABLE acao_variacoes ADD CONSTRAINT acao_variacoes_rotulo_check CHECK (rotulo ~ '^[A-L]$');
ALTER TABLE acao_variacoes DROP CONSTRAINT acao_variacoes_acao_id_fraseologia_id_key;
CREATE UNIQUE INDEX acao_variacoes_texto_grupo ON acao_variacoes (acao_id, fraseologia_id, coalesce(grupo, ''));

-- ---------------------------------------------------------------------
-- Arquivos gerados antes das regras novas (correções de 29/11: sem ficha no manifesto) não baixam mais.
-- ---------------------------------------------------------------------
ALTER TABLE action_exports ADD COLUMN versao_regras int NOT NULL DEFAULT 2;
UPDATE action_exports SET versao_regras = 1 WHERE NOT (manifesto ? 'ficha');

ALTER TABLE acoes FORCE ROW LEVEL SECURITY;
ALTER TABLE acao_variacoes FORCE ROW LEVEL SECURITY;
ALTER TABLE fraseologias FORCE ROW LEVEL SECURITY;
ALTER TABLE retornos FORCE ROW LEVEL SECURITY;
ALTER TABLE action_exports FORCE ROW LEVEL SECURITY;

-- Item 7: tira o jargão interno ("fichas M2 (Q2)") da observação dos Brand Kits já criados.
UPDATE brand_kits SET observacao = 'Valores da ficha de marca do credor. A confirmar com o kit oficial.'
 WHERE observacao = 'Valores das fichas M2. A confirmar com o kit oficial (Q2).';
ALTER TABLE brand_kits FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- Sinal de vida do worker. Uma sequência (não é tabela de dados, não tem nada de tenant): guarda só o
-- instante (epoch) do último sinal.
-- ---------------------------------------------------------------------
CREATE SEQUENCE worker_sinal;
GRANT SELECT, UPDATE ON SEQUENCE worker_sinal TO crm_app;
