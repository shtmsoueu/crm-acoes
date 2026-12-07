import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  colunasDoTexto,
  variaveisDoTipo,
  type EtapaVencimento,
  type Fase,
  type Objetivo,
  type ObjetivoAtivo,
  type OrigemFraseologia,
  type StatusFraseologia,
  type TipoAcao,
} from '@crm/contracts';
import {
  gerarVariacoes,
  sugerirCodigo,
  validarFraseologia,
  type ContextoValidacao,
  type LlmProvider,
  type ResultadoValidacao,
} from '@crm/fraseologia';
import { maiorNomeBancoOrigem, type MapeamentoBancoOrigem } from '@crm/leads';
import { transliterarPtBr } from '@crm/sms-counter';
import type pg from 'pg';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import { MarcasService, type ContextoKit } from '../marcas/marcas.service.js';

export const LLM = Symbol('LLM');

const naoEncontrada = () =>
  new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Fraseologia não encontrada.');

interface LinhaFraseologia {
  id: string;
  familia_id: string;
  versao: number;
  codigo: string;
  brand_kit_id: string;
  brand_kit_nome: string;
  canal: 'sms';
  tipo_acao: TipoAcao;
  fase: Fase | null;
  objetivo: Objetivo;
  texto: string;
  origem: OrigemFraseologia;
  status: StatusFraseologia;
  status_validador: ResultadoValidacao['status'];
  validacao: ResultadoValidacao;
  justificativa: string | null;
  comentario_decisao: string | null;
  criado_em: Date;
  criado_por_nome: string | null;
  enviado_revisao_em: Date | null;
  decidido_em: Date | null;
  decidido_por_nome: string | null;
  ultima: boolean;
}

const SELECT = `SELECT f.id, f.familia_id, f.versao, f.codigo, f.brand_kit_id, k.nome AS brand_kit_nome, f.canal, f.tipo_acao, f.fase, f.objetivo,
    f.texto, f.origem, f.status, f.status_validador, f.validacao, f.justificativa, f.comentario_decisao, f.criado_em,
    uc.nome AS criado_por_nome, f.enviado_revisao_em, f.decidido_em, ud.nome AS decidido_por_nome,
    f.versao = (SELECT max(x.versao) FROM fraseologias x WHERE x.familia_id = f.familia_id) AS ultima
  FROM fraseologias f
  JOIN brand_kits k ON k.id = f.brand_kit_id
  LEFT JOIN users uc ON uc.id = f.criado_por
  LEFT JOIN users ud ON ud.id = f.decidido_por`;

const publica = (f: LinhaFraseologia) => ({
  id: f.id,
  familiaId: f.familia_id,
  versao: f.versao,
  ultimaVersao: f.ultima,
  codigo: f.codigo,
  brandKitId: f.brand_kit_id,
  brandKitNome: f.brand_kit_nome,
  canal: f.canal,
  tipo: f.tipo_acao,
  fase: f.fase,
  objetivo: f.objetivo,
  texto: f.texto,
  origem: f.origem,
  status: f.status,
  validacao: f.validacao,
  justificativa: f.justificativa,
  comentarioDecisao: f.comentario_decisao,
  criadoEm: f.criado_em.toISOString(),
  criadoPor: f.criado_por_nome,
  enviadoRevisaoEm: f.enviado_revisao_em?.toISOString() ?? null,
  decididoEm: f.decidido_em?.toISOString() ?? null,
  decididoPor: f.decidido_por_nome,
});

interface Contexto {
  kit: ContextoKit;
  validacao: ContextoValidacao;
  variaveis: string[];
}

