// Gerador de mailing (doc 05 §3–§4, §6.1). Roda no WORKER, em streaming: lê o snapshot por cursor,
// grava as partes do arquivo à medida que enchem e as linhas de rastreio em lotes. Memória ~ uma parte.
//
// Contagem fechada: cada contato avaliado vira UMA linha do arquivo OU UMA exceção (critério de aceite
// "contagens do manifesto = linhas do arquivo + exceções").
import { createHash, randomUUID } from 'node:crypto';
import {
  hojeBr,
  degrauDoLead,
  linkNoDominioOficial,
  ROTULO_ETAPA_VENCIMENTO,
  ROTULO_OBJETIVO_ATIVO,
  usaRegua,
  ROTULO_MOTIVO_EXCECAO,
  type CampoMailing,
  type FichaDisparo,
  type LeadCanonico,
  type MotivoExcecao,
  type QualidadeLote,
} from '@crm/contracts';
import { mascararTelefone } from '@crm/leads';
import {
  avaliarMensagem,
  codificar,
  cpfFinal,
  criarDistribuidorAB,
  fichaMarkdown,
  formatarDataCurta,
  formatarMoeda,
  formatarTelefone,
  formatarTelefoneVisivel,
  linhaCsv,
  mesclarTexto,
  montarFicha,
  nomeArquivo,
  soDigitos,
  telefoneKolmeya,
  temDelimitadorOuAspas,
} from '@crm/mailing';
import { transliterarPtBr } from '@crm/sms-counter';
import type pg from 'pg';
import Cursor from 'pg-cursor';
import { auditar } from '../auditoria/auditoria.js';
import { mudarStatus } from './ciclo.js';
import type { SessaoAtual } from '../comum/http.js';
import type { Config } from '../config.js';
import type { Armazenamento } from '../dados/armazenamento.js';
import type { Progresso } from '../dados/dados.service.js';
import type { Banco } from '../db/banco.js';
import type { Cifra } from '../seguranca/cifra.js';
import { carregarContextoAcao, type ContextoAcao } from './contexto.js';

/** Erro com mensagem para a tela (vai para jobs.erro). */
export class ErroJob extends Error {}

export interface DependenciasMailing {
  banco: Banco;
  cifra: Cifra;
  armazenamento: Armazenamento;
  config: Config;
}

export interface ArquivoMailing {
  nome: string;
  chave: string | null;
  linhas: number;
  bytes: number;
  sha256: string;
  /** Variação e Cod_Modelo do arquivo (item 24: uma variação = um arquivo). */
  variacao?: string;
  codModelo?: string;
}

/** Ficha de disparo guardada com a exportação (item 26): os dados (tela) e o .md (download). */
export interface FichaGuardada {
  dados: FichaDisparo;
  arquivo: ArquivoMailing;
}

export interface ResultadoMailing {
  qualidade: QualidadeLote;
  exportacaoId: string | null;
}

const LOTE_LEITURA = 2000;
const LOTE_GRAVACAO = 2000;
const TAMANHO_AMOSTRA = 5;

interface LinhaSnapshot {
  ordem: number;
  cpf_cnpj_hash: Buffer;
  cpf_cnpj_cifrado: Buffer;
  lead: Omit<LeadCanonico, 'cpf_cnpj'>;
}

interface Excecao {
  leadOrdem: number;
  idCliente: string;
  telefone: string;
  motivo: MotivoExcecao;
  detalhe: string;
}

const hex = (b: Buffer) => b.toString('hex');

