import pg from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Acesso ao PostgreSQL com o papel crm_app (sujeito a RLS).
 * Toda leitura/escrita de dados de tenant passa por `comTenant`, que abre uma transação
 * e define app.tenant_id com escopo local — some no COMMIT/ROLLBACK, então a conexão
 * devolvida ao pool não carrega o tenant anterior.
 */
export class Banco {
  readonly pool: pg.Pool;

  constructor(url: string, opcoes: { max?: number; timeoutConsultaMs?: number } = {}) {
    this.pool = new pg.Pool({
      connectionString: url,
      max: opcoes.max ?? 10,
      statement_timeout: opcoes.timeoutConsultaMs ?? 15_000,
      application_name: 'crm-api',
    });
  }

  async comTenant<T>(tenantId: string, fn: (cliente: pg.PoolClient) => Promise<T>): Promise<T> {
    if (!UUID.test(tenantId)) throw new Error('tenantId inválido');
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const resultado = await fn(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (erro) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw erro;
    } finally {
      cliente.release();
    }
  }

  /** Consulta sem contexto de tenant: só para checagens técnicas (health, catálogo). */
  async consultaTecnica<R extends pg.QueryResultRow>(sql: string, params: unknown[] = []) {
    return this.pool.query<R>(sql, params);
  }

  async fechar(): Promise<void> {
    await this.pool.end();
  }
}
