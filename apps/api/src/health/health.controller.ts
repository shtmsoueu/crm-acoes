import { Controller, Get, HttpCode, Inject, Res } from '@nestjs/common';
import { Publico } from '../comum/http.js';
import type { SaudeApi } from '@crm/contracts';
import type { Response } from 'express';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';

/** Sem estas, as migrations nem rodaram: RLS "ativo" sobre zero tabelas não conta. */
const TABELAS_MINIMAS = ['tenants', 'users', 'audit_logs'];
const VERSAO = process.env.npm_package_version ?? '0.1.0';

@Publico()
@Controller('health')
export class HealthController {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  @Get()
  @HttpCode(200)
  async verificar(@Res({ passthrough: true }) res: Response): Promise<SaudeApi> {
    const inicio = performance.now();
    let banco: SaudeApi['banco'];
    try {
      // RLS só protege se: (1) toda tabela com tenant_id (e tenants) tem RLS habilitado E forçado, e
      // (2) o papel conectado não é superusuário nem tem BYPASSRLS — esses ignoram até o FORCE, sem erro.
      const { rows } = await this.banco.consultaTecnica<{ tabelas: number; desprotegidas: number; privilegiado: boolean }>(
        `WITH alvo AS (
           SELECT c.relrowsecurity AND c.relforcerowsecurity AS ok
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'
              AND (c.relname = 'tenants' OR EXISTS (
                    SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)))
         SELECT (SELECT count(*)::int FROM alvo) AS tabelas,
                (SELECT count(*)::int FROM alvo WHERE NOT ok) AS desprotegidas,
                (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS privilegiado`,
      );
      const r = rows[0];
      const rlsAtivo = !!r && r.tabelas >= TABELAS_MINIMAS.length && r.desprotegidas === 0 && !r.privilegiado;
      banco = {
        status: rlsAtivo ? 'ok' : 'degradado',
        latenciaMs: Math.round((performance.now() - inicio) * 10) / 10,
        rlsAtivo,
      };
    } catch (erro) {
      // Mensagem genérica: nunca devolver detalhes de conexão/credencial ao cliente.
      banco = { status: 'fora', latenciaMs: null, rlsAtivo: null, erro: 'banco indisponível' };
      console.error('[health] falha no banco:', (erro as Error).message);
    }
    const status = banco.status === 'ok' ? 'ok' : banco.status === 'degradado' ? 'degradado' : 'fora';
    if (status !== 'ok') res.status(503);
    return { servico: 'api', status, versao: VERSAO, horario: new Date().toISOString(), banco };
  }
}
