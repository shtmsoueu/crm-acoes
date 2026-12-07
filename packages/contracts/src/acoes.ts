import { z } from 'zod';
import { DegrauRegua, ObjetivoAtivo, TipoAcao } from './tipo-acao';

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

/** Regra do Kolmeya: agendamento só entre 08:00 e 20:00 (docs/12 §3.2). Vale para todo disparo. */
export const LIMITE_JANELA = Object.freeze({ inicio: '08:00', fim: '20:00' });

/**
 * Janela do credor cortada para 08:00–20:00. Faixa que fica vazia depois do corte some.
 * Lista vazia = não há horário permitido (a exportação bloqueia).
 */
export function janelaEfetiva(janela: readonly FaixaJanela[]): FaixaJanela[] {
  return janela
    .map((f) => ({
      dias: [...f.dias],
      inicio: f.inicio < LIMITE_JANELA.inicio ? LIMITE_JANELA.inicio : f.inicio,
      fim: f.fim > LIMITE_JANELA.fim ? LIMITE_JANELA.fim : f.fim,
    }))
    .filter((f) => f.inicio < f.fim);
}

/** Dia ISO (1 = segunda … 7 = domingo) de uma data AAAA-MM-DD, sem depender do fuso da máquina. */
export function diaSemanaIso(data: string): number {
  const [a, m, d] = data.split('-').map(Number) as [number, number, number];
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dia === 0 ? 7 : dia;
}

/** A faixa da janela efetiva que vale no dia, ou null se não pode disparar nesse dia. */
export function faixaDoDia(janela: readonly FaixaJanela[], data: string): FaixaJanela | null {
  const dia = diaSemanaIso(data);
  return janelaEfetiva(janela).find((f) => f.dias.includes(dia)) ?? null;
}

/** Hora de início HH:MM dentro da faixa do dia (o fim é exclusivo). */
export function horaDentroDaJanela(janela: readonly FaixaJanela[], data: string, hora: string): boolean {
  const f = faixaDoDia(janela, data);
  return f !== null && hora >= f.inicio && hora < f.fim;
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
  'cpf_cnpj',
  'nome',
  'produto',
  'cod_barras',
  'fixo',
]);
export type CampoMailing = z.infer<typeof CampoMailing>;

