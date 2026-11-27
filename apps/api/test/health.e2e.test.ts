import 'reflect-metadata';
import { SaudeApi } from '@crm/contracts';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { AppModule } from '../src/app.module.js';

let app: INestApplication;

beforeAll(async () => {
  process.env.DATABASE_URL = inject('urlApp');
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication({ logger: false });
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

describe('GET /health (api → banco)', () => {
  it('responde 200 com banco ok e RLS ativo, no formato do contrato', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    const corpo = SaudeApi.parse(res.body);
    expect(corpo.status).toBe('ok');
    expect(corpo.banco).toMatchObject({ status: 'ok', rlsAtivo: true });
    expect(corpo.banco.latenciaMs).toBeGreaterThanOrEqual(0);
  });
});
