import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  hojeBr,
  liberacaoExportacao,
  situacaoAutorizacao,
  vigenteEm,
  type AutorizacaoEntrada,
  type BrandKitDados,
  type CanalEntrada,
  type OfertaEntrada,
  type RegraVerbal,
  type TipoBrandKit,
} from '@crm/contracts';
import type pg from 'pg';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import { ARMAZENAMENTO } from '../comum/infra.module.js';
import type { Armazenamento } from '../dados/armazenamento.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import { CANAIS_SEMENTE, sementesCredor } from './sementes.js';

export const TAMANHO_MAXIMO_LOGO = 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const VARIANTES_LOGO = ['horizontal', 'vertical', 'negativo'] as const;
export type VarianteLogo = (typeof VARIANTES_LOGO)[number];

const naoEncontrado = () => new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Brand Kit não encontrado.');
const data = (d: Date | string | null) =>
  d === null ? null : typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
const iso = (d: Date | null) => d?.toISOString() ?? null;

interface LinhaKit {
  id: string;
  tipo: TipoBrandKit;
  semente: string | null;
  nome: string;
  cores: Record<string, string>;
  fonte: string | null;
  assinatura_posicao: 'topo' | 'rodape' | null;
  tom_voz: string | null;
  palavras_proibidas: string[];
  assinatura_padrao: string | null;
  dominios_permitidos: string[];
  diretriz_fotografia: string | null;
  regra_logo: string | null;
  raio_bloco: 16 | 24 | 32;
  status_marca: BrandKitDados['statusMarca'];
  observacao: string | null;
  janela_disparo: BrandKitDados['janelaDisparo'];
  prefixo_codigo: string | null;
  arquivado: boolean;
  criado_em: Date;
  atualizado_em: Date;
}

interface LinhaAutorizacao {
  id: string;
  brand_kit_id: string;
  contrato: string;
  responsavel: string;
  assinada_em: string;
  vigencia_inicio: string;
  vigencia_fim: string;
  observacao: string | null;
  revogada_em: Date | null;
  criado_em: Date;
  criado_por_nome: string | null;
}

interface LinhaOferta {
  id: string;
  tipo: OfertaEntrada['tipo'];
  descricao: string;
  valor: string | null;
  fonte: string;
  valido_de: string;
  valido_ate: string;
  encerrada_em: Date | null;
}

interface LinhaCanal {
  id: string;
  tipo: CanalEntrada['tipo'];
  valor: string;
  fonte: string;
  valido_de: string;
  valido_ate: string | null;
  encerrado_em: Date | null;
  conferido: boolean;
  conferido_em: Date | null;
}

const COLUNAS_KIT = `id, tipo, semente, nome, cores, fonte, assinatura_posicao, tom_voz, palavras_proibidas, assinatura_padrao,
  dominios_permitidos, diretriz_fotografia, regra_logo, raio_bloco, status_marca, observacao, janela_disparo, prefixo_codigo, arquivado, criado_em, atualizado_em`;

const vigenciaAut = (a: LinhaAutorizacao) => ({
  vigenciaInicio: data(a.vigencia_inicio)!,
  vigenciaFim: data(a.vigencia_fim)!,
  revogadaEm: iso(a.revogada_em),
});

const publicaKit = (k: LinhaKit) => ({
  id: k.id,
  tipo: k.tipo,
  semente: k.semente,
  nome: k.nome,
  cores: k.cores,
  fonte: k.fonte,
  assinaturaPosicao: k.assinatura_posicao,
  tomVoz: k.tom_voz,
  palavrasProibidas: k.palavras_proibidas,
  assinaturaPadrao: k.assinatura_padrao,
  dominiosPermitidos: k.dominios_permitidos,
  diretrizFotografia: k.diretriz_fotografia,
  regraLogo: k.regra_logo,
  raioBloco: k.raio_bloco,
  statusMarca: k.status_marca,
  observacao: k.observacao,
  janelaDisparo: k.janela_disparo,
  prefixoCodigo: k.prefixo_codigo,
  arquivado: k.arquivado,
  criadoEm: k.criado_em.toISOString(),
  atualizadoEm: k.atualizado_em.toISOString(),
});

