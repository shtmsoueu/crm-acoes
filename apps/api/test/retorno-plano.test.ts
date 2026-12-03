// O retorno cruza a exportação com o retrato do público (100 mil linhas ou mais). Sob RLS e sem estatísticas,
// o PostgreSQL pode varrer o retrato inteiro UMA VEZ POR LINHA exportada, e a importação passa de 5 minutos.
// Por isso o retrato é lido à parte, numa passada só: nenhum plano possível junta as duas tabelas grandes.
import { afterAll, describe, expect, inject, it } from 'vitest';
import { SQL_CPFS_DO_RETRATO, SQL_EXPORTADOS } from '../src/acoes/retorno.js';
import { Banco } from '../src/db/banco.js';

const TENANT = 'dddddddd-0000-4000-8000-000000000004';
const ID = 'dddddddd-1111-4000-8000-000000000004';

const banco = new Banco(inject('urlApp'), { max: 1 });
afterAll(() => banco.fechar());

const plano = (sql: string) =>
  banco.comTenant(TENANT, async (c) => {
    const r = await c.query<{ 'QUERY PLAN': string }>(`EXPLAIN (COSTS OFF) ${sql}`, [ID]);
    return r.rows.map((x) => x['QUERY PLAN']).join('\n');
  });

describe('consultas das linhas exportadas no retorno', () => {
  it('as linhas exportadas não são juntadas com o retrato no banco', async () => {
    expect(await plano(SQL_EXPORTADOS)).not.toContain('snapshot_leads');
  });

  it('o retrato é lido numa passada só, sem laço aninhado', async () => {
    const p = await plano(SQL_CPFS_DO_RETRATO);
    expect(p).toContain('snapshot_leads');
    expect(p).not.toContain('Nested Loop');
  });
});
