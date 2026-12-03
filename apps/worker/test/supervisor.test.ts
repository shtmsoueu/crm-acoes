// Etapa 1, item 13: no dev, o worker que cai volta sozinho. Processo falso, sem esperar de verdade.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supervisionar } from '../scripts/supervisor.mjs';

class Filho extends EventEmitter {
  sinais: string[] = [];
  kill(sinal: string) {
    this.sinais.push(sinal);
    return true;
  }
}

describe('supervisor do worker', () => {
  const filhos: Filho[] = [];
  const iniciar = () => {
    const f = new Filho();
    filhos.push(f);
    return f;
  };
  const novo = () => supervisionar({ iniciar, avisar: () => undefined });

  beforeEach(() => {
    vi.useFakeTimers();
    filhos.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('reinicia quando o processo cai, esperando cada vez mais, até 30 s', () => {
    novo();
    const esperas = [1000, 2000, 4000, 8000, 16000, 30000, 30000];
    for (const [i, espera] of esperas.entries()) {
      filhos[i]!.emit('exit', 1, null);
      vi.advanceTimersByTime(espera - 1);
      expect(filhos).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(filhos).toHaveLength(i + 2);
    }
  });

  it('depois de um minuto no ar, a espera volta para 1 s', () => {
    novo();
    filhos[0]!.emit('exit', 1, null);
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(60_000);
    filhos[1]!.emit('exit', 1, null);
    vi.advanceTimersByTime(1000);
    expect(filhos).toHaveLength(3);
  });

  it('ao encerrar, repassa o sinal e não reinicia', () => {
    const s = novo();
    s.encerrar('SIGTERM');
    expect(filhos[0]!.sinais).toEqual(['SIGTERM']);
    filhos[0]!.emit('exit', null, 'SIGTERM');
    vi.advanceTimersByTime(60_000);
    expect(filhos).toHaveLength(1);
  });
});
