// O PostgreSQL pode encerrar conexões a qualquer momento (reinício, atualização, manutenção: 57P01).
// Isso não pode derrubar o processo: foi assim que o worker morreu e a ação ficou em "Aguardando o worker".
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { Banco } from '../src/db/banco.js';

const TENANT = 'cccccccc-0000-4000-8000-000000000003';

let carrasco: pg.Client;
const abertos: Banco[] = [];

beforeAll(async () => {
  // Mesmo papel do app: um papel pode encerrar as próprias conexões, sem precisar de superusuário.
  carrasco = new pg.Client({ connectionString: inject('urlApp') });
  await carrasco.connect();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(abertos.splice(0).map((b) => b.fechar()));
});
afterAll(async () => {
  await carrasco.end();
});

function novoBanco() {
  const banco = new Banco(inject('urlApp'), { max: 1 });
  abertos.push(banco);
  return banco;
}

const pidDe = async (c: { query: pg.PoolClient['query'] }) =>
  (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;

async function encerrar(pid: number) {
  await carrasco.query('SELECT pg_terminate_backend($1)', [pid]);
  // O aviso do servidor chega pelo socket logo depois; espera o evento ser entregue.
  await new Promise((r) => setTimeout(r, 300));
}

describe('Banco: conexão encerrada pelo servidor', () => {
  it('com a conexão ociosa no pool, registra o aviso e volta a funcionar', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const banco = novoBanco();
    const antes = await banco.comTenant(TENANT, pidDe);

    await encerrar(antes);

    const depois = await banco.comTenant(TENANT, pidDe);
    expect(depois).not.toBe(antes);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('57P01'));
    // Nunca despeja o objeto do cliente (host, usuário, chave) no log.
    for (const chamada of log.mock.calls) expect(chamada).toEqual([expect.any(String)]);
  });

  it('com a conexão em uso, a operação falha sem derrubar o processo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const banco = novoBanco();

    await expect(
      banco.comTenant(TENANT, async (c) => {
        await encerrar(await pidDe(c));
        await c.query('SELECT 1');
      }),
    ).rejects.toThrow();

    expect(await banco.comTenant(TENANT, pidDe)).toBeGreaterThan(0);
  });
});
