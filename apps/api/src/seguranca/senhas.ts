import { createHash } from 'node:crypto';
import { hash, verify, type Algorithm } from '@node-rs/argon2';
import { SENHA_MAXIMO, SENHA_MINIMO } from '@crm/contracts';

/** Argon2id com os parâmetros mínimos recomendados pela OWASP (19 MiB, 2 iterações, 1 via). */
// Algorithm.Argon2id = 2 (const enum não pode ser lido com isolatedModules).
const PARAMETROS = { algorithm: 2 as Algorithm, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function gerarHashSenha(senha: string): Promise<string> {
  return hash(senha, PARAMETROS);
}

export async function conferirSenha(hashArmazenado: string | null, senha: string): Promise<boolean> {
  if (!hashArmazenado) {
    // Mesmo custo de tempo quando não há hash (e-mail inexistente): não revela a conta pelo tempo.
    await verify(HASH_FALSO, senha).catch(() => false);
    return false;
  }
  try {
    return await verify(hashArmazenado, senha);
  } catch {
    return false;
  }
}

// Hash de uma senha aleatória descartada, gerado uma vez por processo.
const HASH_FALSO = await hash(createHash('sha256').update(String(Math.random())).digest('hex'), PARAMETROS);

/** Checagem de senha vazada (doc 01 §2.2). */
export interface VerificadorSenhaVazada {
  vazada(senha: string): Promise<boolean>;
}

/** Lista local mínima de senhas óbvias. Sempre ativa, sem rede. */
const COMUNS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  '1234567891',
  'qwertyuiop',
  'senha12345',
  'senha123456',
  'password123',
  'password1234',
  'iloveyou123',
  'abcdefghij',
  'abc1234567',
  'mudar12345',
  'mudar123456',
  'trocar12345',
  'brasil1234',
  'brasil12345',
  'admin12345',
  'administrador',
  'qwerty12345',
  '1q2w3e4r5t',
  '1qaz2wsx3edc',
  'aaaaaaaaaa',
  '0987654321',
]);

export class ListaLocalSenhas implements VerificadorSenhaVazada {
  async vazada(senha: string): Promise<boolean> {
    const s = senha.toLowerCase();
    return COMUNS.has(s) || /^(.)\1+$/.test(s);
  }
}

/**
 * Pwned Passwords (k-anonymity): só os 5 primeiros caracteres do SHA-1 saem da máquina.
 * GET https://api.pwnedpasswords.com/range/{prefixo} devolve linhas "SUFIXO:CONTAGEM".
 * Falha aberta (indisponível = não vazada) para não travar o cadastro; o erro vai para o log.
 */
export class PwnedPasswords implements VerificadorSenhaVazada {
  constructor(private readonly buscar: typeof fetch = fetch) {}

  async vazada(senha: string): Promise<boolean> {
    const sha1 = createHash('sha1').update(senha).digest('hex').toUpperCase();
    const prefixo = sha1.slice(0, 5);
    const sufixo = sha1.slice(5);
    try {
      const r = await this.buscar(`https://api.pwnedpasswords.com/range/${prefixo}`, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'crm-acoes' },
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const corpo = await r.text();
      return corpo.split('\n').some((linha) => {
        const [s, n] = linha.trim().split(':');
        return s === sufixo && Number(n) > 0;
      });
    } catch (erro) {
      console.warn(`[senhas] checagem de senha vazada indisponível: ${(erro as Error).message}`);
      return false;
    }
  }
}

export class VerificadorComposto implements VerificadorSenhaVazada {
  constructor(private readonly verificadores: VerificadorSenhaVazada[]) {}
  async vazada(senha: string): Promise<boolean> {
    for (const v of this.verificadores) if (await v.vazada(senha)) return true;
    return false;
  }
}

export type ProblemaSenha = 'curta' | 'longa' | 'vazada' | 'igual_email';

export async function avaliarSenha(senha: string, email: string, verificador: VerificadorSenhaVazada): Promise<ProblemaSenha | null> {
  if (senha.length < SENHA_MINIMO) return 'curta';
  if (senha.length > SENHA_MAXIMO) return 'longa';
  if (senha.toLowerCase() === email.toLowerCase() || senha.toLowerCase() === email.split('@')[0]?.toLowerCase()) return 'igual_email';
  if (await verificador.vazada(senha)) return 'vazada';
  return null;
}

export const MENSAGEM_SENHA: Record<ProblemaSenha, string> = {
  curta: `A senha precisa ter pelo menos ${SENHA_MINIMO} caracteres.`,
  longa: `A senha pode ter no máximo ${SENHA_MAXIMO} caracteres.`,
  vazada: 'Essa senha aparece em vazamentos conhecidos. Escolha outra.',
  igual_email: 'A senha não pode ser igual ao e-mail.',
};
