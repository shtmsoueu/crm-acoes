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

describe('papel do DATABASE_URL (regra 1)', () => {
  it('a API se recusa a subir conectada como superusuário/BYPASSRLS, sem vazar a senha', async () => {
    const original = process.env.DATABASE_URL;
    const urlAdmin = inject('urlAdmin');
    process.env.DATABASE_URL = urlAdmin;
    try {
      const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
      const errada = modulo.createNestApplication({ logger: false });
      let erro: Error | undefined;
      try {
        await errada.init();
      } catch (e) {
        erro = e as Error;
      } finally {
        await errada.close().catch(() => undefined);
      }
      expect(erro?.message).toMatch(/superusuário ou tem BYPASSRLS/);
      const alvo = new URL(urlAdmin);
      const usuario = decodeURIComponent(alvo.username);
      const senha = decodeURIComponent(alvo.password);
      // A mensagem cita o papel de propósito. Se a senha for igual ao nome do papel (banco embutido:
      // postgres/postgres), "conter a senha" não prova vazamento: aí conferimos o par usuário:senha.
      if (senha) expect(erro?.message).not.toContain(`${usuario}:${senha}`);
      if (senha && senha !== usuario) expect(erro?.message).not.toContain(senha);
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
});
