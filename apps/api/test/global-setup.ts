// Prepara um banco de teste limpo. Três modos, nesta ordem:
//  1. CI/docker:  TEST_DATABASE_ADMIN_URL definido → cria crm_teste nesse servidor e ativa o crm_app com senha de teste.
//  2. PG real:    o .env da raiz tem MIGRATION_DATABASE_URL e DATABASE_URL → cria crm_acoes_teste NO SEU servidor,
//                 migra com o usuário de migration e conecta como o SEU crm_app (a senha dele NÃO é alterada).
//  3. Embutido:   sem nada disso (ou TEST_PG=embutido) → sobe um PostgreSQL descartável.
// O .env é lido para um objeto local, nunca para process.env: nenhum teste alcança o banco crm_acoes real por acidente.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { descreverAlvo, migrar } from '../src/db/migrar.js';

const SENHA_APP_CI = 'crm_app_teste';
const BANCO_CI = 'crm_teste';
const BANCO_PG_REAL = 'crm_acoes_teste';

declare module 'vitest' {
  export interface ProvidedContext {
    urlAdmin: string;
    urlApp: string;
  }
}

function trocarBanco(url: string, banco: string) {
  const u = new URL(url);
  u.pathname = `/${banco}`;
  return u.toString();
}

const nomeBanco = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));

function envDaRaiz(): Record<string, string | undefined> {
  const arquivo = resolve(fileURLToPath(new URL('../../..', import.meta.url)), '.env');
  return existsSync(arquivo) ? (parseEnv(readFileSync(arquivo, 'utf8')) as Record<string, string | undefined>) : {};
}

async function recriarBanco(urlServidor: string, banco: string) {
  const admin = new pg.Client({ connectionString: urlServidor });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${banco} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${banco} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
  } finally {
    await admin.end();
  }
}

async function apagarBanco(urlServidor: string, banco: string) {
  const admin = new pg.Client({ connectionString: urlServidor });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${banco} WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

async function versaoServidor(url: string): Promise<string> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query<{ v: string }>("SELECT current_setting('server_version') AS v")).rows[0]!.v;
  } finally {
    await c.end();
  }
}

export default async function setup(project: TestProject) {
  const env = envDaRaiz();
  const forcarEmbutido = process.env.TEST_PG === 'embutido';
  let urlAdmin: string;
  let urlApp: string;
  let modo: string;
  let finalizar: () => Promise<void>;

  if (process.env.TEST_DATABASE_ADMIN_URL) {
    // 1. CI / docker-compose
    const urlServidor = process.env.TEST_DATABASE_ADMIN_URL;
    await recriarBanco(urlServidor, BANCO_CI);
    urlAdmin = trocarBanco(urlServidor, BANCO_CI);
    await migrar(urlAdmin, { senhaApp: SENHA_APP_CI });
    const u = new URL(urlAdmin);
    u.username = 'crm_app';
    u.password = SENHA_APP_CI;
    urlApp = u.toString();
    modo = 'CI (TEST_DATABASE_ADMIN_URL)';
    finalizar = async () => undefined;
  } else if (!forcarEmbutido && env.MIGRATION_DATABASE_URL && env.DATABASE_URL) {
    // 2. PostgreSQL real da máquina (sem Docker)
    const proibidos = new Set([nomeBanco(env.MIGRATION_DATABASE_URL), nomeBanco(env.DATABASE_URL)]);
    if (proibidos.has(BANCO_PG_REAL)) {
      throw new Error(`O banco de teste (${BANCO_PG_REAL}) não pode ser o mesmo do .env. Os testes apagam e recriam esse banco.`);
    }
    const urlServidor = trocarBanco(env.MIGRATION_DATABASE_URL, 'postgres');
    await recriarBanco(urlServidor, BANCO_PG_REAL);
    urlAdmin = trocarBanco(env.MIGRATION_DATABASE_URL, BANCO_PG_REAL);
    await migrar(urlAdmin); // sem senhaApp: o seu crm_app já tem login e senha; não mexemos nele
    urlApp = trocarBanco(env.DATABASE_URL, BANCO_PG_REAL);
    modo = 'PostgreSQL real do .env';
    finalizar = () => apagarBanco(urlServidor, BANCO_PG_REAL);
  } else {
    // 3. Embutido descartável
    // @ts-expect-error módulo .mjs sem tipos
    const { iniciarPostgresEmbutido } = await import('../scripts/postgres-embutido.mjs');
    const pasta = mkdtempSync(join(tmpdir(), 'crm-pg-'));
    const porta = 54_000 + Math.floor(Math.random() * 1000);
    const emb = await iniciarPostgresEmbutido({ pasta, porta });
    const urlServidor = emb.urlAdmin('postgres') as string;
    await recriarBanco(urlServidor, BANCO_CI);
    urlAdmin = trocarBanco(urlServidor, BANCO_CI);
    await migrar(urlAdmin, { senhaApp: SENHA_APP_CI });
    const u = new URL(urlAdmin);
    u.username = 'crm_app';
    u.password = SENHA_APP_CI;
    urlApp = u.toString();
    modo = 'PostgreSQL embutido';
    finalizar = async () => {
      await emb.parar();
      rmSync(pasta, { recursive: true, force: true });
    };
  }

  // Evidência de ONDE os testes rodaram (sem credenciais).
  console.info(`[testes] banco: ${modo} · PostgreSQL ${await versaoServidor(urlAdmin)} · ${descreverAlvo(urlAdmin)} · app como "${new URL(urlApp).username}"`);

  project.provide('urlAdmin', urlAdmin);
  project.provide('urlApp', urlApp);

  return finalizar;
}