export async function gerarMailing(
  d: DependenciasMailing,
  s: Pick<SessaoAtual, 'tenantId' | 'usuarioId'>,
  acaoId: string,
  o: { gravar: boolean; jobId: string; progresso: Progresso },
): Promise<ResultadoMailing> {
  const ctx = await d.banco.comTenant(s.tenantId, (c) => carregarContextoAcao(c, acaoId));
  if (!ctx) throw new ErroJob('Ação não encontrada.');
  const bloqueios = o.gravar ? ctx.bloqueiosExportacao : ctx.bloqueiosQualidade;
  if (bloqueios.length) throw new ErroJob(bloqueios.join(' '));
  if (o.gravar && ctx.acao.status !== 'pronta' && ctx.acao.status !== 'arquivo_gerado')
    throw new ErroJob('Confira a ação antes de gerar o arquivo.');

  const { suprimidos, invalidos } = await d.banco.comTenant(s.tenantId, async (c) => {
    const sup = (
      await c.query<{ tipo: string; valor_hash: Buffer }>(
        "SELECT tipo, valor_hash FROM suppression_list WHERE tipo IN ('telefone', 'documento')",
      )
    ).rows;
    const inv = (
      await c.query<{ telefone_hash: Buffer }>(
        'SELECT telefone_hash FROM telefones_invalidos WHERE ocorrencias >= 2',
      )
    ).rows;
    return {
      suprimidos: {
        telefone: new Set(sup.filter((x) => x.tipo === 'telefone').map((x) => hex(x.valor_hash))),
        documento: new Set(sup.filter((x) => x.tipo === 'documento').map((x) => hex(x.valor_hash))),
      },
      invalidos: new Set(inv.map((x) => hex(x.telefone_hash))),
    };
  });

  const execucao = new Execucao(d, s, ctx, o, suprimidos, invalidos);
  if (!o.gravar) {
    await d.banco.comTenant(s.tenantId, (r) => execucao.percorrer(r, null));
    const qualidade = execucao.qualidade();
    // Conferida e sem nada que barre o arquivo: a ação passa a "pronta" (se ninguém a editou no meio).
    if (qualidade.linhas > 0 && ctx.bloqueiosExportacao.length === 0 && ctx.acao.status === 'rascunho')
      await d.banco.comTenant(s.tenantId, (c) =>
        mudarStatus(c, s, acaoId, 'pronta', { seNaoEditadaDesde: ctx.acao.atualizado_em }),
      );
    return { qualidade, exportacaoId: null };
  }
  try {
    const exportacaoId = await d.banco.comTenant(s.tenantId, async (w) => {
      await d.banco.comTenant(s.tenantId, (r) => execucao.percorrer(r, w));
      return execucao.finalizar(w);
    });
    return { qualidade: execucao.qualidade(), exportacaoId };
  } catch (erro) {
    await execucao.descartarArquivos();
    throw erro;
  }
}

class Execucao {
  private readonly exportacaoId = randomUUID();
  private readonly variacoes: Map<string, ContextoAcao['variacoes'][number]>;
  /** Um sorteio A/B por grupo (etapa/faixa); '' = textos para todos. */
  private readonly ab = new Map<string, ReturnType<typeof criarDistribuidorAB>>();
  private readonly porRegua: boolean;
  private readonly precisaCpf: boolean;
  /** Data do nome do arquivo em America/Sao_Paulo (item 6). */
  private readonly hoje = hojeBr().replace(/-/g, '');
  private readonly usaLink: boolean;
  private readonly kolmeya: boolean;
  private readonly vistos = new Set<string>();
  private whatsappIndice = 0;

  // contagens
  private leads = 0;
  private linhas = 0;
  private readonly excecoes: Excecao[] = [];
  private readonly porMotivo: Partial<Record<MotivoExcecao, number>> = {};
  private readonly porVariacao: Record<string, { codModelo: string; linhas: number }> = {};
  private readonly porWhatsapp: Record<string, number> = {};
  private readonly porEstrato: Record<string, Record<string, number>> = {};
  private maior: QualidadeLote['maiorMensagem'] = null;
  private readonly amostra: QualidadeLote['amostra'] = [];

  // arquivo: uma parte aberta POR VARIAÇÃO (item 24); fecha no limite de linhas ou de bytes do perfil.
  private readonly abertas = new Map<
    string,
    { conteudo: string[]; linhas: number; bytes: number; seq: number }
  >();
  /** Partes cheias, esperando a gravação (assíncrona). */
  private readonly prontas: { variacao: string; conteudo: string[]; linhas: number; seq: number }[] = [];
  private readonly arquivos: ArquivoMailing[] = [];
  private readonly gravados: string[] = [];
  private readonly rastreio: {
    ordem: number;
    leadOrdem: number;
    hash: Buffer;
    variacao: string;
    cod: string;
    estrato: string | null;
  }[] = [];

