// Transporte dos jobs até o worker. O ESTADO do job vive na tabela jobs (progresso na tela);
// aqui só se avisa o worker de que há trabalho. Em produção o worker consulta a tabela (fila no PostgreSQL);
// nos testes, um despacho em linha roda o executor no mesmo processo.
export interface DespachoJobs {
  readonly descricao: string;
  enviar(jobId: string): Promise<void>;
  fechar(): Promise<void>;
}

/** Nada a enviar: o worker consulta a tabela jobs a cada segundo (FOR UPDATE SKIP LOCKED). */
export class DespachoBanco implements DespachoJobs {
  readonly descricao = 'tabela jobs (o worker consulta o banco)';
  async enviar(): Promise<void> {}
  async fechar(): Promise<void> {}
}
