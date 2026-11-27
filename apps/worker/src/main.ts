import { FILAS, type JobSistema, type ResultadoSistema } from './filas.js';
import { escolherModoFila, FilaMemoria } from './fila.js';
import { processarSistema } from './processadores.js';

let modo: ReturnType<typeof escolherModoFila>;
try {
  modo = escolherModoFila(process.env);
} catch (erro) {
  console.error(`[worker] ${(erro as Error).message}`);
  process.exit(1);
}

let fechar: () => Promise<void>;

if (modo.modo === 'memoria') {
  // Desenvolvimento sem Redis: processa no próprio processo e faz um ping para provar que a fila anda.
  const fila = new FilaMemoria<JobSistema, ResultadoSistema>(FILAS.sistema, (job) => processarSistema(job), {
    concorrencia: 4,
    concluido: (id, r) => console.info(`[worker] job ${id} ok (pong em ${r.latenciaMs} ms)`),
    falhou: (id, erro) => console.error(`[worker] job ${id} falhou: ${erro.message}`),
  });
  console.info(`[worker] sem REDIS_URL: usando fila em ${fila.descricao}. Jobs da API não chegam aqui; para isso, defina REDIS_URL.`);
  void fila.adicionar({ tipo: 'ping', enviadoEm: new Date().toISOString() });
  fechar = () => fila.fechar();
} else {
  // BullMQ e ioredis só são carregados quando há Redis.
  const { Worker } = await import('bullmq');
  const { Redis } = await import('ioredis');
  const hostRedis = new URL(modo.url).host; // só host:porta no log, nunca a senha

  // BullMQ 6: o cliente ioredis é criado aqui (maxRetriesPerRequest null é exigido pelo Worker).
  const conexao = new Redis(modo.url, {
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
  fechar = async () => {
    await worker.close();
    await conexao.quit().catch(() => undefined);
  };
}

const encerrar = async () => {
  await fechar();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
