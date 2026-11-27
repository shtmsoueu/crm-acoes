import type { JobSistema, ResultadoSistema } from './filas.js';

/** Processador da fila "sistema": prova de vida do worker (health-check da fila). */
export function processarSistema(dados: JobSistema, agora: () => Date = () => new Date()): ResultadoSistema {
  if (dados.tipo !== 'ping') throw new Error(`Job de sistema desconhecido: ${String((dados as { tipo: unknown }).tipo)}`);
  const recebido = agora();
  return {
    pong: true,
    recebidoEm: recebido.toISOString(),
    latenciaMs: Math.max(0, recebido.getTime() - new Date(dados.enviadoEm).getTime()),
  };
}
