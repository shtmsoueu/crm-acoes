import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { FILAS, type JobSistema } from './filas.js';
import { processarSistema } from './processadores.js';

const urlRedis = process.env.REDIS_URL ?? 'redis://localhost:6379';
const hostRedis = new URL(urlRedis).host; // só host:porta no log, nunca a senha

// BullMQ 6: o cliente ioredis é criado aqui (maxRetriesPerRequest null é exigido pelo Worker).
const conexao = new Redis(urlRedis, {
  maxRetriesPerRequest: null,
  retryStrategy: (tentativa) => Math.min(tentativa * 500, 10_000),
});

const worker = new Worker<JobSistema>(FILAS.sistema, async (job) => processarSistema(job.data), {
  connection: conexao,
  concurrency: 4,
});

// Loga só mudança de erro, para não inundar o terminal quando o Redis está fora.
// (No Windows, conexão recusada chega como AggregateError com message vazia: usa o code.)
let ultimoErro: string | null = null;
const logarErro = (erro: Error & { code?: string }) => {
  const descricao = erro.message || erro.code || erro.name;
  if (descricao === ultimoErro) return;
  ultimoErro = descricao;
  console.error(`[worker] Redis em ${hostRedis} indisponível: ${descricao} (tentando reconectar)`);
};
conexao.on('error', logarErro);
worker.on('error', logarErro);
worker.on('ready', () => {
  ultimoErro = null;
  console.info(`[worker] conectado ao Redis em ${hostRedis}, fila "${FILAS.sistema}"`);
});
worker.on('failed', (job, erro) => console.error(`[worker] job ${job?.id} falhou: ${erro.message}`));

const encerrar = async () => {
  await worker.close();
  await conexao.quit().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