@Injectable()
export class FraseologiaService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(MarcasService) private readonly marcas: MarcasService,
    @Inject(LLM) private readonly llm: LlmProvider,
  ) {}

  /** Regras do kit + pior caso do tenant + variáveis e ofertas do tipo: tudo o que o validador precisa. */
  private async contexto(
    c: pg.PoolClient,
    s: SessaoAtual,
    brandKitId: string,
    t: { tipo: TipoAcao; fase: Fase | null; objetivo: Objetivo },
  ): Promise<Contexto> {
    const kit = await this.marcas.contextoKit(c, s, brandKitId);
    // Texto de cobrança é sempre de um credor: o kit de Tenant é a própria assessoria (item 20).
    if (kit.kit.tipo !== 'credor')
      throw new ErroApi(HttpStatus.BAD_REQUEST, 'kit_nao_credor', 'Escolha o Brand Kit de um credor.');
    const variaveis = variaveisDoTipo(t.tipo);
    // Cobrança de parcela não anuncia desconto nem parcelamento: ofertas são do tipo Ativo.
    const ofertas = t.tipo === 'ativo' ? kit.ofertasVigentes : [];
    const valoresPiorCaso = await this.valoresPiorCaso(c);
    const validacao: ContextoValidacao = {
      fase: t.fase,
      remetentes: [kit.kit.nome, ...(kit.nomeAssessoria ? [kit.nomeAssessoria] : [])],
      dominiosPermitidos: kit.kit.dominiosPermitidos,
      palavrasProibidas: [
        ...kit.kit.palavrasProibidas,
        ...kit.regras.filter((r) => r.tipo === 'evitar').map((r) => r.termo),
      ],
      ofertasVigentes: ofertas.map((o) => ({ tipo: o.tipo, valor: o.valor })),
      variaveisDisponiveis: variaveis,
      valoresPiorCaso,
    };
    return { kit: { ...kit, ofertasVigentes: ofertas }, validacao, variaveis };
  }

  private doTexto(f: LinhaFraseologia) {
    return { tipo: f.tipo_acao, fase: f.tipo_acao === 'vencimentos' ? f.fase : null, objetivo: f.objetivo };
  }

  /** P38: o pior caso de {banco_origem} é o maior nome exibível do mapeamento do tenant. Vai também para o simulador. */
  private async valoresPiorCaso(c: pg.PoolClient): Promise<Record<string, string> | undefined> {
    const bancos = (
      await c.query<MapeamentoBancoOrigem>(
        'SELECT codigo, nome, exibir_nome AS "exibirNome" FROM bancos_origem',
      )
    ).rows;
    const maior = maiorNomeBancoOrigem(bancos);
    return maior ? { banco_origem: maior } : undefined;
  }

  private async codigosExistentes(c: pg.PoolClient): Promise<string[]> {
    return (await c.query<{ codigo: string }>('SELECT DISTINCT codigo FROM fraseologias')).rows.map(
      (r) => r.codigo,
    );
  }

  async validar(
    s: SessaoAtual,
    d: { brandKitId: string; tipo: TipoAcao; etapa: EtapaVencimento | null; objetivo: ObjetivoAtivo | null; texto: string },
  ) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const ctx = await this.contexto(c, s, d.brandKitId, { tipo: d.tipo, ...colunasDoTexto(d) });
      const texto = transliterarPtBr(d.texto);
      return {
        texto,
        validacao: validarFraseologia(texto, ctx.validacao),
        valoresPiorCaso: ctx.validacao.valoresPiorCaso ?? null,
      };
    });
  }

  /** Doc 04 §5: gera, valida por código e regenera com feedback. Nada é gravado até alguém salvar. */
  async gerar(
    s: SessaoAtual,
    d: {
      brandKitId: string;
      tipo: TipoAcao;
      etapa: EtapaVencimento | null;
      objetivo: ObjetivoAtivo | null;
      quantidade: number;
    },
    ip: string | null,
  ) {
    const colunas = colunasDoTexto(d);
    const preparo = await this.banco.comTenant(s.tenantId, async (c) => {
      const ctx = await this.contexto(c, s, d.brandKitId, { tipo: d.tipo, ...colunas });
      // Few-shot: fraseologias aprovadas do mesmo credor e objetivo (só modelos com placeholders).
      const exemplos = (
        await c.query<{ texto: string }>(
          `SELECT texto FROM fraseologias WHERE brand_kit_id = $1 AND objetivo = $2 AND status = 'aprovada' ORDER BY decidido_em DESC LIMIT 3`,
          [d.brandKitId, colunas.objetivo],
        )
      ).rows.map((r) => r.texto);
      return { ctx, exemplos, codigos: await this.codigosExistentes(c) };
    });
    const { ctx } = preparo;

    let resultado;
    try {
      resultado = await gerarVariacoes({
        provedor: this.llm,
        validar: (t) => validarFraseologia(t, ctx.validacao),
        contexto: {
          credor: ctx.kit.kit.nome,
          assessoria: ctx.kit.nomeAssessoria,
          fase: colunas.fase,
          objetivo: colunas.objetivo,
          quantidade: d.quantidade,
          tomVoz: ctx.kit.kit.tomVoz,
          palavrasProibidas: ctx.validacao.palavrasProibidas,
          regrasVerbais: ctx.kit.regras,
          ofertasVigentes: ctx.kit.ofertasVigentes,
          variaveis: ctx.variaveis,
          exemplos: preparo.exemplos,
        },
      });
    } catch (e) {
      throw new ErroApi(
        HttpStatus.BAD_GATEWAY,
        'llm_falhou',
        `Não foi possível gerar agora: ${(e as Error).message}`,
      );
    }

    await this.banco.comTenant(s.tenantId, async (c) => {
      for (const uso of resultado.usos) {
        await c.query(
          `INSERT INTO usage_events (tenant_id, user_id, tipo, provedor, modelo, tokens_entrada, tokens_saida, metadados)
           VALUES (app_tenant_id(), $1, 'llm_fraseologia', $2, $3, $4, $5, $6)`,
          [
            s.usuarioId,
            uso.provedor,
            uso.modelo,
            uso.tokensEntrada,
            uso.tokensSaida,
            JSON.stringify({ brandKit: d.brandKitId, tipo: d.tipo, ...colunas }),
          ],
        );
      }
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.gerada',
        entidade: 'brand_kit',
        entidadeId: d.brandKitId,
        ip,
        metadados: {
          tipo: d.tipo,
          ...colunas,
          provedor: this.llm.nome,
          tentativas: resultado.tentativas,
          variacoes: resultado.variacoes.length,
        },
      });
    });

    return {
      provedor: this.llm.nome,
      tentativas: resultado.tentativas,
      falhas: resultado.falhas,
      variaveis: ctx.variaveis,
      valoresPiorCaso: ctx.validacao.valoresPiorCaso ?? null,
      variacoes: resultado.variacoes.map((v, i) => ({
        ...v,
        codigoSugerido: sugerirCodigo(ctx.kit.kit.prefixoCodigo, d.etapa ?? d.objetivo!, preparo.codigos, i + 1),
      })),
    };
  }

  async sugerirCodigo(s: SessaoAtual, chave: EtapaVencimento | ObjetivoAtivo, brandKitId: string | null) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const prefixo = brandKitId
        ? ((
            await c.query<{ prefixo_codigo: string | null }>(
              'SELECT prefixo_codigo FROM brand_kits WHERE id = $1',
              [brandKitId],
            )
          ).rows[0]?.prefixo_codigo ?? null)
        : null;
      return { codigo: sugerirCodigo(prefixo, chave, await this.codigosExistentes(c)) };
    });
  }

  private async linha(c: pg.PoolClient, id: string): Promise<LinhaFraseologia> {
    const r = await c.query<LinhaFraseologia>(`${SELECT} WHERE f.id = $1`, [id]);
    if (!r.rows[0]) throw naoEncontrada();
    return r.rows[0];
  }

  async criar(
    s: SessaoAtual,
    d: {
      brandKitId: string;
      tipo: TipoAcao;
      etapa: EtapaVencimento | null;
      objetivo: ObjetivoAtivo | null;
      codigo: string;
      texto: string;
      origem: OrigemFraseologia;
    },
    ip: string | null,
  ) {
    const colunas = colunasDoTexto(d);
    const id = await this.banco.comTenant(s.tenantId, async (c) => {
      const ctx = await this.contexto(c, s, d.brandKitId, { tipo: d.tipo, ...colunas });
      // Item 11: texto novo leva o prefixo da carteira (S-ATR-01).
      const prefixo = ctx.kit.kit.prefixoCodigo;
      if (prefixo && !d.codigo.startsWith(`${prefixo}-`)) {
        const exemplo = sugerirCodigo(prefixo, d.etapa ?? d.objetivo!, await this.codigosExistentes(c));
        const mensagem = `O código dos textos deste credor começa com "${prefixo}-" (ex.: ${exemplo}).`;
        throw new ErroApi(HttpStatus.BAD_REQUEST, 'codigo_sem_prefixo', mensagem, [{ campo: 'codigo', mensagem }]);
      }
      const texto = transliterarPtBr(d.texto).trim();
      const validacao = validarFraseologia(texto, ctx.validacao);
      const r = await c
        .query<{ id: string }>(
          `INSERT INTO fraseologias (tenant_id, familia_id, versao, codigo, brand_kit_id, tipo_acao, fase, objetivo, texto, origem, status_validador, validacao, criado_por)
           VALUES (app_tenant_id(), $1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [
            randomUUID(),
            d.codigo,
            d.brandKitId,
            d.tipo,
            colunas.fase,
            colunas.objetivo,
            texto,
            d.origem,
            validacao.status,
            JSON.stringify(validacao),
            s.usuarioId,
          ],
        )
        .catch((e: { code?: string }) => {
          if (e.code === '23505')
            throw new ErroApi(
              HttpStatus.CONFLICT,
              'codigo_em_uso',
              `O código ${d.codigo} já está em uso. Cada texto tem um código próprio.`,
            );
          throw e;
        });
      const novo = r.rows[0]!.id;
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.criada',
        entidade: 'fraseologia',
        entidadeId: novo,
        ip,
        metadados: { codigo: d.codigo, origem: d.origem, validador: validacao.status },
      });
      return novo;
    });
    return this.obter(s, id);
  }

  async listar(
    s: SessaoAtual,
    f: {
      brandKitId?: string;
      tipo?: TipoAcao;
      objetivo?: Objetivo;
      status?: StatusFraseologia;
      fase?: Fase;
      busca?: string;
      vigentes?: boolean;
    },
  ) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      // Biblioteca: a última versão de cada código. `vigentes`: a última versão APROVADA de cada código (P50: ela
      // vale até a seguinte ser aprovada, mesmo com uma versão nova em rascunho), para escolher texto na Ação.
      const where: string[] = [
        f.vigentes
          ? "f.status = 'aprovada' AND f.versao = (SELECT max(x.versao) FROM fraseologias x WHERE x.familia_id = f.familia_id AND x.status = 'aprovada')"
          : 'f.versao = (SELECT max(x.versao) FROM fraseologias x WHERE x.familia_id = f.familia_id)',
      ];
      const p: unknown[] = [];
      const add = (sql: string, v: unknown) => {
        p.push(v);
        where.push(sql.replace('?', `$${p.length}`));
      };
      if (f.brandKitId) add('f.brand_kit_id = ?', f.brandKitId);
      if (f.tipo) add('f.tipo_acao = ?', f.tipo);
      if (f.objetivo) add('f.objetivo = ?', f.objetivo);
      if (f.status) add('f.status = ?', f.status);
      if (f.fase) add('f.fase = ?', f.fase);
      if (f.busca) {
        p.push(`%${f.busca.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
        where.push(`(f.codigo ILIKE $${p.length} OR f.texto ILIKE $${p.length})`);
      }
      const r = await c.query<LinhaFraseologia>(
        `${SELECT} WHERE ${where.join(' AND ')} ORDER BY f.atualizado_em DESC LIMIT 500`,
        p,
      );
      return r.rows.map(publica);
    });
  }

  async obter(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const f = await this.linha(c, id);
      const versoes = (
        await c.query<LinhaFraseologia>(`${SELECT} WHERE f.familia_id = $1 ORDER BY f.versao DESC`, [
          f.familia_id,
        ])
      ).rows;
      return {
        ...publica(f),
        versoes: versoes.map(publica),
        valoresPiorCaso: (await this.valoresPiorCaso(c)) ?? null,
      };
    });
  }

  /** Rascunho/reprovada: edita no lugar (volta a rascunho). Aprovada: cria nova versão em rascunho. */
  async editar(s: SessaoAtual, id: string, textoBruto: string, ip: string | null) {
    const alvo = await this.banco.comTenant(s.tenantId, async (c) => {
      const f = await this.linha(c, id);
      if (!f.ultima) throw new ErroApi(HttpStatus.CONFLICT, 'versao_antiga', 'Edite a versão mais recente.');
      if (f.status === 'em_revisao')
        throw new ErroApi(
          HttpStatus.CONFLICT,
          'em_revisao',
          'Texto em revisão: aguarde a decisão do aprovador.',
        );
      const ctx = await this.contexto(c, s, f.brand_kit_id, this.doTexto(f));
      const texto = transliterarPtBr(textoBruto).trim();
      const validacao = validarFraseologia(texto, ctx.validacao);
      if (f.status === 'aprovada') {
        const r = await c.query<{ id: string }>(
          // segment_id antigo segue junto na nova versão (histórico).
          `INSERT INTO fraseologias (tenant_id, familia_id, versao, codigo, brand_kit_id, tipo_acao, fase, objetivo, segment_id, texto, origem, status_validador, validacao, criado_por)
           SELECT app_tenant_id(), familia_id, $2, codigo, brand_kit_id, tipo_acao, fase, objetivo, segment_id, $3, 'manual', $4, $5, $6
             FROM fraseologias WHERE id = $1 RETURNING id`,
          [id, f.versao + 1, texto, validacao.status, JSON.stringify(validacao), s.usuarioId],
        );
        const nova = r.rows[0]!.id;
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'fraseologia.nova_versao',
          entidade: 'fraseologia',
          entidadeId: nova,
          ip,
          metadados: { codigo: f.codigo, versao: f.versao + 1 },
        });
        return nova;
      }
      // Quem editou entra na lista: não pode aprovar esta versão (item 3).
      await c.query(
        `UPDATE fraseologias SET texto = $2, status = 'rascunho', status_validador = $3, validacao = $4,
           editado_por = CASE WHEN $5::uuid = ANY(editado_por) THEN editado_por ELSE array_append(editado_por, $5::uuid) END, atualizado_em = now() WHERE id = $1`,
        [id, texto, validacao.status, JSON.stringify(validacao), s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.editada',
        entidade: 'fraseologia',
        entidadeId: id,
        ip,
        metadados: { codigo: f.codigo, versao: f.versao },
      });
      return id;
    });
    return this.obter(s, alvo);
  }

  /** rascunho | reprovada → em_revisao. Texto barrado pelo validador não vai para revisão. */
  async enviar(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const f = await this.linha(c, id);
      if (!f.ultima || (f.status !== 'rascunho' && f.status !== 'reprovada'))
        throw new ErroApi(
          HttpStatus.CONFLICT,
          'estado_invalido',
          'Só rascunhos (ou reprovadas editadas) vão para revisão.',
        );
      const ctx = await this.contexto(c, s, f.brand_kit_id, this.doTexto(f));
      const validacao = validarFraseologia(f.texto, ctx.validacao);
      if (validacao.bloqueante)
        throw new ErroApi(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'validador_barrou',
          `O validador barrou o texto (${validacao.status}). Corrija antes de enviar.`,
          validacao,
        );
      await c.query(
        `UPDATE fraseologias SET status = 'em_revisao', status_validador = $2, validacao = $3, enviado_revisao_por = $4, enviado_revisao_em = now(), atualizado_em = now() WHERE id = $1`,
        [id, validacao.status, JSON.stringify(validacao), s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.enviada_revisao',
        entidade: 'fraseologia',
        entidadeId: id,
        ip,
        metadados: { codigo: f.codigo, versao: f.versao },
      });
    });
    return this.obter(s, id);
  }

  /**
   * em_revisao → aprovada. Revalida na hora (oferta pode ter vencido desde o envio).
   * Status ≠ OK: não aprova. Alertas: só com justificativa registrada (doc 04 §8).
   */
  async aprovar(s: SessaoAtual, id: string, justificativa: string | null, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const f = await this.linha(c, id);
      if (f.status !== 'em_revisao')
        throw new ErroApi(
          HttpStatus.CONFLICT,
          'estado_invalido',
          'Só textos em revisão podem ser aprovados.',
        );
      await this.conferirOutraPessoa(c, s, id);
      const ctx = await this.contexto(c, s, f.brand_kit_id, this.doTexto(f));
      const validacao = validarFraseologia(f.texto, ctx.validacao);
      if (validacao.bloqueante)
        throw new ErroApi(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'validador_barrou',
          `O validador barrou o texto (${validacao.status}). Não é possível aprovar.`,
          validacao,
        );
      if (validacao.exigeJustificativa && (justificativa?.trim().length ?? 0) < 10) {
        throw new ErroApi(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'justificativa_obrigatoria',
          'O validador deixou alertas: registre uma justificativa (mínimo 10 caracteres) para aprovar.',
          validacao,
        );
      }
      await c.query(
        `UPDATE fraseologias SET status = 'aprovada', status_validador = $2, validacao = $3, justificativa = $4, comentario_decisao = NULL,
           decidido_por = $5, decidido_em = now(), atualizado_em = now() WHERE id = $1`,
        [
          id,
          validacao.status,
          JSON.stringify(validacao),
          validacao.exigeJustificativa ? justificativa : null,
          s.usuarioId,
        ],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.aprovada',
        entidade: 'fraseologia',
        entidadeId: id,
        ip,
        metadados: {
          codigo: f.codigo,
          versao: f.versao,
          alertas: validacao.alertas.map((a) => a.codigo),
          justificativa: validacao.exigeJustificativa ? justificativa : null,
        },
      });
    });
    return this.obter(s, id);
  }

  /** Item 3: quem criou ou editou a versão não a aprova (regra do tenant, ligada por padrão). */
  private async conferirOutraPessoa(c: pg.PoolClient, s: SessaoAtual, id: string) {
    const r = (
      await c.query<{ ligada: boolean; autor: boolean }>(
        `SELECT t.aprovacao_outra_pessoa AS ligada, (f.criado_por = $2 OR $2 = ANY(f.editado_por)) AS autor
           FROM fraseologias f JOIN tenants t ON t.id = f.tenant_id WHERE f.id = $1`,
        [id, s.usuarioId],
      )
    ).rows[0];
    if (r?.ligada && r.autor)
      throw new ErroApi(
        HttpStatus.FORBIDDEN,
        'aprovacao_outra_pessoa',
        'Você criou ou editou este texto: outra pessoa precisa aprovar. (A regra pode ser desligada em Configurações > Empresa.)',
      );
  }

  async reprovar(s: SessaoAtual, id: string, comentario: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const f = await this.linha(c, id);
      if (f.status !== 'em_revisao')
        throw new ErroApi(
          HttpStatus.CONFLICT,
          'estado_invalido',
          'Só textos em revisão podem ser reprovados.',
        );
      await c.query(
        `UPDATE fraseologias SET status = 'reprovada', comentario_decisao = $2, decidido_por = $3, decidido_em = now(), atualizado_em = now() WHERE id = $1`,
        [id, comentario, s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'fraseologia.reprovada',
        entidade: 'fraseologia',
        entidadeId: id,
        ip,
        metadados: { codigo: f.codigo, versao: f.versao, comentario },
      });
    });
    return this.obter(s, id);
  }
}
