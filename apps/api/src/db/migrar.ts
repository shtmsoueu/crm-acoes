import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** Pasta das migrations SQL puras (as mesmas para docker-compose, CI e testes). */
export const PASTA_MIGRATIONS = fileURLToPath(new URL('../../db/migrations', import.meta.url));

/** host:porta/banco, sem usuário nem senha: o único jeito de citar uma URL de banco em log. */
export function descreverAlvo(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return '(URL inválida)';
  }
}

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
    const { rows: cod } = await cliente.query<{ codificacao: string }>(
      'SELECT pg_encoding_to_char(encoding) AS codificacao FROM pg_database WHERE datname = current_database()',
    );
    if (cod[0]?.codificacao !== 'UTF8') {
      throw new Error(
        `O banco precisa estar em UTF8 (está em ${cod[0]?.codificacao}). Recrie com: CREATE DATABASE <nome> ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`,
      );
    }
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

    // Regra 1: a aplicação nunca pode furar o RLS. Não alteramos um papel que você administra; só recusamos.
    const { rows: papel } = await cliente.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'crm_app'",
    );
    if (papel[0]?.rolsuper || papel[0]?.rolbypassrls) {
      throw new Error(
        'O papel crm_app está com SUPERUSER ou BYPASSRLS, o que anula o RLS. Corrija com: ALTER ROLE crm_app NOSUPERUSER NOBYPASSRLS;',
      );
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
