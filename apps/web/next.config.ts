import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// O Next só lê .env de apps/web. O monorepo tem um .env só, na raiz: carrega aqui.
// Como no --env-file, não sobrescreve o que já estiver definido (ambiente ou um apps/web/.env, se existir).
// O Next roda com cwd = apps/web (pnpm --filter / turbo).
const envRaiz = resolve(process.cwd(), '../../.env');
if (existsSync(envRaiz)) process.loadEnvFile(envRaiz);

// A API fica atrás do web: o navegador só fala com a própria origem (cookies SameSite=Strict + CSRF por cabeçalho).
// O prefixo /api/v1 precisa casar com COOKIE_CAMINHO_RENOVAR da API (padrão /api/v1/auth).
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // O rewrite para a API só repassa os primeiros 10 MB do corpo por padrão: um upload maior chegava cortado.
    // A API aceita arquivos de até 50 MB (carteira e retorno); a folga cobre o envelope multipart.
    proxyClientMaxBodySize: '55mb',
  },
  async rewrites() {
    return [
      { source: '/api/v1/:caminho*', destination: `${API_URL}/v1/:caminho*` },
      { source: '/api/openapi.json', destination: `${API_URL}/openapi.json` },
    ];
  },
  async headers() {
    return [
      {
        source: '/:caminho*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Tokens de e-mail vêm no fragmento (#token=), que já não vai no Referer; isto cobre o resto.
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default config;
