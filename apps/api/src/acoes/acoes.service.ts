import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ROTULOS_VARIACAO,
  type AcaoDados,
  type ExecutarSegmento,
  type MapeamentoRetorno,
  type PerfilExportacao,
} from '@crm/contracts';
import type pg from 'pg';
import type { z } from 'zod';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import { ARMAZENAMENTO, CIFRA } from '../comum/infra.module.js';
import type { Armazenamento } from '../dados/armazenamento.js';
import { lerArquivo } from '../dados/conectores/arquivo.js';
import { DadosService } from '../dados/dados.service.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import { COLUNAS_JOB, JobsService, publicaJob } from '../jobs/jobs.service.js';
import type { Cifra } from '../seguranca/cifra.js';
import {
  carregarContextoAcao,
  COLUNAS_ACAO,
  COLUNAS_PERFIL,
  publicaPerfil,
  type ContextoAcao,
  type LinhaAcao,
} from './contexto.js';
import type { ArquivoMailing } from './mailing.js';

const naoEncontrado = (o: string) =>
  new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', `${o} não encontrado.`);

/** Validade máxima de um link assinado (o arquivo em si expira em MAILING_DIAS_ARQUIVO). */
export const VALIDADE_LINK_S = 24 * 3600;

/** Colunas do retorno reconhecidas sem configurar nada (sem acento e sem caixa). */
const COLUNAS_RETORNO = {
  telefone: ['telefone', 'celular', 'fone', 'numero', 'msisdn', 'phone', 'destino', 'destinatario'],
  status: ['status', 'situacao', 'status_envio', 'statusenvio', 'resultado', 'evento'],
  resposta: ['resposta', 'mensagem_resposta', 'resposta_cliente', 'reply', 'mo'],
};
const chaveColuna = (c: string) =>
  c
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

function bloqueado(bloqueios: string[]): ErroApi {
  return new ErroApi(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'acao_bloqueada',
    bloqueios.join(' '),
    bloqueios.map((m) => ({ campo: 'acao', mensagem: m })),
  );
}

const publicaAcao = (a: LinhaAcao) => ({
  id: a.id,
  nome: a.nome,
  fase: a.fase,
  canal: a.canal,
  brandKitId: a.brand_kit_id,
  segmentoId: a.segment_id,
  snapshotId: a.snapshot_id,
  perfilId: a.export_profile_id,
  regraTelefone: a.regra_telefone,
  maxTelefones: a.max_telefones,
  estratificarPor: a.estratificar_por,
  dataLimite: a.data_limite,
  link: a.link,
  status: a.status,
  criadoEm: a.criado_em.toISOString(),
  atualizadoEm: a.atualizado_em.toISOString(),
});

