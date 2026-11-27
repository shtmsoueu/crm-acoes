// Uso: MIGRATION_DATABASE_URL=... node dist/db/cli-migrar.js
// (DATABASE_ADMIN_URL continua aceito por compatibilidade com o docker-compose e a CI.)
// APP_DB_PASSWORD é OPCIONAL: só quando o crm_app foi criado pela própria migration (docker/CI).
// Se você criou o crm_app à mão com senha, não defina APP_DB_PASSWORD: a senha dele não é tocada.
import { descreverAlvo, migrar } from './migrar.js';

const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error('Defina MIGRATION_DATABASE_URL (usuário dono do schema, ex.: postgres) para rodar as migrations.');
  process.exit(1);
}

console.info(`[migrar] alvo: ${descreverAlvo(url)}`);
migrar(url, { senhaApp: process.env.APP_DB_PASSWORD || undefined, log: (m) => console.info(`[migrar] ${m}`) })
  .then((r) => {
    console.info(`[migrar] ok: ${r.aplicadas.length} aplicada(s), ${r.jaExistentes.length} já existente(s)`);
  })
  .catch((erro: Error) => {
    console.error(`[migrar] ${erro.message}`);
    process.exit(1);
  });
