import { SaudeApi, type SaudePontaAPonta } from '@crm/contracts';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001';

export interface OpcoesSaude {
  /** Tempo total para a API responder antes de ser marcada como indisponível. Fica abaixo dos 10 s do e2e:health. */
  janelaMs?: number;
  /** Pausa entre tentativas. */
  intervaloMs?: number;
  /** Timeout de cada tentativa. */
  timeoutMs?: number;
  // Injetáveis para teste.
  buscar?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  relogio?: () => number;
}

/**
 * Health-check ponta a ponta: web → api → banco. Roda só no servidor (API_URL não vai ao browser).
 *
 * A API costuma subir depois do web no `pnpm dev`. Por isso, falha de rede ou resposta que não é o JSON de
 * saúde da API gera nova tentativa por alguns segundos antes de marcar "API indisponível". Se a API responde
 * com o JSON de saúde, mesmo dizendo que o banco está fora, o diagnóstico é devolvido na hora: a API está no ar.
 */
export async function obterSaude(opcoes: OpcoesSaude = {}): Promise<SaudePontaAPonta> {
  const {
    janelaMs = 5000,
    intervaloMs = 500,
    timeoutMs = 1500,
    buscar = fetch,
    esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)),
    relogio = Date.now,
  } = opcoes;

  const fim = relogio() + janelaMs;
  let ultimoErro: string;

  for (;;) {
    const restante = fim - relogio();
    try {
      const res = await buscar(`${API_URL}/health`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, restante))),
      });
      const corpo = SaudeApi.safeParse(await res.json().catch(() => null));
      if (corpo.success) return { servico: 'web', status: corpo.data.status, api: corpo.data };
      ultimoErro = `HTTP ${res.status} sem o JSON de saúde da API`;
    } catch (erro) {
      ultimoErro = (erro as Error).message;
    }
    if (fim - relogio() < intervaloMs) break;
    await esperar(intervaloMs);
  }

  console.error(`[web] health da API falhou após ${janelaMs / 1000} s de tentativas:`, ultimoErro);
  return { servico: 'web', status: 'fora', api: null, erro: 'API indisponível' };
}
