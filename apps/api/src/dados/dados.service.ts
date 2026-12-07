import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  FAIXAS_ATRASO_PADRAO,
  normalizarCpfCnpj,
  validarCnpj,
  validarCpf,
  type ConexaoBdEntrada,
  type ConexaoPublica,
  type DefinicaoSegmento,
  type Dialeto,
  type Funil,
  type LeadCanonico,
  type ResultadoPreview,
  type ResultadoTesteConexao,
  type ValoresParametros,
} from '@crm/contracts';
import {
  executarPipeline,
  mascararLead,
  normalizarEmail,
  normalizarTelefoneBr,
  validarMapeamento,
  type MapeamentoBancoOrigem,
} from '@crm/leads';
import { prepararConsulta, validarSql } from '@crm/sql-guard';
import type pg from 'pg';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import type { LimitesPlanoProvider } from '../comum/infra.js';
import { ARMAZENAMENTO, CIFRA, CONFIG, LIMITES_PLANO } from '../comum/infra.module.js';
import type { Config } from '../config.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import type { Cifra } from '../seguranca/cifra.js';
import type { Armazenamento } from './armazenamento.js';
import { ConectorArquivo, lerArquivo, type MetaArquivo } from './conectores/arquivo.js';
import { ErroConexao, type CredenciaisBd, type DataSourceConnector } from './conectores/comum.js';
import { ConectorPostgres } from './conectores/postgres.js';
import { ConectorSqlServer } from './conectores/sqlserver.js';

const TAMANHO_AMOSTRA = 20;

/** Progresso de um job (0–100) com a etapa em português para a tela. */
export type Progresso = (percentual: number, etapa: string) => Promise<void>;
const semProgresso: Progresso = async () => undefined;

interface LinhaConexao {
  id: string;
  nome: string;
  tipo: 'postgresql' | 'sqlserver' | 'arquivo';
  descricao: string;
  credenciais_cifradas: Buffer | null;
  arquivo_chave: string | null;
  arquivo_meta: MetaArquivo | null;
  status: ConexaoPublica['status'];
  ultimo_teste_em: Date | null;
  colunas: string[] | null;
  linhas: number | null;
  modelo_mapeamento: unknown;
  criado_em: Date;
}

const publica = (c: LinhaConexao): ConexaoPublica => ({
  id: c.id,
  nome: c.nome,
  tipo: c.tipo,
  descricao: c.descricao,
  status: c.status,
  ultimoTesteEm: c.ultimo_teste_em?.toISOString() ?? null,
  colunas: c.colunas,
  linhas: c.linhas,
  modeloMapeamento: c.modelo_mapeamento ?? null,
  criadoEm: c.criado_em.toISOString(),
});

const COLUNAS_CONEXAO =
  'id, nome, tipo, descricao, credenciais_cifradas, arquivo_chave, arquivo_meta, status, ultimo_teste_em, colunas, linhas, modelo_mapeamento, criado_em';

const naoEncontrado = (o: string) =>
  new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', `${o} não encontrado.`);

function erroConexaoApi(e: ErroConexao): ErroApi {
  const status =
    e.categoria === 'consulta' || e.categoria === 'bloqueado'
      ? HttpStatus.UNPROCESSABLE_ENTITY
      : HttpStatus.BAD_GATEWAY;
  return new ErroApi(status, `conexao_${e.categoria}`, e.message);
}

interface LinhaVersao {
  id: string;
  segment_id: string;
  numero: number;
  definicao: DefinicaoSegmento;
  comentario: string | null;
  criado_em: Date;
  criado_por_nome: string | null;
}

