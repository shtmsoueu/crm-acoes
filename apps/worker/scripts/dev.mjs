// Entrada de desenvolvimento do worker: carrega o .env da raiz e só então importa dist/main.js.
//
// Por que não `node --watch-path=./dist --env-file-if-exists=../../.env`: no modo watch o Node também
// observa o arquivo de --env-file e, no Windows, isso vira um watch recursivo da pasta inteira. Resultado:
// salvar qualquer coisa em src/ ou package.json reiniciava o worker. Aqui o .env é lido em tempo de execução
// (process.loadEnvFile), fora do watcher, que fica restrito a dist/.
//
// O import é dinâmico de propósito: imports estáticos sobem antes deste código, e os módulos do worker
// leem process.env ao carregar.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const arquivoEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
// Como no --env-file: variáveis já definidas no ambiente não são sobrescritas.
if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);

await import('../dist/main.js');
