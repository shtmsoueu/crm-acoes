import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  descreverJanela,
  EVENTOS_FALHA,
  hojeBr,
  horaDentroDaJanela,
  janelaEfetiva,
  liberacaoExportacao,
  situacaoAutorizacao,
  descreverTipo,
  linkNoDominioOficial,
  podeEditarAcao,
  prontidaoCredor,
  reguaPadrao,
  ROTULO_ETAPA_VENCIMENTO,
  ROTULO_STATUS_ACAO,
  ROTULOS_VARIACAO,
  type AcaoDados,
  type EventoRetorno,
  type ExecutarSegmento,
  type JanelaDisparo,
  type MapeamentoRetorno,
  type MarcarDisparada,
  type StatusAcao,
  type PerfilExportacao,
} from '@crm/contracts';
import { codacaoDoNome, ehRelatorioDisparosKolmeya } from '@crm/mailing';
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
import type { ArquivoMailing, FichaGuardada } from './mailing.js';
import { mudarStatus, transicaoInvalida } from './ciclo.js';
import { garantirPerfisSistema } from './perfis-sistema.js';

const naoEncontrado = (o: string) =>
  new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', `${o} não encontrado.`);

/** Item 2: link de download vale 15 min, uso único, só para o usuário logado que o pediu. */
export const VALIDADE_DOWNLOAD_MS = 15 * 60 * 1000;
const hashToken = (t: string) => createHash('sha256').update(t).digest();

