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
  },
});
