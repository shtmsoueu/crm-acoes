import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import type { ResultadoTesteConexao } from '@crm/contracts';
import type { LinhaOrigem } from '@crm/leads';
import { ErroConexao, type ConsultaPronta, type DataSourceConnector, type Extracao, type OpcoesExtracao } from './comum.js';

export const TAMANHO_MAXIMO_ARQUIVO = 50 * 1024 * 1024;

export interface MetaArquivo {
  nomeOriginal: string;
  formato: 'csv' | 'xlsx';
  tamanho: number;
  codificacao?: 'utf-8' | 'windows-1252';
  delimitador?: string;
  planilha?: string;
}

export interface ArquivoLido {
  colunas: string[];
  linhas: LinhaOrigem[];
  meta: MetaArquivo;
}

/** Decodifica CSV: BOM/UTF-8 válido → UTF-8; senão Windows-1252 (padrão do Excel brasileiro). */
export function decodificar(buffer: Buffer): { texto: string; codificacao: 'utf-8' | 'windows-1252' } {
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    // TextDecoder já remove o BOM (ignoreBOM: false).
    return { texto, codificacao: 'utf-8' };
  } catch {
    return { texto: new TextDecoder('windows-1252').decode(buffer), codificacao: 'windows-1252' };
  }
}

/** Delimitador mais frequente na primeira linha, fora de aspas. Empate favorece ';' (Excel pt-BR). */
export function detectarDelimitador(texto: string): string {
  const candidatos = [';', ',', '\t', '|'];
  const contagem = new Map(candidatos.map((c) => [c, 0]));
  let aspas = false;
  for (const ch of texto) {
    if (ch === '"') aspas = !aspas;
    else if (!aspas && (ch === '\n' || ch === '\r')) break;
    else if (!aspas && contagem.has(ch)) contagem.set(ch, contagem.get(ch)! + 1);
  }
  let melhor = ';';
  for (const c of candidatos) if (contagem.get(c)! > contagem.get(melhor)!) melhor = c;
  return melhor;
}

/** Cabeçalhos limpos e únicos: vazio vira coluna_N; repetido ganha _2, _3… */
export function normalizarCabecalhos(brutos: unknown[]): string[] {
  const vistos = new Map<string, number>();
  return brutos.map((b, i) => {
    let nome = String(b ?? '').replace(/\s+/g, ' ').trim() || `coluna_${i + 1}`;
    const chave = nome.toLowerCase();
    const n = (vistos.get(chave) ?? 0) + 1;
    vistos.set(chave, n);
    if (n > 1) nome = `${nome}_${n}`;
    return nome;
  });
}

function lerCsv(buffer: Buffer, nome: string): ArquivoLido {
  const { texto, codificacao } = decodificar(buffer);
  const delimitador = detectarDelimitador(texto);
  let registros: string[][];
  try {
    registros = parse(texto, { delimiter: delimitador, relax_column_count: true, skip_empty_lines: true, relax_quotes: true, trim: true });
  } catch (erro) {
    // A mensagem do parser pode citar o conteúdo da linha: só a posição vai para o usuário.
    const linha = (erro as { lines?: number }).lines;
    throw new ErroConexao('consulta', `Não foi possível ler o CSV${linha ? ` (perto da linha ${linha})` : ''}. Confira aspas e separadores.`);
  }
  const [cabecalho, ...dados] = registros;
  if (!cabecalho) throw new ErroConexao('consulta', 'O arquivo está vazio.');
  const colunas = normalizarCabecalhos(cabecalho);
  const linhas = dados.map((r) => Object.fromEntries(colunas.map((c, i) => [c, r[i] ?? ''])));
  return { colunas, linhas, meta: { nomeOriginal: nome, formato: 'csv', tamanho: buffer.length, codificacao, delimitador } };
}

function valorCelula(v: ExcelJS.CellValue): unknown {
  if (v == null) return null;
  if (v instanceof Date || typeof v !== 'object') return v;
  if ('result' in v) return valorCelula(v.result as ExcelJS.CellValue);
  if ('richText' in v) return v.richText.map((t) => t.text).join('');
  if ('text' in v) return v.text;
  if ('error' in v) return null;
  return null;
}

async function lerXlsx(buffer: Buffer, nome: string): Promise<ArquivoLido> {
  const livro = new ExcelJS.Workbook();
  try {
    await livro.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new ErroConexao('consulta', 'Não foi possível abrir a planilha. Salve como .xlsx ou CSV e envie de novo.');
  }
  const planilha = livro.worksheets.find((p) => p.actualRowCount > 0);
  if (!planilha) throw new ErroConexao('consulta', 'A planilha está vazia.');
  const brutas: unknown[][] = [];
  planilha.eachRow({ includeEmpty: false }, (linha) => {
    const valores = linha.values as ExcelJS.CellValue[]; // índice 1-based
    brutas.push(valores.slice(1).map(valorCelula));
  });
  const [cabecalho, ...dados] = brutas;
  const colunas = normalizarCabecalhos(cabecalho ?? []);
  const linhas = dados.map((r) => Object.fromEntries(colunas.map((c, i) => [c, r[i] ?? null])));
  return { colunas, linhas, meta: { nomeOriginal: nome, formato: 'xlsx', tamanho: buffer.length, planilha: planilha.name } };
}

/** Lê CSV ou XLSX. Formato detectado pelo conteúdo (XLSX é um ZIP: começa com "PK"). */
export async function lerArquivo(buffer: Buffer, nome: string): Promise<ArquivoLido> {
  if (buffer.length > TAMANHO_MAXIMO_ARQUIVO) throw new ErroConexao('consulta', 'O arquivo passa de 50 MB.');
  const zip = buffer.subarray(0, 2).toString('latin1') === 'PK';
  if (zip) return lerXlsx(buffer, nome);
  if (/\.xls$/i.test(nome) || buffer.subarray(0, 4).toString('hex') === 'd0cf11e0') {
    throw new ErroConexao('consulta', 'Formato .xls antigo não é aceito. Salve como .xlsx ou CSV.');
  }
  return lerCsv(buffer, nome);
}

/** Modo C (doc 02 §3): o arquivo enviado é a origem; não há SQL. */
export class ConectorArquivo implements DataSourceConnector {
  constructor(private readonly carregar: () => Promise<{ buffer: Buffer; nome: string }>) {}

  async testar(): Promise<ResultadoTesteConexao> {
    const inicio = performance.now();
    try {
      const { buffer, nome } = await this.carregar();
      const lido = await lerArquivo(buffer, nome);
      return { ok: true, mensagem: `Arquivo legível: ${lido.linhas.length.toLocaleString('pt-BR')} linhas.`, latenciaMs: Math.round(performance.now() - inicio) };
    } catch (erro) {
      const e = erro instanceof ErroConexao ? erro : new ErroConexao('desconhecido', 'Não foi possível ler o arquivo.');
      return { ok: false, categoria: e.categoria, mensagem: e.message, latenciaMs: Math.round(performance.now() - inicio) };
    }
  }

  async extrair(_consulta: ConsultaPronta | null, opcoes: OpcoesExtracao): Promise<Extracao> {
    const { buffer, nome } = await this.carregar();
    const lido = await lerArquivo(buffer, nome);
    const truncado = lido.linhas.length > opcoes.limiteLinhas;
    async function* linhas() {
      yield* lido.linhas.slice(0, opcoes.limiteLinhas);
    }
    return { linhas: linhas(), truncado: () => truncado };
  }
}