  constructor(
    private readonly d: DependenciasMailing,
    private readonly s: Pick<SessaoAtual, 'tenantId' | 'usuarioId'>,
    private readonly ctx: ContextoAcao,
    private readonly o: { gravar: boolean; jobId: string; progresso: Progresso },
    private readonly suprimidos: { telefone: Set<string>; documento: Set<string> },
    private readonly invalidos: Set<string>,
  ) {
    this.variacoes = new Map(ctx.variacoes.map((v) => [v.rotulo, v]));
    // Mesma semente na qualidade e na exportação do mesmo snapshot: o sorteio é o mesmo nas duas.
    this.porRegua = usaRegua(
      ctx.acao.tipo_acao,
      ctx.variacoes.map((v) => v.grupo),
    );
    const semente = `${ctx.acao.id}:${ctx.snapshot!.id}`;
    const grupos = new Map<string, string[]>();
    for (const v of ctx.variacoes) {
      const g = this.porRegua ? (v.grupo ?? '') : '';
      grupos.set(g, [...(grupos.get(g) ?? []), v.rotulo]);
    }
    for (const [g, rotulos] of grupos)
      this.ab.set(g, criarDistribuidorAB(rotulos, g ? `${semente}:${g}` : semente));
    const campos = new Set((ctx.perfil?.colunas ?? []).map((c) => c.campo));
    this.precisaCpf = ctx.marcadores.has('cpf_final') || campos.has('cpf_final') || campos.has('cpf_cnpj');
    this.usaLink = ctx.marcadores.has('link') || campos.has('link');
    this.kolmeya = Boolean(ctx.perfil?.layoutKolmeya);
    for (const v of ctx.variacoes) this.porVariacao[v.rotulo] = { codModelo: v.codigo, linhas: 0 };
  }

  async percorrer(r: pg.PoolClient, w: pg.PoolClient | null): Promise<void> {
    const total = this.ctx.snapshot!.total;
    const cursor = r.query(
      new Cursor<LinhaSnapshot>(
        'SELECT ordem, cpf_cnpj_hash, cpf_cnpj_cifrado, lead FROM snapshot_leads WHERE snapshot_id = $1 ORDER BY ordem',
        [this.ctx.snapshot!.id],
      ),
    );
    try {
      for (;;) {
        const lote = await cursor.read(LOTE_LEITURA);
        if (lote.length === 0) break;
        for (const l of lote) this.processarLead(l);
        if (w) {
          if (this.rastreio.length >= LOTE_GRAVACAO) await this.gravarRastreio(w);
          await this.esvaziarPartesCheias();
        }
        await this.o.progresso(
          5 + Math.floor((this.leads / Math.max(1, total)) * (w ? 85 : 90)),
          `${this.leads.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} leads`,
        );
      }
    } finally {
      await cursor.close();
    }
    if (w) {
      await this.gravarRastreio(w);
      await this.fecharParte();
    }
  }

  private excecao(
    leadOrdem: number,
    lead: LinhaSnapshot['lead'],
    e164: string | null,
    motivo: MotivoExcecao,
    detalhe = '',
  ) {
    this.excecoes.push({
      leadOrdem,
      idCliente: lead.id_externo,
      telefone: e164 ? mascararTelefone(e164) : '',
      motivo,
      detalhe,
    });
    this.porMotivo[motivo] = (this.porMotivo[motivo] ?? 0) + 1;
  }

