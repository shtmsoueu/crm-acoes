// Executor dos jobs. Roda no WORKER (apps/worker importa @crm/api/jobs); a API só cria a linha em jobs
// e avisa. Conecta como crm_app (RLS): a reserva usa a função jobs_reservar (SECURITY DEFINER, P22) só
// para descobrir o tenant; todo o resto roda dentro do tenant do job.
import { HttpException } from '@nestjs/common';
import type { TipoJob } from '@crm/contracts';
import { gerarMailing, ErroJob } from '../acoes/mailing.js';
import { processarRetorno } from '../acoes/retorno.js';
import { auditar } from '../auditoria/auditoria.js';
import type { SessaoAtual } from '../comum/http.js';
import type { LimitesPlanoProvider } from '../comum/infra.js';
import type { Config } from '../config.js';
import type { Armazenamento } from '../dados/armazenamento.js';
import { DadosService, type Progresso } from '../dados/dados.service.js';
import type { Banco } from '../db/banco.js';
import type { Cifra } from '../seguranca/cifra.js';

export interface DependenciasJobs {
  banco: Banco;
  cifra: Cifra;
  config: Config;
  limites: LimitesPlanoProvider;
  armazenamento: Armazenamento;
}

interface Reserva {
  id: string;
  tenant_id: string;
  tipo: TipoJob;
}

/** Mensagem segura para a tela: erro de negócio passa; o resto vira genérico (o detalhe fica no log). */
function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ErroJob) return erro.message;
  if (erro instanceof HttpException) {
    const corpo = erro.getResponse() as { erro?: { mensagem?: string } };
    if (corpo?.erro?.mensagem) return corpo.erro.mensagem;
  }
  return 'O processamento falhou por um erro interno. Tente de novo; se repetir, fale com o suporte.';
}

export class ExecutorJobs {
  private readonly dados: DadosService;

  constructor(private readonly d: DependenciasJobs) {
    this.dados = new DadosService(d.banco, d.cifra, d.config, d.limites, d.armazenamento);
  }

  /** Sinal de vida do worker: a tela avisa quando ele some por mais de 30 s. */
  async sinal(): Promise<void> {
    await this.d.banco.pool.query("SELECT setval('worker_sinal', extract(epoch FROM now())::bigint)");
  }

  private async reservar(id: string | null): Promise<Reserva | null> {
    const { rows } = await this.d.banco.pool.query<Reserva>(
      'SELECT id, tenant_id, tipo FROM jobs_reservar($1)',
      [id],
    );
    return rows[0] ?? null;
  }

  /** BullMQ entrega o id; se outro processo já pegou (ou terminou), não faz nada. */
  async executarPorId(id: string): Promise<boolean> {
    const r = await this.reservar(id);
    if (!r) return false;
    await this.executar(r);
    return true;
  }

  /** Varredura (sem Redis, ou como rede de segurança com Redis): executa até `maximo` jobs pendentes. */
  async rodarPendentes(maximo = 5): Promise<number> {
    let feitos = 0;
    while (feitos < maximo) {
      const r = await this.reservar(null);
      if (!r) break;
      await this.executar(r);
      feitos++;
    }
    return feitos;
  }

  private async executar(r: Reserva): Promise<void> {
    const banco = this.d.banco;
    const job = await banco.comTenant(
      r.tenant_id,
      async (c) =>
        (
          await c.query<{ entrada: Record<string, unknown>; criado_por: string; acao_id: string | null }>(
            'SELECT entrada, criado_por, acao_id FROM jobs WHERE id = $1',
            [r.id],
          )
        ).rows[0]!,
    );
    const s: SessaoAtual = {
      tenantId: r.tenant_id,
      usuarioId: job.criado_por,
      sessaoId: '',
      papel: 'analista',
      nome: '',
      email: '',
      empresa: '',
    };
    let ultimo = 0;
    const progresso: Progresso = async (percentual, etapa) => {
      // Sinal de vida + progresso; no máximo a cada 300 ms para não martelar o banco.
      if (Date.now() - ultimo < 300 && percentual < 100) return;
      ultimo = Date.now();
      await banco.comTenant(r.tenant_id, (c) =>
        c.query(
          'UPDATE jobs SET progresso = GREATEST(progresso, $2), etapa = $3, atualizado_em = now() WHERE id = $1',
          [r.id, Math.min(99, Math.max(0, Math.round(percentual))), etapa],
        ),
      );
    };
    const inicio = Date.now();
    try {
      const resultado = await this.processar(r, s, job.entrada, job.acao_id, progresso);
      await banco.comTenant(r.tenant_id, (c) =>
        c.query(
          "UPDATE jobs SET status = 'concluido', progresso = 100, etapa = 'Concluído', resultado = $2, concluido_em = now(), atualizado_em = now() WHERE id = $1",
          [r.id, JSON.stringify(resultado)],
        ),
      );
      console.info(`[jobs] ${r.tipo} ${r.id} concluído em ${((Date.now() - inicio) / 1000).toFixed(1)} s`);
    } catch (erro) {
      const mensagem = mensagemDeErro(erro);
      if (!(erro instanceof ErroJob) && !(erro instanceof HttpException))
        console.error(`[jobs] ${r.tipo} ${r.id} falhou:`, (erro as Error)?.stack ?? erro);
      await banco.comTenant(r.tenant_id, async (c) => {
        await c.query(
          "UPDATE jobs SET status = 'falhou', erro = $2, concluido_em = now(), atualizado_em = now() WHERE id = $1",
          [r.id, mensagem],
        );
        await auditar(c, {
          tenantId: r.tenant_id,
          usuarioId: job.criado_por,
          acao: 'job.falhou',
          entidade: 'job',
          entidadeId: r.id,
          metadados: { tipo: r.tipo, erro: mensagem },
        });
      });
    }
  }

