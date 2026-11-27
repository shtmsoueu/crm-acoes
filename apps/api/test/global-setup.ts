// Prepara um banco de teste limpo: usa TEST_DATABASE_ADMIN_URL (CI/docker) ou sobe um PostgreSQL embutido.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrar } from '../src/db/migrar.js';

const SENHA_APP = 'crm_app_teste';
const BANCO_TESTE = 'crm_teste';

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

export default async function setup(project: TestProject) {
  let parar: () => Promise<void> = async () => undefined;
  let urlServidor = process.env.TEST_DATABASE_ADMIN_URL;

  if (!urlServidor) {
    // @ts-expect-error módulo .mjs sem tipos
    const { iniciarPostgresEmbutido } = await import('../scripts/postgres-embutido.mjs');
    const pasta = mkdtempSync(join(tmpdir(), 'crm-pg-'));
    const porta = 54_000 + Math.floor(Math.random() * 1000);
    const emb = await iniciarPostgresEmbutido({ pasta, porta });
    urlServidor = emb.urlAdmin('postgres') as string;
    parar = async () => {
      await emb.parar();
      rmSync(pasta, { recursive: true, force: true });
    };
  }

  const admin = new pg.Client({ connectionString: urlServidor });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BANCO_TESTE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${BANCO_TESTE} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
  await admin.end();

  const urlAdmin = trocarBanco(urlServidor, BANCO_TESTE);
  await migrar(urlAdmin, { senhaApp: SENHA_APP });

  const urlApp = new URL(urlAdmin);
  urlApp.username = 'crm_app';
  urlApp.password = SENHA_APP;

  project.provide('urlAdmin', urlAdmin);
  project.provide('urlApp', urlApp.toString());

  return async () => {
    await parar();
  };
}