  private processarLead(l: LinhaSnapshot) {
    this.leads++;
    const lead = l.lead;
    const { acao } = this.ctx;
    const celulares = lead.telefones.filter((t) => t.celular).map((t) => t.e164);
    const candidatos =
      acao.regra_telefone === 'melhor_celular'
        ? celulares.slice(0, 1)
        : celulares.slice(0, acao.max_telefones);
    if (candidatos.length === 0) {
      this.excecao(l.ordem, lead, null, 'sem_celular');
      return;
    }
    const docSuprimido = this.suprimidos.documento.has(hex(l.cpf_cnpj_hash));
    let cpf: string | null = null;
    const estrato = acao.estratificar_por === 'faixa_atraso' ? (lead.faixa_atraso ?? 'sem faixa') : null;

    for (const e164 of candidatos) {
      if (this.vistos.has(e164)) {
        this.excecao(l.ordem, lead, e164, 'telefone_repetido');
        continue;
      }
      this.vistos.add(e164);
      const hash = this.d.cifra.hashDocumento(this.s.tenantId, 'telefone', e164);
      if (this.suprimidos.telefone.has(hex(hash))) {
        this.excecao(l.ordem, lead, e164, 'telefone_suprimido');
        continue;
      }
      if (docSuprimido) {
        this.excecao(l.ordem, lead, e164, 'documento_suprimido');
        continue;
      }
      if (this.invalidos.has(hex(hash))) {
        this.excecao(l.ordem, lead, e164, 'telefone_invalido_recorrente');
        continue;
      }
      // Layout Leal: 55 + DDD + celular, 13 dígitos (docs/12 §4).
      if (this.kolmeya && !telefoneKolmeya(e164)) {
        this.excecao(l.ordem, lead, e164, 'telefone_fora_do_formato');
        continue;
      }

      const grupo = this.porRegua ? degrauDoLead(this.ctx.regua, lead.dias_atraso) : '';
      const sorteio = grupo === null ? undefined : this.ab.get(grupo);
      if (!sorteio) {
        this.excecao(l.ordem, lead, e164, 'fora_da_regua', lead.dias_atraso === null ? 'sem dias de atraso' : `${lead.dias_atraso} dias`);
        continue;
      }
      const rotulo = sorteio.atribuir(estrato);
      const variacao = this.variacoes.get(rotulo)!;
      const whatsapp = this.ctx.whatsapps.length
        ? this.ctx.whatsapps[this.whatsappIndice % this.ctx.whatsapps.length]!
        : null;
      if (this.precisaCpf && cpf === null)
        cpf = this.d.cifra.decifrar(this.s.tenantId, l.cpf_cnpj_cifrado).toString('utf8');
      const valores: Record<string, string | null> = {
        primeiro_nome: lead.primeiro_nome,
        cpf_final: cpf ? cpfFinal(cpf) : null,
        valor_divida: lead.valor_divida == null ? null : formatarMoeda(lead.valor_divida),
        valor_proposta: lead.valor_proposta == null ? null : formatarMoeda(lead.valor_proposta),
        link: lead.link_negociacao ?? acao.link,
        banco_origem: lead.banco_origem_nome,
        data_limite: acao.data_limite ? formatarDataCurta(acao.data_limite) : null,
        data: acao.data_limite ? formatarDataCurta(acao.data_limite) : null,
        whatsapp: whatsapp ? formatarTelefoneVisivel(whatsapp) : null,
      };
      // Item 1: o link mesclado (da carteira ou da ação) precisa estar nos domínios oficiais do credor.
      if (this.usaLink && valores.link && !linkNoDominioOficial(valores.link, this.ctx.kit.dominios)) {
        this.excecao(l.ordem, lead, e164, 'link_fora_do_dominio');
        continue;
      }
      const { texto, semValor } = mesclarTexto(variacao.texto, valores);
      if (semValor.length) {
        this.excecao(l.ordem, lead, e164, 'variavel_sem_valor', semValor.map((v) => `{${v}}`).join(' '));
        continue;
      }
      const avaliacao = avaliarMensagem(texto);
      if (avaliacao.motivo) {
        this.excecao(l.ordem, lead, e164, avaliacao.motivo, `${avaliacao.unidades} caracteres`);
        continue;
      }
      const perfil = this.ctx.perfil;
      if (
        perfil?.semAspas &&
        perfil.modoMensagem === 'mesclada' &&
        temDelimitadorOuAspas(texto, perfil.delimitador)
      ) {
        this.excecao(l.ordem, lead, e164, 'delimitador_na_mensagem');
        continue;
      }

      // Linha aprovada
      this.linhas++;
      this.whatsappIndice++;
      this.porVariacao[rotulo]!.linhas++;
      if (whatsapp)
        this.porWhatsapp[formatarTelefoneVisivel(whatsapp)] =
          (this.porWhatsapp[formatarTelefoneVisivel(whatsapp)] ?? 0) + 1;
      if (estrato !== null) {
        this.porEstrato[estrato] ??= {};
        this.porEstrato[estrato][rotulo] = (this.porEstrato[estrato][rotulo] ?? 0) + 1;
      }
      if (!this.maior || avaliacao.unidades > this.maior.unidades)
        this.maior = { unidades: avaliacao.unidades, codModelo: variacao.codigo, texto };
      if (this.amostra.length < TAMANHO_AMOSTRA)
        this.amostra.push({
          telefone: mascararTelefone(e164),
          codModelo: variacao.codigo,
          variacao: rotulo,
          texto,
          unidades: avaliacao.unidades,
        });

      if (this.o.gravar) {
        this.escreverLinha({ e164, texto, variacao, rotulo, valores, lead, cpf });
        this.rastreio.push({
          ordem: this.linhas,
          leadOrdem: l.ordem,
          hash,
          variacao: rotulo,
          cod: variacao.codigo,
          estrato,
        });
      }
    }
  }

