import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Ajustes comuns a produção e testes.
 * trust proxy: o web (Next) faz proxy de /api/v1 para a API; o IP real vem em X-Forwarded-For.
 */
export function configurarApp(app: INestApplication): void {
  const express = app as NestExpressApplication;
  express.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  express.disable('x-powered-by');
}
