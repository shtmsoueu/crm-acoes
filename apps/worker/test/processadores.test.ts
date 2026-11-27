import { describe, expect, it } from 'vitest';
import { processarSistema } from '../src/processadores.js';

describe('processarSistema', () => {
  it('responde pong com latência', () => {
    const r = processarSistema({ tipo: 'ping', enviadoEm: '2026-11-27T12:00:00.000Z' }, () => new Date('2026-11-27T12:00:00.250Z'));
    expect(r).toEqual({ pong: true, recebidoEm: '2026-11-27T12:00:00.250Z', latenciaMs: 250 });
  });

  it('recusa job desconhecido', () => {
    expect(() => processarSistema({ tipo: 'outro' } as never)).toThrow(/desconhecido/);
  });
});
