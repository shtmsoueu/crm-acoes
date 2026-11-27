import { Worker } from 'bullmq';
import { FILAS, type JobSistema } from './filas.js';
import { processarSistema } from './processadores.js';

const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
const conexao = { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined };

const worker = new Worker<JobSistema>(FILAS.sistema, async (job) => processarSistema(job.data), {
  connection: conexao,
  concurrency: 4,
});

worker.on('ready', () => console.info(`[worker] conectado ao Redis em ${url.host}, fila "${FILAS.sistema}"`));
worker.on('failed', (job, erro) => console.error(`[worker] job ${job?.id} falhou: ${erro.message}`));
worker.on('error', (erro) => console.error(`[worker] erro: ${erro.message}`));

const encerrar = async () => {
  await worker.close();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
