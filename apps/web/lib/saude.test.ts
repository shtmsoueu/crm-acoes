import { describe, expect, it, vi } from 'vitest';
import { obterSaude } from './saude';

const corpoApi = (status: 'ok' | 'fora' = 'ok') => ({
  servico: 'api',
  status,
  versao: '0.1.0',
  horario: '2026-01-01T00:00:00.000Z',
  banco: { status, latenciaMs: status === 'ok' ? 2 : null, rlsAtivo: status === 'ok' ? true : null },
});

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

const semEspera = { esperar: async () => undefined };

describe('obterSaude', () => {
  it('devolve ok na primeira tentativa quando a API responde', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(corpoApi()));
    const saude = await obterSaude({ ...semEspera, buscar });
    expect(saude.status).toBe('ok');
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('tenta de novo quando a API ainda está subindo (conexão recusada) e marca ok quando ela responde', async () => {
    const buscar = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValue(resposta(corpoApi()));
    const saude = await obterSaude({ ...semEspera, buscar });
    expect(saude.status).toBe('ok');
    expect(buscar).toHaveBeenCalledTimes(3);
  });

  it('tenta de novo quando a resposta não é o JSON de saúde da API (ex.: 502 de proxy)', async () => {
    const buscar = vi
      .fn()
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValue(resposta(corpoApi()));
    const saude = await obterSaude({ ...semEspera, buscar });
    expect(saude.status).toBe('ok');
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it('não insiste quando a API responde que o banco está fora: devolve o diagnóstico na hora', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(corpoApi('fora'), 503));
    const saude = await obterSaude({ ...semEspera, buscar });
    expect(saude.status).toBe('fora');
    expect(saude.api?.banco.status).toBe('fora');
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('marca a API como indisponível só depois de esgotar a janela de tentativas', async () => {
    let agora = 0;
    const buscar = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const esperar = vi.fn(async (ms: number) => {
      agora += ms;
    });
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const saude = await obterSaude({ buscar, esperar, relogio: () => agora, janelaMs: 5000, intervaloMs: 500 });
    expect(saude).toMatchObject({ servico: 'web', status: 'fora', api: null, erro: 'API indisponível' });
    expect(buscar.mock.calls.length).toBeGreaterThan(5);
    expect(agora).toBeLessThanOrEqual(5000);
    expect(erro).toHaveBeenCalledTimes(1); // um log só, no fim, não um por tentativa
    erro.mockRestore();
  });
});
