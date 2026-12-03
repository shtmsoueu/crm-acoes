// Ciclo de vida da ação: toda mudança de etapa passa por aqui (valida a transição e registra na auditoria).
import { HttpStatus } from '@nestjs/common';
import { podeTransitar, ROTULO_STATUS_ACAO, type StatusAcao } from '@crm/contracts';
import type pg from 'pg';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';

const EVENTO: Partial<Record<StatusAcao, string>> = {
  rascunho: 'acao.alterada',
  pronta: 'acao.pronta',
  arquivo_gerado: 'acao.arquivo_gerado',
  disparada: 'acao.disparada',
  retorno_importado: 'acao.retorno_importado',
  concluida: 'acao.concluida',
  arquivada: 'acao.arquivada',
};

export function transicaoInvalida(de: StatusAcao, para: StatusAcao) {
  return new ErroApi(
    HttpStatus.CONFLICT,
    'transicao_invalida',
    `A ação está em "${ROTULO_STATUS_ACAO[de]}" e não pode ir para "${ROTULO_STATUS_ACAO[para]}".`,
  );
}

/**
 * Muda a etapa. Devolve false (sem erro) quando `seNaoEditadaDesde` não confere: o worker não passa por cima
 * de uma edição feita enquanto processava. Transição fora da tabela = 409.
 */
export async function mudarStatus(
  c: pg.PoolClient,
  s: Pick<SessaoAtual, 'tenantId' | 'usuarioId'>,
  acaoId: string,
  para: StatusAcao,
  o: { ip?: string | null; metadados?: Record<string, unknown>; seNaoEditadaDesde?: Date } = {},
): Promise<boolean> {
  const a = (
    await c.query<{ status: StatusAcao; atualizado_em: Date }>(
      'SELECT status, atualizado_em FROM acoes WHERE id = $1 FOR UPDATE',
      [acaoId],
    )
  ).rows[0];
  if (!a) throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Ação não encontrada.');
  if (o.seNaoEditadaDesde && a.atualizado_em.getTime() !== o.seNaoEditadaDesde.getTime()) return false;
  // Gerar o arquivo de novo mantém a etapa.
  if (a.status === para && para === 'arquivo_gerado') return true;
  if (!podeTransitar(a.status, para)) throw transicaoInvalida(a.status, para);
  // Mudança de etapa não é edição: atualizado_em continua marcando a última edição do conteúdo.
  await c.query('UPDATE acoes SET status = $2 WHERE id = $1', [acaoId, para]);
  await auditar(c, {
    tenantId: s.tenantId,
    usuarioId: s.usuarioId,
    acao: EVENTO[para]!,
    entidade: 'acao',
    entidadeId: acaoId,
    ip: o.ip ?? null,
    metadados: { de: a.status, para, ...(o.metadados ?? {}) },
  });
  return true;
}
