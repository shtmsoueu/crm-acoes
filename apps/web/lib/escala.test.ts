// DV-06 nas telas: classes de espaço do Tailwind só nos passos da base 4 dos tokens, e telas de trabalho
// sem imagem decorativa (ícone de traço do lucide-react no lugar).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PASSOS = new Set(['0', 'px', '1', '2', '3', '4', '6', '8', '12', '16']);
const UTILIDADES =
  'p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|bottom|left|right|translate-x|translate-y|scroll-m|scroll-p';
const CLASSE = new RegExp(
  `(?<![\\w-])-?(?:[a-z]+:)*(${UTILIDADES})-(\\[[^\\]]+\\]|[0-9.]+|px)(?![\\w.-])`,
  'g',
);

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((n) => {
    const p = join(pasta, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' || n.startsWith('.') ? [] : arquivos(p);
    return /\.tsx?$/.test(n) && !n.endsWith('.test.ts') ? [p] : [];
  });
}

const fontes = [...arquivos(join(RAIZ, 'app')), ...arquivos(join(RAIZ, 'lib'))].map((p) => ({
  nome: relative(RAIZ, p),
  texto: readFileSync(p, 'utf8'),
}));

describe('espaço só na base 4 (DV-06)', () => {
  it('nenhuma classe de margem, padding, gap ou posição fora da escala', () => {
    const fora: string[] = [];
    for (const f of fontes) {
      for (const linha of f.texto.split('\n')) {
        if (!/className=|class:/.test(linha)) continue;
        for (const m of linha.matchAll(CLASSE)) if (!PASSOS.has(m[2]!)) fora.push(`${f.nome}: ${m[0]}`);
      }
    }
    expect(fora).toEqual([]);
  });
});

describe('telas de trabalho sem imagem decorativa', () => {
  it('só há <img> para o logo do credor (conteúdo, com alt), nunca ilustração', () => {
    const imagens = fontes.flatMap((f) =>
      [...f.texto.matchAll(/<img\b[^>]*>/g)].map((m) => ({ nome: f.nome, tag: m[0] })),
    );
    for (const i of imagens) {
      expect(i.nome, i.tag).toMatch(/marcas/);
      expect(i.tag).toMatch(/alt=\{`Logo /);
    }
  });

  it('todo estado vazio de lista usa o componente Vazio com ícone e ação', () => {
    const usos = fontes.flatMap((f) =>
      [...f.texto.matchAll(/<Vazio\b([\s\S]*?)>/g)].map((m) => ({ nome: f.nome, props: m[1]! })),
    );
    expect(usos.length).toBeGreaterThan(20);
    for (const u of usos) {
      expect(u.props, u.nome).toMatch(/icone=\{/);
      expect(u.props, u.nome).toMatch(/acao=/);
    }
  });
});