  // ---------------------------------------------------------------- arquivo

  private escreverLinha(x: {
    e164: string;
    texto: string;
    variacao: ContextoAcao['variacoes'][number];
    rotulo: string;
    valores: Record<string, string | null>;
    lead: LinhaSnapshot['lead'];
    cpf: string | null;
  }) {
    const perfil = this.ctx.perfil!;
    const mapa: Record<CampoMailing, string> = {
      telefone: formatarTelefone(x.e164, perfil.formatoTelefone),
      mensagem: perfil.modoMensagem === 'template' ? x.variacao.texto : x.texto,
      cod_modelo: x.variacao.codigo,
      variacao: x.rotulo,
      id_cliente: x.lead.id_externo,
      primeiro_nome: x.lead.primeiro_nome,
      cpf_final: x.valores.cpf_final ?? '',
      valor_divida: x.valores.valor_divida ?? '',
      valor_proposta: x.valores.valor_proposta ?? '',
      link: x.valores.link ?? '',
      whatsapp: x.valores.whatsapp ?? '',
      banco_origem: x.valores.banco_origem ?? '',
      data_limite: x.valores.data_limite ?? '',
      credor: this.ctx.kit.nome,
      fase: this.rotuloDoTexto(x.variacao),
      acao: this.ctx.acao.nome,
      janela: this.ctx.janelaTexto,
      cpf_cnpj: x.cpf ? soDigitos(x.cpf) : '',
      nome: transliterarPtBr(x.lead.nome_completo),
      produto: x.lead.produto ? transliterarPtBr(x.lead.produto) : '',
      // TODO(confirmar-doc-oficial): o lead canônico ainda não tem código de barras (layout 2489).
      cod_barras: '',
      fixo: '',
    };
    let parte = this.abertas.get(x.rotulo);
    if (!parte) {
      parte = { conteudo: [], linhas: 0, bytes: 0, seq: 1 };
      this.abertas.set(x.rotulo, parte);
    }
    if (parte.linhas === 0 && perfil.cabecalho) {
      const cab = linhaCsv(
        perfil.colunas.map((c) => c.titulo),
        perfil.delimitador,
      );
      parte.conteudo.push(cab);
      parte.bytes += Buffer.byteLength(cab, perfil.codificacao);
    }
    const linha = linhaCsv(
      perfil.colunas.map((c) => (c.campo === 'fixo' ? (c.valor ?? '') : mapa[c.campo])),
      perfil.delimitador,
      { semProtecao: this.colunasTelefone },
    );
    const bytes = Buffer.byteLength(linha, perfil.codificacao);
    // Limite de bytes (Kolmeya: 200 MB): a linha que não cabe abre a parte seguinte.
    if (perfil.limiteBytes && parte.linhas > 0 && parte.bytes + bytes > perfil.limiteBytes) {
      this.separarParte(x.rotulo);
      this.escreverLinha(x);
      return;
    }
    parte.conteudo.push(linha);
    parte.bytes += bytes;
    parte.linhas++;
    // Limite exato de linhas do perfil: a parte fecha na linha N (doc 05 §2).
    if (parte.linhas >= perfil.limiteLinhas) this.separarParte(x.rotulo);
  }

  private separarParte(rotulo: string) {
    const parte = this.abertas.get(rotulo);
    if (!parte || parte.linhas === 0) return;
    this.prontas.push({ variacao: rotulo, conteudo: parte.conteudo, linhas: parte.linhas, seq: parte.seq });
    this.abertas.set(rotulo, { conteudo: [], linhas: 0, bytes: 0, seq: parte.seq + 1 });
  }

  private get colunasTelefone(): number[] {
    return this.ctx.perfil!.colunas.flatMap((c, i) =>
      c.campo === 'telefone' || c.campo === 'whatsapp' || c.campo === 'cpf_cnpj' ? [i] : [],
    );
  }

  private async esvaziarPartesCheias() {
    for (let p = this.prontas.shift(); p; p = this.prontas.shift()) await this.gravarParte(p);
  }

  private async fecharParte() {
    for (const rotulo of [...this.abertas.keys()].sort()) this.separarParte(rotulo);
    await this.esvaziarPartesCheias();
    // Ordem estável no manifesto e na ficha: variação, depois a parte.
    this.arquivos.sort(
      (a, b) => (a.variacao ?? '').localeCompare(b.variacao ?? '') || a.nome.localeCompare(b.nome),
    );
  }

