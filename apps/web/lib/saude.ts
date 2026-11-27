import { SaudeApi, type SaudePontaAPonta } from '@crm/contracts';

const API_URL = process.env.API_URL ?? 'http://localhost:3001';

/** Health-check ponta a ponta: web → api → banco. Roda só no servidor (API_URL não vai ao browser). */
export async function obterSaude(): Promise<SaudePontaAPonta> {
  try {
    const res = await fetch(`${API_URL}/health`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    const api = SaudeApi.parse(await res.json());
    return { servico: 'web', status: api.status, api };
  } catch (erro) {
    console.error('[web] health da API falhou:', (erro as Error).message);
    return { servico: 'web', status: 'fora', api: null, erro: 'API indisponível' };
  }
}
