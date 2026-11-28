import { z } from 'zod';
import { Fase } from './fraseologia';

// ---------------------------------------------------------------------------
// Janela de disparo por credor (DF-07), cadastrada no Brand Kit
// ---------------------------------------------------------------------------

const Hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (ex.: 08:00).');

/** 1 = segunda … 7 = domingo (ISO 8601). */
export const DiaSemana = z.number().int().min(1).max(7);

export const SIGLA_DIA: Readonly<Record<number, string>> = Object.freeze({
  1: 'seg',
  2: 'ter',
  3: 'qua',
  4: 'qui',
  5: 'sex',
  6: 'sab',
  7: 'dom',
});

export const FaixaJanela = z
  .object({ dias: z.array(DiaSemana).min(1).max(7), inicio: Hora, fim: Hora })
  .refine((f) => f.inicio < f.fim, { message: 'O fim precisa ser depois do início.', path: ['fim'] })
  .transform((f) => ({ ...f, dias: [...new Set(f.dias)].sort((a, b) => a - b) }));
export type FaixaJanela = z.output<typeof FaixaJanela>;

export const JanelaDisparo = z
  .array(FaixaJanela)
  .max(7)
  .refine((faixas) => {
    const dias = faixas.flatMap((f) => f.dias);
    return new Set(dias).size === dias.length;
  }, 'Cada dia da semana pode aparecer em uma faixa só.');
export type JanelaDisparo = z.output<typeof JanelaDisparo>;

/** "seg-sex 08:00-20:00; sab 08:00-14:00". Vazia: "sem janela cadastrada". */
export function descreverJanela(janela: readonly FaixaJanela[]): string {
  if (janela.length === 0) return 'sem janela cadastrada';
  const ordenadas = [...janela].sort((a, b) => (a.dias[0] ?? 0) - (b.dias[0] ?? 0));
  return ordenadas
    .map((f) => {
      const d = [...f.dias].sort((a, b) => a - b);
      const continuos = d.length > 1 && d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
      const dias = continuos
        ? `${SIGLA_DIA[d[0]!]}-${SIGLA_DIA[d.at(-1)!]}`
        : d.map((x) => SIGLA_DIA[x]).join(',');
      return `${dias} ${f.inicio}-${f.fim}`;
    })
    .join('; ');
}

// ---------------------------------------------------------------------------
// Perfis de exportação (doc 05 §2)
// ---------------------------------------------------------------------------

/** O que pode virar coluna do mailing. `fixo` usa o valor informado na coluna. */
export const CampoMailing = z.enum([
  'telefone',
  'mensagem',
  'cod_modelo',
  'variacao',
  'id_cliente',
  'primeiro_nome',
  'cpf_final',
  'valor_divida',
  'valor_proposta',
  'link',
  'whatsapp',
  'banco_origem',
  'data_limite',
  'credor',
  'fase',
  'acao',
  'janela',
  'fixo',
]);
export type CampoMailing = z.infer<typeof CampoMailing>;

export const ROTULO_CAMPO_MAILING: Readonly<Record<CampoMailing, string>> = Object.freeze({
  telefone: 'Telefone',
  mensagem: 'Mensagem',
  cod_modelo: 'Cod_Modelo (DF-02)',
  variacao: 'Variação A/B',
  id_cliente: 'Identificador do cliente',
  primeiro_nome: 'Primeiro nome',
  cpf_final: 'Final do CPF',
  valor_divida: 'Valor da dívida',
  valor_proposta: 'Valor da proposta',
  link: 'Link',
  whatsapp: 'WhatsApp (rodízio)',
  banco_origem: 'Banco de origem',
  data_limite: 'Data limite',
  credor: 'Credor',
  fase: 'Fase',
  acao: 'Nome da ação',
  janela: 'Janela de disparo',
  fixo: 'Valor fixo',
});

export const ColunaPerfil = z
  .object({
    titulo: z.string().trim().min(1).max(40),
    campo: CampoMailing,
    valor: z
      .string()
      .trim()
      .max(80)
      .nullish()
      .transform((v) => v ?? null),
  })
  .refine((c) => c.campo !== 'fixo' || Boolean(c.valor), {
    message: 'Informe o valor fixo.',
    path: ['valor'],
  });
export type ColunaPerfil = z.output<typeof ColunaPerfil>;

export const FormatoTelefone = z.enum(['ddi', 'nacional', 'e164']);
export type FormatoTelefone = z.infer<typeof FormatoTelefone>;
export const ROTULO_FORMATO_TELEFONE: Readonly<Record<FormatoTelefone, string>> = Object.freeze({
  ddi: '5511999998888',
  nacional: '11999998888',
  e164: '+5511999998888',
});

