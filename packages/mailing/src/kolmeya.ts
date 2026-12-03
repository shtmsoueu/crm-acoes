// Formatos do Kolmeya (docs/12 §3–§6). SÓ ARQUIVO: nenhuma chamada à plataforma. Regras puras.
import {
  descreverJanela,
  FAIXA_SCORE,
  faixaDoDia,
  janelaEfetiva,
  ROTULO_MODO_LOTE,
  ROTULO_PRODUTO_KOLMEYA,
  type FaixaJanela,
  type FichaDisparo,
  type ModoLote,
  type ProdutoKolmeya,
} from '@crm/contracts';
import { converterParaKolmeya, validarSmsDf01, validarSmsKolmeya } from '@crm/sms-counter';

/** CODACAO = A + 4 a 6 dígitos, no começo do nome do arquivo/job (A0142_SERASA_…). */
const CODACAO = /(?:^|[\\/])(A\d{4,6})_/;

export function codacaoDoNome(nome: string): string | null {
  return CODACAO.exec(nome.trim())?.[1] ?? null;
}

/** E.164 → 55 + DDD + celular (13 dígitos), como o Layout Leal exige. Fora disso: null (vira exceção). */
export function telefoneKolmeya(e164: string): string | null {
  const d = e164.replace(/\D/g, '');
  return /^55[1-9][1-9]9\d{8}$/.test(d) ? d : null;
}

export const soDigitos = (v: string) => v.replace(/\D/g, '');

/** O Kolmeya não lê aspas: mensagem com o delimitador ou aspas não pode ir para o arquivo. */
export function temDelimitadorOuAspas(texto: string, delimitador: string): boolean {
  return texto.includes(delimitador) || texto.includes('"');
}

const chave = (c: string) =>
  c
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/** Cabeçalho do relatório "Disparos" (docs/12 §6.1). */
const COLUNAS_DISPAROS = ['telefone', 'cpf', 'mensagem', 'status', 'enviada_em', 'job', 'centro_custo', 'broker'];

export function ehRelatorioDisparosKolmeya(colunas: readonly string[]): boolean {
  const tem = new Set(colunas.map(chave));
  return COLUNAS_DISPAROS.every((c) => tem.has(c));
}

/** Extensões aceitas pelo Kolmeya no upload de blacklist (P84, confirmado). */
export const EXTENSOES_BLACKLIST = Object.freeze(['.csv', '.txt'] as const);

/**
 * Modelo de blacklist do Kolmeya (P84, confirmado): cabeçalho `telefone;cpf`, nessa ordem.
 * Telefone obrigatório (linha sem telefone fica de fora); CPF opcional (vazio).
 */
export function arquivoBlacklist(itens: readonly { telefone: string; cpf: string | null }[]): string {
  const linhas = itens
    .map((i) => ({ telefone: i.telefone.trim(), cpf: i.cpf?.trim() ?? '' }))
    .filter((i) => i.telefone.length > 0)
    .map((i) => `${i.telefone};${i.cpf}`);
  return ['telefone;cpf', ...linhas].map((l) => `${l}\r\n`).join('');
}

// ---------------------------------------------------------------------------
// Ficha de disparo (item 26)
// ---------------------------------------------------------------------------

export const LAYOUTS_KOLMEYA: Readonly<Record<number, string>> = Object.freeze({
  7: 'Leal',
  2489: 'TELEFONE, NOME, PRODUTO, CODIGO DE BARRAS',
});

export interface EntradaFicha {
  /** `fase` = tipo da ação já descrito ("Vencimentos · Preventivo"). */
  acao: { codigo: string; nome: string; fase: string; credor: string };
  layoutKolmeya: number;
  centro: {
    centroId: number;
    nome: string;
    produto: ProdutoKolmeya;
    faixaScore: 2 | 3;
    removerNaoPerturbe: boolean;
  } | null;
  modoLote: ModoLote;
  dataDisparo: string | null;
  horaInicio: string | null;
  janela: readonly FaixaJanela[];
  arquivos: FichaDisparo['arquivos'];
  textos: { variacao: string; codModelo: string; texto: string }[];
  precoSms: number;
}

const ehScore = (p: ProdutoKolmeya) => p.startsWith('sms-score');

