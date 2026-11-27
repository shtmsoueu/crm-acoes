import { describe, expect, it } from 'vitest';
import { SaudeApi, SaudePontaAPonta } from '../src/index';

const api = {
  servico: 'api',
  status: 'ok',
  versao: '0.1.0',
  horario: '2026-11-27T12:00:00.000Z',
  banco: { status: 'ok', latenciaMs: 3, rlsAtivo: true },
};

describe('contratos de saúde', () => {
  it('aceita resposta válida da API', () => {
    expect(SaudeApi.parse(api)).toEqual(api);
  });

  it('rejeita status desconhecido', () => {
    expect(SaudeApi.safeParse({ ...api, status: 'talvez' }).success).toBe(false);
  });

  it('aceita web sem API (API fora)', () => {
    expect(SaudePontaAPonta.parse({ servico: 'web', status: 'fora', api: null, erro: 'ECONNREFUSED' }).api).toBeNull();
  });
});
