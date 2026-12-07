// Worker: executa os jobs da plataforma (público, conferência, arquivo do Kolmeya e retorno).
// Fila única no PostgreSQL: o estado de cada job vive na tabela jobs e a reserva usa
// FOR UPDATE SKIP LOCKED (jobs_reservar), então vários workers podem rodar juntos sem pegar o mesmo job.
// Redis/BullMQ saiu na S0 do plano SMS (docs/14): o caminho nunca tinha sido testado e não é preciso no volume atual.
import { repetir } from './ciclo.js';

type ModuloJobs = typeof import('@crm/api/jobs');

if (!process.env.DATABASE_URL) {
  console.error('[worker] DATABASE_URL não definido (papel crm_app). Sem ele não há jobs para executar.');
  process.exit(1);
}

let jobs: ReturnType<ModuloJobs['criarExecutorJobs']>;
try {
  const mod: ModuloJobs = await import('@crm/api/jobs');
  jobs = mod.criarExecutorJobs(process.env);
} catch (erro) {
  console.error(`[worker] não consegui preparar os jobs: ${(erro as Error).message}`);
  process.exit(1);
}

console.info('[worker] fila no PostgreSQL: consulta à tabela jobs a cada segundo.');

const paradas: (() => void)[] = [
  repetir('jobs', 1000, () => jobs.executor.rodarPendentes(5)),
  // Sinal de vida a cada 5 s: sem ele por 30 s, a tela mostra "Processamento parado".
  repetir('sinal de vida', 5_000, () => jobs.executor.sinal()),
  // Manutenção: jobs abandonados e arquivos vencidos (doc 05 §4).
  repetir('manutenção', 60_000, async () => {
    const r = await jobs.executor.manutencao();
    if (r.abandonados || r.expirados) {
      console.info(`[worker] manutenção: ${r.abandonados} job(s) abandonado(s), ${r.expirados} exportação(ões) com arquivos removidos`);
    }
  }),
];

const encerrar = async () => {
  paradas.forEach((p) => p());
  await jobs.fechar();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
