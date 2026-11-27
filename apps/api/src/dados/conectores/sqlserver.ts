import sql from 'mssql';
import type { ResultadoTesteConexao, TipoParametro } from '@crm/contracts';
import type { LinhaOrigem } from '@crm/leads';
import {
  detalheSeguro,
  ErroConexao,
  FilaLinhas,
  MENSAGEM_CATEGORIA,
  resolverHostPermitido,
  resultadoErro,
  type ConsultaPronta,
  type CredenciaisBd,
  type DataSourceConnector,
  type Extracao,
  type OpcoesExtracao,
} from './comum.js';

const TIPO_SQL: Record<TipoParametro, () => sql.ISqlType> = {
  texto: () => sql.NVarChar(500),
  inteiro: () => sql.BigInt(),
  decimal: () => sql.Decimal(18, 6),
  data: () => sql.Date(),
  booleano: () => sql.Bit(),
};

/** Números de erro do SQL Server para permissão negada (229, 230, 262, 297, 300) e objeto inválido (207, 208). */
export function classificarErroMssql(erro: unknown): ErroConexao {
  const e = erro as { code?: string; number?: number; message?: string; originalError?: { code?: string; message?: string } };
  const codigo = e.code ?? e.originalError?.code ?? '';
  const msg = String(e.message ?? e.originalError?.message ?? '');
  if (codigo === 'ELOGIN') return new ErroConexao('credencial', MENSAGEM_CATEGORIA.credencial);
  if (/certificate|self[- ]signed|SSL|TLS/i.test(msg)) return new ErroConexao('tls', MENSAGEM_CATEGORIA.tls);
  if (codigo === 'ETIMEOUT') return new ErroConexao('timeout', MENSAGEM_CATEGORIA.timeout);
  if (codigo === 'ESOCKET' || codigo === 'ECONNCLOSED') return new ErroConexao('rede', MENSAGEM_CATEGORIA.rede);
  if (e.number && [229, 230, 262, 297, 300].includes(e.number)) {
    return new ErroConexao('permissao', 'O usuário não tem permissão de leitura em alguma tabela ou view da consulta.');
  }
  if (codigo === 'EREQUEST' || e.number) return new ErroConexao('consulta', `${MENSAGEM_CATEGORIA.consulta} ${detalheSeguro(msg)}`);
  return new ErroConexao('desconhecido', MENSAGEM_CATEGORIA.desconhecido);
}

export class ConectorSqlServer implements DataSourceConnector {
  constructor(
    private readonly cred: CredenciaisBd,
    private readonly opcoes: { permitirRedePrivada: boolean; timeoutConexaoMs?: number },
  ) {}

  private async conectar(timeoutConsultaMs: number): Promise<sql.ConnectionPool> {
    // Verificação SSRF antes de conectar. O driver resolve o nome de novo (o TLS do SQL Server valida pelo nome):
    // resta o risco de DNS rebinding entre as duas resoluções — TODO(seguranca): fixar IP quando o tedious expuser SNI separado.
    await resolverHostPermitido(this.cred.host, this.opcoes.permitirRedePrivada);
    const pool = new sql.ConnectionPool({
      server: this.cred.host,
      port: this.cred.porta,
      database: this.cred.banco,
      user: this.cred.usuario,
      password: this.cred.senha,
      connectionTimeout: this.opcoes.timeoutConexaoMs ?? 10_000,
      requestTimeout: timeoutConsultaMs,
      pool: { min: 0, max: 1 },
      options: {
        encrypt: this.cred.tls,
        trustServerCertificate: !this.cred.verificarCertificado,
        appName: 'crm-acoes-leitura',
      },
    });
    pool.on('error', () => undefined);
    try {
      await pool.connect();
    } catch (erro) {
      await pool.close().catch(() => undefined);
      throw classificarErroMssql(erro);
    }
    return pool;
  }

  async testar(): Promise<ResultadoTesteConexao> {
    const inicio = performance.now();
    let pool: sql.ConnectionPool | null = null;
    try {
      pool = await this.conectar(15_000);
      const r = await pool.request().query<{ admin: number | null; dono: number | null }>(
        "SELECT IS_SRVROLEMEMBER('sysadmin') AS admin, IS_MEMBER('db_owner') AS dono",
      );
      const linha = r.recordset[0];
      if (linha?.admin === 1 || linha?.dono === 1) {
        throw new ErroConexao('permissao', 'sysadmin/db_owner não é aceito. Crie um login só com SELECT nas views autorizadas.');
      }
      return { ok: true, mensagem: 'Conexão estabelecida com usuário de leitura.', latenciaMs: Math.round(performance.now() - inicio) };
    } catch (erro) {
      return resultadoErro(erro, classificarErroMssql, inicio);
    } finally {
      await pool?.close().catch(() => undefined);
    }
  }

  async extrair(consulta: ConsultaPronta | null, opcoes: OpcoesExtracao): Promise<Extracao> {
    if (!consulta) throw new ErroConexao('consulta', 'Conexões de banco precisam de uma consulta SQL.');
    const pool = await this.conectar(opcoes.timeoutMs);
    // SQL Server não tem transação somente leitura: a consulta roda numa transação sempre desfeita (ROLLBACK),
    // com usuário só de SELECT e validação por parser antes (defesa em camadas).
    const tx = new sql.Transaction(pool);
    try {
      await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    } catch (erro) {
      await pool.close().catch(() => undefined);
      throw classificarErroMssql(erro);
    }
    const req = new sql.Request(tx);
    req.stream = true;
    for (const [nome, valor] of Object.entries(consulta.nomeados)) {
      req.input(nome, TIPO_SQL[consulta.tipos[nome] ?? 'texto'](), valor);
    }

    let truncado = false;
    let lidas = 0;
    let cancelado = false;
    const fila = new FilaLinhas<LinhaOrigem>(
      () => req.pause(),
      () => req.resume(),
    );
    req.on('row', (linha: LinhaOrigem) => {
      if (cancelado) return;
      if (lidas >= opcoes.limiteLinhas) {
        truncado = true;
        cancelado = true;
        req.cancel();
        fila.encerrar();
        return;
      }
      lidas++;
      fila.empurrar(linha);
    });
    req.on('error', (erro: unknown) => {
      if (cancelado) return; // cancelamento pelo limite não é erro
      fila.encerrar(classificarErroMssql(erro));
    });
    req.on('done', () => fila.encerrar());
    void req.query(consulta.texto).catch(() => undefined);

    async function* linhas(): AsyncGenerator<LinhaOrigem> {
      try {
        yield* fila;
      } finally {
        if (!cancelado) {
          cancelado = true;
          req.cancel();
        }
        await tx.rollback().catch(() => undefined);
        await pool.close().catch(() => undefined);
      }
    }
    return { linhas: linhas(), truncado: () => truncado };
  }
}
