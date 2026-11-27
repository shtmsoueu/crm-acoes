import type { NextConfig } from 'next';

// A API fica atrás do web: o navegador só fala com a própria origem (cookies SameSite=Strict + CSRF por cabeçalho).
// O prefixo /api/v1 precisa casar com COOKIE_CAMINHO_RENOVAR da API (padrão /api/v1/auth).
const API_URL = process.env.API_URL ?? 'http://localhost:3001';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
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
