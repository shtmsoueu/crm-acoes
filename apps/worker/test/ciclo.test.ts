import { describe, expect, it } from 'vitest';
import { repetir } from '../src/ciclo.js';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('repetir', () => {
  it('não sobrepõe execuções e para quando pedido', async () => {
    let emCurso = 0;
    let maximo = 0;
    let rodadas = 0;
    const parar = repetir('teste', 1, async () => {
      emCurso++;
      maximo = Math.max(maximo, emCurso);
      await esperar(10);
      rodadas++;
      emCurso--;
    });
    await esperar(80);
    parar();
    const feitas = rodadas;
    await esperar(40);
    expect(maximo).toBe(1);
    expect(feitas).toBeGreaterThan(2);
    expect(rodadas - feitas).toBeLessThanOrEqual(1);
  });

  it('erro não derruba o ciclo e só é registrado quando muda', async () => {
    const logs: string[] = [];
    let n = 0;
    const parar = repetir(
      'teste',
      1,
      async () => {
        n++;
        throw new Error('fora do ar');
      },
      (m) => logs.push(m),
    );
    await esperar(40);
    parar();
    expect(n).toBeGreaterThan(2);
    expect(logs).toEqual(['[worker] teste: fora do ar']);
  });
});
