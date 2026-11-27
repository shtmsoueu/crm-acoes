import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** Pasta das migrations SQL puras (as mesmas para docker-compose, CI e testes). */
export const PASTA_MIGRATIONS = fileURLToPath(new URL('../../db/migrations', import.meta.url));

export interface ResultadoMigracao {
  aplicadas: string[];
  jaExistentes: string[];
}

/**
 * Aplica as migrations pendentes, cada uma em sua transação, e registra em schema_migrations.
 * Se `senhaApp` vier, ativa o login do papel crm_app com essa senha (fora do versionamento).
 */
export async function migrar(urlAdmin: string, opcoes: { senhaApp?: string; log?: (m: string) => void } = {}) {
  const log = opcoes.log ?? (() => undefined);
  const cliente = new pg.Client({ connectionString: urlAdmin });
  await cliente.connect();
  try {
    await cliente.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      versao text PRIMARY KEY,
      aplicada_em timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await cliente.query<{ versao: string }>('SELECT versao FROM schema_migrations');
    const feitas = new Set(rows.map((r) => r.versao));
    const arquivos = readdirSync(PASTA_MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const resultado: ResultadoMigracao = { aplicadas: [], jaExistentes: [] };
    for (const arquivo of arquivos) {
      if (feitas.has(arquivo)) {
        resultado.jaExistentes.push(arquivo);
        continue;
      }
      const sql = readFileSync(join(PASTA_MIGRATIONS, arquivo), 'utf8');
      await cliente.query('BEGIN');
      try {
        await cliente.query(sql);
        await cliente.query('INSERT INTO schema_migrations (versao) VALUES ($1)', [arquivo]);
        await cliente.query('COMMIT');
        resultado.aplicadas.push(arquivo);
        log(`migration aplicada: ${arquivo}`);
      } catch (erro) {
        await cliente.query('ROLLBACK');
        throw new Error(`Falha na migration ${arquivo}: ${(erro as Error).message}`, { cause: erro });
      }
    }

    if (opcoes.senhaApp) {
      // ALTER ROLE não aceita parâmetro; escapeLiteral evita injeção na senha.
      await cliente.query(`ALTER ROLE crm_app WITH LOGIN PASSWORD ${cliente.escapeLiteral(opcoes.senhaApp)}`);
      log('login do papel crm_app ativado');
    }
    return resultado;
  } finally {
    await cliente.end();
  }
}
