import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const VERSAO = 1;

/**
 * Cifra simétrica AES-256-GCM com o tenant como dado autenticado (AAD): um valor cifrado
 * de um tenant não decifra em outro. Formato: [versão 1B][iv 12B][tag 16B][dados].
 * TODO(confirmar-doc-oficial): trocar a chave em variável de ambiente por KMS/Vault (doc 02 §2.3).
 */
export class Cifra {
  constructor(
    private readonly chave: Buffer,
    private readonly chaveHash: Buffer,
  ) {
    if (chave.length !== 32) throw new Error('A chave de cifra precisa de 32 bytes.');
  }

  cifrar(tenantId: string, dados: Buffer | string): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.chave, iv);
    c.setAAD(Buffer.from(tenantId));
    const corpo = Buffer.concat([c.update(typeof dados === 'string' ? Buffer.from(dados, 'utf8') : dados), c.final()]);
    return Buffer.concat([Buffer.from([VERSAO]), iv, c.getAuthTag(), corpo]);
  }

  decifrar(tenantId: string, pacote: Buffer): Buffer {
    if (pacote[0] !== VERSAO) throw new Error('Formato de cifra desconhecido.');
    const iv = pacote.subarray(1, 13);
    const tag = pacote.subarray(13, 29);
    const d = createDecipheriv('aes-256-gcm', this.chave, iv);
    d.setAAD(Buffer.from(tenantId));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(pacote.subarray(29)), d.final()]);
  }

  cifrarJson(tenantId: string, valor: unknown): Buffer {
    return this.cifrar(tenantId, JSON.stringify(valor));
  }

  decifrarJson<T>(tenantId: string, pacote: Buffer): T {
    return JSON.parse(this.decifrar(tenantId, pacote).toString('utf8')) as T;
  }

  /**
   * HMAC-SHA256 com chave secreta e escopo de tenant, para dedupe e busca de CPF/telefone/e-mail.
   * SHA-256 puro de CPF é reversível por força bruta (~10⁹ valores); HMAC com chave não é.
   */
  hashDocumento(tenantId: string, tipo: 'documento' | 'telefone' | 'email', valor: string): Buffer {
    return createHmac('sha256', this.chaveHash).update(`${tenantId}\u0000${tipo}\u0000${valor}`).digest();
  }

  /** Chave própria das URLs assinadas, derivada da chave de cifra (trocar a cifra invalida os links). */
  private get chaveUrl(): Buffer {
    return createHmac('sha256', this.chave).update('crm:url-assinada:v1').digest();
  }

  /** Assinatura HMAC-SHA256 (base64url) de uma URL de download. */
  assinarUrl(conteudo: string): string {
    return createHmac('sha256', this.chaveUrl).update(conteudo).digest('base64url');
  }

  conferirUrl(conteudo: string, assinatura: string): boolean {
    return iguaisTempoConstante(Buffer.from(this.assinarUrl(conteudo)), Buffer.from(assinatura));
  }
}

/** Token aleatório para links e refresh (256 bits, base64url). */
export function gerarToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Hash de token de alta entropia: SHA-256 basta (não é senha). */
export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export function iguaisTempoConstante(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
