/** Nomes de fila centralizados. Mailing, render e retorno entram nas próximas fases. */
export const FILAS = {
  sistema: 'sistema',
} as const;

export type JobSistema = { tipo: 'ping'; enviadoEm: string };
export type ResultadoSistema = { pong: true; recebidoEm: string; latenciaMs: number };