export function montarFicha(e: EntradaFicha): FichaDisparo {
  const produto = e.centro?.produto ?? 'sms-score-short-code';
  const linhas = e.arquivos.reduce((t, a) => t + a.linhas, 0);
  const avisos: string[] = [];
  if (!e.centro) avisos.push('Sem centro de custo vinculado ao credor: cadastre em Configurações > Kolmeya antes de subir.');
  if (e.layoutKolmeya === 2489)
    avisos.push('Layout 2489 a confirmar com um arquivo de exemplo do Kolmeya. Prefira o Layout Leal (7).');
  if (e.dataDisparo && e.horaInicio) {
    const faixa = faixaDoDia(e.janela, e.dataDisparo);
    if (!faixa || e.horaInicio < faixa.inicio || e.horaInicio >= faixa.fim)
      avisos.push(`Início ${e.horaInicio} fora da janela de disparo do credor nesse dia.`);
  } else avisos.push('Informe o dia e o horário de início do disparo.');

  const textos = e.textos.map((t) => {
    const v = validarSmsDf01(t.texto);
    const plataforma = e.layoutKolmeya === 2489 ? converterParaKolmeya(t.texto).texto : null;
    return {
      variacao: t.variacao,
      codModelo: t.codModelo,
      texto: t.texto,
      piorCaso: v.textoPiorCaso,
      caracteres: plataforma ? validarSmsKolmeya(plataforma).analise.unidades : v.analise.unidades,
      mensagemPlataforma: plataforma,
    };
  });

  return {
    acao: { ...e.acao },
    produto: { valor: produto, rotulo: ROTULO_PRODUTO_KOLMEYA[produto] },
    centroCusto: e.centro ? { id: e.centro.centroId, nome: e.centro.nome } : null,
    faixaScore: ehScore(produto)
      ? { valor: e.centro?.faixaScore ?? 3, rotulo: FAIXA_SCORE[e.centro?.faixaScore ?? 3] }
      : null,
    removerHistoricoNegativo: true,
    ignorarBlacklist: false,
    removerNaoPerturbe: e.centro?.removerNaoPerturbe ?? false,
    removerDuplicados: 'Telefones',
    layout: { id: e.layoutKolmeya, rotulo: LAYOUTS_KOLMEYA[e.layoutKolmeya] ?? String(e.layoutKolmeya) },
    broker: { id: 47, rotulo: 'Kolmeya' },
    lote: { valor: e.modoLote, rotulo: ROTULO_MODO_LOTE[e.modoLote] },
    inicio: { data: e.dataDisparo, hora: e.horaInicio, janela: descreverJanela(janelaEfetiva(e.janela)) },
    arquivos: e.arquivos,
    linhas,
    precoSms: e.precoSms,
    custoEstimado: Math.round(linhas * e.precoSms * 100) / 100,
    textos,
    checklist: [
      'Subi um arquivo por variação (A, B…), sem renomear: o nome casa o job com a ação na volta.',
      'Centro de custo é o da ficha (confira o número).',
      'Ignorar blacklist está DESLIGADO.',
      'Remover histórico negativo está LIGADO e Remover duplicados = Telefones.',
      'O horário de início está dentro da janela da ficha (sempre entre 08:00 e 20:00).',
      'A quantidade de linhas no Kolmeya bate com a ficha.',
      'Outra pessoa aprovou o job no Kolmeya.',
    ],
    avisos,
  };
}

const moeda = (v: number) =>
  `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
/** 3 casas; a 4ª só quando o preço cadastrado a usa. */
const precoUnitario = (v: number) => v.toFixed(4).replace(/0$/, '').replace('.', ',');
const simNao = (v: boolean) => (v ? '**SIM**' : '**NÃO**');
const dataBr = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'a definir');

/** Ficha em Markdown, para baixar junto com o arquivo. Sem dado de lead. */
export function fichaMarkdown(f: FichaDisparo): string {
  const l: string[] = [];
  l.push(`# Ficha de disparo · ${f.acao.codigo}`, '');
  l.push(`Ação: ${f.acao.nome} · Credor: ${f.acao.credor} · Tipo: ${f.acao.fase}`, '');
  if (f.avisos.length) {
    l.push('## Atenção', '');
    for (const a of f.avisos) l.push(`- ${a}`);
    l.push('');
  }
  l.push('## Kolmeya → SMS → Novo envio', '');
  l.push(`1. Produto: **${f.produto.rotulo}**`);
  l.push(`2. Arquivo: um envio por arquivo da lista abaixo`);
  l.push(`3. Centro de custo: ${f.centroCusto ? `**${f.centroCusto.nome}** (id ${f.centroCusto.id})` : '**não vinculado**'}`);
  l.push(`4. Remover histórico negativo: ${simNao(f.removerHistoricoNegativo)}`);
  l.push(`5. Ignorar blacklist: ${simNao(f.ignorarBlacklist)}`);
  l.push(`6. Remover Não Perturbe: ${simNao(f.removerNaoPerturbe)}`);
  if (f.faixaScore) l.push(`7. Faixa de Score: **${f.faixaScore.rotulo}** (${f.faixaScore.valor})`);
  l.push(`8. Remover duplicados: **${f.removerDuplicados}**`);
  l.push(`9. Layout: **${f.layout.rotulo}** (${f.layout.id})`);
  l.push(`10. Broker: **${f.broker.rotulo}** (${f.broker.id})`);
  l.push(`11. Lotes: **${f.lote.rotulo}**`);
  l.push(`12. Início: **${dataBr(f.inicio.data)} ${f.inicio.hora ?? ''}**`.trimEnd() + ` · janela: ${f.inicio.janela}`);
  l.push('');
  l.push('## Arquivos', '', '| Arquivo | Variação | Cod_Modelo | Linhas |', '|---|---|---|---|');
  for (const a of f.arquivos) l.push(`| ${a.nome} | ${a.variacao} | ${a.codModelo} | ${a.linhas.toLocaleString('pt-BR')} |`);
  l.push('');
  l.push(`Total: **${f.linhas.toLocaleString('pt-BR')} linhas** · custo estimado **${moeda(f.custoEstimado)}** (R$ ${precoUnitario(f.precoSms)} por SMS; o Kolmeya ainda remove duplicados, histórico e Score)`);
  l.push('');
  l.push('## Textos (pior caso)', '');
  for (const t of f.textos) {
    l.push(`### ${t.variacao} · ${t.codModelo} · ${t.caracteres}/160`, '');
    l.push(`Modelo: ${t.texto}`, '');
    l.push(`Pior caso: ${t.piorCaso}`, '');
    if (t.mensagemPlataforma) l.push(`Para colar no campo Mensagem: ${t.mensagemPlataforma}`, '');
  }
  l.push('## Conferi antes de subir', '');
  for (const c of f.checklist) l.push(`- [ ] ${c}`);
  l.push('');
  return l.join('\n');
}