  /** Etapa (vencimentos) ou objetivo (ativo) do texto, para a coluna "fase" do arquivo. */
  private rotuloDoTexto(v: ContextoAcao['variacoes'][number]): string {
    return v.tipo === 'vencimentos'
      ? (ROTULO_ETAPA_VENCIMENTO[v.fase as keyof typeof ROTULO_ETAPA_VENCIMENTO] ?? v.fase ?? '')
      : (ROTULO_OBJETIVO_ATIVO[v.objetivo as keyof typeof ROTULO_OBJETIVO_ATIVO] ?? v.objetivo);
  }

  private variaveisNome(codModelo: string, seq: string) {
    // Um arquivo por variação: sem {codmodelo} no modelo do nome, o código entra na parte (senão A e B dariam o mesmo nome).
    const modelo = this.ctx.perfil!.nomeArquivo;
    if (this.variacoes.size > 1 && !/\{codmodelo\}/i.test(modelo)) seq = `${codModelo}-${seq}`;
    return {
      codacao: this.ctx.acao.codigo,
      carteira: this.ctx.kit.nome,
      fase: this.faseDoNome(codModelo),
      codmodelo: codModelo,
      credor: this.ctx.kit.nome,
      acao: this.ctx.acao.nome,
      data: this.hoje,
      seq,
    };
  }

  /** {fase} no nome do arquivo: a etapa/objetivo do texto; nos arquivos da ação toda, o tipo. */
  private faseDoNome(codModelo: string): string {
    const v = this.ctx.variacoes.find((x) => x.codigo === codModelo);
    if (!v) return this.ctx.acao.tipo_acao;
    return v.tipo === 'vencimentos' ? (v.fase ?? v.tipo) : v.objetivo;
  }

  private async gravarParte(p: { variacao: string; conteudo: string[]; linhas: number; seq: number }) {
    const perfil = this.ctx.perfil!;
    const conteudo = codificar(p.conteudo.join(''), perfil.codificacao);
    const seq = String(p.seq).padStart(2, '0');
    const variacao = this.variacoes.get(p.variacao)!;
    const chave = `mailing-${this.exportacaoId}-${p.variacao}-${seq}.bin`;
    await this.d.armazenamento.gravar(this.s.tenantId, chave, conteudo);
    this.gravados.push(chave);
    this.arquivos.push({
      nome: nomeArquivo(perfil.nomeArquivo, this.variaveisNome(variacao.codigo, seq), perfil.formato, {
        maiusculas: this.kolmeya,
      }),
      chave,
      linhas: p.linhas,
      bytes: conteudo.length,
      sha256: createHash('sha256').update(conteudo).digest('hex'),
      variacao: p.variacao,
      codModelo: variacao.codigo,
    });
  }

  /** Ficha de disparo (item 26), só para os perfis do Kolmeya. Sem dado de lead. */
  private async gravarFicha(): Promise<FichaGuardada | null> {
    const perfil = this.ctx.perfil!;
    if (!perfil.layoutKolmeya) return null;
    const dados = montarFicha({
      acao: {
        codigo: this.ctx.acao.codigo,
        nome: this.ctx.acao.nome,
        fase: this.ctx.tipoDescrito,
        credor: this.ctx.kit.nome,
      },
      layoutKolmeya: perfil.layoutKolmeya,
      centro: this.ctx.centroCusto,
      modoLote: this.ctx.acao.modo_lote,
      dataDisparo: this.ctx.acao.data_disparo,
      horaInicio: this.ctx.acao.hora_inicio,
      janela: this.ctx.kit.janela,
      arquivos: this.arquivos.map((a) => ({
        nome: a.nome,
        variacao: a.variacao ?? '',
        codModelo: a.codModelo ?? '',
        linhas: a.linhas,
      })),
      textos: this.ctx.variacoes.map((v) => ({ variacao: v.rotulo, codModelo: v.codigo, texto: v.texto })),
      precoSms: this.ctx.precoSms,
    });
    const conteudo = codificar(fichaMarkdown(dados), 'utf8');
    const chave = `mailing-${this.exportacaoId}-ficha.bin`;
    await this.d.armazenamento.gravar(this.s.tenantId, chave, conteudo);
    this.gravados.push(chave);
    return {
      dados,
      arquivo: {
        nome: nomeArquivo('{codacao}_FICHA_{data}', this.variaveisNome('', ''), 'md', { maiusculas: true }),
        chave,
        linhas: 0,
        bytes: conteudo.length,
        sha256: createHash('sha256').update(conteudo).digest('hex'),
      },
    };
  }

