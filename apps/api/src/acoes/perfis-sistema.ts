// Perfis de exportação fixos do Kolmeya (item 22; docs/12 §3–§4). Só leitura: para mudar, duplique.
// Regras de todos: .txt, ";", CRLF, UTF-8 sem BOM, telefone 55+DDD+número (13 dígitos), mensagem GSM-7
// sem acento e sem ";" com no máximo 160, CPF/CNPJ só com dígitos, partes de até 200 MB.
import type { ColunaPerfil, PerfilExportacao } from '@crm/contracts';
import type pg from 'pg';

const NOME_ARQUIVO = '{codacao}_{carteira}_{fase}_{codmodelo}_{data}_{seq}';
const DUZENTOS_MB = 200 * 1024 * 1024;

interface PerfilSistema extends PerfilExportacao {
  semente: string;
  padrao: boolean;
  aguardandoExemplo: boolean;
  layoutKolmeya: number;
}

const col = (titulo: string, campo: ColunaPerfil['campo']): ColunaPerfil => ({ titulo, campo, valor: null });

const BASE = {
  plataforma: 'Kolmeya',
  formato: 'txt',
  delimitador: ';',
  codificacao: 'utf8',
  cabecalho: true,
  formatoTelefone: 'ddi',
  limiteLinhas: 5_000_000,
  limiteBytes: DUZENTOS_MB,
  semAspas: true,
  nomeArquivo: NOME_ARQUIVO,
} as const;

export const PERFIS_SISTEMA: readonly PerfilSistema[] = [
  {
    ...BASE,
    semente: 'kolmeya:leal-3',
    nome: 'Kolmeya · Leal 3 colunas',
    colunas: [col('Telefone', 'telefone'), col('Msg', 'mensagem'), col('CPF/CNPJ', 'cpf_cnpj')],
    modoMensagem: 'mesclada',
    padrao: true,
    aguardandoExemplo: false,
    layoutKolmeya: 7,
  },
  {
    ...BASE,
    semente: 'kolmeya:leal-2',
    nome: 'Kolmeya · Leal 2 colunas',
    colunas: [col('Telefone', 'telefone'), col('Mensagem', 'mensagem')],
    modoMensagem: 'mesclada',
    padrao: false,
    aguardandoExemplo: false,
    layoutKolmeya: 7,
  },
  {
    ...BASE,
    semente: 'kolmeya:2489',
    nome: 'Kolmeya · Layout 2489',
    // A mensagem é digitada no formulário do Kolmeya com @NOME, @PRODUTO, @COD_BARRAS e @_PRIMEIRO_NOME
    // (vai na ficha). TODO(confirmar-doc-oficial): a confirmar com um arquivo de exemplo.
    colunas: [
      col('TELEFONE', 'telefone'),
      col('NOME', 'nome'),
      col('PRODUTO', 'produto'),
      col('CODIGO DE BARRAS', 'cod_barras'),
    ],
    modoMensagem: 'template',
    padrao: false,
    aguardandoExemplo: true,
    layoutKolmeya: 2489,
  },
];

/** Cria os perfis do sistema que faltam no tenant (idempotente). */
export async function garantirPerfisSistema(c: pg.PoolClient): Promise<void> {
  const existentes = new Set(
    (
      await c.query<{ semente: string }>('SELECT semente FROM export_profiles WHERE semente IS NOT NULL')
    ).rows.map((r) => r.semente),
  );
  for (const p of PERFIS_SISTEMA) {
    if (existentes.has(p.semente)) continue;
    await c.query(
      `INSERT INTO export_profiles (tenant_id, nome, plataforma, formato, delimitador, codificacao, cabecalho, colunas, formato_telefone, modo_mensagem,
         limite_linhas, limite_bytes, sem_aspas, nome_arquivo, sistema, semente, padrao, aguardando_exemplo, layout_kolmeya)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, true, $14, $15, $16, $17)
       ON CONFLICT DO NOTHING`,
      [
        p.nome,
        p.plataforma,
        p.formato,
        p.delimitador,
        p.codificacao,
        p.cabecalho,
        JSON.stringify(p.colunas),
        p.formatoTelefone,
        p.modoMensagem,
        p.limiteLinhas,
        p.limiteBytes,
        p.semAspas,
        p.nomeArquivo,
        p.semente,
        p.padrao,
        p.aguardandoExemplo,
        p.layoutKolmeya,
      ],
    );
  }
}