@Injectable()
export class DadosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(CIFRA) private readonly cifra: Cifra,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(LIMITES_PLANO) private readonly limites: LimitesPlanoProvider,
    @Inject(ARMAZENAMENTO) private readonly armazenamento: Armazenamento,
  ) {}

  // -------------------------------------------------------------------------
  // Conexões
  // -------------------------------------------------------------------------

  async listarConexoes(s: SessaoAtual): Promise<ConexaoPublica[]> {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query<LinhaConexao>(
        `SELECT ${COLUNAS_CONEXAO} FROM data_sources WHERE ativo ORDER BY nome`,
      );
      return rows.map(publica);
    });
  }

  private async carregarConexao(c: pg.PoolClient, id: string): Promise<LinhaConexao> {
    const { rows } = await c.query<LinhaConexao>(
      `SELECT ${COLUNAS_CONEXAO} FROM data_sources WHERE id = $1 AND ativo`,
      [id],
    );
    if (!rows[0]) throw naoEncontrado('Conexão');
    return rows[0];
  }

  /** Plano SMS (docs/14): conexão direta e SQL avançado ficam congelados até a etapa do SIC. */
  exigirConexoesDiretas(): void {
    if (!this.config.CONEXOES_DIRETAS)
      throw new ErroApi(
        HttpStatus.FORBIDDEN,
        'conexao_direta_desligada',
        'A conexão direta com banco de dados está desligada nesta versão. Envie o público como arquivo (CSV ou XLSX).',
      );
  }

  private conector(tenantId: string, cx: LinhaConexao): DataSourceConnector {
    if (cx.tipo !== 'arquivo') this.exigirConexoesDiretas();
    const opcoes = { permitirRedePrivada: this.config.CONEXOES_PERMITIR_REDE_PRIVADA };
    if (cx.tipo === 'arquivo') {
      return new ConectorArquivo(async () => ({
        buffer: await this.armazenamento.ler(tenantId, cx.arquivo_chave!),
        nome: cx.arquivo_meta?.nomeOriginal ?? 'arquivo.csv',
      }));
    }
    const cred = this.cifra.decifrarJson<CredenciaisBd>(tenantId, cx.credenciais_cifradas!);
    return cx.tipo === 'postgresql'
      ? new ConectorPostgres(cred, opcoes)
      : new ConectorSqlServer(cred, opcoes);
  }

  async criarConexao(s: SessaoAtual, dados: ConexaoBdEntrada, ip: string | null): Promise<ConexaoPublica> {
    this.exigirConexoesDiretas();
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { nome, tipo, ...cred } = dados;
      const { rows } = await c.query<LinhaConexao>(
        `INSERT INTO data_sources (tenant_id, nome, tipo, descricao, credenciais_cifradas, criado_por)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUNAS_CONEXAO}`,
        [
          s.tenantId,
          nome,
          tipo,
          `${cred.host}:${cred.porta}/${cred.banco}`,
          this.cifra.cifrarJson(s.tenantId, cred),
          s.usuarioId,
        ],
      );
      const cx = rows[0]!;
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'conexao.criada',
        entidade: 'data_source',
        entidadeId: cx.id,
        ip,
        metadados: { tipo, descricao: cx.descricao },
      });
      return publica(cx);
    });
  }

  /** Atualização: senha em branco mantém a atual (nunca devolvida ao frontend). */
  async atualizarConexao(
    s: SessaoAtual,
    id: string,
    dados: Omit<ConexaoBdEntrada, 'senha'> & { senha?: string },
    ip: string | null,
  ): Promise<ConexaoPublica> {
    this.exigirConexoesDiretas();
    return this.banco.comTenant(s.tenantId, async (c) => {
      const atual = await this.carregarConexao(c, id);
      if (atual.tipo === 'arquivo')
        throw new ErroApi(
          HttpStatus.BAD_REQUEST,
          'tipo_invalido',
          'Conexões de arquivo não têm credenciais. Envie um novo arquivo.',
        );
      if (atual.tipo !== dados.tipo)
        throw new ErroApi(
          HttpStatus.BAD_REQUEST,
          'tipo_invalido',
          'Não é possível trocar o tipo do banco de uma conexão.',
        );
      const antiga = this.cifra.decifrarJson<CredenciaisBd>(s.tenantId, atual.credenciais_cifradas!);
      const { nome, tipo: _t, senha, ...resto } = dados;
      const cred: CredenciaisBd = { ...resto, senha: senha || antiga.senha };
      const { rows } = await c.query<LinhaConexao>(
        `UPDATE data_sources SET nome = $2, descricao = $3, credenciais_cifradas = $4, status = 'nao_testada', atualizado_em = now()
          WHERE id = $1 RETURNING ${COLUNAS_CONEXAO}`,
        [id, nome, `${cred.host}:${cred.porta}/${cred.banco}`, this.cifra.cifrarJson(s.tenantId, cred)],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'conexao.alterada',
        entidade: 'data_source',
        entidadeId: id,
        ip,
        metadados: { senhaTrocada: Boolean(senha), descricao: rows[0]!.descricao },
      });
      return publica(rows[0]!);
    });
  }

  async enviarArquivo(
    s: SessaoAtual,
    nome: string,
    arquivo: { buffer: Buffer; originalname: string },
    ip: string | null,
  ): Promise<ConexaoPublica> {
    let lido;
    try {
      lido = await lerArquivo(arquivo.buffer, arquivo.originalname);
    } catch (erro) {
      if (erro instanceof ErroConexao) throw erroConexaoApi(erro);
      throw erro;
    }
    if (lido.colunas.length === 0 || lido.linhas.length === 0)
      throw new ErroApi(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'arquivo_vazio',
        'O arquivo não tem linhas de dados.',
      );
    const chave = `${randomUUID()}.bin`;
    await this.armazenamento.gravar(s.tenantId, chave, arquivo.buffer);
    try {
      return await this.banco.comTenant(s.tenantId, async (c) => {
        const { rows } = await c.query<LinhaConexao>(
          `INSERT INTO data_sources (tenant_id, nome, tipo, descricao, arquivo_chave, arquivo_meta, status, ultimo_teste_em, colunas, linhas, criado_por)
           VALUES ($1, $2, 'arquivo', $3, $4, $5, 'ok', now(), $6, $7, $8) RETURNING ${COLUNAS_CONEXAO}`,
          [
            s.tenantId,
            nome,
            lido.meta.nomeOriginal,
            chave,
            JSON.stringify(lido.meta),
            JSON.stringify(lido.colunas),
            lido.linhas.length,
            s.usuarioId,
          ],
        );
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'arquivo.enviado',
          entidade: 'data_source',
          entidadeId: rows[0]!.id,
          ip,
          metadados: {
            ...lido.meta,
            linhas: lido.linhas.length,
            sha256: createHash('sha256').update(arquivo.buffer).digest('hex'),
          },
        });
        return publica(rows[0]!);
      });
    } catch (erro) {
      await this.armazenamento.remover(s.tenantId, chave).catch(() => undefined);
      throw erro;
    }
  }

  async testarConexao(s: SessaoAtual, id: string, ip: string | null): Promise<ResultadoTesteConexao> {
    const cx = await this.banco.comTenant(s.tenantId, (c) => this.carregarConexao(c, id));
    const resultado = await this.conector(s.tenantId, cx).testar();
    await this.banco.comTenant(s.tenantId, async (c) => {
      await c.query('UPDATE data_sources SET status = $2, ultimo_teste_em = now() WHERE id = $1', [
        id,
        resultado.ok ? 'ok' : 'erro',
      ]);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'conexao.testada',
        entidade: 'data_source',
        entidadeId: id,
        ip,
        metadados: { ok: resultado.ok, categoria: resultado.categoria ?? null },
      });
    });
    return resultado;
  }

  async removerConexao(s: SessaoAtual, id: string, ip: string | null): Promise<void> {
    const chave = await this.banco.comTenant(s.tenantId, async (c) => {
      const cx = await this.carregarConexao(c, id);
      // Credenciais destruídas; a linha fica (segmentos e snapshots antigos apontam para ela).
      await c.query(
        `UPDATE data_sources SET ativo = false, atualizado_em = now(),
                credenciais_cifradas = CASE WHEN tipo = 'arquivo' THEN NULL ELSE $2 END
          WHERE id = $1`,
        [id, this.cifra.cifrarJson(s.tenantId, {})],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'conexao.removida',
        entidade: 'data_source',
        entidadeId: id,
        ip,
      });
      return cx.arquivo_chave;
    });
    if (chave) await this.armazenamento.remover(s.tenantId, chave);
  }

  // -------------------------------------------------------------------------
  // Segmentos
  // -------------------------------------------------------------------------

  /** Valida a definição contra a conexão: SQL por parser, parâmetros declarados, mapeamento x colunas. */
  private validarDefinicao(cx: LinhaConexao, d: DefinicaoSegmento): void {
    const erros: { campo: string; mensagem: string }[] = [];
    let colunas: string[];
    if (cx.tipo === 'arquivo') {
      if (d.sql) erros.push({ campo: 'definicao.sql', mensagem: 'Conexões de arquivo não usam SQL.' });
      colunas = cx.colunas ?? [];
    } else {
      this.exigirConexoesDiretas();
      if (!d.sql)
        throw new ErroApi(HttpStatus.BAD_REQUEST, 'sql_obrigatorio', 'Escreva a consulta SQL do segmento.', [
          { campo: 'definicao.sql', mensagem: 'Obrigatório' },
        ]);
      const v = validarSql(d.sql, cx.tipo as Dialeto);
      if (!v.ok)
        throw new ErroApi(
          HttpStatus.BAD_REQUEST,
          'sql_invalido',
          'O SQL não passou na validação.',
          v.erros.map((e) => ({ campo: 'definicao.sql', mensagem: e.mensagem, codigo: e.codigo })),
        );
      const declarados = new Set(d.parametros.map((p) => p.nome));
      for (const p of v.parametros)
        if (!declarados.has(p))
          erros.push({ campo: 'definicao.parametros', mensagem: `Declare o parâmetro :${p}.` });
      colunas = v.colunas;
    }
    for (const m of validarMapeamento(colunas, d.mapeamento))
      erros.push({ campo: 'definicao.mapeamento', mensagem: m });
    if (erros.length)
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'definicao_invalida',
        'A definição do segmento tem problemas.',
        erros,
      );
  }

  private async inserirVersao(
    c: pg.PoolClient,
    s: SessaoAtual,
    segmentoId: string,
    numero: number,
    d: DefinicaoSegmento,
    comentario: string | null,
    ip: string | null,
  ) {
    // Item 13: o mapeamento vira o modelo da fonte (o próximo segmento da mesma fonte já começa mapeado).
    await c.query(
      'UPDATE data_sources SET modelo_mapeamento = $2 WHERE id = (SELECT data_source_id FROM segments WHERE id = $1)',
      [segmentoId, JSON.stringify(d.mapeamento)],
    );
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO segment_versions (tenant_id, segment_id, numero, definicao, sql_sha256, comentario, criado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        s.tenantId,
        segmentoId,
        numero,
        JSON.stringify(d),
        d.sql ? createHash('sha256').update(d.sql).digest('hex') : null,
        comentario,
        s.usuarioId,
      ],
    );
    await auditar(c, {
      tenantId: s.tenantId,
      usuarioId: s.usuarioId,
      acao: 'segmento.versao_criada',
      entidade: 'segment',
      entidadeId: segmentoId,
      ip,
      metadados: { versao: numero, versaoId: rows[0]!.id, sql: d.sql, comentario },
    });
  }

  async criarSegmento(
    s: SessaoAtual,
    dados: { nome: string; descricao?: string; conexaoId: string; definicao: DefinicaoSegmento },
    ip: string | null,
  ) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const cx = await this.carregarConexao(c, dados.conexaoId);
      this.validarDefinicao(cx, dados.definicao);
      const { rows } = await c.query<{ id: string }>(
        'INSERT INTO segments (tenant_id, data_source_id, nome, descricao, criado_por) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [s.tenantId, cx.id, dados.nome, dados.descricao ?? null, s.usuarioId],
      );
      const id = rows[0]!.id;
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'segmento.criado',
        entidade: 'segment',
        entidadeId: id,
        ip,
        metadados: { nome: dados.nome },
      });
      await this.inserirVersao(c, s, id, 1, dados.definicao, null, ip);
      return this.detalheSegmento(c, id);
    });
  }

  async novaVersao(
    s: SessaoAtual,
    id: string,
    dados: { definicao: DefinicaoSegmento; comentario?: string },
    ip: string | null,
  ) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const seg = (
        await c.query<{ data_source_id: string; versao_atual: number }>(
          'SELECT data_source_id, versao_atual FROM segments WHERE id = $1 FOR UPDATE',
          [id],
        )
      ).rows[0];
      if (!seg) throw naoEncontrado('Segmento');
      const cx = await this.carregarConexao(c, seg.data_source_id);
      this.validarDefinicao(cx, dados.definicao);
      const numero = seg.versao_atual + 1;
      await this.inserirVersao(c, s, id, numero, dados.definicao, dados.comentario ?? null, ip);
      await c.query('UPDATE segments SET versao_atual = $2, atualizado_em = now() WHERE id = $1', [
        id,
        numero,
      ]);
      return this.detalheSegmento(c, id);
    });
  }

  async listarSegmentos(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query(
        `SELECT g.id, g.nome, g.descricao, g.versao_atual AS "versaoAtual", g.atualizado_em AS "atualizadoEm",
                d.nome AS "conexaoNome", d.tipo AS "conexaoTipo",
                (SELECT count(*)::int FROM segment_snapshots sn JOIN segment_versions v ON v.id = sn.segment_version_id WHERE v.segment_id = g.id) AS snapshots
           FROM segments g JOIN data_sources d ON d.id = g.data_source_id
          WHERE NOT g.arquivado ORDER BY g.atualizado_em DESC`,
      );
      return rows;
    });
  }

  private async detalheSegmento(c: pg.PoolClient, id: string) {
    const seg = (
      await c.query(
        `SELECT g.id, g.nome, g.descricao, g.versao_atual AS "versaoAtual", g.data_source_id AS "conexaoId", d.nome AS "conexaoNome", d.tipo AS "conexaoTipo",
                d.colunas AS "colunasArquivo", g.criado_em AS "criadoEm"
           FROM segments g JOIN data_sources d ON d.id = g.data_source_id WHERE g.id = $1`,
        [id],
      )
    ).rows[0];
    if (!seg) throw naoEncontrado('Segmento');
    const versoes = (
      await c.query<LinhaVersao>(
        `SELECT v.id, v.segment_id, v.numero, v.definicao, v.comentario, v.criado_em, u.nome AS criado_por_nome
           FROM segment_versions v LEFT JOIN users u ON u.id = v.criado_por WHERE v.segment_id = $1 ORDER BY v.numero DESC`,
        [id],
      )
    ).rows;
    return {
      ...seg,
      versoes: versoes.map((v) => ({
        id: v.id,
        numero: v.numero,
        definicao: v.definicao,
        comentario: v.comentario,
        criadoEm: v.criado_em,
        criadoPor: v.criado_por_nome,
      })),
    };
  }

  async obterSegmento(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, (c) => this.detalheSegmento(c, id));
  }

  /** Executa a versão (atual ou indicada) e roda o pipeline. Nada é gravado aqui. */
  private async executar(
    s: SessaoAtual,
    segmentoId: string,
    numero: number | undefined,
    parametros: ValoresParametros,
  ) {
    const { versao, cx, bancos, supressoes } = await this.banco.comTenant(s.tenantId, async (c) => {
      const seg = (
        await c.query<{ data_source_id: string; versao_atual: number }>(
          'SELECT data_source_id, versao_atual FROM segments WHERE id = $1',
          [segmentoId],
        )
      ).rows[0];
      if (!seg) throw naoEncontrado('Segmento');
      const v = (
        await c.query<LinhaVersao>(
          'SELECT id, numero, definicao FROM segment_versions WHERE segment_id = $1 AND numero = $2',
          [segmentoId, numero ?? seg.versao_atual],
        )
      ).rows[0];
      if (!v) throw naoEncontrado('Versão');
      const bancos = (
        await c.query<MapeamentoBancoOrigem>(
          'SELECT codigo, nome, exibir_nome AS "exibirNome" FROM bancos_origem',
        )
      ).rows;
      const sup = (
        await c.query<{ tipo: string; valor_hash: Buffer }>('SELECT tipo, valor_hash FROM suppression_list')
      ).rows;
      const supressoes = {
        documento: new Set<string>(),
        telefone: new Set<string>(),
        email: new Set<string>(),
      };
      for (const r of sup) supressoes[r.tipo as keyof typeof supressoes].add(r.valor_hash.toString('hex'));
      return { versao: v, cx: await this.carregarConexao(c, seg.data_source_id), bancos, supressoes };
    });

    const d = versao.definicao;
    let consulta = null;
    if (cx.tipo !== 'arquivo') {
      const p = prepararConsulta(d.sql ?? '', cx.tipo as Dialeto, d.parametros, parametros);
      if (!p.ok)
        throw new ErroApi(
          HttpStatus.BAD_REQUEST,
          'parametros_invalidos',
          'Confira os parâmetros do segmento.',
          p.erros.map((e) => ({ campo: 'parametros', mensagem: e.mensagem })),
        );
      consulta = p;
    }
    const limites = await this.limites.obter(s.tenantId);
    const hash = (tipo: 'documento' | 'telefone' | 'email') => (v: string) =>
      supressoes[tipo].has(this.cifra.hashDocumento(s.tenantId, tipo, v).toString('hex'));
    try {
      const extracao = await this.conector(s.tenantId, cx).extrair(consulta, {
        limiteLinhas: limites.linhasPorConsulta,
        timeoutMs: limites.timeoutConsultaMs,
      });
      const r = await executarPipeline(extracao.linhas, {
        mapeamento: d.mapeamento,
        faixasAtraso: d.faixasAtraso ?? [...FAIXAS_ATRASO_PADRAO],
        filtros: d.filtros,
        bancosOrigem: bancos,
        supressao: {
          documento: supressoes.documento.size ? hash('documento') : undefined,
          telefone: supressoes.telefone.size ? hash('telefone') : undefined,
          email: supressoes.email.size ? hash('email') : undefined,
        },
      });
      return { ...r, truncado: extracao.truncado(), limiteLinhas: limites.linhasPorConsulta, versao };
    } catch (erro) {
      if (erro instanceof ErroConexao) throw erroConexaoApi(erro);
      if (erro instanceof Error && erro.message.startsWith('Mapeamento inválido')) {
        throw new ErroApi(HttpStatus.UNPROCESSABLE_ENTITY, 'mapeamento_invalido', erro.message);
      }
      throw erro;
    }
  }

  async previa(
    s: SessaoAtual,
    id: string,
    entrada: { parametros: ValoresParametros; versao?: number },
    ip: string | null,
  ): Promise<ResultadoPreview> {
    const r = await this.executar(s, id, entrada.versao, entrada.parametros);
    await this.banco.comTenant(s.tenantId, (c) =>
      auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'segmento.previa',
        entidade: 'segment',
        entidadeId: id,
        ip,
        metadados: { versao: r.versao.numero, total: r.funil.saida, truncado: r.truncado },
      }),
    );
    return {
      total: r.funil.saida,
      amostra: r.leads.slice(0, TAMANHO_AMOSTRA).map(mascararLead),
      funil: r.funil,
      truncado: r.truncado,
      limiteLinhas: r.limiteLinhas,
      versao: r.versao.numero,
    };
  }

  /** Antes de enfileirar o snapshot: o segmento (e a versão) existem; registra o pedido na auditoria. */
  async validarPedidoSnapshot(
    c: pg.PoolClient,
    s: SessaoAtual,
    segmentoId: string,
    versao: number | undefined,
    acaoId: string | null,
    ip: string | null,
  ) {
    const seg = (
      await c.query<{ versao_atual: number; arquivado: boolean }>(
        'SELECT versao_atual, arquivado FROM segments WHERE id = $1',
        [segmentoId],
      )
    ).rows[0];
    if (!seg) throw naoEncontrado('Segmento');
    if (versao !== undefined && versao > seg.versao_atual) throw naoEncontrado('Versão');
    await auditar(c, {
      tenantId: s.tenantId,
      usuarioId: s.usuarioId,
      acao: 'segmento.snapshot_solicitado',
      entidade: 'segment',
      entidadeId: segmentoId,
      ip,
      metadados: { versao: versao ?? seg.versao_atual, acao: acaoId },
    });
  }

  /**
   * Congela o resultado: leads gravados com CPF só em HMAC + cifrado. Roda no WORKER (job "snapshot");
   * a API só enfileira. Com `acaoId`, o snapshot nasce ligado à Ação (ele é imutável depois).
   */
  async criarSnapshot(
    s: SessaoAtual,
    id: string,
    entrada: { parametros: ValoresParametros; versao?: number },
    ip: string | null,
    opcoes: { acaoId?: string | null; progresso?: Progresso } = {},
  ) {
    const progresso = opcoes.progresso ?? semProgresso;
    await progresso(5, 'Lendo a origem e higienizando');
    const r = await this.executar(s, id, entrada.versao, entrada.parametros);
    await progresso(40, `Gravando ${r.leads.length.toLocaleString('pt-BR')} clientes`);
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query<{ id: string; criado_em: Date }>(
        `INSERT INTO segment_snapshots (tenant_id, segment_version_id, acao_id, parametros, funil, total, truncado, criado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, criado_em`,
        [
          s.tenantId,
          r.versao.id,
          opcoes.acaoId ?? null,
          JSON.stringify(entrada.parametros),
          JSON.stringify(r.funil),
          r.leads.length,
          r.truncado,
          s.usuarioId,
        ],
      );
      const snap = rows[0]!;
      await this.gravarLeads(c, s.tenantId, snap.id, r.leads, (feitos) =>
        progresso(40 + Math.floor((feitos / Math.max(1, r.leads.length)) * 55), 'Gravando os clientes'),
      );
      if (opcoes.acaoId)
        await c.query('UPDATE acoes SET snapshot_id = $2, atualizado_em = now() WHERE id = $1', [
          opcoes.acaoId,
          snap.id,
        ]);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'segmento.snapshot',
        entidade: 'segment_snapshot',
        entidadeId: snap.id,
        ip,
        metadados: {
          segmento: id,
          versao: r.versao.numero,
          total: r.leads.length,
          truncado: r.truncado,
          acao: opcoes.acaoId ?? null,
        },
      });
      return {
        id: snap.id,
        criadoEm: snap.criado_em.toISOString(),
        versao: r.versao.numero,
        total: r.leads.length,
        truncado: r.truncado,
        funil: r.funil,
      };
    });
  }

  private async gravarLeads(
    c: pg.PoolClient,
    tenantId: string,
    snapshotId: string,
    leads: LeadCanonico[],
    aoGravar?: (feitos: number) => Promise<void>,
  ) {
    const LOTE = 1000;
    for (let i = 0; i < leads.length; i += LOTE) {
      if (aoGravar && i > 0 && i % (LOTE * 10) === 0) await aoGravar(i);
      const lote = leads.slice(i, i + LOTE);
      await c.query(
        `INSERT INTO snapshot_leads (snapshot_id, tenant_id, ordem, cpf_cnpj_hash, cpf_cnpj_cifrado, lead)
         SELECT $1, $2, o, h, x, l FROM unnest($3::int[], $4::bytea[], $5::bytea[], $6::jsonb[]) AS t(o, h, x, l)`,
        [
          snapshotId,
          tenantId,
          lote.map((_, k) => i + k + 1),
          lote.map((l) => this.cifra.hashDocumento(tenantId, 'documento', l.cpf_cnpj)),
          lote.map((l) => this.cifra.cifrar(tenantId, l.cpf_cnpj)),
          lote.map(({ cpf_cnpj: _cpf, ...resto }) => JSON.stringify(resto)),
        ],
      );
    }
  }

  async listarSnapshots(s: SessaoAtual, segmentoId: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query(
        `SELECT sn.id, v.numero AS versao, sn.total, sn.truncado, sn.parametros, sn.criado_em AS "criadoEm", u.nome AS "criadoPor", sn.acao_id AS "acaoId"
           FROM segment_snapshots sn JOIN segment_versions v ON v.id = sn.segment_version_id LEFT JOIN users u ON u.id = sn.criado_por
          WHERE v.segment_id = $1 ORDER BY sn.criado_em DESC`,
        [segmentoId],
      );
      return rows;
    });
  }

  async obterSnapshot(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const snap = (
        await c.query<{
          id: string;
          segmento_id: string;
          versao: number;
          total: number;
          truncado: boolean;
          parametros: unknown;
          funil: Funil;
          criado_em: Date;
        }>(
          `SELECT sn.id, v.segment_id AS segmento_id, v.numero AS versao, sn.total, sn.truncado, sn.parametros, sn.funil, sn.criado_em
             FROM segment_snapshots sn JOIN segment_versions v ON v.id = sn.segment_version_id WHERE sn.id = $1`,
          [id],
        )
      ).rows[0];
      if (!snap) throw naoEncontrado('Retrato do público');
      const amostra = (
        await c.query<{ cpf_cnpj_cifrado: Buffer; lead: Omit<LeadCanonico, 'cpf_cnpj'> }>(
          'SELECT cpf_cnpj_cifrado, lead FROM snapshot_leads WHERE snapshot_id = $1 ORDER BY ordem LIMIT $2',
          [id, TAMANHO_AMOSTRA],
        )
      ).rows.map((l) =>
        mascararLead({
          ...l.lead,
          cpf_cnpj: this.cifra.decifrar(s.tenantId, l.cpf_cnpj_cifrado).toString('utf8'),
        }),
      );
      return {
        id: snap.id,
        segmentoId: snap.segmento_id,
        versao: snap.versao,
        total: snap.total,
        truncado: snap.truncado,
        parametros: snap.parametros,
        funil: snap.funil,
        criadoEm: snap.criado_em.toISOString(),
        amostra,
      };
    });
  }

  // -------------------------------------------------------------------------
  // Banco de origem (DF-08) e lista de supressão
  // -------------------------------------------------------------------------

  async listarBancosOrigem(s: SessaoAtual): Promise<MapeamentoBancoOrigem[]> {
    return this.banco.comTenant(
      s.tenantId,
      async (c) =>
        (
          await c.query<MapeamentoBancoOrigem>(
            'SELECT codigo, nome, exibir_nome AS "exibirNome" FROM bancos_origem ORDER BY codigo',
          )
        ).rows,
    );
  }

  async substituirBancosOrigem(s: SessaoAtual, itens: MapeamentoBancoOrigem[], ip: string | null) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      await c.query('DELETE FROM bancos_origem');
      for (const b of itens) {
        await c.query(
          'INSERT INTO bancos_origem (tenant_id, codigo, nome, exibir_nome) VALUES ($1, $2, $3, $4)',
          [s.tenantId, b.codigo.trim().toUpperCase(), b.nome.trim(), b.exibirNome],
        );
      }
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'banco_origem.alterado',
        entidade: 'bancos_origem',
        ip,
        metadados: { quantidade: itens.length },
      });
      return (
        await c.query<MapeamentoBancoOrigem>(
          'SELECT codigo, nome, exibir_nome AS "exibirNome" FROM bancos_origem ORDER BY codigo',
        )
      ).rows;
    });
  }

  /** Normaliza o valor no mesmo formato que o pipeline usa antes do hash. */
  normalizarSupressao(tipo: 'documento' | 'telefone' | 'email', valor: string): string {
    if (tipo === 'documento') {
      const d = normalizarCpfCnpj(valor);
      if (!(d.length === 11 ? validarCpf(d) : validarCnpj(d)))
        throw new ErroApi(HttpStatus.BAD_REQUEST, 'valor_invalido', 'CPF/CNPJ inválido.');
      return d;
    }
    if (tipo === 'telefone') {
      const t = normalizarTelefoneBr(valor);
      if (!t) throw new ErroApi(HttpStatus.BAD_REQUEST, 'valor_invalido', 'Telefone inválido.');
      return t.e164;
    }
    const e = normalizarEmail(valor);
    if (!e) throw new ErroApi(HttpStatus.BAD_REQUEST, 'valor_invalido', 'E-mail inválido.');
    return e;
  }

  async adicionarSupressao(
    s: SessaoAtual,
    d: { tipo: 'documento' | 'telefone' | 'email'; valor: string; motivo: string },
    ip: string | null,
  ) {
    const valor = this.normalizarSupressao(d.tipo, d.valor);
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO suppression_list (tenant_id, tipo, valor_hash, motivo, criado_por) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, tipo, valor_hash) DO UPDATE SET motivo = EXCLUDED.motivo RETURNING id`,
        [s.tenantId, d.tipo, this.cifra.hashDocumento(s.tenantId, d.tipo, valor), d.motivo, s.usuarioId],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'supressao.adicionada',
        entidade: 'suppression_list',
        entidadeId: rows[0]!.id,
        ip,
        metadados: { tipo: d.tipo, motivo: d.motivo },
      });
      return { id: rows[0]!.id };
    });
  }

  async listarSupressoes(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query(
        `SELECT l.id, l.tipo, l.motivo, l.criado_em AS "criadoEm", u.nome AS "criadoPor" FROM suppression_list l
           LEFT JOIN users u ON u.id = l.criado_por ORDER BY l.criado_em DESC LIMIT 500`,
      );
      return rows;
    });
  }

  async removerSupressao(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      const r = await c.query('DELETE FROM suppression_list WHERE id = $1', [id]);
      if (!r.rowCount) throw naoEncontrado('Item');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'supressao.removida',
        entidade: 'suppression_list',
        entidadeId: id,
        ip,
      });
    });
  }
}