  private async processar(
    r: Reserva,
    s: SessaoAtual,
    entrada: Record<string, unknown>,
    acaoId: string | null,
    progresso: Progresso,
  ): Promise<unknown> {
    switch (r.tipo) {
      case 'snapshot':
        return this.dados.criarSnapshot(
          s,
          String(entrada.segmentoId),
          {
            parametros: (entrada.parametros ?? {}) as Record<string, string | number | boolean | null>,
            versao: entrada.versao as number | undefined,
          },
          null,
          { acaoId, progresso },
        );
      case 'qualidade':
        return (await gerarMailing(this.d, s, acaoId!, { gravar: false, jobId: r.id, progresso })).qualidade;
      case 'exportacao': {
        const m = await gerarMailing(this.d, s, acaoId!, { gravar: true, jobId: r.id, progresso });
        return { exportacaoId: m.exportacaoId, qualidade: m.qualidade };
      }
      case 'retorno':
        return processarRetorno(this.d, s, String(entrada.retornoId), progresso);
      default:
        throw new ErroJob(`Tipo de job desconhecido: ${String(r.tipo)}`);
    }
  }

  /**
   * Manutenção periódica: encerra jobs abandonados e remove os arquivos de mailing vencidos
   * (doc 05 §4: "disponível por tempo limitado e depois é removido; só o manifesto é mantido").
   */
  async manutencao(): Promise<{ abandonados: number; expirados: number; blacklists: number }> {
    const banco = this.d.banco;
    const abandonados =
      (await banco.pool.query<{ n: number }>('SELECT jobs_encerrar_abandonados() AS n')).rows[0]?.n ?? 0;
    const vencidos = (
      await banco.pool.query<{ id: string; tenant_id: string }>(
        'SELECT id, tenant_id FROM exportacoes_expiradas(100)',
      )
    ).rows;
    for (const v of vencidos) {
      const chaves = await banco.comTenant(v.tenant_id, async (c) => {
        const e = (
          await c.query<{
            arquivos: { chave: string | null }[];
            excecoes: { chave: string | null };
            ficha: { dados: unknown; arquivo: { chave: string | null } } | null;
          }>(
            "SELECT arquivos, excecoes, ficha FROM action_exports WHERE id = $1 AND status = 'pronta' FOR UPDATE",
            [v.id],
          )
        ).rows[0];
        if (!e) return [];
        const semChave = <T extends { chave: string | null }>(a: T) => ({ ...a, chave: null });
        await c.query(
          "UPDATE action_exports SET status = 'expirada', removido_em = now(), arquivos = $2, excecoes = $3, ficha = $4 WHERE id = $1",
          [
            v.id,
            JSON.stringify(e.arquivos.map(semChave)),
            JSON.stringify(semChave(e.excecoes)),
            e.ficha ? JSON.stringify({ ...e.ficha, arquivo: semChave(e.ficha.arquivo) }) : null,
          ],
        );
        await auditar(c, {
          tenantId: v.tenant_id,
          usuarioId: null,
          acao: 'exportacao.arquivos_removidos',
          entidade: 'action_export',
          entidadeId: v.id,
        });
        return [...e.arquivos.map((a) => a.chave), e.excecoes.chave, e.ficha?.arquivo.chave].filter(
          (x): x is string => Boolean(x),
        );
      });
      for (const chave of chaves)
        await this.d.armazenamento.remover(v.tenant_id, chave).catch(() => undefined);
    }
    // Arquivo de blacklist (telefone;cpf) do retorno: mesmo prazo dos arquivos de mailing.
    const blacklists = (
      await banco.pool.query<{ id: string; tenant_id: string }>(
        'SELECT id, tenant_id FROM retornos_blacklist_expirados(100)',
      )
    ).rows;
    for (const b of blacklists) {
      const chave = await banco.comTenant(b.tenant_id, async (c) => {
        const r = (
          await c.query<{ blacklist: { chave: string | null } }>(
            'SELECT blacklist FROM retornos WHERE id = $1 FOR UPDATE',
            [b.id],
          )
        ).rows[0];
        if (!r?.blacklist?.chave) return null;
        await c.query('UPDATE retornos SET blacklist = $2 WHERE id = $1', [
          b.id,
          JSON.stringify({ ...r.blacklist, chave: null }),
        ]);
        return r.blacklist.chave;
      });
      if (chave) await this.d.armazenamento.remover(b.tenant_id, chave).catch(() => undefined);
    }
    return { abandonados, expirados: vencidos.length, blacklists: blacklists.length };
  }
}