const publicaOferta = (o: LinhaOferta, hoje: string) => {
  const item = { validoDe: data(o.valido_de)!, validoAte: data(o.valido_ate)! };
  return {
    id: o.id,
    tipo: o.tipo,
    descricao: o.descricao,
    valor: o.valor === null ? null : Number(o.valor),
    fonte: o.fonte,
    ...item,
    encerradaEm: iso(o.encerrada_em),
    vigente: o.encerrada_em === null && vigenteEm(item, hoje),
  };
};

const publicaCanal = (c: LinhaCanal, hoje: string) => {
  const item = { validoDe: data(c.valido_de)!, validoAte: data(c.valido_ate) };
  return {
    id: c.id,
    tipo: c.tipo,
    valor: c.valor,
    fonte: c.fonte,
    ...item,
    encerradoEm: iso(c.encerrado_em),
    vigente: c.encerrado_em === null && vigenteEm(item, hoje),
    /** Canal da ficha de marca ainda não conferido no site oficial: aparece, mas não vai para o devedor. */
    conferido: c.conferido,
    conferidoEm: iso(c.conferido_em),
  };
};

/** Tudo o que o motor de fraseologia precisa saber do kit (sem dado de lead). */
export interface ContextoKit {
  kit: ReturnType<typeof publicaKit>;
  regras: RegraVerbal[];
  ofertasVigentes: { tipo: OfertaEntrada['tipo']; valor: number | null; descricao: string }[];
  nomeAssessoria: string | null;
  liberacao: ReturnType<typeof liberacaoExportacao>;
}

