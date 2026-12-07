-- =====================================================================
-- 0008 · Canais oficiais "a confirmar" (item 10 das correções 1c, P89/P94)
-- Os canais das sementes vêm das fichas de marca em PDF (referencias/brandbooks) e nascem NÃO conferidos:
-- aparecem na tela com a fonte, mas não entram no disparo (rodízio de WhatsApp) até alguém conferir no
-- site oficial do credor. Canais já cadastrados por pessoas continuam valendo (DEFAULT true).
-- =====================================================================

ALTER TABLE canais_oficiais
  ADD COLUMN conferido     boolean NOT NULL DEFAULT true,
  ADD COLUMN conferido_por uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN conferido_em  timestamptz;

-- Quem cadastrou à mão já conferiu; só a conferência de canal semente grava quem e quando.
GRANT UPDATE (conferido, conferido_por, conferido_em) ON canais_oficiais TO crm_app;