  private async gravarRastreio(w: pg.PoolClient) {
    if (this.rastreio.length === 0) return;
    const lote = this.rastreio.splice(0, this.rastreio.length);
    await w.query(
      `INSERT INTO export_linhas (export_id, tenant_id, ordem, lead_ordem, telefone_hash, variacao, cod_modelo, estrato)
       SELECT $1, app_tenant_id(), o, l, h, v, c, e FROM unnest($2::int[], $3::int[], $4::bytea[], $5::text[], $6::text[], $7::text[]) AS t(o, l, h, v, c, e)`,
      [
        this.exportacaoId,
        lote.map((x) => x.ordem),
        lote.map((x) => x.leadOrdem),
        lote.map((x) => x.hash),
        lote.map((x) => x.variacao),
        lote.map((x) => x.cod),
        lote.map((x) => x.estrato),
      ],
    );
  }

  async descartarArquivos() {
    for (const chave of this.gravados)
      await this.d.armazenamento.remover(this.s.tenantId, chave).catch(() => undefined);
  }

  // ---------------------------------------------------------------- saída

  qualidade(): QualidadeLote {
    const entradas = this.linhas + this.excecoes.length;
    const repetidos = this.porMotivo.telefone_repetido ?? 0;
    return {
      leads: this.leads,
      entradas,
      linhas: this.linhas,
      excecoes: this.excecoes.length,
      percentualOk: entradas ? Math.round((this.linhas / entradas) * 1000) / 10 : 0,
      porMotivo: this.porMotivo,
      telefonesRepetidos: repetidos,
      maiorMensagem: this.maior,
      porVariacao: this.porVariacao,
      porWhatsapp: this.porWhatsapp,
      porEstrato: this.porEstrato,
      amostra: this.amostra,
      janela: this.ctx.janelaTexto,
    };
  }

