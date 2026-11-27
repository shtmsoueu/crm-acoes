import { describe, expect, it } from 'vitest';
import { escolherModoFila, FilaMemoria } from '../src/fila.js';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('escolherModoFila', () => {
  it('com REDIS_URL usa Redis', () => {
    expect(escolherModoFila({ REDIS_URL: 'redis://localhost:6379' })).toEqual({ modo: 'redis', url: 'redis://localhost:6379' });
  });

  it('sem REDIS_URL em desenvolvimento usa memória (vazio também conta como ausente)', () => {
    expect(escolherModoFila({})).toEqual({ modo: 'memoria' });
    expect(escolherModoFila({ REDIS_URL: '  ', NODE_ENV: 'development' })).toEqual({ modo: 'memoria' });
  });

  it('sem REDIS_URL em produção é erro de configuração', () => {
    expect(() => escolherModoFila({ NODE_ENV: 'production' })).toThrow(/REDIS_URL é obrigatório em produção/);
  });
});

describe('FilaMemoria', () => {
  it('processa na ordem de chegada (concorrência 1)', async () => {
    const feitos: number[] = [];
    const fila = new FilaMemoria<number, void>('teste', async (n) => {
      await esperar(5 - n); // o primeiro demora mais: a ordem vem da fila, não do acaso
      feitos.push(n);
    });
    for (const n of [1, 2, 3, 4]) await fila.adicionar(n);
    await fila.aguardarOciosa();
    expect(feitos).toEqual([1, 2, 3, 4]);
  });

  it('respeita a concorrência máxima', async () => {
    let agora = 0;
    let pico = 0;
    const fila = new FilaMemoria<number, void>(
      'teste',
      async () => {
        agora++;
        pico = Math.max(pico, agora);
        await esperar(10);
        agora--;
      },
      { concorrencia: 3 },
    );
    for (let i = 0; i < 10; i++) await fila.adicionar(i);
    await fila.aguardarOciosa();
    expect(pico).toBe(3);
  });

  it('um job que falha não para a fila e é reportado', async () => {
    const ok: string[] = [];
    const falhas: string[] = [];
    const fila = new FilaMemoria<string, string>(
      'teste',
      (s) => {
        if (s === 'ruim') throw new Error('falha fictícia');
        return s.toUpperCase();
      },
      { concluido: (_id, r) => ok.push(r), falhou: (_id, e, dados) => falhas.push(`${dados}: ${e.message}`) },
    );
    for (const s of ['a', 'ruim', 'b']) await fila.adicionar(s);
    await fila.aguardarOciosa();
    expect(ok).toEqual(['A', 'B']);
    expect(falhas).toEqual(['ruim: falha fictícia']);
  });

  it('fechar espera o job em andamento, descarta os pendentes e recusa novos', async () => {
    const feitos: number[] = [];
    const fila = new FilaMemoria<number, void>('teste', async (n) => {
      await esperar(20);
      feitos.push(n);
    });
    await fila.adicionar(1);
    await fila.adicionar(2);
    await esperar(1); // o 1 já começou
    await fila.fechar();
    expect(feitos).toEqual([1]);
    await expect(fila.adicionar(3)).rejects.toThrow(/fechada/);
  });
});
