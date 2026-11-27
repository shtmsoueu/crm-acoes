import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { CategoriaErroConexao, ResultadoTesteConexao } from '@crm/contracts';
import type { LinhaOrigem } from '@crm/leads';
import type { ConsultaPreparada } from '@crm/sql-guard';
import { redigir } from '../../auditoria/auditoria.js';

export type ConsultaPronta = Extract<ConsultaPreparada, { ok: true }>;

export interface OpcoesExtracao {
  limiteLinhas: number;
  timeoutMs: number;
}

export interface Extracao {
  /** Linhas em streaming; a conexão é liberada ao fim da iteração (ou no return/throw). */
  linhas: AsyncIterable<LinhaOrigem>;
  /** true se a origem tinha mais linhas que o limite do plano. Vale depois de consumir `linhas`. */
  truncado(): boolean;
}

/** Doc 02, prompt de construção item 1. */
export interface DataSourceConnector {
  testar(): Promise<ResultadoTesteConexao>;
  extrair(consulta: ConsultaPronta | null, opcoes: OpcoesExtracao): Promise<Extracao>;
}

export interface CredenciaisBd {
  host: string;
  porta: number;
  banco: string;
  usuario: string;
  senha: string;
  tls: boolean;
  verificarCertificado: boolean;
}

/** Erro de conexão já classificado e com mensagem segura para a tela (sem senha, host interno ou dado). */
export class ErroConexao extends Error {
  constructor(
    readonly categoria: CategoriaErroConexao,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export const MENSAGEM_CATEGORIA: Record<CategoriaErroConexao, string> = {
  rede: 'Não foi possível alcançar o servidor. Confira host, porta e a liberação do IP da plataforma no firewall.',
  credencial: 'Usuário, senha ou nome do banco recusados pelo servidor.',
  permissao: 'O usuário conectou, mas não tem permissão para esta leitura.',
  timeout: 'O servidor demorou demais para responder.',
  tls: 'Falha na conexão segura (TLS). Confira o certificado do servidor.',
  bloqueado: 'Endereço não permitido para conexão direta.',
  consulta: 'O banco recusou a consulta.',
  desconhecido: 'Falha inesperada ao conectar.',
};

// ---------------------------------------------------------------------------
// SSRF: o host vem do usuário. Endereços internos só com liberação explícita (dev/homologação).
// Bancos atrás de firewall usam o Agente on-premise (modo B), não a conexão direta.
// ---------------------------------------------------------------------------

function ipv4Interno(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function enderecoInterno(ip: string): boolean {
  if (isIP(ip) === 4) return ipv4Interno(ip);
  const v6 = ip.toLowerCase();
  const mapeado = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapeado) return ipv4Interno(mapeado[1]!);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff') || v6.startsWith('64:ff9b:');
}

/** Resolve o host e recusa se algum endereço for interno (a menos que liberado). Devolve o primeiro IP. */
export async function resolverHostPermitido(host: string, permitirRedePrivada: boolean): Promise<string> {
  let enderecos: string[];
  if (isIP(host)) enderecos = [host];
  else {
    try {
      enderecos = (await lookup(host, { all: true })).map((e) => e.address);
    } catch {
      throw new ErroConexao('rede', 'Não foi possível resolver o endereço do servidor (DNS).');
    }
  }
  if (!permitirRedePrivada && enderecos.some(enderecoInterno)) {
    throw new ErroConexao(
      'bloqueado',
      'Endereço interno ou privado não é permitido em conexão direta. Para bancos atrás de firewall, use o Agente on-premise (V1) ou o upload de arquivo.',
    );
  }
  return enderecos[0]!;
}

export function resultadoErro(erro: unknown, classificar: (e: unknown) => ErroConexao, inicio: number): ResultadoTesteConexao {
  const e = erro instanceof ErroConexao ? erro : classificar(erro);
  return { ok: false, categoria: e.categoria, mensagem: e.message, latenciaMs: Math.round(performance.now() - inicio) };
}

/** Detalhe do driver para erros de consulta: só identificadores ajudam; CPF eventualmente citado é mascarado. */
export function detalheSeguro(mensagem: unknown): string {
  return redigir(String(mensagem ?? '')).slice(0, 200);
}

/** Fila assíncrona simples para transformar eventos de driver em AsyncIterable com contrapressão. */
export class FilaLinhas<T> implements AsyncIterable<T> {
  private readonly buffer: T[] = [];
  private fim = false;
  private erro: unknown = null;
  private acordar: (() => void) | null = null;

  constructor(
    private readonly pausar: () => void,
    private readonly retomar: () => void,
    private readonly maximo = 2000,
  ) {}

  empurrar(item: T) {
    this.buffer.push(item);
    if (this.buffer.length >= this.maximo) this.pausar();
    this.acordar?.();
  }

  encerrar(erro?: unknown) {
    this.fim = true;
    if (erro) this.erro = erro;
    this.acordar?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    for (;;) {
      if (this.buffer.length) {
        const item = this.buffer.shift()!;
        if (this.buffer.length < this.maximo / 2) this.retomar();
        yield item;
        continue;
      }
      if (this.erro) throw this.erro;
      if (this.fim) return;
      await new Promise<void>((r) => (this.acordar = r));
      this.acordar = null;
    }
  }
}