@Injectable()
export class AcoesService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(DadosService) private readonly dados: DadosService,
    @Inject(CIFRA) private readonly cifra: Cifra,
    @Inject(ARMAZENAMENTO) private readonly armazenamento: Armazenamento,
  ) {}

  // -------------------------------------------------------------------------
  // Ação
  // -------------------------------------------------------------------------

  async listar(s: SessaoAtual, incluirArquivadas = false) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query(
        `SELECT a.id, a.nome, a.fase, a.canal, a.status, a.atualizado_em AS "atualizadoEm",
                k.id AS "brandKitId", k.nome AS "credor", k.cores AS "credorCores", g.nome AS "segmento",
                sn.total AS "publico",
                (SELECT string_agg(f.codigo, ', ' ORDER BY v.rotulo) FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id WHERE v.acao_id = a.id) AS "codModelos",
                (SELECT max(e.criado_em) FROM action_exports e WHERE e.acao_id = a.id) AS "exportadaEm"
           FROM acoes a JOIN brand_kits k ON k.id = a.brand_kit_id JOIN segments g ON g.id = a.segment_id
           LEFT JOIN segment_snapshots sn ON sn.id = a.snapshot_id
          WHERE ($1 OR a.status <> 'arquivada') ORDER BY a.atualizado_em DESC LIMIT 500`,
        [incluirArquivadas],
      );
      return rows;
    });
  }

  /** Confere credor, segmento, perfil e textos (DC-04: fase do texto = fase da ação; só texto aprovado). */
  private async validarReferencias(c: pg.PoolClient, d: AcaoDados) {
    const erros: { campo: string; mensagem: string }[] = [];
    const kit = (
      await c.query<{ tipo: string; arquivado: boolean }>(
        'SELECT tipo, arquivado FROM brand_kits WHERE id = $1',
        [d.brandKitId],
      )
    ).rows[0];
    if (!kit) erros.push({ campo: 'brandKitId', mensagem: 'Credor (Brand Kit) não encontrado.' });
    else if (kit.arquivado) erros.push({ campo: 'brandKitId', mensagem: 'Brand Kit arquivado.' });
    else if (kit.tipo !== 'credor')
      erros.push({
        campo: 'brandKitId',
        mensagem: 'Escolha o Brand Kit de um credor (o de Tenant é a própria assessoria).',
      });
    const seg = (
      await c.query<{ arquivado: boolean }>('SELECT arquivado FROM segments WHERE id = $1', [d.segmentoId])
    ).rows[0];
    if (!seg || seg.arquivado) erros.push({ campo: 'segmentoId', mensagem: 'Segmento não encontrado.' });
    if (d.perfilId) {
      const p = (
        await c.query<{ arquivado: boolean }>('SELECT arquivado FROM export_profiles WHERE id = $1', [
          d.perfilId,
        ])
      ).rows[0];
      if (!p || p.arquivado)
        erros.push({ campo: 'perfilId', mensagem: 'Perfil de exportação não encontrado.' });
    }
    const textos = (
      await c.query<{
        id: string;
        codigo: string;
        versao: number;
        status: string;
        fase: string;
        brand_kit_id: string;
      }>(
        'SELECT id, codigo, versao, status, fase, brand_kit_id FROM fraseologias WHERE id = ANY($1::uuid[])',
        [d.variacoes],
      )
    ).rows;
    for (const id of d.variacoes) {
      const t = textos.find((x) => x.id === id);
      if (!t) erros.push({ campo: 'variacoes', mensagem: 'Texto não encontrado.' });
      else if (t.status !== 'aprovada')
        erros.push({
          campo: 'variacoes',
          mensagem: `${t.codigo} v${t.versao} não está aprovado: só texto aprovado entra na ação.`,
        });
      else if (t.fase !== d.fase)
        erros.push({ campo: 'variacoes', mensagem: `${t.codigo} é de outra fase da régua (DC-04).` });
      else if (t.brand_kit_id !== d.brandKitId)
        erros.push({ campo: 'variacoes', mensagem: `${t.codigo} é de outro credor.` });
    }
    const codigos = textos.map((t) => t.codigo);
    if (new Set(codigos).size !== codigos.length)
      erros.push({ campo: 'variacoes', mensagem: 'Duas versões do mesmo código: escolha só uma.' });
    if (d.regraTelefone === 'melhor_celular' && d.maxTelefones !== 1)
      erros.push({ campo: 'maxTelefones', mensagem: 'Com "melhor celular", o máximo é 1.' });
    if (erros.length)
      throw new ErroApi(HttpStatus.BAD_REQUEST, 'acao_invalida', 'Confira os campos da ação.', erros);
  }

  private async gravarVariacoes(c: pg.PoolClient, acaoId: string, variacoes: string[]) {
    await c.query('DELETE FROM acao_variacoes WHERE acao_id = $1', [acaoId]);
    for (const [i, fraseologiaId] of variacoes.entries()) {
      await c.query(
        'INSERT INTO acao_variacoes (tenant_id, acao_id, rotulo, fraseologia_id) VALUES (app_tenant_id(), $1, $2, $3)',
        [acaoId, ROTULOS_VARIACAO[i], fraseologiaId],
      );
    }
  }

  async criar(s: SessaoAtual, d: AcaoDados, ip: string | null) {
    const id = await this.banco.comTenant(s.tenantId, async (c) => {
      await this.validarReferencias(c, d);
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO acoes (tenant_id, nome, fase, brand_kit_id, segment_id, export_profile_id, regra_telefone, max_telefones, estratificar_por, data_limite, link, criado_por)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          d.nome,
          d.fase,
          d.brandKitId,
          d.segmentoId,
          d.perfilId,
          d.regraTelefone,
          d.maxTelefones,
          d.estratificarPor,
          d.dataLimite,
          d.link,
          s.usuarioId,
        ],
      );
      const novo = rows[0]!.id;
      await this.gravarVariacoes(c, novo, d.variacoes);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'acao.criada',
        entidade: 'acao',
        entidadeId: novo,
        ip,
        metadados: { nome: d.nome, fase: d.fase, variacoes: d.variacoes },
      });
      return novo;
    });
    return this.obter(s, id);
  }

  async atualizar(s: SessaoAtual, id: string, d: AcaoDados, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const atual = (
        await c.query<LinhaAcao>(`SELECT ${COLUNAS_ACAO} FROM acoes WHERE id = $1 FOR UPDATE`, [id])
      ).rows[0];
      if (!atual) throw naoEncontrado('Ação');
      if (atual.status === 'arquivada')
        throw new ErroApi(HttpStatus.CONFLICT, 'arquivada', 'Ação arquivada não pode ser editada.');
      await this.validarReferencias(c, d);
      // Trocar o segmento invalida o snapshot (ele é do público antigo).
      const snapshot = atual.segment_id === d.segmentoId ? atual.snapshot_id : null;
      await c.query(
        `UPDATE acoes SET nome = $2, fase = $3, brand_kit_id = $4, segment_id = $5, export_profile_id = $6, regra_telefone = $7, max_telefones = $8,
           estratificar_por = $9, data_limite = $10, link = $11, snapshot_id = $12, atualizado_em = now() WHERE id = $1`,
        [
          id,
          d.nome,
          d.fase,
          d.brandKitId,
          d.segmentoId,
          d.perfilId,
          d.regraTelefone,
          d.maxTelefones,
          d.estratificarPor,
          d.dataLimite,
          d.link,
          snapshot,
        ],
      );
      await this.gravarVariacoes(c, id, d.variacoes);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'acao.alterada',
        entidade: 'acao',
        entidadeId: id,
        ip,
        metadados: { nome: d.nome, fase: d.fase, variacoes: d.variacoes, snapshotMantido: snapshot !== null },
      });
    });
    return this.obter(s, id);
  }

  async arquivar(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query(
        "UPDATE acoes SET status = 'arquivada', atualizado_em = now() WHERE id = $1 AND status <> 'arquivada'",
        [id],
      );
      if (!r.rowCount) throw naoEncontrado('Ação');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'acao.arquivada',
        entidade: 'acao',
        entidadeId: id,
        ip,
      });
    });
  }

  private async contexto(c: pg.PoolClient, id: string): Promise<ContextoAcao> {
    const ctx = await carregarContextoAcao(c, id);
    if (!ctx) throw naoEncontrado('Ação');
    return ctx;
  }

  async obter(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const ctx = await this.contexto(c, id);
      const jobs = (
        await c.query(`SELECT ${COLUNAS_JOB} FROM jobs WHERE acao_id = $1 ORDER BY criado_em DESC LIMIT 20`, [
          id,
        ])
      ).rows.map(publicaJob);
      const exportacoes = (
        await c.query<{
          id: string;
          status: string;
          total_linhas: number;
          total_excecoes: number;
          expira_em: Date;
          criado_em: Date;
          arquivos: ArquivoMailing[];
          criado_por: string | null;
        }>(
          `SELECT e.id, e.status, e.total_linhas, e.total_excecoes, e.expira_em, e.criado_em, e.arquivos, u.nome AS criado_por
             FROM action_exports e LEFT JOIN users u ON u.id = e.criado_por WHERE e.acao_id = $1 ORDER BY e.criado_em DESC`,
          [id],
        )
      ).rows.map((e) => ({
        id: e.id,
        status: e.status,
        linhas: e.total_linhas,
        excecoes: e.total_excecoes,
        arquivos: e.arquivos.length,
        expiraEm: e.expira_em.toISOString(),
        criadoEm: e.criado_em.toISOString(),
        criadoPor: e.criado_por,
      }));
      const retornos = (
        await c.query<{
          id: string;
          nome_arquivo: string;
          resumo: unknown;
          criado_em: Date;
          criado_por: string | null;
          job_id: string | null;
        }>(
          `SELECT r.id, r.nome_arquivo, r.resumo, r.criado_em, u.nome AS criado_por, r.job_id
             FROM retornos r LEFT JOIN users u ON u.id = r.criado_por WHERE r.acao_id = $1 ORDER BY r.criado_em DESC`,
          [id],
        )
      ).rows.map((r) => ({
        id: r.id,
        nomeArquivo: r.nome_arquivo,
        resumo: r.resumo,
        criadoEm: r.criado_em.toISOString(),
        criadoPor: r.criado_por,
        jobId: r.job_id,
      }));
      return {
        ...publicaAcao(ctx.acao),
        credor: {
          id: ctx.kit.id,
          nome: ctx.kit.nome,
          cores: ctx.kit.cores,
          liberacao: ctx.liberacao,
          autorizadoAte: ctx.autorizadoAte,
          janela: ctx.kit.janela,
          janelaTexto: ctx.janelaTexto,
        },
        segmento: ctx.segmento,
        snapshot: ctx.snapshot,
        variacoes: ctx.variacoes,
        perfil: ctx.perfil,
        whatsapps: ctx.whatsapps.length,
        bloqueiosQualidade: ctx.bloqueiosQualidade,
        bloqueiosExportacao: ctx.bloqueiosExportacao,
        jobs,
        exportacoes,
        retornos,
      };
    });
  }

  // -------------------------------------------------------------------------
  // Jobs da ação (rodam no worker)
  // -------------------------------------------------------------------------

  async pedirSnapshot(
    s: SessaoAtual,
    id: string,
    entrada: z.output<typeof ExecutarSegmento>,
    ip: string | null,
  ) {
    return this.jobs.enfileirar(
      s,
      'snapshot',
      { parametros: entrada.parametros, versao: entrada.versao },
      { acaoId: id },
      async (c) => {
        const a = (
          await c.query<{ segment_id: string; status: string }>(
            'SELECT segment_id, status FROM acoes WHERE id = $1 FOR UPDATE',
            [id],
          )
        ).rows[0];
        if (!a) throw naoEncontrado('Ação');
        if (a.status === 'arquivada') throw new ErroApi(HttpStatus.CONFLICT, 'arquivada', 'Ação arquivada.');
        await this.dados.validarPedidoSnapshot(c, s, a.segment_id, entrada.versao, id, ip);
        return { segmentoId: a.segment_id };
      },
    );
  }

  async pedirQualidade(s: SessaoAtual, id: string) {
    return this.jobs.enfileirar(s, 'qualidade', {}, { acaoId: id }, async (c) => {
      const ctx = await this.contexto(c, id);
      if (ctx.bloqueiosQualidade.length) throw bloqueado(ctx.bloqueiosQualidade);
    });
  }

  async pedirExportacao(s: SessaoAtual, id: string, ip: string | null) {
    return this.jobs.enfileirar(s, 'exportacao', {}, { acaoId: id }, async (c) => {
      const ctx = await this.contexto(c, id);
      if (ctx.bloqueiosExportacao.length) throw bloqueado(ctx.bloqueiosExportacao);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'acao.exportacao_solicitada',
        entidade: 'acao',
        entidadeId: id,
        ip,
      });
    });
  }

  // -------------------------------------------------------------------------
  // Exportações, manifesto e URL assinada
  // -------------------------------------------------------------------------

  async obterExportacao(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const e = (
        await c.query<{
          id: string;
          acao_id: string;
          status: string;
          manifesto: unknown;
          arquivos: ArquivoMailing[];
          excecoes: ArquivoMailing;
          expira_em: Date;
          criado_em: Date;
        }>(
          'SELECT id, acao_id, status, manifesto, arquivos, excecoes, expira_em, criado_em FROM action_exports WHERE id = $1',
          [id],
        )
      ).rows[0];
      if (!e) throw naoEncontrado('Exportação');
      const disponivel = e.status === 'pronta' && e.expira_em > new Date();
      const pub = (a: ArquivoMailing) => ({
        nome: a.nome,
        linhas: a.linhas,
        bytes: a.bytes,
        sha256: a.sha256,
      });
      return {
        id: e.id,
        acaoId: e.acao_id,
        status: e.status,
        disponivel,
        expiraEm: e.expira_em.toISOString(),
        criadoEm: e.criado_em.toISOString(),
        manifesto: e.manifesto,
        arquivos: e.arquivos.map(pub),
        excecoes: pub(e.excecoes),
      };
    });
  }

  private conteudoAssinado(tenantId: string, exportacaoId: string, arquivo: string, expira: number) {
    return `${tenantId}/${exportacaoId}/${arquivo}/${expira}`;
  }

  /** URLs assinadas (HMAC) e com expiração, para baixar sem sessão (ex.: pela máquina que importa na plataforma). */
  async gerarLinks(s: SessaoAtual, id: string, ip: string | null) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const e = (
        await c.query<{
          status: string;
          expira_em: Date;
          arquivos: ArquivoMailing[];
          excecoes: ArquivoMailing;
        }>('SELECT status, expira_em, arquivos, excecoes FROM action_exports WHERE id = $1', [id])
      ).rows[0];
      if (!e) throw naoEncontrado('Exportação');
      if (e.status !== 'pronta' || e.expira_em <= new Date())
        throw new ErroApi(
          HttpStatus.GONE,
          'expirada',
          'Os arquivos desta exportação já foram removidos. Fica só o manifesto; gere uma nova exportação.',
        );
      const expira = Math.min(
        Math.floor(Date.now() / 1000) + VALIDADE_LINK_S,
        Math.floor(e.expira_em.getTime() / 1000),
      );
      const link = (arquivo: string) =>
        `/api/v1/arquivos/${s.tenantId}/${id}/${arquivo}?expira=${expira}&assinatura=${this.cifra.assinarUrl(this.conteudoAssinado(s.tenantId, id, arquivo, expira))}`;
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'exportacao.links_gerados',
        entidade: 'action_export',
        entidadeId: id,
        ip,
        metadados: { expira: new Date(expira * 1000).toISOString() },
      });
      return {
        expiraEm: new Date(expira * 1000).toISOString(),
        arquivos: e.arquivos.map((a, i) => ({
          nome: a.nome,
          linhas: a.linhas,
          sha256: a.sha256,
          url: link(String(i)),
        })),
        excecoes: {
          nome: e.excecoes.nome,
          linhas: e.excecoes.linhas,
          sha256: e.excecoes.sha256,
          url: link('excecoes'),
        },
      };
    });
  }

  /** Download pela URL assinada (sem sessão). Qualquer falha responde igual, para não revelar o que existe. */
  async baixar(
    tenantId: string,
    id: string,
    arquivo: string,
    expira: number,
    assinatura: string,
    ip: string | null,
  ) {
    const invalido = () =>
      new ErroApi(
        HttpStatus.FORBIDDEN,
        'link_invalido',
        'Link inválido ou expirado. Gere um novo link na tela da ação.',
      );
    const agora = Math.floor(Date.now() / 1000);
    if (!Number.isInteger(expira) || expira < agora || expira > agora + VALIDADE_LINK_S + 60)
      throw invalido();
    if (
      !/^(\d{1,3}|excecoes)$/.test(arquivo) ||
      !this.cifra.conferirUrl(this.conteudoAssinado(tenantId, id, arquivo, expira), assinatura)
    )
      throw invalido();
    const alvo = await this.banco.comTenant(tenantId, async (c) => {
      const e = (
        await c.query<{
          status: string;
          expira_em: Date;
          arquivos: ArquivoMailing[];
          excecoes: ArquivoMailing;
          codificacao: string | null;
        }>(
          "SELECT status, expira_em, arquivos, excecoes, manifesto #>> '{perfil,codificacao}' AS codificacao FROM action_exports WHERE id = $1",
          [id],
        )
      ).rows[0];
      if (!e || e.status !== 'pronta' || e.expira_em <= new Date()) throw invalido();
      const a = arquivo === 'excecoes' ? e.excecoes : e.arquivos[Number(arquivo)];
      if (!a?.chave) throw invalido();
      await auditar(c, {
        tenantId,
        usuarioId: null,
        acao: 'exportacao.baixada',
        entidade: 'action_export',
        entidadeId: id,
        ip,
        metadados: { arquivo: a.nome },
      });
      return {
        ...a,
        codificacao: arquivo === 'excecoes' ? 'utf-8' : e.codificacao === 'latin1' ? 'iso-8859-1' : 'utf-8',
      };
    });
    return {
      nome: alvo.nome,
      codificacao: alvo.codificacao,
      conteudo: await this.armazenamento.ler(tenantId, alvo.chave!),
    };
  }

  // -------------------------------------------------------------------------
  // Retorno
  // -------------------------------------------------------------------------

  async enviarRetorno(
    s: SessaoAtual,
    id: string,
    arquivo: { buffer: Buffer; originalname: string },
    mapeamento: Partial<MapeamentoRetorno>,
    ip: string | null,
  ) {
    let colunas: string[];
    try {
      const lido = await lerArquivo(arquivo.buffer, arquivo.originalname);
      colunas = lido.colunas;
      if (lido.linhas.length === 0) throw new Error('O arquivo não tem linhas de dados.');
    } catch (e) {
      throw new ErroApi(HttpStatus.UNPROCESSABLE_ENTITY, 'arquivo_invalido', (e as Error).message);
    }
    const acha = (candidatos: string[], informado?: string | null) => {
      if (informado) return colunas.includes(informado) ? informado : undefined;
      return colunas.find((c) => candidatos.includes(chaveColuna(c)));
    };
    const m: MapeamentoRetorno = {
      colunaTelefone: acha(COLUNAS_RETORNO.telefone, mapeamento.colunaTelefone) ?? '',
      colunaStatus: acha(COLUNAS_RETORNO.status, mapeamento.colunaStatus) ?? '',
      colunaResposta: acha(COLUNAS_RETORNO.resposta, mapeamento.colunaResposta) ?? null,
    };
    if (!m.colunaTelefone || !m.colunaStatus) {
      throw new ErroApi(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'colunas_retorno',
        `Não achei as colunas de telefone e status. Colunas do arquivo: ${colunas.join(', ')}. Informe quais são.`,
        { colunas },
      );
    }

    const chave = `retorno-${randomUUID()}.bin`;
    await this.armazenamento.gravar(s.tenantId, chave, arquivo.buffer);
    try {
      let retornoId = '';
      const job = await this.jobs.enfileirar(s, 'retorno', {}, { acaoId: id }, async (c) => {
        const a = (await c.query('SELECT 1 FROM acoes WHERE id = $1', [id])).rows[0];
        if (!a) throw naoEncontrado('Ação');
        const r = await c.query<{ id: string }>(
          'INSERT INTO retornos (tenant_id, acao_id, nome_arquivo, arquivo_chave, mapeamento, criado_por) VALUES (app_tenant_id(), $1, $2, $3, $4, $5) RETURNING id',
          [id, arquivo.originalname.slice(0, 200), chave, JSON.stringify(m), s.usuarioId],
        );
        retornoId = r.rows[0]!.id;
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'retorno.enviado',
          entidade: 'retorno',
          entidadeId: retornoId,
          ip,
          metadados: { acao: id, arquivo: arquivo.originalname, mapeamento: m },
        });
        return { retornoId };
      });
      await this.banco.comTenant(s.tenantId, (c) =>
        c.query('UPDATE retornos SET job_id = $2 WHERE id = $1', [retornoId, job.id]),
      );
      return { ...job, retornoId, mapeamento: m };
    } catch (erro) {
      await this.armazenamento.remover(s.tenantId, chave).catch(() => undefined);
      throw erro;
    }
  }

  // -------------------------------------------------------------------------
  // Perfis de exportação (doc 05 §2)
  // -------------------------------------------------------------------------

  async listarPerfis(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) =>
      (
        await c.query(`SELECT ${COLUNAS_PERFIL} FROM export_profiles WHERE NOT arquivado ORDER BY nome`)
      ).rows.map(publicaPerfil),
    );
  }

  private erroPerfil(e: unknown): never {
    const err = e as { code?: string; constraint?: string };
    if (err.code === '23505' && err.constraint === 'export_profiles_nome_unico')
      throw new ErroApi(HttpStatus.CONFLICT, 'nome_em_uso', 'Já existe um perfil com esse nome.');
    throw e;
  }

  private paramsPerfil(p: PerfilExportacao) {
    return [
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
      p.nomeArquivo,
    ];
  }

  async criarPerfil(s: SessaoAtual, p: PerfilExportacao, ip: string | null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        const { rows } = await c.query(
          `INSERT INTO export_profiles (tenant_id, nome, plataforma, formato, delimitador, codificacao, cabecalho, colunas, formato_telefone, modo_mensagem, limite_linhas, nome_arquivo, criado_por)
           VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${COLUNAS_PERFIL}`,
          [...this.paramsPerfil(p), s.usuarioId],
        );
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'perfil_exportacao.criado',
          entidade: 'export_profile',
          entidadeId: rows[0].id,
          ip,
          metadados: { nome: p.nome, plataforma: p.plataforma },
        });
        return publicaPerfil(rows[0]);
      })
      .catch((e) => this.erroPerfil(e));
  }

  async atualizarPerfil(s: SessaoAtual, id: string, p: PerfilExportacao, ip: string | null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        const { rows } = await c.query(
          `UPDATE export_profiles SET nome = $1, plataforma = $2, formato = $3, delimitador = $4, codificacao = $5, cabecalho = $6, colunas = $7, formato_telefone = $8,
             modo_mensagem = $9, limite_linhas = $10, nome_arquivo = $11, atualizado_em = now() WHERE id = $12 AND NOT arquivado RETURNING ${COLUNAS_PERFIL}`,
          [...this.paramsPerfil(p), id],
        );
        if (!rows[0]) throw naoEncontrado('Perfil');
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'perfil_exportacao.alterado',
          entidade: 'export_profile',
          entidadeId: id,
          ip,
          metadados: { nome: p.nome },
        });
        return publicaPerfil(rows[0]);
      })
      .catch((e) => this.erroPerfil(e));
  }

  async arquivarPerfil(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query(
        'UPDATE export_profiles SET arquivado = true, atualizado_em = now() WHERE id = $1 AND NOT arquivado',
        [id],
      );
      if (!r.rowCount) throw naoEncontrado('Perfil');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'perfil_exportacao.arquivado',
        entidade: 'export_profile',
        entidadeId: id,
        ip,
      });
    });
  }
}
