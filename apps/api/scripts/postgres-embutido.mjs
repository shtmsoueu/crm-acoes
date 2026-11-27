// PostgreSQL embutido (binários reais via embedded-postgres) para máquinas SEM Docker.
// Usado pelos testes e pelo `pnpm db:local`. O caminho oficial continua sendo o docker-compose.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';

/**
 * @param {{ pasta: string, porta: number, persistente?: boolean }} opcoes
 */
export async function iniciarPostgresEmbutido({ pasta, porta, persistente = false }) {
  const pg = new EmbeddedPostgres({
    databaseDir: pasta,
    user: 'postgres',
    password: 'postgres',
    port: porta,
    persistent: persistente,
    onLog: () => {},
    onError: (m) => console.error('[postgres]', String(m)),
  });
  if (!existsSync(`${pasta}/PG_VERSION`)) await pg.initialise();
  await pg.start();
  return {
    pg,
    urlAdmin: (banco = 'postgres') => `postgresql://postgres:postgres@localhost:${porta}/${banco}`,
    parar: () => pg.stop(),
  };
}
