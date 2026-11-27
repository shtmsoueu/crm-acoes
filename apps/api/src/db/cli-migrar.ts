// Uso: DATABASE_ADMIN_URL=... APP_DB_PASSWORD=... node dist/db/cli-migrar.js
import { migrar } from './migrar.js';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error('Defina DATABASE_ADMIN_URL (usuário dono do schema) para rodar as migrations.');
  process.exit(1);
}

migrar(url, { senhaApp: process.env.APP_DB_PASSWORD, log: (m) => console.info(`[migrar] ${m}`) })
  .then((r) => {
    console.info(`[migrar] ok: ${r.aplicadas.length} aplicada(s), ${r.jaExistentes.length} já existente(s)`);
  })
  .catch((erro: Error) => {
    console.error(`[migrar] ${erro.message}`);
    process.exit(1);
  });
