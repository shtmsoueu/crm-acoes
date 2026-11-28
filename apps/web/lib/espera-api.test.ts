import { describe, expect, it, vi } from 'vitest';
import { apiIndisponivel, buscarAguardandoApi, ErroApiIndisponivel } from './espera-api';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

/** O que o rewrite do Next devolve quando a API não aceita conexão. */
const erroDoProxy = () => new Response('Internal Server Error', { status: 500, headers: { 'content-type': 'text/plain' } });

/** Relógio falso que anda só quando o código "espera". */
function tempoFalso() {
  let agora = 0;
  return {
    relogio: () => agora,
    esperar: vi.fn(async (ms: number) => {
      agora += ms;
    }),
  };
}

describe('apiIndisponivel', () => {
  it('reconhece o 500 em texto puro do proxy do Next e os 502/503/504', () => {
    expect(apiIndisponivel(erroDoProxy())).toBe(true);
    expect(apiIndisponivel(new Response('', { status: 502 }))).toBe(true);
    expect(apiIndisponivel(new Response('', { status: 503 }))).toBe(true);
    expect(apiIndisponivel(new Response('', { status: 504 }))).toBe(true);
  });

  it('não confunde erro da própria API (JSON) com API fora do ar', () => {
    expect(apiIndisponivel(json({ erro: { codigo: 'interno', mensagem: 'x' } }, 500))).toBe(false);
    expect(apiIndisponivel(json({ erro: { codigo: 'nao_encontrado', mensagem: 'x' } }, 404))).toBe(false);
    expect(apiIndisponivel(json({ ok: true }))).toBe(false);
    expect(apiIndisponivel(new Response(null, { status: 401 }))).toBe(false);
  });
});

describe('buscarAguardandoApi', () => {
  it('devolve a primeira resposta quando a API já está no ar', async () => {
    const buscar = vi.fn().mockResolvedValue(json({ ok: true }));
    const r = await buscarAguardandoApi('/x', { method: 'GET' }, { buscar, ...tempoFalso() });
    expect(r.status).toBe(200);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('tenta de novo enquanto a API sobe (rede recusada e 500 do proxy) e devolve quando ela responde', async () => {
    const buscar = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(erroDoProxy())
      .mockResolvedValue(json({ ok: true }));
    const aoAguardar = vi.fn();
    const r = await buscarAguardandoApi('/x', { method: 'GET' }, { buscar, aoAguardar, ...tempoFalso() });
    expect(r.status).toBe(200);
    expect(buscar).toHaveBeenCalledTimes(3);
    expect(aoAguardar).toHaveBeenCalledTimes(1);
  });

  it('desiste ao fim da janela com ErroApiIndisponivel', async () => {
    const buscar = vi.fn().mockResolvedValue(erroDoProxy());
    const t = tempoFalso();
    await expect(buscarAguardandoApi('/x', { method: 'GET' }, { buscar, janelaMs: 3000, intervaloMs: 750, ...t })).rejects.toBeInstanceOf(
      ErroApiIndisponivel,
    );
    // tentativas em 0, 750, 1500, 2250, 3000 ms
    expect(buscar).toHaveBeenCalledTimes(5);
    expect(t.relogio()).toBe(3000);
  });

  it('não repete métodos que mudam dados (POST): devolve a resposta ou o erro de rede na hora', async () => {
    const buscar = vi.fn().mockResolvedValue(erroDoProxy());
    const r = await buscarAguardandoApi('/x', { method: 'POST' }, { buscar, ...tempoFalso() });
    expect(r.status).toBe(500);
    expect(buscar).toHaveBeenCalledTimes(1);

    const falha = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(buscarAguardandoApi('/x', { method: 'POST' }, { buscar: falha, ...tempoFalso() })).rejects.toThrow('fetch failed');
    expect(falha).toHaveBeenCalledTimes(1);
  });

  it('não repete erro de negócio da API (4xx/5xx em JSON)', async () => {
    const buscar = vi.fn().mockResolvedValue(json({ erro: { codigo: 'interno', mensagem: 'x' } }, 500));
    const r = await buscarAguardandoApi('/x', { method: 'GET' }, { buscar, ...tempoFalso() });
    expect(r.status).toBe(500);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('avisa o fim da espera (aoRetomar) mesmo quando desiste', async () => {
    const aoAguardar = vi.fn();
    const aoRetomar = vi.fn();
    const buscar = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(
      buscarAguardandoApi('/x', { method: 'GET' }, { buscar, aoAguardar, aoRetomar, janelaMs: 1000, ...tempoFalso() }),
    ).rejects.toBeInstanceOf(ErroApiIndisponivel);
    expect(aoAguardar).toHaveBeenCalledTimes(1);
    expect(aoRetomar).toHaveBeenCalledTimes(1);
  });
});