export const ROTULO_CAMPO_MAILING: Readonly<Record<CampoMailing, string>> = Object.freeze({
  telefone: 'Telefone',
  mensagem: 'Mensagem',
  cod_modelo: 'Cod_Modelo',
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
  cpf_cnpj: 'CPF/CNPJ (só dígitos)',
  nome: 'Nome completo',
  produto: 'Produto',
  cod_barras: 'Código de barras',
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
    limiteLinhas: z.number().int().min(100).max(5_000_000).default(50_000),
    /** Divide também por tamanho (o Kolmeya aceita até 200 MB por arquivo). */
    limiteBytes: z
      .number()
      .int()
      .min(1_048_576)
      .max(1_073_741_824)
      .nullish()
      .transform((v) => v ?? null),
    /** Mensagem com o delimitador ou aspas vira exceção (a plataforma não lê aspas). */
    semAspas: z.boolean().default(false),
    nomeArquivo: z
      .string()
      .trim()
      .min(3)
      .max(120)
      .regex(/^[A-Za-z0-9_{}.-]+$/, `Use letras, números, _ - . e as variáveis ${'{'}codacao} {carteira} {fase} {codmodelo} {credor} {acao} {data} {seq}.`)
      .default('{credor}_{acao}_{data}_{seq}'),
  })
  .refine((p) => p.colunas.some((c) => c.campo === 'telefone'), {
    message: 'O perfil precisa de uma coluna de telefone.',
    path: ['colunas'],
  })
  .refine((p) => p.modoMensagem === 'template' || p.colunas.some((c) => c.campo === 'mensagem'), {
    message: 'O perfil precisa de uma coluna de mensagem (ou do modo "mensagem digitada na plataforma").',
    path: ['colunas'],
  })
  .refine((p) => p.colunas.some((c) => c.campo === 'cod_modelo') || p.nomeArquivo.includes('{codmodelo}'), {
    message: 'Todo mailing leva o Cod_Modelo: numa coluna ou no nome do arquivo ({codmodelo}).',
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

export const ROTULOS_VARIACAO = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'] as const;

const Data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');

/** Lote do Kolmeya: 1.000 por minuto (padrão da plataforma) ou dividido e agendado. */
export const ModoLote = z.enum(['1000_min', 'agendado']);
export type ModoLote = z.infer<typeof ModoLote>;
export const ROTULO_MODO_LOTE: Readonly<Record<ModoLote, string>> = Object.freeze({
  '1000_min': '1.000 por minuto',
  agendado: 'Dividir em lotes e agendar',
});

/** Um texto da ação. `grupo` = etapa (vencimentos) ou faixa de atraso (ativo); null = vale para todos. */
export const TextoDaAcao = z.object({
  fraseologiaId: z.uuid(),
  grupo: z
    .string()
    .max(20)
    .nullish()
    .transform((v) => v || null),
});
export type TextoDaAcao = z.output<typeof TextoDaAcao>;

const AcaoCampos = z.object({
  nome: z.string().trim().min(2, 'Dê um nome à ação.').max(120),
  tipo: z.enum(TipoAcao.options, 'Escolha o tipo de ação.'),
  /** Só no tipo Ativo. */
  objetivo: ObjetivoAtivo.nullish().transform((v) => v ?? null),
  brandKitId: z.uuid('Escolha o credor.'),
  segmentoId: z.uuid('Escolha o público.'),
  perfilId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  /** Textos APROVADOS. Dois no mesmo grupo = teste A/B. */
  variacoes: z
    .array(TextoDaAcao)
    .min(1, 'Escolha pelo menos um texto aprovado.')
    .max(ROTULOS_VARIACAO.length, `No máximo ${ROTULOS_VARIACAO.length} textos por ação.`)
    .refine(
      (v) => new Set(v.map((x) => `${x.fraseologiaId}:${x.grupo}`)).size === v.length,
      'O mesmo texto foi escolhido duas vezes.',
    ),
  /** Dias de cada etapa/faixa. Vazia = padrão do tipo. */
  regua: z.array(DegrauRegua).max(20).default([]),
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
  /** Dia e hora de início do disparo (dentro da janela efetiva do credor). */
  dataDisparo: Data.nullish().transform((v) => v ?? null),
  horaInicio: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (ex.: 09:00).')
    .nullish()
    .transform((v) => v ?? null),
  modoLote: ModoLote.default('1000_min'),
});

export const AcaoEntrada = AcaoCampos.superRefine((a, ctx) => {
  const erro = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (a.tipo === 'ativo' && !a.objetivo) erro('objetivo', 'Escolha o objetivo.');
  const comGrupo = a.variacoes.filter((v) => v.grupo !== null).length;
  if (comGrupo > 0 && comGrupo < a.variacoes.length)
    erro('variacoes', 'Use um texto para todos ou um texto por etapa/faixa, não os dois.');
});
export type AcaoEntrada = z.input<typeof AcaoEntrada>;
export type AcaoDados = z.output<typeof AcaoEntrada>;

/**
 * Item 27: o que impede a qualidade ou a exportação, com o lugar onde se resolve. O assistente usa `onde`
 * para o botão "voltar ao passo certo" (público, mensagem, disparo) ou para abrir Marcas/Kolmeya.
 */
export const OndeResolver = z.enum(['publico', 'mensagem', 'disparo', 'marca', 'kolmeya', 'acao']);
export type OndeResolver = z.infer<typeof OndeResolver>;
export interface PendenciaAcao {
  mensagem: string;
  onde: OndeResolver;
  /** `qualidade` barra a conferência (e a exportação); `exportacao` barra só o arquivo. */
  etapa: 'qualidade' | 'exportacao';
}

// ---------------------------------------------------------------------------
// Jobs do worker (progresso na tela)
// ---------------------------------------------------------------------------

export const TipoJob = z.enum(['snapshot', 'qualidade', 'exportacao', 'retorno']);
export type TipoJob = z.infer<typeof TipoJob>;
export const StatusJob = z.enum(['pendente', 'executando', 'concluido', 'falhou']);
export type StatusJob = z.infer<typeof StatusJob>;

export const ROTULO_TIPO_JOB: Readonly<Record<TipoJob, string>> = Object.freeze({
  snapshot: 'Retrato do público',
  qualidade: 'Conferência',
  exportacao: 'Geração do arquivo',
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
  /** Há mais de 30 s esperando e nenhum worker deu sinal. */
  workerParado: boolean;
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
  'link_fora_do_dominio',
  'telefone_fora_do_formato',
  'delimitador_na_mensagem',
  'fora_da_regua',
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
  caractere_invalido: 'Acento ou caractere que o SMS não aceita',
  link_fora_do_dominio: 'Link fora do domínio oficial',
  telefone_fora_do_formato: 'Telefone fora do formato 55 + DDD + número',
  delimitador_na_mensagem: 'Mensagem com ";" ou aspas',
  fora_da_regua: 'Dias de atraso fora das etapas/faixas escolhidas',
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
  'enviado',
  'pendente',
  'nao_entregue',
  'invalido',
  'clique',
  'resposta',
  'opt_out',
]);
export type EventoRetorno = z.infer<typeof EventoRetorno>;

export const ROTULO_EVENTO_RETORNO: Readonly<Record<EventoRetorno, string>> = Object.freeze({
  entregue: 'Entregue',
  enviado: 'Enviado (sem confirmação)',
  pendente: 'Tentando enviar',
  nao_entregue: 'Não entregue',
  invalido: 'Número inválido',
  clique: 'Clique',
  resposta: 'Resposta',
  opt_out: 'Opt-out (SAIR)',
});

/**
 * Valores de status da plataforma → evento. Comparação sem acento e sem caixa (PT e EN).
 * Kolmeya (docs/12 §6): entregue · não entregue · rejeitado no broker · enviado · expirada · tentando enviar.
 */
export const VALORES_RETORNO_PADRAO: Readonly<
  Record<Exclude<EventoRetorno, 'opt_out' | 'resposta'>, readonly string[]>
> = Object.freeze({
  entregue: ['entregue', 'delivered', 'ok', 'sucesso', 'success'],
  enviado: ['enviado', 'enviada', 'sent'],
  pendente: ['tentando enviar', 'pendente', 'pending', 'queued', 'na fila'],
  nao_entregue: [
    'nao entregue',
    'undelivered',
    'not delivered',
    'falha',
    'failed',
    'erro',
    'error',
    'expirado',
    'expirada',
    'expired',
    'rejeitado no broker',
    'rejeitado',
    'rejected',
  ],
  invalido: ['invalido', 'numero invalido', 'invalid', 'inexistente'],
  clique: ['clique', 'click', 'clicou'],
});

/** Eventos que contam como "falha" no painel (docs/12 §6.2: códigos 4, 5 e 6). */
export const EVENTOS_FALHA: readonly EventoRetorno[] = ['nao_entregue', 'invalido'];

export const MapeamentoRetorno = z.object({
  colunaTelefone: z.string().trim().min(1).max(128),
  colunaStatus: z.string().trim().min(1).max(128),
  colunaResposta: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v) => v || null),
  /** CPF/CNPJ do relatório: casa telefone + CPF dentro da ação (item 28). */
  colunaCpf: z
    .string()
    .trim()
    .max(128)
    .nullish()
    .transform((v) => v || null),
  /** Formato reconhecido pelo cabeçalho. */
  formato: z.enum(['kolmeya_disparos', 'generico']).default('generico'),
});
export type MapeamentoRetorno = z.output<typeof MapeamentoRetorno>;

