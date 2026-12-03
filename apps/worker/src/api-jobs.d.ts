// Tipos do executor de jobs que vem da API (apps/api/src/jobs/index.ts). A API compila sem .d.ts;
// este contrato mínimo é tudo o que o worker usa.
declare module '@crm/api/jobs' {
  export interface ExecutorJobs {
    executarPorId(id: string): Promise<boolean>;
    rodarPendentes(maximo?: number): Promise<number>;
    sinal(): Promise<void>;
    manutencao(): Promise<{ abandonados: number; expirados: number; blacklists: number }>;
  }
  export const FILA_JOBS: string;
  export function criarExecutorJobs(env?: NodeJS.ProcessEnv): {
    executor: ExecutorJobs;
    fechar: () => Promise<void>;
  };
}
