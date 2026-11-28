import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configurarApp } from './configurar.js';

async function iniciar() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  configurarApp(app);
  app.enableShutdownHooks();
  const porta = Number(process.env.PORT ?? 3001);
  // HOST restringe a interface (no servidor, 127.0.0.1: só o web, na mesma máquina, alcança a API).
  // Sem HOST, o padrão do Node: todas as interfaces.
  const host = process.env.HOST?.trim();
  if (host) await app.listen(porta, host);
  else await app.listen(porta);
  console.info(`[api] ouvindo em http://${host || 'localhost'}:${porta}`);
}

void iniciar();
