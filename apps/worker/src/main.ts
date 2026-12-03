import { repetir } from './ciclo.js';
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

// ---------------------------------------------------------------------------
// Jobs da plataforma (snapshot, qualidade do lote, exportação de mailing, retorno).
// O estado de cada job vive na tabela jobs; o executor vem da API (@crm/api/jobs).
// ---------------------------------------------------------------------------
type ModuloJobs = typeof import('@crm/api/jobs');
let jobs: ReturnType<ModuloJobs['criarExecutorJobs']> | null = null;
let filaJobs = 'jobs';
if (process.env.DATABASE_URL) {
  try {
    const mod: ModuloJobs = await import('@crm/api/jobs');
    jobs = mod.criarExecutorJobs(process.env);
    filaJobs = mod.FILA_JOBS;
  } catch (erro) {
    console.error(`[worker] não consegui preparar os jobs: ${(erro as Error).message}`);
    process.exit(1);
  }
} else {
  console.warn('[worker] sem DATABASE_URL: jobs (snapshot, mailing, retorno) desligados. Defina DATABASE_URL (papel crm_app).');
}

const paradas: (() => void)[] = [];
let fechar: () => Promise<void>;

if (modo.modo === 'memoria') {
  // Desenvolvimento sem Redis: processa no próprio processo e faz um ping para provar que a fila anda.
  const fila = new FilaMemoria<JobSistema, ResultadoSistema>(FILAS.sistema, (job) => processarSistema(job), {
    concorrencia: 4,
    concluido: (id, r) => console.info(`[worker] job ${id} ok (pong em ${r.latenciaMs} ms)`),
    falhou: (id, erro) => console.error(`[worker] job ${id} falhou: ${erro.message}`),
  });
  console.info(`[worker] sem REDIS_URL: usando fila em ${fila.descricao}. Jobs da plataforma: consulta à tabela jobs a cada segundo.`);
  void fila.adicionar({ tipo: 'ping', enviadoEm: new Date().toISOString() });
  if (jobs) paradas.push(repetir('jobs', 1000, () => jobs!.executor.rodarPendentes(5)));
  fechar = () => fila.fechar();
} else {
  // BullMQ e ioredis só são carregados quando há Redis.
  const { Worker } = await import('bullmq');
  const { Redis } = await import('ioredis');
  const hostRedis = new URL(modo.url).host; // só host:porta no log, nunca a senha

  // BullMQ 6: o cliente ioredis é criado aqui (maxRetriesPerRequest null é exigido pelo Worker).
  const novaConexao = () =>
    new Redis(modo.url, {
      maxRetriesPerRequest: null,
      retryStrategy: (tentativa) => Math.min(tentativa * 500, 10_000),
    });
  const conexao = novaConexao();
  const worker = new Worker<JobSistema>(FILAS.sistema, async (job) => processarSistema(job.data), {
    connection: conexao,
    concurrency: 4,
  });
  const conexaoJobs = jobs ? novaConexao() : null;
  const workerJobs =
    jobs && conexaoJobs
      ? new Worker<{ jobId: string }>(filaJobs, async (job) => jobs!.executor.executarPorId(job.data.jobId), { connection: conexaoJobs, concurrency: 2 })
      : null;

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
  conexaoJobs?.on('error', logarErro);
  workerJobs?.on('error', logarErro);
  worker.on('ready', () => {
    ultimoErro = null;
    console.info(`[worker] conectado ao Redis em ${hostRedis}, filas "${FILAS.sistema}"${workerJobs ? ` e "${filaJobs}"` : ''}`);
  });
  worker.on('failed', (job, erro) => console.error(`[worker] job ${job?.id} falhou: ${erro.message}`));
  // Rede de segurança: job que ficou pendente na tabela (Redis fora quando a API enfileirou) é pego aqui.
  if (jobs) paradas.push(repetir('varredura de jobs', 30_000, () => jobs!.executor.rodarPendentes(5)));
  fechar = async () => {
    await workerJobs?.close();
    await worker.close();
    await conexaoJobs?.quit().catch(() => undefined);
    await conexao.quit().catch(() => undefined);
  };
}

// Sinal de vida a cada 5 s: sem ele por 30 s, a tela mostra "Processamento parado".
if (jobs) paradas.push(repetir('sinal de vida', 5_000, () => jobs!.executor.sinal()));

// Manutenção: jobs abandonados e arquivos de mailing vencidos (doc 05 §4).
if (jobs) {
  paradas.push(
    repetir('manutenção', 60_000, async () => {
      const r = await jobs!.executor.manutencao();
      if (r.abandonados || r.expirados) console.info(`[worker] manutenção: ${r.abandonados} job(s) abandonado(s), ${r.expirados} exportação(ões) com arquivos removidos`);
    }),
  );
}

const encerrar = async () => {
  paradas.forEach((p) => p());
  await fechar();
  await jobs?.fechar();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