@Injectable()
export class MarcasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(ARMAZENAMENTO) private readonly armazenamento: Armazenamento,
  ) {}

  /**
   * Pré-carrega os kits iniciais na primeira vez que o tenant abre Marcas, e as carteiras novas da lista
   * (ex.: TW Capital) nos tenants que já existiam. Kit arquivado continua existindo: não volta.
   */
  private async garantirSementes(c: pg.PoolClient, s: SessaoAtual): Promise<void> {
    const existentes = new Set(
      (await c.query<{ semente: string | null }>('SELECT semente FROM brand_kits')).rows.map(
        (r) => r.semente,
      ),
    );
    const primeiraVez = existentes.size === 0;
    const sementes = [
      ...(primeiraVez
        ? [
            {
              semente: 'tenant',
              regras: [] as RegraVerbal[],
              dados: {
                tipo: 'tenant',
                nome: s.empresa,
                cores: {},
                statusMarca: 'confirmado',
                observacao: 'Marca da própria assessoria. Complete logo, assinatura e canais.',
              } as Partial<BrandKitDados>,
            },
          ]
        : []),
      ...sementesCredor(),
    ].filter((sm) => !existentes.has(sm.semente));
    let criados = 0;
    for (const sm of sementes) {
      const d = sm.dados;
      const r = await c.query<{ id: string }>(
        `INSERT INTO brand_kits (tenant_id, tipo, semente, nome, cores, fonte, assinatura_posicao, regra_logo, raio_bloco, status_marca, observacao, janela_disparo, prefixo_codigo)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT DO NOTHING RETURNING id`,
        [
          d.tipo,
          sm.semente,
          d.nome,
          JSON.stringify(d.cores ?? {}),
          d.fonte ?? null,
          d.assinaturaPosicao ?? null,
          d.regraLogo ?? null,
          d.raioBloco ?? 24,
          d.statusMarca,
          d.observacao ?? null,
          JSON.stringify(d.janelaDisparo ?? []),
          d.prefixoCodigo ?? null,
        ],
      ); // ON CONFLICT sem alvo: nome ou prefixo já usados por um kit criado à mão = a semente fica de fora.
      const id = r.rows[0]?.id;
      if (!id) continue;
      criados++;
      for (const [i, regra] of sm.regras.entries()) {
        await c.query(
          'INSERT INTO brand_kit_regras_verbais (tenant_id, brand_kit_id, tipo, termo, orientacao, ordem) VALUES (app_tenant_id(), $1, $2, $3, $4, $5)',
          [id, regra.tipo, regra.termo, regra.orientacao, i],
        );
      }
    }
    if (criados)
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.kits_iniciais',
        entidade: 'brand_kit',
        metadados: { quantidade: criados },
      });
    await this.garantirCanaisSemente(c, s);
  }

  /**
   * Item 10: canais das fichas de marca nos kits semente, como "a confirmar" (não conferidos: não vão para o
   * devedor). Também completa os kits que já existiam. Idempotente: entra só o (kit, tipo, valor) que nunca foi
   * cadastrado. Canal encerrado à mão continua encerrado e não volta.
   */
  private async garantirCanaisSemente(c: pg.PoolClient, s: SessaoAtual): Promise<void> {
    const kits = (
      await c.query<{ id: string; semente: string }>(
        "SELECT id, semente FROM brand_kits WHERE semente LIKE 'credor:%'",
      )
    ).rows.filter((k) => (CANAIS_SEMENTE[k.semente.slice('credor:'.length)] ?? []).length > 0);
    if (kits.length === 0) return;
    // Duas listagens ao mesmo tempo não duplicam canal.
    await c.query("SELECT pg_advisory_xact_lock(hashtext('canais_semente:' || app_tenant_id()::text))");
    const existentes = new Set(
      (
        await c.query<{ brand_kit_id: string; tipo: string; valor: string }>(
          'SELECT brand_kit_id, tipo, valor FROM canais_oficiais WHERE brand_kit_id = ANY($1::uuid[])',
          [kits.map((k) => k.id)],
        )
      ).rows.map((r) => `${r.brand_kit_id}|${r.tipo}|${r.valor}`),
    );
    let inseridos = 0;
    for (const k of kits) {
      for (const canal of CANAIS_SEMENTE[k.semente.slice('credor:'.length)] ?? []) {
        if (existentes.has(`${k.id}|${canal.tipo}|${canal.valor}`)) continue;
        await c.query(
          `INSERT INTO canais_oficiais (tenant_id, brand_kit_id, tipo, valor, fonte, valido_de, conferido)
           VALUES (app_tenant_id(), $1, $2, $3, $4, $5, false)`,
          [k.id, canal.tipo, canal.valor, canal.fonte, hojeBr()],
        );
        existentes.add(`${k.id}|${canal.tipo}|${canal.valor}`);
        inseridos++;
      }
    }
    if (inseridos)
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.canais_semente',
        entidade: 'canal_oficial',
        metadados: { quantidade: inseridos, conferidos: false },
      });
  }

  private async kit(c: pg.PoolClient, id: string): Promise<LinhaKit> {
    const r = await c.query<LinhaKit>(`SELECT ${COLUNAS_KIT} FROM brand_kits WHERE id = $1`, [id]);
    if (!r.rows[0]) throw naoEncontrado();
    return r.rows[0];
  }

  private async autorizacoes(c: pg.PoolClient, kitIds: string[]): Promise<LinhaAutorizacao[]> {
    if (kitIds.length === 0) return [];
    return (
      await c.query<LinhaAutorizacao>(
        `SELECT a.id, a.brand_kit_id, a.contrato, a.responsavel, a.assinada_em::text AS assinada_em, a.vigencia_inicio::text AS vigencia_inicio, a.vigencia_fim::text AS vigencia_fim, a.observacao, a.revogada_em, a.criado_em, u.nome AS criado_por_nome
           FROM brand_kit_autorizacoes a LEFT JOIN users u ON u.id = a.criado_por
          WHERE a.brand_kit_id = ANY($1::uuid[]) ORDER BY a.vigencia_fim DESC, a.criado_em DESC`,
        [kitIds],
      )
    ).rows;
  }

  private situacao(k: LinhaKit, auts: LinhaAutorizacao[], hoje: string) {
    const sit = situacaoAutorizacao(auts.filter((a) => a.brand_kit_id === k.id).map(vigenciaAut), hoje);
    return {
      situacao: k.tipo === 'tenant' ? { ...sit, situacao: 'propria' as const } : sit,
      liberacao: liberacaoExportacao({ tipo: k.tipo, arquivado: k.arquivado }, sit),
    };
  }

  async listar(s: SessaoAtual, incluirArquivados = false) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      await this.garantirSementes(c, s);
      const kits = (
        await c.query<LinhaKit>(
          `SELECT ${COLUNAS_KIT} FROM brand_kits ${incluirArquivados ? '' : 'WHERE NOT arquivado'} ORDER BY tipo DESC, lower(nome)`,
        )
      ).rows;
      const auts = await this.autorizacoes(
        c,
        kits.map((k) => k.id),
      );
      const contagens = (
        await c.query<{ brand_kit_id: string; ofertas: number }>(
          'SELECT brand_kit_id, count(*)::int AS ofertas FROM ofertas WHERE encerrada_em IS NULL AND valido_ate >= $1::date GROUP BY brand_kit_id',
          [hojeBr()],
        )
      ).rows;
      const hoje = hojeBr();
      return kits.map((k) => ({
        ...publicaKit(k),
        ...this.situacao(k, auts, hoje),
        ofertasAtivas: contagens.find((x) => x.brand_kit_id === k.id)?.ofertas ?? 0,
      }));
    });
  }

  async obter(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const k = await this.kit(c, id);
      const hoje = hojeBr();
      const auts = await this.autorizacoes(c, [id]);
      const regras = (
        await c.query<RegraVerbal>(
          'SELECT tipo, termo, orientacao FROM brand_kit_regras_verbais WHERE brand_kit_id = $1 ORDER BY ordem, termo',
          [id],
        )
      ).rows;
      const ofertas = (
        await c.query<LinhaOferta>(
          'SELECT id, tipo, descricao, valor, fonte, valido_de::text AS valido_de, valido_ate::text AS valido_ate, encerrada_em FROM ofertas WHERE brand_kit_id = $1 ORDER BY valido_ate DESC',
          [id],
        )
      ).rows;
      const canais = (
        await c.query<LinhaCanal>(
          'SELECT id, tipo, valor, fonte, valido_de::text AS valido_de, valido_ate::text AS valido_ate, encerrado_em, conferido, conferido_em FROM canais_oficiais WHERE brand_kit_id = $1 ORDER BY tipo, criado_em',
          [id],
        )
      ).rows;
      const logos = (
        await c.query<{ variante: VarianteLogo; versao: number; bytes: number; criado_em: Date }>(
          'SELECT DISTINCT ON (variante) variante, versao, bytes, criado_em FROM brand_kit_logos WHERE brand_kit_id = $1 ORDER BY variante, versao DESC',
          [id],
        )
      ).rows;
      return {
        ...publicaKit(k),
        ...this.situacao(k, auts, hoje),
        autorizacoes: auts.map((a) => ({
          id: a.id,
          contrato: a.contrato,
          responsavel: a.responsavel,
          assinadaEm: data(a.assinada_em),
          ...vigenciaAut(a),
          observacao: a.observacao,
          criadoEm: a.criado_em.toISOString(),
          criadoPor: a.criado_por_nome,
          vigente:
            a.revogada_em === null && data(a.vigencia_inicio)! <= hoje && data(a.vigencia_fim)! >= hoje,
        })),
        regrasVerbais: regras,
        ofertas: ofertas.map((o) => publicaOferta(o, hoje)),
        canais: canais.map((x) => publicaCanal(x, hoje)),
        logos: logos.map((l) => ({
          variante: l.variante,
          versao: l.versao,
          bytes: l.bytes,
          criadoEm: l.criado_em.toISOString(),
        })),
      };
    });
  }

  private paramsKit(d: BrandKitDados) {
    return [
      d.nome,
      JSON.stringify(d.cores),
      d.fonte,
      d.assinaturaPosicao,
      d.tomVoz,
      d.palavrasProibidas,
      d.assinaturaPadrao,
      d.dominiosPermitidos,
      d.diretrizFotografia,
      d.regraLogo,
      d.raioBloco,
      d.statusMarca,
      d.observacao,
      JSON.stringify(d.janelaDisparo),
      d.tipo === 'credor' ? d.prefixoCodigo : null,
    ];
  }

  private erroUnico(e: unknown): never {
    const err = e as { code?: string; constraint?: string };
    if (err.code === '23505' && err.constraint === 'brand_kits_um_tenant')
      throw new ErroApi(
        HttpStatus.CONFLICT,
        'kit_tenant_existe',
        'Já existe um Brand Kit de Tenant ativo. Edite o existente.',
      );
    if (err.code === '23505' && err.constraint === 'brand_kits_nome_unico')
      throw new ErroApi(HttpStatus.CONFLICT, 'nome_em_uso', 'Já existe um Brand Kit ativo com esse nome.');
    if (err.code === '23505' && err.constraint === 'brand_kits_prefixo_unico')
      throw new ErroApi(
        HttpStatus.CONFLICT,
        'prefixo_em_uso',
        'Esse prefixo de código já é de outra carteira.',
      );
    throw e;
  }

  async criar(s: SessaoAtual, d: BrandKitDados, ip: string | null) {
    const id = await this.banco
      .comTenant(s.tenantId, async (c) => {
        await this.garantirSementes(c, s);
        const r = await c.query<{ id: string }>(
          `INSERT INTO brand_kits (tenant_id, tipo, nome, cores, fonte, assinatura_posicao, tom_voz, palavras_proibidas, assinatura_padrao, dominios_permitidos,
             diretriz_fotografia, regra_logo, raio_bloco, status_marca, observacao, janela_disparo, prefixo_codigo, criado_por)
           VALUES (app_tenant_id(), $16, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $17) RETURNING id`,
          [...this.paramsKit(d), d.tipo, s.usuarioId],
        );
        const novo = r.rows[0]!.id;
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'marca.criada',
          entidade: 'brand_kit',
          entidadeId: novo,
          ip,
          metadados: { nome: d.nome, tipo: d.tipo },
        });
        return novo;
      })
      .catch((e) => this.erroUnico(e));
    return this.obter(s, id);
  }

  async atualizar(s: SessaoAtual, id: string, d: BrandKitDados, ip: string | null) {
    await this.banco
      .comTenant(s.tenantId, async (c) => {
        const k = await this.kit(c, id);
        if (k.arquivado)
          throw new ErroApi(HttpStatus.CONFLICT, 'arquivado', 'Brand Kit arquivado não pode ser editado.');
        if (d.tipo !== k.tipo)
          throw new ErroApi(
            HttpStatus.BAD_REQUEST,
            'tipo_imutavel',
            'O tipo do Brand Kit (Tenant/Credor) não muda depois de criado.',
          );
        await c.query(
          `UPDATE brand_kits SET nome = $1, cores = $2, fonte = $3, assinatura_posicao = $4, tom_voz = $5, palavras_proibidas = $6, assinatura_padrao = $7,
             dominios_permitidos = $8, diretriz_fotografia = $9, regra_logo = $10, raio_bloco = $11, status_marca = $12, observacao = $13, janela_disparo = $14, prefixo_codigo = $15, atualizado_em = now()
           WHERE id = $16`,
          [...this.paramsKit(d), id],
        );
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'marca.alterada',
          entidade: 'brand_kit',
          entidadeId: id,
          ip,
          metadados: { nome: d.nome },
        });
      })
      .catch((e) => this.erroUnico(e));
    return this.obter(s, id);
  }

  async arquivar(s: SessaoAtual, id: string, ip: string | null): Promise<void> {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await this.kit(c, id);
      await c.query('UPDATE brand_kits SET arquivado = true, atualizado_em = now() WHERE id = $1', [id]);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.arquivada',
        entidade: 'brand_kit',
        entidadeId: id,
        ip,
      });
    });
  }

  private async kitEditavel(c: pg.PoolClient, id: string) {
    const k = await this.kit(c, id);
    if (k.arquivado) throw new ErroApi(HttpStatus.CONFLICT, 'arquivado', 'Brand Kit arquivado.');
    return k;
  }

  async adicionarAutorizacao(
    s: SessaoAtual,
    id: string,
    a: Required<
      Pick<AutorizacaoEntrada, 'contrato' | 'responsavel' | 'assinadaEm' | 'vigenciaInicio' | 'vigenciaFim'>
    > & { observacao: string | null },
    ip: string | null,
  ) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const k = await this.kitEditavel(c, id);
      if (k.tipo === 'tenant')
        throw new ErroApi(
          HttpStatus.BAD_REQUEST,
          'kit_tenant',
          'A marca da própria assessoria não precisa de autorização.',
        );
      const r = await c.query<{ id: string }>(
        `INSERT INTO brand_kit_autorizacoes (tenant_id, brand_kit_id, contrato, responsavel, assinada_em, vigencia_inicio, vigencia_fim, observacao, criado_por)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          id,
          a.contrato,
          a.responsavel,
          a.assinadaEm,
          a.vigenciaInicio,
          a.vigenciaFim,
          a.observacao,
          s.usuarioId,
        ],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.autorizacao_registrada',
        entidade: 'brand_kit',
        entidadeId: id,
        ip,
        metadados: {
          autorizacao: r.rows[0]!.id,
          contrato: a.contrato,
          vigencia: [a.vigenciaInicio, a.vigenciaFim],
        },
      });
    });
    return this.obter(s, id);
  }

  async revogarAutorizacao(s: SessaoAtual, id: string, autorizacaoId: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query(
        'UPDATE brand_kit_autorizacoes SET revogada_em = now(), revogada_por = $3 WHERE id = $1 AND brand_kit_id = $2 AND revogada_em IS NULL',
        [autorizacaoId, id, s.usuarioId],
      );
      if (!r.rowCount)
        throw new ErroApi(
          HttpStatus.NOT_FOUND,
          'nao_encontrado',
          'Autorização não encontrada ou já revogada.',
        );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.autorizacao_revogada',
        entidade: 'brand_kit',
        entidadeId: id,
        ip,
        metadados: { autorizacao: autorizacaoId },
      });
    });
    return this.obter(s, id);
  }

  async substituirRegras(s: SessaoAtual, id: string, regras: RegraVerbal[], ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await this.kitEditavel(c, id);
      await c.query('DELETE FROM brand_kit_regras_verbais WHERE brand_kit_id = $1', [id]);
      for (const [i, r] of regras.entries()) {
        await c.query(
          'INSERT INTO brand_kit_regras_verbais (tenant_id, brand_kit_id, tipo, termo, orientacao, ordem) VALUES (app_tenant_id(), $1, $2, $3, $4, $5)',
          [id, r.tipo, r.termo, r.orientacao, i],
        );
      }
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.regras_alteradas',
        entidade: 'brand_kit',
        entidadeId: id,
        ip,
        metadados: { quantidade: regras.length },
      });
    });
    return this.obter(s, id);
  }

  async adicionarOferta(
    s: SessaoAtual,
    id: string,
    o: {
      tipo: OfertaEntrada['tipo'];
      descricao: string;
      valor: number | null;
      fonte: string;
      validoDe: string;
      validoAte: string;
    },
    ip: string | null,
  ) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await this.kitEditavel(c, id);
      const r = await c.query<{ id: string }>(
        `INSERT INTO ofertas (tenant_id, brand_kit_id, tipo, descricao, valor, fonte, valido_de, valido_ate, criado_por)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [id, o.tipo, o.descricao, o.valor, o.fonte, o.validoDe, o.validoAte, s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.oferta_criada',
        entidade: 'oferta',
        entidadeId: r.rows[0]!.id,
        ip,
        metadados: { brandKit: id, ...o },
      });
    });
    return this.obter(s, id);
  }

  async encerrarOferta(s: SessaoAtual, id: string, ofertaId: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query(
        'UPDATE ofertas SET encerrada_em = now() WHERE id = $1 AND brand_kit_id = $2 AND encerrada_em IS NULL',
        [ofertaId, id],
      );
      if (!r.rowCount)
        throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Oferta não encontrada ou já encerrada.');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.oferta_encerrada',
        entidade: 'oferta',
        entidadeId: ofertaId,
        ip,
        metadados: { brandKit: id },
      });
    });
    return this.obter(s, id);
  }

  async adicionarCanal(
    s: SessaoAtual,
    id: string,
    x: {
      tipo: CanalEntrada['tipo'];
      valor: string;
      fonte: string;
      validoDe: string;
      validoAte: string | null;
    },
    ip: string | null,
  ) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await this.kitEditavel(c, id);
      const r = await c.query<{ id: string }>(
        `INSERT INTO canais_oficiais (tenant_id, brand_kit_id, tipo, valor, fonte, valido_de, valido_ate, criado_por)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [id, x.tipo, x.valor, x.fonte, x.validoDe, x.validoAte, s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.canal_criado',
        entidade: 'canal_oficial',
        entidadeId: r.rows[0]!.id,
        ip,
        metadados: { brandKit: id, tipo: x.tipo },
      });
    });
    return this.obter(s, id);
  }

  async encerrarCanal(s: SessaoAtual, id: string, canalId: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query(
        'UPDATE canais_oficiais SET encerrado_em = now() WHERE id = $1 AND brand_kit_id = $2 AND encerrado_em IS NULL',
        [canalId, id],
      );
      if (!r.rowCount)
        throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Canal não encontrado ou já encerrado.');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.canal_encerrado',
        entidade: 'canal_oficial',
        entidadeId: canalId,
        ip,
        metadados: { brandKit: id },
      });
    });
    return this.obter(s, id);
  }

  /** Item 10: alguém conferiu no site oficial do credor o canal que veio da ficha de marca. */
  async conferirCanal(s: SessaoAtual, id: string, canalId: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await this.kitEditavel(c, id);
      const r = await c.query(
        `UPDATE canais_oficiais SET conferido = true, conferido_por = $3, conferido_em = now()
          WHERE id = $1 AND brand_kit_id = $2 AND encerrado_em IS NULL AND NOT conferido`,
        [canalId, id, s.usuarioId],
      );
      if (!r.rowCount)
        throw new ErroApi(
          HttpStatus.NOT_FOUND,
          'nao_encontrado',
          'Canal não encontrado, encerrado ou já conferido.',
        );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'marca.canal_conferido',
        entidade: 'canal_oficial',
        entidadeId: canalId,
        ip,
        metadados: { brandKit: id },
      });
    });
    return this.obter(s, id);
  }

  /** DT-06: logo por kit, com versão, cifrado fora de pasta pública. Só PNG (SVG pode carregar script). */
  async enviarLogo(s: SessaoAtual, id: string, variante: VarianteLogo, arquivo: Buffer, ip: string | null) {
    if (arquivo.length === 0 || arquivo.length > TAMANHO_MAXIMO_LOGO)
      throw new ErroApi(HttpStatus.BAD_REQUEST, 'logo_tamanho', 'O logo precisa ter até 1 MB.');
    if (!arquivo.subarray(0, 8).equals(PNG))
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'logo_formato',
        'Envie o logo oficial em PNG (de preferência @2x, com fundo transparente).',
      );
    const chave = `logo-${randomUUID()}.png`;
    await this.armazenamento.gravar(s.tenantId, chave, arquivo);
    try {
      await this.banco.comTenant(s.tenantId, async (c) => {
        await this.kitEditavel(c, id);
        const v = await c.query<{ proxima: number }>(
          'SELECT coalesce(max(versao), 0) + 1 AS proxima FROM brand_kit_logos WHERE brand_kit_id = $1 AND variante = $2',
          [id, variante],
        );
        const versao = v.rows[0]!.proxima;
        await c.query(
          `INSERT INTO brand_kit_logos (tenant_id, brand_kit_id, variante, versao, arquivo_chave, mime, bytes, sha256, criado_por)
           VALUES (app_tenant_id(), $1, $2, $3, $4, 'image/png', $5, $6, $7)`,
          [
            id,
            variante,
            versao,
            chave,
            arquivo.length,
            createHash('sha256').update(arquivo).digest('hex'),
            s.usuarioId,
          ],
        );
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'marca.logo_enviado',
          entidade: 'brand_kit',
          entidadeId: id,
          ip,
          metadados: { variante, versao, bytes: arquivo.length },
        });
      });
    } catch (e) {
      await this.armazenamento.remover(s.tenantId, chave).catch(() => undefined);
      throw e;
    }
    return this.obter(s, id);
  }

  /** DC-03: o logo do credor só sai com autorização vigente. Sem isso, a peça usa o nome por escrito. */
  async lerLogo(s: SessaoAtual, id: string, variante: VarianteLogo): Promise<Buffer> {
    const chave = await this.banco.comTenant(s.tenantId, async (c) => {
      const k = await this.kit(c, id);
      const { liberacao } = this.situacao(k, await this.autorizacoes(c, [id]), hojeBr());
      if (!liberacao.usaLogo)
        throw new ErroApi(
          HttpStatus.FORBIDDEN,
          'logo_sem_autorizacao',
          'Logo indisponível: o Brand Kit não tem autorização de uso vigente. A peça sai com o nome do credor por escrito.',
        );
      const r = await c.query<{ arquivo_chave: string }>(
        'SELECT arquivo_chave FROM brand_kit_logos WHERE brand_kit_id = $1 AND variante = $2 ORDER BY versao DESC LIMIT 1',
        [id, variante],
      );
      if (!r.rows[0]) throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Logo não enviado.');
      return r.rows[0].arquivo_chave;
    });
    return this.armazenamento.ler(s.tenantId, chave);
  }

  /** Doc 03 §6: regra de bloqueio de exportação (o exportador da Fase 1c chama isto). */
  async exportacao(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const k = await this.kit(c, id);
      return this.situacao(k, await this.autorizacoes(c, [id]), hojeBr());
    });
  }

  /** Contexto do kit para o motor de fraseologia, dentro da transação do chamador. */
  async contextoKit(c: pg.PoolClient, s: SessaoAtual, id: string): Promise<ContextoKit> {
    const k = await this.kit(c, id);
    if (k.arquivado) throw new ErroApi(HttpStatus.UNPROCESSABLE_ENTITY, 'arquivado', 'Brand Kit arquivado.');
    const hoje = hojeBr();
    const regras = (
      await c.query<RegraVerbal>(
        'SELECT tipo, termo, orientacao FROM brand_kit_regras_verbais WHERE brand_kit_id = $1 ORDER BY ordem',
        [id],
      )
    ).rows;
    const ofertas = (
      await c.query<LinhaOferta>(
        'SELECT id, tipo, descricao, valor, fonte, valido_de::text AS valido_de, valido_ate::text AS valido_ate, encerrada_em FROM ofertas WHERE brand_kit_id = $1',
        [id],
      )
    ).rows
      .map((o) => publicaOferta(o, hoje))
      .filter((o) => o.vigente);
    const tenant = (
      await c.query<{ nome: string }>(
        "SELECT nome FROM brand_kits WHERE tipo = 'tenant' AND NOT arquivado LIMIT 1",
      )
    ).rows[0];
    return {
      kit: publicaKit(k),
      regras,
      ofertasVigentes: ofertas.map((o) => ({ tipo: o.tipo, valor: o.valor, descricao: o.descricao })),
      nomeAssessoria: tenant?.nome ?? s.empresa,
      liberacao: this.situacao(k, await this.autorizacoes(c, [id]), hoje).liberacao,
    };
  }
}