// ---------------------------------------------------------------------------
// Kolmeya (só arquivo, sem integração): centros de custo e ficha de disparo (docs/12 §3, §5, §8)
// ---------------------------------------------------------------------------

export const ProdutoKolmeya = z.enum([
  'sms-short-code',
  'sms-short-code-link-shortener',
  'sms-short-code-whatsapp-shortener',
  'sms-plus',
  'sms-score-short-code',
  'sms-score-short-code-link-shortener',
  'sms-score-short-code-whatsapp-shortener',
]);
export type ProdutoKolmeya = z.infer<typeof ProdutoKolmeya>;

export const ROTULO_PRODUTO_KOLMEYA: Readonly<Record<ProdutoKolmeya, string>> = Object.freeze({
  'sms-short-code': 'SMS (short code)',
  'sms-short-code-link-shortener': 'SMS Encurtador de Link',
  'sms-short-code-whatsapp-shortener': 'SMS Encurtador de WhatsApp',
  'sms-plus': 'SMS PLUS',
  'sms-score-short-code': 'SMS Score (short code)',
  'sms-score-short-code-link-shortener': 'SMS Score + Encurtador de Link',
  'sms-score-short-code-whatsapp-shortener': 'SMS Score + Encurtador de WhatsApp',
});

export const FAIXA_SCORE: Readonly<Record<2 | 3, string>> = Object.freeze({ 3: 'Alta', 2: 'Média e alta' });

