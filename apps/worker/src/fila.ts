// Abstração de fila: BullMQ (Redis) quando REDIS_URL existe; em memória no desenvolvimento sem Redis.
//
// LIMITE da fila em memória: ela só existe DENTRO de um processo. Um job enfileirado pela API
// não chega ao worker, e jobs pendentes somem se o processo reiniciar. Serve para desenvolver e
// testar processadores; produção exige REDIS_URL (o worker se recusa a subir sem ele).

export type Processador<T, R> = (dados: T) => Promise<R> | R;

export interface EventosFila<T, R> {
  concluido?: (id: string, resultado: R) => void;
  falhou?: (id: string, erro: Error, dados: T) => void;
}

export interface Fila<T> {
  readonly descricao: string;
  adicionar(dados: T): Promise<string>;
  fechar(): Promise<void>;
}

/** Fila FIFO em memória com concorrência limitada. Um job que falha não interrompe os outros. */
export class FilaMemoria<T, R> implements Fila<T> {
  readonly descricao: string;
  private readonly pendentes: { id: string; dados: T }[] = [];
  private emExecucao = 0;
  private sequencia = 0;
  private fechada = false;
  private ociosa: (() => void)[] = [];

  constructor(
    nome: string,
    private readonly processar: Processador<T, R>,
    private readonly opcoes: { concorrencia?: number } & EventosFila<T, R> = {},
  ) {
    this.descricao = `memória (fila "${nome}", só neste processo)`;
  }

  private get concorrencia() {
    return Math.max(1, this.opcoes.concorrencia ?? 1);
  }

  async adicionar(dados: T): Promise<string> {
    if (this.fechada) throw new Error('Fila fechada: não aceita novos jobs.');
    const id = String(++this.sequencia);
    this.pendentes.push({ id, dados });
    queueMicrotask(() => this.bombear());
    return id;
  }

  private bombear() {
    while (!this.fechada && this.emExecucao < this.concorrencia && this.pendentes.length) {
      const job = this.pendentes.shift()!;
      this.emExecucao++;
      void this.executar(job);
    }
    if (this.emExecucao === 0 && this.pendentes.length === 0) this.ociosa.splice(0).forEach((f) => f());
  }

  private async executar({ id, dados }: { id: string; dados: T }) {
    try {
      const resultado = await this.processar(dados);
      this.opcoes.concluido?.(id, resultado);
    } catch (e) {
      this.opcoes.falhou?.(id, e instanceof Error ? e : new Error(String(e)), dados);
    } finally {
      this.emExecucao--;
      this.bombear();
    }
  }

  /** Resolve quando não houver job pendente nem em execução (útil em testes). */
  aguardarOciosa(): Promise<void> {
    if (this.emExecucao === 0 && this.pendentes.length === 0) return Promise.resolve();
    return new Promise((r) => this.ociosa.push(r));
  }

  /** Para de iniciar jobs novos; espera os que já estão rodando. Pendentes são descartados. */
  async fechar(): Promise<void> {
    this.fechada = true;
    this.pendentes.length = 0;
    if (this.emExecucao > 0) await new Promise<void>((r) => this.ociosa.push(r));
  }
}

/** Decide o modo de fila pelo ambiente. Produção sem Redis é erro de configuração. */
export function escolherModoFila(env: NodeJS.ProcessEnv): { modo: 'redis'; url: string } | { modo: 'memoria' } {
  const url = env.REDIS_URL?.trim();
  if (url) return { modo: 'redis', url };
  if (env.NODE_ENV === 'production') {
    throw new Error('REDIS_URL é obrigatório em produção (a fila em memória não atravessa processos e perde jobs ao reiniciar).');
  }
  return { modo: 'memoria' };
}
