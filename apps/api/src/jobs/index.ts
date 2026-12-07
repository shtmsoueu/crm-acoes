// Ponto de entrada do worker: `import { criarExecutorJobs } from '@crm/api/jobs'`.
// Monta as dependências a partir do ambiente (as mesmas variáveis da API).
import 'reflect-metadata';
import { LimitesStarter } from '../comum/infra.js';
import { lerConfig } from '../config.js';
import { ArmazenamentoLocal } from '../dados/armazenamento.js';
import { Banco } from '../db/banco.js';
import { Cifra } from '../seguranca/cifra.js';
import { ExecutorJobs } from './executor.js';

export { ExecutorJobs, type DependenciasJobs } from './executor.js';
export { FILA_JOBS } from './despacho.js';

export function criarExecutorJobs(env: NodeJS.ProcessEnv = process.env): {
  executor: ExecutorJobs;
  fechar: () => Promise<void>;
} {
  const url = env.DATABASE_URL;
  if (!url)
    throw new Error(
      'DATABASE_URL não definida: o worker precisa do banco (papel crm_app) para executar os jobs.',
    );
  const config = lerConfig(env);
  // Consultas de gravação em lote do snapshot/mailing levam mais que os 15 s padrão da API.
  const banco = new Banco(url, { max: 6, timeoutConsultaMs: 300_000 });
  const cifra = new Cifra(config.chaveCifra, config.chaveHash);
  const executor = new ExecutorJobs({
    banco,
    cifra,
    config,
    limites: new LimitesStarter(config.LIMITE_LINHAS_PADRAO),
    armazenamento: new ArmazenamentoLocal(config.STORAGE_DIR, cifra),
  });
  return { executor, fechar: () => banco.fechar() };
}
