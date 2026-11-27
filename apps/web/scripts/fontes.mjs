// Publica a Inter (OFL, via @fontsource-variable/inter) com a família exatamente "Inter" e
// "Inter Display", como manda docs/11-design-tokens.json (DV-03). Eixo opsz: títulos grandes
// usam o corte Display automaticamente (font-optical-sizing: auto).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pastaFonte = resolve(dirname(require.resolve('@fontsource-variable/inter/package.json')), 'files');
const destino = resolve(aqui, '../public/fontes');
mkdirSync(destino, { recursive: true });

const subconjuntos = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};

let css = '/* Gerado por scripts/fontes.mjs — não edite. */\n';
for (const [sub, faixa] of Object.entries(subconjuntos)) {
  const arquivo = `inter-${sub}-opsz-normal.woff2`;
  copyFileSync(resolve(pastaFonte, arquivo), resolve(destino, arquivo));
  for (const familia of ['Inter', 'Inter Display']) {
    css += `@font-face{font-family:'${familia}';font-style:normal;font-display:swap;font-weight:100 900;src:url(/fontes/${arquivo}) format('woff2-variations');unicode-range:${faixa}}\n`;
  }
}
writeFileSync(resolve(aqui, '../app/fontes.css'), css);
console.log('[web] fontes Inter publicadas em public/fontes');
