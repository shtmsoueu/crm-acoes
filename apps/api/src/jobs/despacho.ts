// Transporte dos jobs até o worker. O ESTADO do job vive na tabela jobs (progresso na tela);
// aqui só se avisa o worker de que há trabalho.
import type { Queue } from 'bullmq';

export const FILA_JOBS = 'jobs';

export interface DespachoJobs {
  readonly descricao: string;
  enviar(jobId: string): Promise<void>;
  fechar(): Promise<void>;
}

/** Desenvolvimento sem Redis: nada a enviar; o worker consulta a tabela jobs a cada segundo. */
export class DespachoBanco implements DespachoJobs {
  readonly descricao = 'tabela jobs (sem Redis: o worker consulta o banco)';
  async enviar(): Promise<void> {}
  async fechar(): Promise<void> {}
}

/** BullMQ (Redis): o worker recebe o id na hora. O job continua na tabela se o Redis perder a mensagem. */
export class DespachoBullMq implements DespachoJobs {
  readonly descricao: string;
  private constructor(
    private readonly fila: Queue,
    private readonly encerrar: () => Promise<void>,
    host: string,
  ) {
    this.descricao = `BullMQ em ${host}`;
  }

  static async criar(url: string): Promise<DespachoBullMq> {
    const { Queue } = await import('bullmq');
    const { Redis } = await import('ioredis');
    const conexao = new Redis(url, { maxRetriesPerRequest: 3, enableOfflineQueue: false, lazyConnect: true });
    conexao.on('error', () => undefined); // o erro aparece no enviar(); o job fica pendente na tabela
    await conexao.connect().catch(() => undefined);
    const fila = new Queue(FILA_JOBS, { connection: conexao });
    return new DespachoBullMq(
      fila,
      async () => {
        await fila.close();
        await conexao.quit().catch(() => undefined);
      },
      new URL(url).host,
    );
  }

  async enviar(jobId: string): Promise<void> {
    await this.fila.add('executar', { jobId }, { jobId, removeOnComplete: 1000, removeOnFail: 1000 });
  }

  fechar(): Promise<void> {
    return this.encerrar();
  }
}
