// O retorno cruza a exportação com o retrato do público (100 mil linhas ou mais). Sob RLS, uma condição de
// join calculada com `#>>` (não leakproof) fica fora do índice e a importação passa de 5 minutos quando a
// tabela ainda não tem estatísticas. Aqui se confere no plano que a chave primária é usada inteira.
import { afterAll, describe, expect, inject, it } from 'vitest';
import { SQL_EXPORTADOS } from '../src/acoes/retorno.js';
import { Banco } from '../src/db/banco.js';

const TENANT = 'dddddddd-0000-4000-8000-000000000004';
const ACAO = 'dddddddd-1111-4000-8000-000000000004';

const banco = new Banco(inject('urlApp'), { max: 1 });
afterAll(() => banco.fechar());

describe('consulta das linhas exportadas no retorno', () => {
  it('busca o lead do retrato pelo índice (snapshot_id, ordem), mesmo com RLS', async () => {
    const plano = await banco.comTenant(TENANT, async (c) => {
      // Tabelas vazias: sem isto o planejador leria tudo em sequência e o plano não diria nada.
      await c.query('SET LOCAL enable_seqscan = off');
      await c.query('SET LOCAL enable_bitmapscan = off');
      const r = await c.query<{ 'QUERY PLAN': string }>(`EXPLAIN (COSTS OFF) ${SQL_EXPORTADOS}`, [ACAO]);
      return r.rows.map((x) => x['QUERY PLAN']).join('\n');
    });

    expect(plano).toMatch(/Index Cond: .*snapshot_id = e\.snapshot_id/);
    expect(plano).not.toMatch(/Join Filter: .*snapshot_id/);
  });
});
