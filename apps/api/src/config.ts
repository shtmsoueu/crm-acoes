import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const RAIZ = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

const booleano = z
  .string()
  .optional()
  .transform((v) => v === '1' || v === 'true');

/** Placeholder do .env.example ("<gere-...>") copiado sem trocar. */
const naoEhPlaceholder = (nome: string) => [(v: string) => !/^<.*>$/.test(v.trim()), `${nome} ainda está com o placeholder do .env.example: gere um valor aleatório`] as const;

const chave32 = (nome: string) =>
  z
    .string({ error: `${nome} não definida` })
    .refine(...naoEhPlaceholder(nome))
    .refine((v) => Buffer.from(v, 'base64').length >= 32, `${nome} precisa ter 32 bytes em base64 (openssl rand -base64 32)`);

const Esquema = z.object({
  NODE_ENV: z.string().default('development'),
  JWT_SEGREDO: z
    .string({ error: 'JWT_SEGREDO não definido' })
    .refine(...naoEhPlaceholder('JWT_SEGREDO'))
    .refine((v) => v.length >= 32, 'JWT_SEGREDO precisa ter pelo menos 32 caracteres'),
  CRM_CHAVE_CIFRA: chave32('CRM_CHAVE_CIFRA'),
  CRM_CHAVE_HASH: chave32('CRM_CHAVE_HASH'),
  WEB_URL: z.url().default('http://localhost:3000'),
  COOKIE_INSEGURO: booleano,
  COOKIE_CAMINHO_RENOVAR: z.string().default('/api/v1/auth'),
  STORAGE_DIR: z.string().default(resolve(RAIZ, '.data/arquivos')),
  CONEXOES_PERMITIR_REDE_PRIVADA: booleano,
  SENHA_VAZADA_HIBP: booleano,
  LIMITE_LINHAS_PADRAO: z.coerce.number().int().positive().default(100_000),
  EMAIL_CAIXA_DIR: z.string().default(resolve(RAIZ, '.data/caixa-saida')),
  // Fraseologia (doc 04 §5): fake por padrão, sem rede. "anthropic" usa o SDK oficial (credencial do ambiente).
  LLM_PROVEDOR: z.enum(['fake', 'anthropic']).default('fake'),
  LLM_MODELO: z.string().trim().min(1).default('claude-opus-5-5'),
  // Fila dos jobs (snapshot, mailing, retorno). Sem Redis, só em desenvolvimento: o worker consulta a tabela jobs.
  REDIS_URL: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null),
  /** Dias que os arquivos de mailing ficam disponíveis (doc 05 §4: ex. 7 dias). Só o manifesto fica depois. */
  MAILING_DIAS_ARQUIVO: z.coerce.number().int().min(1).max(30).default(7),
});

export type Config = z.infer<typeof Esquema> & {
  chaveCifra: Buffer;
  chaveHash: Buffer;
  producao: boolean;
};

/** Valores de exemplo das versões antigas do .env.example (ainda podem estar em .env copiados antes): proibidos em produção. */
const EXEMPLOS = new Set(['ZGV2LXNvbWVudGUtbmFvLXVzZS1lbS1wcm9kdWNhby0xMjM=', 'ZGV2LWhhc2gtc29tZW50ZS1uYW8tdXNlLWVtLXByb2R1Y2Fv']);

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Esquema.safeParse(env);
  if (!r.success) {
    throw new Error(`Configuração inválida: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const c = r.data;
  const producao = c.NODE_ENV === 'production';
  if (producao && (EXEMPLOS.has(c.CRM_CHAVE_CIFRA) || EXEMPLOS.has(c.CRM_CHAVE_HASH) || c.JWT_SEGREDO.startsWith('dev-'))) {
    throw new Error('Chaves de exemplo do .env.example não podem ser usadas em produção.');
  }
  if (producao && c.COOKIE_INSEGURO) throw new Error('COOKIE_INSEGURO não pode ser usado em produção.');
  if (producao && !c.REDIS_URL) throw new Error('REDIS_URL é obrigatório em produção (fila dos jobs do worker).');
  return {
    ...c,
    chaveCifra: Buffer.from(c.CRM_CHAVE_CIFRA, 'base64').subarray(0, 32),
    chaveHash: Buffer.from(c.CRM_CHAVE_HASH, 'base64'),
    producao,
  };
}
