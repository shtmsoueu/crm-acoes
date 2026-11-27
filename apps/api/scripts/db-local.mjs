// Sobe um PostgreSQL local sem Docker (porta 5432), cria o banco crm_acoes e roda as migrations.
// Fica em primeiro plano; Ctrl+C para parar. Dados em <raiz>/.data/postgres.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarPostgresEmbutido } from './postgres-embutido.mjs';

const raiz = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const porta = Number(process.env.PGPORT_LOCAL ?? 5432);
const senhaApp = process.env.APP_DB_PASSWORD ?? 'crm_app_dev';

const { criarBanco, urlAdmin, parar } = await iniciarPostgresEmbutido({
  pasta: resolve(raiz, '.data/postgres'),
  porta,
  persistente: true,
});
await criarBanco('crm_acoes');
const { migrar } = await import('../dist/db/migrar.js');
const r = await migrar(urlAdmin('crm_acoes'), { senhaApp, log: (m) => console.log(`[migrar] ${m}`) });
console.log(`[db-local] migrations: ${r.aplicadas.length} aplicada(s), ${r.jaExistentes.length} já existente(s)`);
console.log(`[db-local] DATABASE_ADMIN_URL=${urlAdmin('crm_acoes')}`);
console.log(`[db-local] DATABASE_URL=postgresql://crm_app:${senhaApp}@localhost:${porta}/crm_acoes`);
console.log('[db-local] PostgreSQL no ar. Ctrl+C para parar.');

const encerrar = async () => {
  await parar();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
setInterval(() => {}, 1 << 30);