  /** Relatório de exceções, manifesto e registro em action_exports (mesma transação das linhas). */
  async finalizar(w: pg.PoolClient): Promise<string> {
    await this.o.progresso(92, 'Gravando o relatório de exceções e o manifesto');
    const perfil = this.ctx.perfil!;
    const rel = [linhaCsv(['lead', 'id_cliente', 'telefone', 'motivo', 'detalhe'], ';')];
    for (const e of this.excecoes)
      rel.push(
        linhaCsv(
          [String(e.leadOrdem), e.idCliente, e.telefone, ROTULO_MOTIVO_EXCECAO[e.motivo], e.detalhe],
          ';',
        ),
      );
    const conteudoRel = codificar(rel.join(''), 'utf8');
    const chaveRel = `mailing-${this.exportacaoId}-excecoes.bin`;
    await this.d.armazenamento.gravar(this.s.tenantId, chaveRel, conteudoRel);
    this.gravados.push(chaveRel);
    const excecoes: ArquivoMailing = {
      nome: nomeArquivo('{codacao}_EXCECOES_{data}', this.variaveisNome('', ''), 'csv', { maiusculas: true }),
      chave: chaveRel,
      linhas: this.excecoes.length,
      bytes: conteudoRel.length,
      sha256: createHash('sha256').update(conteudoRel).digest('hex'),
    };

    const ficha = await this.gravarFicha();
    const usuario = (
      await w.query<{ nome: string }>('SELECT nome FROM users WHERE id = $1', [this.s.usuarioId])
    ).rows[0];
    const q = this.qualidade();
    const geradoEm = new Date();
    const expiraEm = new Date(geradoEm.getTime() + this.d.config.MAILING_DIAS_ARQUIVO * 86_400_000);
    const semChave = (a: ArquivoMailing) => ({
      nome: a.nome,
      linhas: a.linhas,
      bytes: a.bytes,
      sha256: a.sha256,
    });
    // Manifesto: sem dado de lead (só contagens, códigos e hashes). Fica guardado depois que os arquivos expiram.
    const manifesto = {
      versao: 1,
      exportacao: this.exportacaoId,
      geradoEm: geradoEm.toISOString(),
      geradoPor: { id: this.s.usuarioId, nome: usuario?.nome ?? null },
      expiraEm: expiraEm.toISOString(),
      acao: {
        id: this.ctx.acao.id,
        codigo: this.ctx.acao.codigo,
        nome: this.ctx.acao.nome,
        tipo: this.ctx.acao.tipo_acao,
        objetivo: this.ctx.acao.objetivo,
        regua: this.porRegua ? this.ctx.regua : [],
        canal: this.ctx.acao.canal,
        regraTelefone: this.ctx.acao.regra_telefone,
        maxTelefones: this.ctx.acao.max_telefones,
      },
      credor: { brandKitId: this.ctx.kit.id, nome: this.ctx.kit.nome, autorizadoAte: this.ctx.autorizadoAte },
      segmento: {
        id: this.ctx.segmento.id,
        nome: this.ctx.segmento.nome,
        versao: this.ctx.snapshot!.versaoSegmento,
      },
      snapshot: {
        id: this.ctx.snapshot!.id,
        criadoEm: this.ctx.snapshot!.criadoEm,
        leads: this.ctx.snapshot!.total,
      },
      fraseologias: this.ctx.variacoes.map((v) => ({
        variacao: v.rotulo,
        grupo: v.grupo,
        codModelo: v.codigo,
        versao: v.versao,
        id: v.fraseologiaId,
        aprovadoPor: v.aprovadoPor,
        aprovadoEm: v.aprovadoEm,
      })),
      perfil: {
        id: perfil.id,
        nome: perfil.nome,
        plataforma: perfil.plataforma,
        formato: perfil.formato,
        delimitador: perfil.delimitador,
        codificacao: perfil.codificacao,
        colunas: perfil.colunas,
        formatoTelefone: perfil.formatoTelefone,
        modoMensagem: perfil.modoMensagem,
        limiteLinhas: perfil.limiteLinhas,
        limiteBytes: perfil.limiteBytes,
        layoutKolmeya: perfil.layoutKolmeya,
      },
      janelaDisparo: { faixas: this.ctx.kit.janela, texto: this.ctx.janelaTexto },
      contagens: {
        leads: q.leads,
        entradas: q.entradas,
        linhas: q.linhas,
        excecoes: q.excecoes,
        conferencia: q.entradas === q.linhas + q.excecoes,
        porMotivo: q.porMotivo,
        porVariacao: q.porVariacao,
        porEstrato: q.porEstrato,
        porWhatsapp: q.porWhatsapp,
        maiorMensagemUnidades: q.maiorMensagem?.unidades ?? 0,
      },
      arquivos: this.arquivos.map((a) => ({ ...semChave(a), variacao: a.variacao, codModelo: a.codModelo })),
      relatorioExcecoes: semChave(excecoes),
      ficha: ficha ? semChave(ficha.arquivo) : null,
    };

    await w.query(
      `INSERT INTO action_exports (id, tenant_id, acao_id, job_id, status, manifesto, arquivos, excecoes, total_linhas, total_excecoes, expira_em, criado_por, ficha)
       VALUES ($1, app_tenant_id(), $2, $3, 'pronta', $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        this.exportacaoId,
        this.ctx.acao.id,
        this.o.jobId,
        JSON.stringify(manifesto),
        JSON.stringify(this.arquivos),
        JSON.stringify(excecoes),
        q.linhas,
        q.excecoes,
        expiraEm,
        this.s.usuarioId,
        ficha ? JSON.stringify(ficha) : null,
      ],
    );
    // Confere de novo dentro da transação: se a ação foi editada ou disparada no meio, nada é gravado.
    if (!(await mudarStatus(w, this.s, this.ctx.acao.id, 'arquivo_gerado', { seNaoEditadaDesde: this.ctx.acao.atualizado_em })))
      throw new ErroJob('A ação mudou enquanto o arquivo era gerado. Confira e gere de novo.');
    await auditar(w, {
      tenantId: this.s.tenantId,
      usuarioId: this.s.usuarioId,
      acao: 'acao.exportada',
      entidade: 'action_export',
      entidadeId: this.exportacaoId,
      metadados: {
        acao: this.ctx.acao.id,
        linhas: q.linhas,
        excecoes: q.excecoes,
        arquivos: this.arquivos.map((a) => ({ nome: a.nome, sha256: a.sha256 })),
        codModelos: this.ctx.variacoes.map((v) => v.codigo),
      },
    });
    return this.exportacaoId;
  }
}
