// Gera dist/tokens.css, dist/componentes.css, dist/ui.css, dist/tokens.json e dist/tailwind-preset.cjs
// a partir de docs/11-design-tokens.json (fonte única — DT-01). Roda depois do tsup.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gerarCss, presetTailwind, resolverTokens, variaveisCss } from '../dist/index.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const raizPacote = resolve(aqui, '..');
const arquivoTokens = resolve(raizPacote, '../../docs/11-design-tokens.json');
const dist = resolve(raizPacote, 'dist');
mkdirSync(dist, { recursive: true });

const resolvido = resolverTokens(JSON.parse(readFileSync(arquivoTokens, 'utf8')));
const tokensCss = gerarCss(variaveisCss(resolvido));
const componentesCss = readFileSync(resolve(raizPacote, 'src/componentes.css'), 'utf8');

writeFileSync(resolve(dist, 'tokens.css'), tokensCss);
copyFileSync(resolve(raizPacote, 'src/componentes.css'), resolve(dist, 'componentes.css'));
writeFileSync(resolve(dist, 'ui.css'), `${tokensCss}\n${componentesCss}`);
writeFileSync(resolve(dist, 'tokens.json'), `${JSON.stringify(resolvido, null, 2)}\n`);
writeFileSync(
  resolve(dist, 'tailwind-preset.cjs'),
  `// Gerado de docs/11-design-tokens.json — não edite à mão.\nmodule.exports = ${JSON.stringify(presetTailwind(resolvido), null, 2)};\n`,
);
console.log(`[ui] tokens gerados em ${dist}`);