export const Delimitador = z.enum([';', ',', '|', '\t']);
export const Codificacao = z.enum(['utf8', 'latin1']);
export const ModoMensagem = z.enum(['mesclada', 'template']);

export const PerfilExportacaoEntrada = z
  .object({
    nome: z.string().trim().min(2).max(80),
    plataforma: z.string().trim().min(2).max(80),
    formato: z.enum(['csv', 'txt']).default('csv'),
    delimitador: Delimitador.default(';'),
    codificacao: Codificacao.default('utf8'),
    cabecalho: z.boolean().default(true),
    colunas: z.array(ColunaPerfil).min(1).max(40),
    formatoTelefone: FormatoTelefone.default('ddi'),
    modoMensagem: ModoMensagem.default('mesclada'),
    limiteLinhas: z.number().int().min(100).max(1_000_000).default(50_000),
    nomeArquivo: z
      .string()
      .trim()
      .min(3)
      .max(120)
      .regex(
        /^[A-Za-z0-9_{}.-]+$/,
        'Use letras, números, _ - . e as variáveis {credor} {acao} {data} {parte}.',
      )
      .default('{credor}_{acao}_{data}_{parte}'),
  })
  .refine((p) => p.colunas.some((c) => c.campo === 'telefone'), {
    message: 'O perfil precisa de uma coluna de telefone.',
    path: ['colunas'],
  })
  .refine((p) => p.colunas.some((c) => c.campo === 'mensagem'), {
    message: 'O perfil precisa de uma coluna de mensagem.',
    path: ['colunas'],
  })
  .refine((p) => p.colunas.some((c) => c.campo === 'cod_modelo'), {
    message: 'Todo mailing leva o Cod_Modelo (DF-02).',
    path: ['colunas'],
  })
  .refine((p) => new Set(p.colunas.map((c) => c.titulo.toLowerCase())).size === p.colunas.length, {
    message: 'Títulos de coluna repetidos.',
    path: ['colunas'],
  });
export type PerfilExportacaoEntrada = z.input<typeof PerfilExportacaoEntrada>;
export type PerfilExportacao = z.output<typeof PerfilExportacaoEntrada>;

// ---------------------------------------------------------------------------
// Ação (DC-04: fase obrigatória)
// ---------------------------------------------------------------------------

export const RegraTelefone = z.enum(['melhor_celular', 'todos_celulares']);
export type RegraTelefone = z.infer<typeof RegraTelefone>;
export const ROTULO_REGRA_TELEFONE: Readonly<Record<RegraTelefone, string>> = Object.freeze({
  melhor_celular: 'Melhor celular (o primeiro válido do lead)',
  todos_celulares: 'Todos os celulares (até o máximo)',
});

export const Estratificacao = z.enum(['faixa_atraso', 'nenhum']);
export type Estratificacao = z.infer<typeof Estratificacao>;

export const ROTULOS_VARIACAO = ['A', 'B', 'C', 'D', 'E'] as const;

const Data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');

