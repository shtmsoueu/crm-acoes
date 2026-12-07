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
    // UTF-8 sempre: no Windows o initdb usaria WIN1252, que não representa todo nome de lead.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    // Como root (CI em contêiner, VPS) o PostgreSQL não sobe: roda como o usuário "postgres",
    // criado se faltar, e dono da pasta de dados.
    createPostgresUser: process.getuid?.() === 0,
    onLog: () => {},
    onError: (m) => console.error('[postgres]', String(m)),
  });
  if (!existsSync(`${pasta}/PG_VERSION`)) await pg.initialise();
  await pg.start();
  return {
    pg,
    /** Cria o banco em UTF-8 (template0), independente da codificação do cluster. */
    criarBanco: async (banco) => {
      const { default: pgLib } = await import('pg');
      const c = new pgLib.Client({ connectionString: `postgresql://postgres:postgres@localhost:${porta}/postgres` });
      await c.connect();
      try {
        await c.query(`CREATE DATABASE ${banco} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
      } catch (erro) {
        if (!String(erro.message).includes('already exists')) throw erro;
      } finally {
        await c.end();
      }
    },
    urlAdmin: (banco = 'postgres') => `postgresql://postgres:postgres@localhost:${porta}/${banco}`,
    parar: () => pg.stop(),
  };
}
