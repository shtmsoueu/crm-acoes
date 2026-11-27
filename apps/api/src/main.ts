import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function iniciar() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  const porta = Number(process.env.PORT ?? 3001);
  await app.listen(porta);
  console.info(`[api] ouvindo em http://localhost:${porta}`);
}

void iniciar();
