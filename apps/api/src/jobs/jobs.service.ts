import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { JobPublico, TipoJob } from '@crm/contracts';
import type pg from 'pg';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import type { DespachoJobs } from './despacho.js';

export const DESPACHO_JOBS = Symbol('DESPACHO_JOBS');

interface LinhaJob {
  id: string;
  tipo: TipoJob;
  status: JobPublico['status'];
  progresso: number;
  etapa: string | null;
  erro: string | null;
  resultado: unknown;
  criado_em: Date;
  concluido_em: Date | null;
  worker_parado: boolean;
}

/** Esperando há mais de 30 s e nenhum worker deu sinal nesse tempo (sequência worker_sinal). */
export const COLUNAS_JOB = `id, tipo, status, progresso, etapa, erro, resultado, criado_em, concluido_em,
  (status IN ('pendente', 'executando') AND atualizado_em < now() - interval '30 seconds'
    AND (SELECT last_value FROM worker_sinal) < extract(epoch FROM now())::bigint - 30) AS worker_parado`;

export const publicaJob = (j: LinhaJob): JobPublico => ({
  id: j.id,
  tipo: j.tipo,
  status: j.status,
  progresso: j.progresso,
  etapa: j.etapa,
  erro: j.erro,
  resultado: j.resultado,
  criadoEm: j.criado_em.toISOString(),
  concluidoEm: j.concluido_em?.toISOString() ?? null,
  workerParado: j.worker_parado,
});

export interface RefsJob {
  acaoId?: string | null;
  segmentoId?: string | null;
}

@Injectable()
export class JobsService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(DESPACHO_JOBS) private readonly despacho: DespachoJobs,
  ) {}

  /** Cria o job DENTRO da transação do chamador (some junto se ela desfizer). Despache depois do commit. */
  async criar(
    c: pg.PoolClient,
    s: SessaoAtual,
    tipo: TipoJob,
    entrada: Record<string, unknown>,
    refs: RefsJob = {},
  ): Promise<string> {
    // Um job do mesmo tipo por alvo de cada vez: evita dois snapshots/exportações concorrentes da mesma ação.
    const alvo = refs.acaoId ?? refs.segmentoId ?? null;
    if (alvo) {
      const emCurso = await c.query(
        `SELECT 1 FROM jobs WHERE tipo = $1 AND status IN ('pendente', 'executando') AND coalesce(acao_id, segment_id) = $2 LIMIT 1`,
        [tipo, alvo],
      );
      if (emCurso.rowCount)
        throw new ErroApi(
          HttpStatus.CONFLICT,
          'job_em_andamento',
          'Já existe um processamento igual em andamento. Aguarde terminar.',
        );
    }
    const { rows } = await c.query<{ id: string }>(
      'INSERT INTO jobs (tenant_id, tipo, entrada, acao_id, segment_id, criado_por) VALUES (app_tenant_id(), $1, $2, $3, $4, $5) RETURNING id',
      [tipo, JSON.stringify(entrada), refs.acaoId ?? null, refs.segmentoId ?? null, s.usuarioId],
    );
    return rows[0]!.id;
  }

  /** Avisa o worker. Se o aviso falhar, o job fica pendente na tabela e o worker pega na próxima consulta. */
  async despachar(id: string): Promise<void> {
    try {
      await this.despacho.enviar(id);
    } catch (erro) {
      console.warn(
        `[jobs] não consegui avisar o worker (${this.despacho.descricao}): ${(erro as Error).message}. O job ${id} segue pendente.`,
      );
    }
  }

  /**
   * Valida (em `antes`, na mesma transação), cria o job, faz commit e só então avisa o worker.
   * O que `antes` devolver completa a entrada do job (ex.: o id do retorno criado na mesma transação).
   * Devolve o job para a tela acompanhar o progresso.
   */
  async enfileirar(
    s: SessaoAtual,
    tipo: TipoJob,
    entrada: Record<string, unknown>,
    refs: RefsJob,
    antes?: (c: pg.PoolClient) => Promise<Record<string, unknown> | void>,
  ): Promise<JobPublico> {
    const id = await this.banco.comTenant(s.tenantId, async (c) => {
      const extra = antes ? await antes(c) : undefined;
      return this.criar(c, s, tipo, { ...entrada, ...(extra ?? {}) }, refs);
    });
    await this.despachar(id);
    return this.obter(s, id);
  }

  async obter(s: SessaoAtual, id: string): Promise<JobPublico> {
    const j = await this.banco.comTenant(
      s.tenantId,
      async (c) => (await c.query<LinhaJob>(`SELECT ${COLUNAS_JOB} FROM jobs WHERE id = $1`, [id])).rows[0],
    );
    if (!j) throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Processamento não encontrado.');
    return publicaJob(j);
  }
}