/** Colunas do retorno reconhecidas sem configurar nada (sem acento e sem caixa). */
const COLUNAS_RETORNO = {
  telefone: ['telefone', 'celular', 'fone', 'numero', 'msisdn', 'phone', 'destino', 'destinatario'],
  status: ['status', 'situacao', 'status_envio', 'statusenvio', 'resultado', 'evento'],
  // "mensagem" NÃO entra: no relatório "Disparos" do Kolmeya é o texto enviado, não a resposta.
  resposta: ['resposta', 'mensagem_resposta', 'resposta_cliente', 'texto_resposta', 'reply', 'mo'],
  cpf: ['cpf', 'cpf_cnpj', 'cnpj', 'documento', 'doc'],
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
  tipo: a.tipo_acao,
  objetivo: a.objetivo,
  regua: a.regua,
  disparadaEm: a.disparada_em?.toISOString() ?? null,
  quemSubiu: a.disparo_quem_subiu,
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
  codigo: a.codigo,
  dataDisparo: a.data_disparo,
  horaInicio: a.hora_inicio,
  modoLote: a.modo_lote,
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
        `SELECT a.id, a.codigo, a.nome, a.tipo_acao AS "tipo", a.objetivo, a.canal, a.status, a.atualizado_em AS "atualizadoEm",
                k.id AS "brandKitId", k.nome AS "credor", k.cores AS "credorCores", g.nome AS "segmento",
                sn.total AS "publico",
                (SELECT array_agg(coalesce(v.grupo, f.fase) ORDER BY v.rotulo) FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id WHERE v.acao_id = a.id) AS grupos,
                (SELECT string_agg(f.codigo, ', ' ORDER BY v.rotulo) FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id WHERE v.acao_id = a.id) AS "codModelos",
                (SELECT max(e.criado_em) FROM action_exports e WHERE e.acao_id = a.id) AS "exportadaEm",
                coalesce((SELECT e.versao_regras < 2 FROM action_exports e WHERE e.acao_id = a.id ORDER BY e.criado_em DESC LIMIT 1), false) AS "regrasAntigas"
           FROM acoes a JOIN brand_kits k ON k.id = a.brand_kit_id JOIN segments g ON g.id = a.segment_id
           LEFT JOIN segment_snapshots sn ON sn.id = a.snapshot_id
          WHERE ($1 OR a.status <> 'arquivada') ORDER BY a.atualizado_em DESC LIMIT 500`,
        [incluirArquivadas],
      );
      return rows.map(({ grupos, ...r }) => ({
        ...r,
        tipoDescrito: descreverTipo({ tipo: r.tipo, objetivo: r.objetivo, grupos: grupos ?? [] }),
      }));
    });
  }

  /** Confere credor, segmento, perfil e textos (só texto aprovado, do mesmo tipo, etapa/objetivo e credor). */
  private async validarReferencias(c: pg.PoolClient, d: AcaoDados) {
    const erros: { campo: string; mensagem: string }[] = [];
    const kit = (
      await c.query<{
        tipo: string;
        arquivado: boolean;
        dominios_permitidos: string[];
        janela_disparo: JanelaDisparo;
      }>('SELECT tipo, arquivado, dominios_permitidos, janela_disparo FROM brand_kits WHERE id = $1', [
        d.brandKitId,
      ])
    ).rows[0];
    // Item 1: o link da ação só nos domínios oficiais do credor; sem domínio cadastrado, bloqueia.
    if (kit && d.link) {
      if (kit.dominios_permitidos.length === 0)
        erros.push({
          campo: 'link',
          mensagem: 'O credor não tem domínio oficial cadastrado. Cadastre em Marcas antes de usar link.',
        });
      else if (!linkNoDominioOficial(d.link, kit.dominios_permitidos))
        erros.push({
          campo: 'link',
          mensagem: `Link fora do domínio oficial do credor (${kit.dominios_permitidos.join(', ')}).`,
        });
    }
    // Item 4: início dentro da janela do credor, sempre entre 08:00 e 20:00.
    if (kit && d.dataDisparo && d.horaInicio) {
      const efetiva = janelaEfetiva(kit.janela_disparo);
      if (efetiva.length === 0)
        erros.push({
          campo: 'horaInicio',
          mensagem: 'O credor não tem janela de disparo cadastrada (Marcas → Janela de disparo).',
        });
      else if (!horaDentroDaJanela(efetiva, d.dataDisparo, d.horaInicio))
        erros.push({
          campo: 'horaInicio',
          mensagem: `Fora da janela de disparo nesse dia. Janela: ${descreverJanela(efetiva)}.`,
        });
    }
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
    const ids = d.variacoes.map((v) => v.fraseologiaId);
    const textos = (
      await c.query<{
        id: string;
        codigo: string;
        versao: number;
        status: string;
        tipo_acao: string;
        fase: string | null;
        objetivo: string;
        brand_kit_id: string;
      }>(
        'SELECT id, codigo, versao, status, tipo_acao, fase, objetivo, brand_kit_id FROM fraseologias WHERE id = ANY($1::uuid[])',
        [ids],
      )
    ).rows;
    const regua = d.regua.length ? d.regua : [...reguaPadrao(d.tipo)];
    const erroTexto = (mensagem: string) => erros.push({ campo: 'variacoes', mensagem });
    for (const { fraseologiaId, grupo } of d.variacoes) {
      const t = textos.find((x) => x.id === fraseologiaId);
      if (!t) erroTexto('Texto não encontrado.');
      else if (t.status !== 'aprovada')
        erroTexto(`${t.codigo} v${t.versao} não está aprovado: só texto aprovado entra na ação.`);
      else if (t.brand_kit_id !== d.brandKitId) erroTexto(`${t.codigo} é de outro credor.`);
      else if (t.tipo_acao !== d.tipo) erroTexto(`${t.codigo} é de outro tipo de ação.`);
      else if (d.tipo === 'ativo' && t.objetivo !== d.objetivo) erroTexto(`${t.codigo} é de outro objetivo.`);
      else if (d.tipo === 'vencimentos' && grupo !== null && t.fase !== grupo)
        erroTexto(`${t.codigo} é de outra etapa.`);
      if (grupo !== null && !regua.some((x) => x.chave === grupo))
        erroTexto(`Etapa ou faixa desconhecida: ${grupo}.`);
    }
    if (d.tipo === 'vencimentos' && d.variacoes.some((v) => v.grupo === null))
      erroTexto('Diga a etapa de cada texto.');
    // Faixas sobrepostas mandariam o mesmo cliente para dois textos.
    const usadas = regua
      .filter((x) => d.variacoes.some((v) => v.grupo === x.chave))
      .sort((a, b) => a.min - b.min);
    for (let i = 1; i < usadas.length; i++) {
      const antes = usadas[i - 1]!;
      if (antes.max === null || usadas[i]!.min <= antes.max) {
        const nome = (k: string) => ROTULO_ETAPA_VENCIMENTO[k as keyof typeof ROTULO_ETAPA_VENCIMENTO] ?? k;
        erros.push({ campo: 'regua', mensagem: `Os dias de ${nome(antes.chave)} e ${nome(usadas[i]!.chave)} se sobrepõem.` });
      }
    }
    // Duas versões do mesmo código no mesmo grupo não é teste A/B.
    const porCodigo = new Map<string, string>();
    for (const t of textos) {
      const outro = porCodigo.get(t.codigo);
      if (outro && outro !== t.id) erroTexto('Duas versões do mesmo código: escolha só uma.');
      porCodigo.set(t.codigo, t.id);
    }
    if (d.regraTelefone === 'melhor_celular' && d.maxTelefones !== 1)
      erros.push({ campo: 'maxTelefones', mensagem: 'Com "melhor celular", o máximo é 1.' });
    if (erros.length)
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'acao_invalida',
        [...new Set(erros.map((e) => e.mensagem))].join(' '),
        erros,
      );
  }

  private async gravarVariacoes(c: pg.PoolClient, acaoId: string, variacoes: AcaoDados['variacoes']) {
    await c.query('DELETE FROM acao_variacoes WHERE acao_id = $1', [acaoId]);
    for (const [i, v] of variacoes.entries()) {
      await c.query(
        'INSERT INTO acao_variacoes (tenant_id, acao_id, rotulo, fraseologia_id, grupo) VALUES (app_tenant_id(), $1, $2, $3, $4)',
        [acaoId, ROTULOS_VARIACAO[i], v.fraseologiaId, v.grupo],
      );
    }
  }

  async criar(s: SessaoAtual, d: AcaoDados, ip: string | null) {
    const id = await this.banco.comTenant(s.tenantId, async (c) => {
      await this.validarReferencias(c, d);
      // CODACAO (item 23): curto e único no tenant. A trava evita duas ações com o mesmo número.
      await c.query("SELECT pg_advisory_xact_lock(hashtext('acoes_codigo:' || app_tenant_id()::text))");
      const codigo = (
        await c.query<{ codigo: string }>(
          `SELECT 'A' || lpad((coalesce(max(substring(codigo from 2)::int), 0) + 1)::text, 4, '0') AS codigo FROM acoes`,
        )
      ).rows[0]!.codigo;
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO acoes (tenant_id, nome, tipo_acao, brand_kit_id, segment_id, export_profile_id, regra_telefone, max_telefones, estratificar_por, data_limite, link,
           criado_por, codigo, data_disparo, hora_inicio, modo_lote, objetivo, regua)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
        [
          d.nome,
          d.tipo,
          d.brandKitId,
          d.segmentoId,
          d.perfilId,
          d.regraTelefone,
          d.maxTelefones,
          d.estratificarPor,
          d.dataLimite,
          d.link,
          s.usuarioId,
          codigo,
          d.dataDisparo,
          d.horaInicio,
          d.modoLote,
          d.tipo === 'ativo' ? d.objetivo : null,
          JSON.stringify(d.regua),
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
        metadados: { codigo, nome: d.nome, tipo: d.tipo, variacoes: d.variacoes },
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
      this.exigirEditavel(atual.status);
      await this.validarReferencias(c, d);
      // Trocar o segmento invalida o snapshot (ele é do público antigo).
      const snapshot = atual.segment_id === d.segmentoId ? atual.snapshot_id : null;
      await c.query(
        `UPDATE acoes SET nome = $2, tipo_acao = $3, brand_kit_id = $4, segment_id = $5, export_profile_id = $6, regra_telefone = $7, max_telefones = $8,
           estratificar_por = $9, data_limite = $10, link = $11, snapshot_id = $12, data_disparo = $13, hora_inicio = $14, modo_lote = $15,
           objetivo = $16, regua = $17, atualizado_em = now() WHERE id = $1`,
        [
          id,
          d.nome,
          d.tipo,
          d.brandKitId,
          d.segmentoId,
          d.perfilId,
          d.regraTelefone,
          d.maxTelefones,
          d.estratificarPor,
          d.dataLimite,
          d.link,
          snapshot,
          d.dataDisparo,
          d.horaInicio,
          d.modoLote,
          d.tipo === 'ativo' ? d.objetivo : null,
          JSON.stringify(d.regua),
        ],
      );
      await this.gravarVariacoes(c, id, d.variacoes);
      // Editar desfaz a conferência: a ação volta a rascunho.
      if (atual.status !== 'rascunho') await mudarStatus(c, s, id, 'rascunho', { ip });
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'acao.alterada',
        entidade: 'acao',
        entidadeId: id,
        ip,
        metadados: { nome: d.nome, tipo: d.tipo, variacoes: d.variacoes, snapshotMantido: snapshot !== null },
      });
    });
    return this.obter(s, id);
  }

  async arquivar(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, (c) => mudarStatus(c, s, id, 'arquivada', { ip }));
  }

  private exigirEditavel(status: StatusAcao) {
    if (podeEditarAcao(status)) return;
    throw new ErroApi(
      HttpStatus.CONFLICT,
      status === 'arquivada' ? 'arquivada' : 'ja_disparada',
      status === 'arquivada'
        ? 'Ação arquivada não pode ser editada.'
        : `A ação está em "${ROTULO_STATUS_ACAO[status]}": o que já foi disparado não muda. Crie uma nova ação.`,
    );
  }

  async marcarDisparada(s: SessaoAtual, id: string, d: MarcarDisparada, ip: string | null) {
    const quando = new Date(d.disparadaEm);
    // 1 min de folga para o relógio do navegador.
    if (quando.getTime() > Date.now() + 60_000)
      throw new ErroApi(HttpStatus.BAD_REQUEST, 'validacao', 'A data do disparo não pode ser no futuro.', [
        { campo: 'disparadaEm', mensagem: 'A data do disparo não pode ser no futuro.' },
      ]);
    await this.banco.comTenant(s.tenantId, async (c) => {
      await mudarStatus(c, s, id, 'disparada', {
        ip,
        metadados: { disparadaEm: quando.toISOString(), quemSubiu: d.quemSubiu },
      });
      await c.query(
        'UPDATE acoes SET disparada_em = $2, disparo_quem_subiu = $3, disparo_registrado_por = $4 WHERE id = $1',
        [id, quando, d.quemSubiu, s.usuarioId],
      );
    });
    return this.obter(s, id);
  }

  async concluir(s: SessaoAtual, id: string, ip: string | null) {
    await this.banco.comTenant(s.tenantId, (c) => mudarStatus(c, s, id, 'concluida', { ip }));
    return this.obter(s, id);
  }

  /** Quadro "Credor pronto para disparo?" do passo 1 do assistente. */
  async prontidao(s: SessaoAtual, kitId: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const kit = (
        await c.query<{
          tipo: 'tenant' | 'credor';
          arquivado: boolean;
          dominios_permitidos: string[];
          janela_disparo: JanelaDisparo;
        }>('SELECT tipo, arquivado, dominios_permitidos, janela_disparo FROM brand_kits WHERE id = $1', [kitId])
      ).rows[0];
      if (!kit) throw naoEncontrado('Credor');
      const auts = (
        await c.query<{ inicio: string; fim: string; revogada_em: Date | null }>(
          'SELECT vigencia_inicio::text AS inicio, vigencia_fim::text AS fim, revogada_em FROM brand_kit_autorizacoes WHERE brand_kit_id = $1',
          [kitId],
        )
      ).rows.map((a) => ({
        vigenciaInicio: a.inicio,
        vigenciaFim: a.fim,
        revogadaEm: a.revogada_em?.toISOString() ?? null,
      }));
      const centro = await c.query(
        'SELECT 1 FROM kolmeya_centros_custo WHERE brand_kit_id = $1 AND ativo AND NOT ficticio',
        [kitId],
      );
      return prontidaoCredor(kitId, {
        autorizado: liberacaoExportacao(kit, situacaoAutorizacao(auts, hojeBr())).liberada,
        dominio: kit.dominios_permitidos.length > 0,
        horario: janelaEfetiva(kit.janela_disparo).length > 0,
        centroCusto: Boolean(centro.rowCount),
      });
    });
  }

  /** Operação › Retornos: histórico de todas as ações. */
  async listarRetornos(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query<{
        id: string;
        acao_id: string;
        codigo: string;
        nome: string;
        nome_arquivo: string;
        resumo: unknown;
        criado_em: Date;
        blacklist: { nome: string; linhas: number; chave: string | null } | null;
      }>(
        `SELECT r.id, r.acao_id, a.codigo, a.nome, r.nome_arquivo, r.resumo, r.criado_em, r.blacklist
           FROM retornos r JOIN acoes a ON a.id = r.acao_id ORDER BY r.criado_em DESC LIMIT 100`,
      );
      return rows.map((r) => ({
        id: r.id,
        acaoId: r.acao_id,
        acaoCodigo: r.codigo,
        acaoNome: r.nome,
        nomeArquivo: r.nome_arquivo,
        resumo: r.resumo,
        criadoEm: r.criado_em.toISOString(),
        blacklist: r.blacklist
          ? { nome: r.blacklist.nome, linhas: r.blacklist.linhas, disponivel: Boolean(r.blacklist.chave) }
          : null,
      }));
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
          tem_ficha: boolean;
          versao_regras: number;
        }>(
          `SELECT e.id, e.versao_regras, e.status, e.total_linhas, e.total_excecoes, e.expira_em, e.criado_em, e.arquivos, u.nome AS criado_por, e.ficha IS NOT NULL AS tem_ficha
             FROM action_exports e LEFT JOIN users u ON u.id = e.criado_por WHERE e.acao_id = $1 ORDER BY e.criado_em DESC`,
          [id],
        )
      ).rows.map((e) => ({
        id: e.id,
        status: e.status,
        linhas: e.total_linhas,
        excecoes: e.total_excecoes,
        arquivos: e.arquivos.length,
        temFicha: e.tem_ficha,
        regrasAntigas: e.versao_regras < 2,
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
          blacklist: { nome: string; linhas: number; chave: string | null } | null;
        }>(
          `SELECT r.id, r.nome_arquivo, r.resumo, r.criado_em, u.nome AS criado_por, r.job_id, r.blacklist
             FROM retornos r LEFT JOIN users u ON u.id = r.criado_por WHERE r.acao_id = $1 ORDER BY r.criado_em DESC`,
          [id],
        )
      ).rows.map((r) => ({
        id: r.id,
        blacklist: r.blacklist
          ? { nome: r.blacklist.nome, linhas: r.blacklist.linhas, disponivel: Boolean(r.blacklist.chave) }
          : null,
        nomeArquivo: r.nome_arquivo,
        resumo: r.resumo,
        criadoEm: r.criado_em.toISOString(),
        criadoPor: r.criado_por,
        jobId: r.job_id,
      }));
      return {
        ...publicaAcao(ctx.acao),
        tipoDescrito: ctx.tipoDescrito,
        regua: ctx.regua,
        credor: {
          id: ctx.kit.id,
          nome: ctx.kit.nome,
          cores: ctx.kit.cores,
          liberacao: ctx.liberacao,
          autorizadoAte: ctx.autorizadoAte,
          janela: ctx.kit.janela,
          janelaTexto: ctx.janelaTexto,
          dominios: ctx.kit.dominios,
          centroCusto: ctx.centroCusto,
        },
        precoSms: ctx.precoSms,
        segmento: ctx.segmento,
        snapshot: ctx.snapshot,
        variacoes: ctx.variacoes,
        perfil: ctx.perfil,
        whatsapps: ctx.whatsapps.length,
        bloqueiosQualidade: ctx.bloqueiosQualidade,
        bloqueiosExportacao: ctx.bloqueiosExportacao,
        pendencias: ctx.pendencias,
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
          await c.query<{ segment_id: string; status: StatusAcao }>(
            'SELECT segment_id, status FROM acoes WHERE id = $1 FOR UPDATE',
            [id],
          )
        ).rows[0];
        if (!a) throw naoEncontrado('Ação');
        this.exigirEditavel(a.status);
        await this.dados.validarPedidoSnapshot(c, s, a.segment_id, entrada.versao, id, ip);
        // Público novo: a conferência anterior não vale mais.
        if (a.status !== 'rascunho') await mudarStatus(c, s, id, 'rascunho', { ip });
        return { segmentoId: a.segment_id };
      },
    );
  }

  async pedirQualidade(s: SessaoAtual, id: string) {
    return this.jobs.enfileirar(s, 'qualidade', {}, { acaoId: id }, async (c) => {
      const ctx = await this.contexto(c, id);
      this.exigirEditavel(ctx.acao.status);
      if (ctx.bloqueiosQualidade.length) throw bloqueado(ctx.bloqueiosQualidade);
    });
  }

  async pedirExportacao(s: SessaoAtual, id: string, ip: string | null) {
    return this.jobs.enfileirar(s, 'exportacao', {}, { acaoId: id }, async (c) => {
      const ctx = await this.contexto(c, id);
      if (ctx.bloqueiosExportacao.length) throw bloqueado(ctx.bloqueiosExportacao);
      if (ctx.acao.status !== 'pronta' && ctx.acao.status !== 'arquivo_gerado') {
        if (ctx.acao.status === 'rascunho')
          throw new ErroApi(HttpStatus.CONFLICT, 'conferir_antes', 'Confira a ação antes de gerar o arquivo.');
        throw transicaoInvalida(ctx.acao.status, 'arquivo_gerado');
      }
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
  // Exportações, manifesto, ficha e download (item 2: 15 min, uso único, usuário logado)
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
          ficha: FichaGuardada | null;
          expira_em: Date;
          criado_em: Date;
          versao_regras: number;
        }>(
          'SELECT id, versao_regras, acao_id, status, manifesto, arquivos, excecoes, ficha, expira_em, criado_em FROM action_exports WHERE id = $1',
          [id],
        )
      ).rows[0];
      if (!e) throw naoEncontrado('Exportação');
      const regrasAntigas = e.versao_regras < 2;
      const disponivel = !regrasAntigas && e.status === 'pronta' && e.expira_em > new Date();
      const pub = (a: ArquivoMailing) => ({
        nome: a.nome,
        linhas: a.linhas,
        bytes: a.bytes,
        sha256: a.sha256,
        variacao: a.variacao ?? null,
        codModelo: a.codModelo ?? null,
        disponivel: disponivel && Boolean(a.chave),
      });
      return {
        id: e.id,
        acaoId: e.acao_id,
        status: e.status,
        disponivel,
        regrasAntigas,
        expiraEm: e.expira_em.toISOString(),
        criadoEm: e.criado_em.toISOString(),
        manifesto: e.manifesto,
        arquivos: e.arquivos.map(pub),
        excecoes: pub(e.excecoes),
        ficha: e.ficha ? { dados: e.ficha.dados, arquivo: pub(e.ficha.arquivo) } : null,
      };
    });
  }

  /**
   * Pede um link de download: token aleatório de uso único, 15 min, preso ao usuário que pediu.
   * Só o hash do token fica no banco. O arquivo continua cifrado em repouso.
   */
  async pedirDownload(
    s: SessaoAtual,
    alvo: { exportacaoId: string; arquivo: string } | { retornoId: string },
    ip: string | null,
  ) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      let nome: string;
      if ('exportacaoId' in alvo) {
        if (!/^(\d{1,3}|excecoes|ficha)$/.test(alvo.arquivo)) throw naoEncontrado('Arquivo');
        const a = await this.arquivoDaExportacao(c, alvo.exportacaoId, alvo.arquivo);
        nome = a.nome;
      } else {
        nome = (await this.arquivoBlacklist(c, alvo.retornoId)).nome;
      }
      const token = randomBytes(32).toString('base64url');
      const expiraEm = new Date(Date.now() + VALIDADE_DOWNLOAD_MS);
      await c.query(
        `INSERT INTO download_tokens (tenant_id, token_hash, usuario_id, export_id, retorno_id, arquivo, expira_em)
         VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6)`,
        [
          hashToken(token),
          s.usuarioId,
          'exportacaoId' in alvo ? alvo.exportacaoId : null,
          'retornoId' in alvo ? alvo.retornoId : null,
          'exportacaoId' in alvo ? alvo.arquivo : 'blacklist',
          expiraEm,
        ],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'download.link_gerado',
        entidade: 'exportacaoId' in alvo ? 'action_export' : 'retorno',
        entidadeId: 'exportacaoId' in alvo ? alvo.exportacaoId : alvo.retornoId,
        ip,
        metadados: { arquivo: nome, expira: expiraEm.toISOString() },
      });
      return { url: `/api/v1/downloads/${token}`, nome, expiraEm: expiraEm.toISOString() };
    });
  }

  private async arquivoDaExportacao(c: pg.PoolClient, id: string, arquivo: string) {
    const e = (
      await c.query<{
        status: string;
        expira_em: Date;
        arquivos: ArquivoMailing[];
        excecoes: ArquivoMailing;
        ficha: FichaGuardada | null;
        codificacao: string | null;
        versao_regras: number;
      }>(
        "SELECT versao_regras, status, expira_em, arquivos, excecoes, ficha, manifesto #>> '{perfil,codificacao}' AS codificacao FROM action_exports WHERE id = $1",
        [id],
      )
    ).rows[0];
    if (!e) throw naoEncontrado('Exportação');
    if (e.versao_regras < 2)
      throw new ErroApi(
        HttpStatus.GONE,
        'regras_antigas',
        'Arquivo gerado com regras antigas: o download está bloqueado. Gere o arquivo de novo.',
      );
    if (e.status !== 'pronta' || e.expira_em <= new Date())
      throw new ErroApi(
        HttpStatus.GONE,
        'expirada',
        'Estes arquivos já foram removidos pelo prazo. Gere o arquivo de novo.',
      );
    const a =
      arquivo === 'excecoes'
        ? e.excecoes
        : arquivo === 'ficha'
          ? e.ficha?.arquivo
          : e.arquivos[Number(arquivo)];
    if (!a?.chave) throw naoEncontrado('Arquivo');
    const tipo =
      arquivo === 'ficha'
        ? 'text/markdown; charset=utf-8'
        : arquivo === 'excecoes'
          ? 'text/csv; charset=utf-8'
          : `text/plain; charset=${e.codificacao === 'latin1' ? 'iso-8859-1' : 'utf-8'}`;
    return { nome: a.nome, chave: a.chave, tipo };
  }

  private async arquivoBlacklist(c: pg.PoolClient, retornoId: string) {
    const r = (
      await c.query<{ blacklist: ArquivoMailing | null; blacklist_expira_em: Date | null }>(
        'SELECT blacklist, blacklist_expira_em FROM retornos WHERE id = $1',
        [retornoId],
      )
    ).rows[0];
    if (!r) throw naoEncontrado('Retorno');
    if (!r.blacklist?.chave || !r.blacklist_expira_em || r.blacklist_expira_em <= new Date())
      throw new ErroApi(
        HttpStatus.GONE,
        'expirada',
        'O arquivo de blacklist deste retorno não está mais disponível.',
      );
    return { nome: r.blacklist.nome, chave: r.blacklist.chave, tipo: 'text/plain; charset=utf-8' };
  }

  /** Item 2: baixa pelo token. Usado, vencido ou de outro usuário = 403. Registra quem, IP e horário. */
  async baixar(s: SessaoAtual, token: string, ip: string | null) {
    const invalido = () =>
      new ErroApi(
        HttpStatus.FORBIDDEN,
        'link_invalido',
        'Link de download inválido, vencido ou já usado. Peça um novo na tela da ação.',
      );
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw invalido();
    const alvo = await this.banco.comTenant(s.tenantId, async (c) => {
      // Marca o uso na mesma instrução que confere: dois cliques simultâneos não baixam duas vezes.
      const t = (
        await c.query<{ id: string; export_id: string | null; retorno_id: string | null; arquivo: string }>(
          `UPDATE download_tokens SET usado_em = now(), usado_ip = $3
            WHERE token_hash = $1 AND usuario_id = $2 AND usado_em IS NULL AND expira_em > now()
            RETURNING id, export_id, retorno_id, arquivo`,
          [hashToken(token), s.usuarioId, ip],
        )
      ).rows[0];
      if (!t) throw invalido();
      const a = t.export_id
        ? await this.arquivoDaExportacao(c, t.export_id, t.arquivo)
        : await this.arquivoBlacklist(c, t.retorno_id!);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: t.export_id ? 'exportacao.baixada' : 'retorno.blacklist_baixada',
        entidade: t.export_id ? 'action_export' : 'retorno',
        entidadeId: t.export_id ?? t.retorno_id,
        ip,
        metadados: { arquivo: a.nome, baixadoEm: new Date().toISOString() },
      });
      return a;
    });
    return {
      nome: alvo.nome,
      tipo: alvo.tipo,
      conteudo: await this.armazenamento.ler(s.tenantId, alvo.chave),
    };
  }

  // -------------------------------------------------------------------------
  // Retorno (itens 5 e 28)
  // -------------------------------------------------------------------------

  /** Ação do retorno: a informada, ou a do CODACAO no nome do arquivo ou na coluna "job". */
  private async acharAcaoDoRetorno(
    c: pg.PoolClient,
    acaoId: string | null,
    nomeArquivo: string,
    jobs: string[],
  ): Promise<string> {
    if (acaoId) {
      const a = (await c.query('SELECT 1 FROM acoes WHERE id = $1', [acaoId])).rows[0];
      if (!a) throw naoEncontrado('Ação');
      return acaoId;
    }
    const codigos = [
      ...new Set([codacaoDoNome(nomeArquivo), ...jobs.map(codacaoDoNome)].filter(Boolean)),
    ] as string[];
    if (codigos.length === 1) {
      const a = (await c.query<{ id: string }>('SELECT id FROM acoes WHERE codigo = $1', [codigos[0]]))
        .rows[0];
      if (a) return a.id;
    }
    const recentes = (
      await c.query<{ id: string; codigo: string; nome: string }>(
        "SELECT id, codigo, nome FROM acoes WHERE status <> 'arquivada' ORDER BY atualizado_em DESC LIMIT 50",
      )
    ).rows;
    throw new ErroApi(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'acao_nao_identificada',
      codigos.length > 1
        ? `O arquivo tem jobs de mais de uma ação (${codigos.join(', ')}). Suba um arquivo por ação ou escolha a ação.`
        : 'Não achei o código da ação (ex.: A0142) no nome do arquivo nem na coluna "job". Escolha a ação.',
      { acoes: recentes },
    );
  }

  async enviarRetorno(
    s: SessaoAtual,
    acaoInformada: string | null,
    arquivo: { buffer: Buffer; originalname: string },
    mapeamento: Partial<MapeamentoRetorno>,
    ip: string | null,
  ) {
    let lido: Awaited<ReturnType<typeof lerArquivo>>;
    try {
      lido = await lerArquivo(arquivo.buffer, arquivo.originalname);
      if (lido.linhas.length === 0) throw new Error('O arquivo não tem linhas de dados.');
    } catch (e) {
      throw new ErroApi(HttpStatus.UNPROCESSABLE_ENTITY, 'arquivo_invalido', (e as Error).message);
    }
    const colunas = lido.colunas;
    const acha = (candidatos: string[], informado?: string | null) => {
      if (informado) return colunas.includes(informado) ? informado : undefined;
      return colunas.find((c) => candidatos.includes(chaveColuna(c)));
    };
    const kolmeya = ehRelatorioDisparosKolmeya(colunas);
    const m: MapeamentoRetorno = {
      colunaTelefone: acha(COLUNAS_RETORNO.telefone, mapeamento.colunaTelefone) ?? '',
      colunaStatus: acha(COLUNAS_RETORNO.status, mapeamento.colunaStatus) ?? '',
      colunaResposta: acha(COLUNAS_RETORNO.resposta, mapeamento.colunaResposta) ?? null,
      colunaCpf: acha(COLUNAS_RETORNO.cpf, mapeamento.colunaCpf) ?? null,
      formato: kolmeya ? 'kolmeya_disparos' : 'generico',
    };
    if (!m.colunaTelefone || !m.colunaStatus) {
      throw new ErroApi(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'colunas_retorno',
        `Não achei as colunas de telefone e status. Colunas do arquivo: ${colunas.join(', ')}. Informe quais são.`,
        { colunas },
      );
    }
    const colunaJob = colunas.find((c) => chaveColuna(c) === 'job');
    const jobs = colunaJob
      ? [
          ...new Set(
            lido.linhas
              .slice(0, 5000)
              .map((l) => String(l[colunaJob] ?? '').trim())
              .filter(Boolean),
          ),
        ].slice(0, 20)
      : [];

    const chave = `retorno-${randomUUID()}.bin`;
    await this.armazenamento.gravar(s.tenantId, chave, arquivo.buffer);
    try {
      let retornoId = '';
      let acaoId = '';
      const job = await this.jobs.enfileirar(s, 'retorno', {}, {}, async (c) => {
        acaoId = await this.acharAcaoDoRetorno(c, acaoInformada, arquivo.originalname, jobs);
        const r = await c.query<{ id: string }>(
          'INSERT INTO retornos (tenant_id, acao_id, nome_arquivo, arquivo_chave, mapeamento, criado_por) VALUES (app_tenant_id(), $1, $2, $3, $4, $5) RETURNING id',
          [acaoId, arquivo.originalname.slice(0, 200), chave, JSON.stringify(m), s.usuarioId],
        );
        retornoId = r.rows[0]!.id;
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'retorno.enviado',
          entidade: 'retorno',
          entidadeId: retornoId,
          ip,
          metadados: { acao: acaoId, arquivo: arquivo.originalname, mapeamento: m },
        });
        return { retornoId };
      });
      await this.banco.comTenant(s.tenantId, async (c) => {
        await c.query('UPDATE retornos SET job_id = $2 WHERE id = $1', [retornoId, job.id]);
        await c.query('UPDATE jobs SET acao_id = $2 WHERE id = $1', [job.id, acaoId]);
      });
      return { ...job, retornoId, acaoId, mapeamento: m };
    } catch (erro) {
      await this.armazenamento.remover(s.tenantId, chave).catch(() => undefined);
      throw erro;
    }
  }

  // -------------------------------------------------------------------------
  // Painel da ação (item 29): por variação, a partir das linhas exportadas e dos eventos de retorno
  // -------------------------------------------------------------------------

  async resultados(s: SessaoAtual, id: string) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const a = (await c.query<{ id: string }>('SELECT id FROM acoes WHERE id = $1', [id])).rows[0];
      if (!a) throw naoEncontrado('Ação');
      const preco = Number(
        (await c.query<{ preco_sms: string }>('SELECT preco_sms FROM tenants WHERE id = app_tenant_id()'))
          .rows[0]!.preco_sms,
      );
      // Linhas da exportação mais recente, por variação.
      const exportadas = (
        await c.query<{ variacao: string; cod_modelo: string; n: number }>(
          `SELECT el.variacao, el.cod_modelo, count(*)::int AS n FROM export_linhas el
            WHERE el.export_id = (SELECT e.id FROM action_exports e WHERE e.acao_id = $1 ORDER BY e.criado_em DESC LIMIT 1)
            GROUP BY 1, 2`,
          [id],
        )
      ).rows;
      // Status: o último por telefone (o mesmo relatório pode ser importado de novo). Respostas: telefones distintos.
      const eventos = (
        await c.query<{ variacao: string | null; evento: EventoRetorno; n: number }>(
          `WITH st AS (
             SELECT DISTINCT ON (ev.telefone_hash) ev.variacao, ev.evento
               FROM retorno_eventos ev JOIN retornos r ON r.id = ev.retorno_id
              WHERE r.acao_id = $1 AND ev.evento IN ('entregue', 'enviado', 'pendente', 'nao_entregue', 'invalido')
              ORDER BY ev.telefone_hash, r.criado_em DESC, ev.linha DESC),
           rs AS (
             SELECT DISTINCT ON (ev.telefone_hash, ev.evento = 'opt_out') ev.variacao, ev.evento
               FROM retorno_eventos ev JOIN retornos r ON r.id = ev.retorno_id
              WHERE r.acao_id = $1 AND ev.evento IN ('resposta', 'opt_out', 'clique')
              ORDER BY ev.telefone_hash, ev.evento = 'opt_out', r.criado_em DESC)
           SELECT variacao, evento, count(*)::int AS n FROM (SELECT * FROM st UNION ALL SELECT * FROM rs) x GROUP BY 1, 2`,
          [id],
        )
      ).rows;
      // Evento sem variação = telefone que não casou com o mailing: fica fora das contas e do custo.
      const foraDoMailing = eventos.filter((e) => e.variacao === null).reduce((t, e) => t + e.n, 0);
      const rotulos = [
        ...new Set([
          ...exportadas.map((e) => e.variacao),
          ...eventos.flatMap((e) => (e.variacao ? [e.variacao] : [])),
        ]),
      ].sort();
      const linhas = rotulos.map((v) => {
        const n = (ev: EventoRetorno[]) =>
          eventos.filter((e) => e.variacao === v && ev.includes(e.evento)).reduce((t, e) => t + e.n, 0);
        const entregues = n(['entregue']);
        const falhas = n([...EVENTOS_FALHA]);
        const enviados = entregues + falhas + n(['enviado', 'pendente']);
        return {
          variacao: v,
          codModelo: exportadas.find((e) => e.variacao === v)?.cod_modelo ?? null,
          exportadas: exportadas.find((e) => e.variacao === v)?.n ?? 0,
          enviados,
          entregues,
          falhas,
          pendentes: n(['enviado', 'pendente']),
          respostas: n(['resposta', 'opt_out']),
          optOuts: n(['opt_out']),
          cliques: n(['clique']),
          taxaEntrega: enviados ? Math.round((entregues / enviados) * 1000) / 10 : null,
          custoReal: Math.round(enviados * preco * 100) / 100,
        };
      });
      const soma = (
        k: 'exportadas' | 'enviados' | 'entregues' | 'falhas' | 'respostas' | 'optOuts' | 'custoReal',
      ) => Math.round(linhas.reduce((t, l) => t + l[k], 0) * 100) / 100;
      const enviados = soma('enviados');
      return {
        precoSms: preco,
        foraDoMailing,
        porVariacao: linhas,
        total: {
          exportadas: soma('exportadas'),
          enviados,
          entregues: soma('entregues'),
          falhas: soma('falhas'),
          respostas: soma('respostas'),
          optOuts: soma('optOuts'),
          taxaEntrega: enviados ? Math.round((soma('entregues') / enviados) * 1000) / 10 : null,
          custoReal: soma('custoReal'),
        },
      };
    });
  }

  // -------------------------------------------------------------------------
  // Perfis de exportação (doc 05 §2; item 22: os do Kolmeya são fixos e duplicáveis)
  // -------------------------------------------------------------------------

  async listarPerfis(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      await garantirPerfisSistema(c);
      return (
        await c.query(
          `SELECT ${COLUNAS_PERFIL} FROM export_profiles WHERE NOT arquivado ORDER BY sistema DESC, padrao DESC, nome`,
        )
      ).rows.map(publicaPerfil);
    });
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
      p.limiteBytes,
      p.semAspas,
    ];
  }

  private async perfilEditavel(c: pg.PoolClient, id: string) {
    const r = (
      await c.query<{ sistema: boolean }>(
        'SELECT sistema FROM export_profiles WHERE id = $1 AND NOT arquivado',
        [id],
      )
    ).rows[0];
    if (!r) throw naoEncontrado('Perfil');
    if (r.sistema)
      throw new ErroApi(
        HttpStatus.CONFLICT,
        'perfil_sistema',
        'Este perfil é fixo (formato exigido pelo Kolmeya). Duplique para criar uma variação.',
      );
  }

  async criarPerfil(s: SessaoAtual, p: PerfilExportacao, ip: string | null, origem: string | null = null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        const { rows } = await c.query(
          `INSERT INTO export_profiles (tenant_id, nome, plataforma, formato, delimitador, codificacao, cabecalho, colunas, formato_telefone, modo_mensagem, limite_linhas, nome_arquivo,
             limite_bytes, sem_aspas, criado_por)
           VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING ${COLUNAS_PERFIL}`,
          [...this.paramsPerfil(p), s.usuarioId],
        );
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: origem ? 'perfil_exportacao.duplicado' : 'perfil_exportacao.criado',
          entidade: 'export_profile',
          entidadeId: rows[0].id,
          ip,
          metadados: { nome: p.nome, plataforma: p.plataforma, origem },
        });
        return publicaPerfil(rows[0]);
      })
      .catch((e) => this.erroPerfil(e));
  }

  async duplicarPerfil(s: SessaoAtual, id: string, ip: string | null) {
    const origem = await this.banco.comTenant(s.tenantId, async (c) => {
      const r = (await c.query(`SELECT ${COLUNAS_PERFIL} FROM export_profiles WHERE id = $1`, [id])).rows[0];
      if (!r) throw naoEncontrado('Perfil');
      const p = publicaPerfil(r);
      const nomes = new Set(
        (
          await c.query<{ nome: string }>(
            'SELECT lower(nome) AS nome FROM export_profiles WHERE NOT arquivado',
          )
        ).rows.map((x) => x.nome),
      );
      let nome = `${p.nome} (cópia)`.slice(0, 80);
      for (let i = 2; nomes.has(nome.toLowerCase()); i++) nome = `${p.nome} (cópia ${i})`.slice(0, 80);
      return { ...p, nome };
    });
    return this.criarPerfil(s, origem, ip, id);
  }

  async atualizarPerfil(s: SessaoAtual, id: string, p: PerfilExportacao, ip: string | null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        await this.perfilEditavel(c, id);
        const { rows } = await c.query(
          `UPDATE export_profiles SET nome = $1, plataforma = $2, formato = $3, delimitador = $4, codificacao = $5, cabecalho = $6, colunas = $7, formato_telefone = $8,
             modo_mensagem = $9, limite_linhas = $10, nome_arquivo = $11, limite_bytes = $12, sem_aspas = $13, atualizado_em = now()
           WHERE id = $14 AND NOT arquivado AND NOT sistema RETURNING ${COLUNAS_PERFIL}`,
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
      await this.perfilEditavel(c, id);
      await c.query('UPDATE export_profiles SET arquivado = true, atualizado_em = now() WHERE id = $1', [id]);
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
