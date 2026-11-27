import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Cifra } from '../seguranca/cifra.js';

/** Armazenamento de arquivos enviados (CSV/XLSX), sempre cifrado em repouso com AAD do tenant. */
export interface Armazenamento {
  gravar(tenantId: string, chave: string, conteudo: Buffer): Promise<void>;
  ler(tenantId: string, chave: string): Promise<Buffer>;
  remover(tenantId: string, chave: string): Promise<void>;
}

/** Disco local (dev/MVP). TODO(infra): objeto em S3 com SSE-KMS (doc 08 §1). */
export class ArmazenamentoLocal implements Armazenamento {
  constructor(
    private readonly raiz: string,
    private readonly cifra: Cifra,
  ) {}

  private caminho(tenantId: string, chave: string): string {
    if (!/^[0-9a-f-]{36}$/.test(tenantId) || !/^[0-9a-zA-Z._-]{1,100}$/.test(chave)) throw new Error('Chave de arquivo inválida.');
    const p = resolve(join(this.raiz, tenantId, chave));
    if (!p.startsWith(resolve(this.raiz) + sep)) throw new Error('Chave de arquivo inválida.');
    return p;
  }

  async gravar(tenantId: string, chave: string, conteudo: Buffer): Promise<void> {
    const p = this.caminho(tenantId, chave);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, this.cifra.cifrar(tenantId, conteudo));
  }

  async ler(tenantId: string, chave: string): Promise<Buffer> {
    return this.cifra.decifrar(tenantId, await readFile(this.caminho(tenantId, chave)));
  }

  async remover(tenantId: string, chave: string): Promise<void> {
    await rm(this.caminho(tenantId, chave), { force: true });
  }
}
