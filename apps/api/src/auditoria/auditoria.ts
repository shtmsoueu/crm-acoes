import type pg from 'pg';
import { mascararCpfCnpj } from '@crm/contracts';

export interface EventoAuditoria {
  tenantId: string;
  usuarioId: string | null;
  acao: string;
  entidade: string;
  entidadeId?: string | null;
  ip?: string | null;
  metadados?: Record<string, unknown>;
}

const CPF_CNPJ_SOLTO = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;

/** Mascara qualquer coisa com cara de CPF/CNPJ em texto livre (regra 9: nunca completo em log). */
export function redigir(texto: string): string {
  return texto.replace(CPF_CNPJ_SOLTO, (m) => mascararCpfCnpj(m));
}

function redigirValor(v: unknown): unknown {
  if (typeof v === 'string') return redigir(v);
  if (Array.isArray(v)) return v.map(redigirValor);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redigirValor(x)]));
  return v;
}

/**
 * Log de auditoria imutável (audit_logs é append-only por trigger).
 * Grava na MESMA transação da operação auditada: se a operação desfizer, o log também.
 */
export async function auditar(cliente: pg.PoolClient | pg.Client, e: EventoAuditoria): Promise<void> {
  await cliente.query(
    `INSERT INTO audit_logs (tenant_id, user_id, acao, entidade, entidade_id, ip, metadados)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [e.tenantId, e.usuarioId, e.acao, e.entidade, e.entidadeId ?? null, e.ip ?? null, JSON.stringify(redigirValor(e.metadados ?? {}))],
  );
}