export const AcaoEntrada = z.object({
  nome: z.string().trim().min(2).max(120),
  fase: Fase,
  brandKitId: z.uuid(),
  segmentoId: z.uuid(),
  perfilId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  /** Fraseologias APROVADAS, na ordem das variações (A, B, …). */
  variacoes: z
    .array(z.uuid())
    .min(1, 'Escolha pelo menos um texto aprovado.')
    .max(ROTULOS_VARIACAO.length)
    .refine((v) => new Set(v).size === v.length, 'O mesmo texto foi escolhido duas vezes.'),
  regraTelefone: RegraTelefone.default('melhor_celular'),
  maxTelefones: z.number().int().min(1).max(5).default(1),
  estratificarPor: Estratificacao.default('faixa_atraso'),
  dataLimite: Data.nullish().transform((v) => v ?? null),
  link: z
    .string()
    .trim()
    .url()
    .regex(/^https:\/\//, 'Use um link https.')
    .max(200)
    .nullish()
    .transform((v) => v || null),
});
export type AcaoEntrada = z.input<typeof AcaoEntrada>;
export type AcaoDados = z.output<typeof AcaoEntrada>;

export const StatusAcao = z.enum(['rascunho', 'exportada', 'arquivada']);
export type StatusAcao = z.infer<typeof StatusAcao>;
export const ROTULO_STATUS_ACAO: Readonly<Record<StatusAcao, string>> = Object.freeze({
  rascunho: 'Em preparo',
  exportada: 'Exportada',
  arquivada: 'Arquivada',
});

// ---------------------------------------------------------------------------
// Jobs do worker (progresso na tela)
// ---------------------------------------------------------------------------

export const TipoJob = z.enum(['snapshot', 'qualidade', 'exportacao', 'retorno']);
export type TipoJob = z.infer<typeof TipoJob>;
export const StatusJob = z.enum(['pendente', 'executando', 'concluido', 'falhou']);
export type StatusJob = z.infer<typeof StatusJob>;

export const ROTULO_TIPO_JOB: Readonly<Record<TipoJob, string>> = Object.freeze({
  snapshot: 'Snapshot do público',
  qualidade: 'Qualidade do lote',
  exportacao: 'Exportação do mailing',
  retorno: 'Importação do retorno',
});

export interface JobPublico {
  id: string;
  tipo: TipoJob;
  status: StatusJob;
  progresso: number;
  etapa: string | null;
  erro: string | null;
  resultado: unknown;
  criadoEm: string;
  concluidoEm: string | null;
}

// ---------------------------------------------------------------------------
// Mailing: motivos de exceção e qualidade do lote (doc 05 §3, §6.1)
// ---------------------------------------------------------------------------

export const MotivoExcecao = z.enum([
  'sem_celular',
  'telefone_repetido',
  'telefone_suprimido',
  'documento_suprimido',
  'telefone_invalido_recorrente',
  'variavel_sem_valor',
  'acima_do_limite',
  'caractere_invalido',
]);
export type MotivoExcecao = z.infer<typeof MotivoExcecao>;

export const ROTULO_MOTIVO_EXCECAO: Readonly<Record<MotivoExcecao, string>> = Object.freeze({
  sem_celular: 'Sem celular válido',
  telefone_repetido: 'Telefone repetido na ação',
  telefone_suprimido: 'Telefone na lista de supressão (opt-out)',
  documento_suprimido: 'CPF/CNPJ na lista de supressão',
  telefone_invalido_recorrente: 'Telefone inválido em retornos anteriores',
  variavel_sem_valor: 'Variável do texto sem valor',
  acima_do_limite: 'Mensagem acima de 160 caracteres',
  caractere_invalido: 'Caractere fora do GSM-7/DF-01',
});

export interface QualidadeLote {
  leads: number;
  /** Contatos avaliados = linhas + exceções (critério de aceite do doc 05 §6). */
  entradas: number;
  linhas: number;
  excecoes: number;
  percentualOk: number;
  porMotivo: Partial<Record<MotivoExcecao, number>>;
  telefonesRepetidos: number;
  maiorMensagem: { unidades: number; codModelo: string; texto: string } | null;
  porVariacao: Record<string, { codModelo: string; linhas: number }>;
  porWhatsapp: Record<string, number>;
  porEstrato: Record<string, Record<string, number>>;
  /** Até 5 mensagens finais com telefone mascarado ("amostra lida"). */
  amostra: { telefone: string; codModelo: string; variacao: string; texto: string; unidades: number }[];
  janela: string;
}

// ---------------------------------------------------------------------------
// Retorno da plataforma (doc 05 §5)
// ---------------------------------------------------------------------------

export const EventoRetorno = z.enum([
  'entregue',
  'nao_entregue',
  'invalido',
  'clique',
  'resposta',
  'opt_out',
]);
export type EventoRetorno = z.infer<typeof EventoRetorno>;

export const ROTULO_EVENTO_RETORNO: Readonly<Record<EventoRetorno, string>> = Object.freeze({
  entregue: 'Entregue',
  nao_entregue: 'Não entregue',
  invalido: 'Número inválido',
  clique: 'Clique',
  resposta: 'Resposta',
  opt_out: 'Opt-out (SAIR)',
});

/** Valores de status da plataforma → evento. Comparação sem acento e sem caixa. */
export const VALORES_RETORNO_PADRAO: Readonly<
  Record<Exclude<EventoRetorno, 'opt_out' | 'resposta'>, readonly string[]>
> = Object.freeze({
  entregue: ['entregue', 'delivered', 'ok', 'sucesso'],
  nao_entregue: ['nao entregue', 'undelivered', 'falha', 'expirado', 'erro'],
  invalido: ['invalido', 'numero invalido', 'invalid', 'inexistente'],
  clique: ['clique', 'click', 'clicou'],
});

export const MapeamentoRetorno = z.object({
  colunaTelefone: z.string().trim().min(1).max(128),
  colunaStatus: z.string().trim().min(1).max(128),
  colunaResposta: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v) => v || null),
});
export type MapeamentoRetorno = z.output<typeof MapeamentoRetorno>;
