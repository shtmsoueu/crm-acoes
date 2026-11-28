// Entrada de desenvolvimento da API: carrega o .env da raiz e só então importa dist/main.js.
//
// Por que não `node --watch-path=./dist --env-file-if-exists=../../.env`: no modo watch o Node também
// observa o arquivo de --env-file e, no Windows, isso vira um watch recursivo da pasta inteira (inclusive
// node_modules e apps/web/.next). Resultado: a API reiniciava sem parar enquanto o Next compilava. Aqui o
// .env é lido em tempo de execução (process.loadEnvFile), fora do watcher, que fica restrito a dist/.
// Mesma correção do worker (apps/worker/scripts/dev.mjs).
//
// O import é dinâmico de propósito: imports estáticos sobem antes deste código, e os módulos da API
// leem process.env ao carregar.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const arquivoEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
// Como no --env-file: variáveis já definidas no ambiente não são sobrescritas.
if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);
// Em desenvolvimento a API escuta só na própria máquina (acesso de fora: túnel SSH). HOST no .env muda isso.
process.env.HOST ||= '127.0.0.1';

await import('../dist/main.js');
