import { z } from 'zod';

export const StatusSaude = z.enum(['ok', 'degradado', 'fora']);
export type StatusSaude = z.infer<typeof StatusSaude>;

/** Resposta de GET /health da API. */
export const SaudeApi = z.object({
  servico: z.literal('api'),
  status: StatusSaude,
  versao: z.string(),
  horario: z.iso.datetime(),
  banco: z.object({
    status: StatusSaude,
    latenciaMs: z.number().nonnegative().nullable(),
    /** true quando tenants, users e audit_logs estão com RLS habilitado e forçado. */
    rlsAtivo: z.boolean().nullable(),
    erro: z.string().optional(),
  }),
});
export type SaudeApi = z.infer<typeof SaudeApi>;

/** Resposta de GET /api/health do web (web → api → banco). */
export const SaudePontaAPonta = z.object({
  servico: z.literal('web'),
  status: StatusSaude,
  api: SaudeApi.nullable(),
  erro: z.string().optional(),
});
export type SaudePontaAPonta = z.infer<typeof SaudePontaAPonta>;
