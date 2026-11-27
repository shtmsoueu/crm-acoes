import { Controller, Get, HttpCode, Inject, Res } from '@nestjs/common';
import { Publico } from '../comum/http.js';
import type { SaudeApi } from '@crm/contracts';
import type { Response } from 'express';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';

const TABELAS_COM_RLS = ['tenants', 'users', 'audit_logs'];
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
      const { rows } = await this.banco.consultaTecnica<{ protegidas: number }>(
        `SELECT count(*)::int AS protegidas
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = ANY($1)
            AND c.relrowsecurity AND c.relforcerowsecurity`,
        [TABELAS_COM_RLS],
      );
      const rlsAtivo = rows[0]?.protegidas === TABELAS_COM_RLS.length;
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