export const CentroCustoEntrada = z.object({
  brandKitId: z.uuid(),
  centroId: z.number().int().positive('Use o número que aparece no Kolmeya.').max(2_147_483_647),
  nome: z.string().trim().min(2).max(80),
  produto: ProdutoKolmeya.default('sms-score-short-code'),
  faixaScore: z.union([z.literal(2), z.literal(3)]).default(3),
  removerNaoPerturbe: z.boolean().default(false),
  ativo: z.boolean().default(true),
});
export type CentroCustoEntrada = z.input<typeof CentroCustoEntrada>;
export type CentroCusto = z.output<typeof CentroCustoEntrada>;

/** Ficha de disparo: passo a passo do formulário "Novo envio" do Kolmeya. Sem dado de lead. */
export interface FichaDisparo {
  acao: { codigo: string; nome: string; fase: string; credor: string };
  produto: { valor: ProdutoKolmeya; rotulo: string };
  centroCusto: { id: number; nome: string } | null;
  faixaScore: { valor: 2 | 3; rotulo: string } | null;
  removerHistoricoNegativo: true;
  ignorarBlacklist: false;
  removerNaoPerturbe: boolean;
  removerDuplicados: 'Telefones';
  layout: { id: number; rotulo: string };
  broker: { id: 47; rotulo: 'Kolmeya' };
  lote: { valor: ModoLote; rotulo: string };
  inicio: { data: string | null; hora: string | null; janela: string };
  arquivos: { nome: string; variacao: string; codModelo: string; linhas: number }[];
  linhas: number;
  precoSms: number;
  custoEstimado: number;
  textos: {
    variacao: string;
    codModelo: string;
    texto: string;
    piorCaso: string;
    caracteres: number;
    mensagemPlataforma: string | null;
  }[];
  checklist: string[];
  avisos: string[];
}

/** Configurações da empresa (tenant): item 3 (aprovação por outra pessoa) e preço por SMS (item 26). */
export const ConfiguracoesEmpresa = z.object({
  aprovacaoOutraPessoa: z.boolean(),
  precoSms: z.number().min(0).max(9.9999),
});
export type ConfiguracoesEmpresa = z.infer<typeof ConfiguracoesEmpresa>;
