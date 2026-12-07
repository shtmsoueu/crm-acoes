import { tmpdir } from 'node:os';
import { join } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC no lugar do esbuild: o Nest precisa de emitDecoratorMetadata para a injeção de dependência.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
    // Segredos SÓ de teste (fictícios). Ficam aqui porque o turbo não repassa variáveis não declaradas.
    env: {
      NODE_ENV: 'test',
      JWT_SEGREDO: 'teste-segredo-jwt-ficticio-com-mais-de-32-caracteres',
      CRM_CHAVE_CIFRA: Buffer.alloc(32, 7).toString('base64'),
      CRM_CHAVE_HASH: Buffer.alloc(32, 9).toString('base64'),
      COOKIE_CAMINHO_RENOVAR: '/v1/auth',
      CONEXOES_PERMITIR_REDE_PRIVADA: '1',
      // Congelado em produção (docs/14), mas os testes continuam cobrindo o código. O desligado tem teste próprio.
      CONEXOES_DIRETAS: '1',
      STORAGE_DIR: join(tmpdir(), 'crm-teste-arquivos'),
      EMAIL_CAIXA_DIR: join(tmpdir(), 'crm-teste-caixa'),
      WEB_URL: 'http://web.teste',
      LLM_PROVEDOR: 'fake',
    },
  },
});
