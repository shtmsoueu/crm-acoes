import { isIP } from 'node:net';
import pg from 'pg';
import Cursor from 'pg-cursor';
import type { ResultadoTesteConexao } from '@crm/contracts';
import type { LinhaOrigem } from '@crm/leads';
import {
  detalheSeguro,
  ErroConexao,
  MENSAGEM_CATEGORIA,
  resolverHostPermitido,
  resultadoErro,
  type ConsultaPronta,
  type CredenciaisBd,
  type DataSourceConnector,
  type Extracao,
  type OpcoesExtracao,
} from './comum.js';

const LOTE = 1000;

/** numeric e bigint como number; date como 'AAAA-MM-DD' (sem fuso). */
const TIPOS = {
  getTypeParser: ((oid: number, formato?: string) => {
    if (oid === 1700 || oid === 20) return (v: string | null) => (v === null ? null : Number(v));
    if (oid === 1082) return (v: string | null) => v;
    return pg.types.getTypeParser(oid, formato as 'text');
  }) as typeof pg.types.getTypeParser,
};

export function classificarErroPg(erro: unknown): ErroConexao {
  const e = erro as { code?: string; message?: string };
  const msg = String(e.message ?? '');
  const codigo = e.code ?? '';
  if (['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'EAI_AGAIN'].includes(codigo)) return new ErroConexao('rede', MENSAGEM_CATEGORIA.rede);
  if (codigo === 'ETIMEDOUT' || /timeout expired|Connection terminated due to connection timeout/i.test(msg)) return new ErroConexao('timeout', MENSAGEM_CATEGORIA.timeout);
  if (codigo === '57014') return new ErroConexao('timeout', 'A consulta passou do tempo limite e foi cancelada no banco.');
  if (codigo === '28P01' || codigo === '28000') return new ErroConexao('credencial', MENSAGEM_CATEGORIA.credencial);
  if (codigo === '3D000') return new ErroConexao('credencial', 'O banco informado não existe no servidor.');
  if (codigo === '42501') return new ErroConexao('permissao', 'O usuário não tem permissão de leitura em alguma tabela ou view da consulta.');
  if (codigo === '25006') return new ErroConexao('permissao', 'A consulta tentou escrever no banco e foi bloqueada (transação somente leitura).');
  if (/self[- ]signed|certificate|SSL|TLS/i.test(msg) || codigo.startsWith('ERR_TLS') || codigo.startsWith('DEPTH_ZERO') || codigo === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
    return new ErroConexao('tls', MENSAGEM_CATEGORIA.tls);
  }
  if (/^(42|22|0A|21)/.test(codigo)) return new ErroConexao('consulta', `${MENSAGEM_CATEGORIA.consulta} ${detalheSeguro(msg)}`);
  return new ErroConexao('desconhecido', MENSAGEM_CATEGORIA.desconhecido);
}

export class ConectorPostgres implements DataSourceConnector {
  constructor(
    private readonly cred: CredenciaisBd,
    private readonly opcoes: { permitirRedePrivada: boolean; timeoutConexaoMs?: number },
  ) {}

  private async conectar(): Promise<pg.Client> {
    const ip = await resolverHostPermitido(this.cred.host, this.opcoes.permitirRedePrivada);
    const cliente = new pg.Client({
      // Conecta no IP já verificado (evita DNS rebinding); TLS valida o nome original.
      host: ip,
      port: this.cred.porta,
      database: this.cred.banco,
      user: this.cred.usuario,
      password: this.cred.senha,
      ssl: this.cred.tls ? { rejectUnauthorized: this.cred.verificarCertificado, ...(isIP(this.cred.host) ? {} : { servername: this.cred.host }) } : false,
      connectionTimeoutMillis: this.opcoes.timeoutConexaoMs ?? 10_000,
      application_name: 'crm-acoes-leitura',
      types: TIPOS,
    });
    cliente.on('error', () => undefined); // erros assíncronos do socket são tratados na operação em curso
    try {
      await cliente.connect();
    } catch (erro) {
      await cliente.end().catch(() => undefined);
      throw classificarErroPg(erro);
    }
    return cliente;
  }

  async testar(): Promise<ResultadoTesteConexao> {
    const inicio = performance.now();
    let cliente: pg.Client | null = null;
    try {
      cliente = await this.conectar();
      const { rows } = await cliente.query<{ superusuario: boolean }>(
        'SELECT coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) AS superusuario',
      );
      if (rows[0]?.superusuario) {
        throw new ErroConexao('permissao', 'Superusuário não é aceito. Crie um usuário só com SELECT nas views autorizadas.');
      }
      return { ok: true, mensagem: 'Conexão estabelecida com usuário de leitura.', latenciaMs: Math.round(performance.now() - inicio) };
    } catch (erro) {
      return resultadoErro(erro, classificarErroPg, inicio);
    } finally {
      await cliente?.end().catch(() => undefined);
    }
  }

  async extrair(consulta: ConsultaPronta | null, opcoes: OpcoesExtracao): Promise<Extracao> {
    if (!consulta) throw new ErroConexao('consulta', 'Conexões de banco precisam de uma consulta SQL.');
    const cliente = await this.conectar();
    let truncado = false;
    try {
      // Defesa em profundidade além do validador: transação somente leitura + timeouts no servidor.
      await cliente.query('BEGIN READ ONLY');
      await cliente.query(`SET LOCAL statement_timeout = ${Math.floor(opcoes.timeoutMs)}`);
      await cliente.query("SET LOCAL lock_timeout = '5s'");
      await cliente.query(`SET LOCAL idle_in_transaction_session_timeout = ${Math.floor(opcoes.timeoutMs) + 10_000}`);
    } catch (erro) {
      await cliente.end().catch(() => undefined);
      throw classificarErroPg(erro);
    }

    async function* linhas(): AsyncGenerator<LinhaOrigem> {
      const cursor = cliente.query(new Cursor(consulta!.texto, consulta!.valores));
      let lidas = 0;
      try {
        for (;;) {
          let lote: LinhaOrigem[];
          try {
            lote = await cursor.read(LOTE);
          } catch (erro) {
            throw classificarErroPg(erro);
          }
          if (lote.length === 0) return;
          for (const linha of lote) {
            if (lidas >= opcoes.limiteLinhas) {
              truncado = true;
              return;
            }
            lidas++;
            yield linha;
          }
        }
      } finally {
        await cursor.close().catch(() => undefined);
        await cliente.query('ROLLBACK').catch(() => undefined);
        await cliente.end().catch(() => undefined);
      }
    }
    return { linhas: linhas(), truncado: () => truncado };
  }
}
