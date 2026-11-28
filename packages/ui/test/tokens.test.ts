import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MISTURA_SELO_ESTADO, presetTailwind, resolverTokens, variaveisCss, type ArquivoTokens } from '../src/index';

const bruto = JSON.parse(
  readFileSync(new URL('../../../docs/11-design-tokens.json', import.meta.url), 'utf8'),
) as ArquivoTokens;
const resolvido = resolverTokens(bruto);
const vars = variaveisCss(resolvido);
const componentes = readFileSync(new URL('../src/componentes.css', import.meta.url), 'utf8');
const semComentarios = componentes.replace(/\/\*[\s\S]*?\*\//g, '');

describe('resolverTokens', () => {
  it('resolve referências {primitivo.*}', () => {
    expect((resolvido.semantico as Record<string, Record<string, string>>).texto?.principal).toBe('#16202B');
  });

  it('falha em referência inexistente e em ciclo', () => {
    expect(() => resolverTokens({ a: '{b.c}' })).toThrow(/não encontrado/);
    expect(() => resolverTokens({ a: '{b}', b: '{a}' })).toThrow(/circular/);
  });
});

describe('variáveis CSS do shell', () => {
  it('ação = Tinta (DV-08)', () => {
    expect(vars['--crm-acao-fundo']).toBe('#16202B');
    expect(vars['--crm-acao-texto']).toBe('#FFFFFF');
  });

  it('fonte do produto é Inter com fallback Segoe UI → Arial (DV-03)', () => {
    expect(vars['--crm-fonte-produto']).toBe('"Inter", "Segoe UI", Arial, sans-serif');
  });

  it('raios 4·8·16·24·pill (DV-04) e espaço base 4 (DV-06)', () => {
    expect([vars['--crm-raio-xs'], vars['--crm-raio-sm'], vars['--crm-raio-md'], vars['--crm-raio-lg']]).toEqual([
      '4px',
      '8px',
      '16px',
      '24px',
    ]);
    expect(vars['--crm-esp-1']).toBe('4px');
  });

  it('nenhuma cor de credor vira variável global do shell (DV-08)', () => {
    const credores = Object.values(resolvido.credor as Record<string, Record<string, unknown>>).flatMap((c) =>
      Object.values(c).filter((v): v is string => typeof v === 'string' && v.startsWith('#')),
    );
    const doShell = new Set(Object.values(vars).map((v) => v.toUpperCase()));
    const vazadas = credores.filter((hex) => doShell.has(hex.toUpperCase()));
    // Exceções: valores que são do sistema por coincidência (Tinta, Cinza 20).
    const permitidas = new Set(['#16202B', '#EFF2F5']);
    expect(vazadas.filter((h) => !permitidas.has(h.toUpperCase()))).toEqual([]);
    expect(Object.keys(vars).some((k) => k.includes('credor-') && k !== '--crm-faixa-credor')).toBe(false);
  });
});

describe('componentes.css (DT-02)', () => {
  it('não contém cor literal (hex, rgb, hsl): tudo vem dos tokens', () => {
    expect(semComentarios).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(semComentarios).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/);
  });

  it('raios e tamanhos de fonte só via token (regra 7 / DV-04)', () => {
    const usos = [...semComentarios.matchAll(/(border-radius|font-size):\s*([^;]+);/g)].map((m) => `${m[1]}: ${m[2]?.trim()}`);
    const literais = usos.filter((u) => !/:\s*(var\(--crm-[a-z0-9-]+\)|inherit)$/.test(u));
    expect(literais).toEqual([]);
  });

  it('selo usa o tamanho de fonte do componente selo-fase (11 px)', () => {
    expect(vars['--crm-selo-fs']).toBe('11px');
  });

  it('não tem tema por credor, modo escuro nem prefers-color-scheme (DV-08, DT-03)', () => {
    expect(semComentarios).not.toMatch(/data-tema|data-modo|prefers-color-scheme/);
  });

  it('não usa o prefixo antigo li-', () => {
    expect(semComentarios).not.toMatch(/\.li-|--li-/);
  });

  it('não tem degradê (I13)', () => {
    expect(semComentarios).not.toMatch(/gradient/);
  });

  it('sombra só em sobreposição/menu (DV-07)', () => {
    const usos = [...semComentarios.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    const permitidos = ['var(--crm-acao-foco)', 'var(--crm-elevacao-sobreposicao)', 'var(--crm-elevacao-menu)'];
    for (const u of usos) {
      const ok = permitidos.includes(u as string) || /^0 0 0 var\(--crm-borda\)/.test(u as string);
      expect(ok, `box-shadow não permitido: ${u}`).toBe(true);
    }
  });

  it('toda variável --crm-* usada existe nos tokens gerados (exceto as locais declaradas no próprio CSS)', () => {
    const declaradasLocal = new Set([...semComentarios.matchAll(/(--crm-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    declaradasLocal.add('--crm-credor-cor'); // definida no contexto de prévia, com fallback
    const usadas = new Set([...semComentarios.matchAll(/var\((--crm-[a-z0-9-]+)/g)].map((m) => m[1] as string));
    const faltando = [...usadas].filter((u) => !(u in vars) && !declaradasLocal.has(u));
    expect(faltando).toEqual([]);
  });

  it('porcentagem dos selos de estado bate com a usada no teste de contraste', () => {
    const usos = [...semComentarios.matchAll(/color-mix\(in srgb, var\(--crm-estado-[a-z-]+\) (\d+)%/g)].map((m) =>
      Number(m[1]),
    );
    expect(usos.length).toBeGreaterThan(0);
    expect(new Set(usos)).toEqual(new Set([MISTURA_SELO_ESTADO]));
  });
});

describe('preset Tailwind', () => {
  it('aponta cores para variáveis CSS (uma fonte só)', () => {
    const p = presetTailwind(resolvido);
    expect(p.theme.extend.colors.acao).toEqual({ DEFAULT: 'var(--crm-acao-fundo)', texto: 'var(--crm-acao-texto)' });
    expect(p.theme.extend.colors.fase).toHaveProperty('preventivo', 'var(--crm-fase-preventivo)');
    expect(p.theme.extend.colors['fase-texto']).toHaveProperty('preventivo', 'var(--crm-fase-texto-preventivo)');
    expect(p.theme.extend.borderRadius).toHaveProperty('pill', 'var(--crm-raio-pill)');
  });
});

describe('espaçamento só na base 4 dos tokens (DV-06)', () => {
  it('toda margem, padding e gap do componentes.css usa var(--crm-esp-*) (ou 0/auto)', () => {
    const declaracoes = [...semComentarios.matchAll(/^\s*((?:row-|column-)?gap|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?)\s*:\s*([^;]+);/gm)];
    expect(declaracoes.length).toBeGreaterThan(20);
    const fora = declaracoes
      .map(([, prop, valor]) => [prop, valor!.trim()] as const)
      .filter(([, valor]) => !/^clamp\(var\(--crm-esp-\d\), [\d.]+vw, var\(--crm-esp-\d\)\)$/.test(valor))
      .filter(([, valor]) => !valor.split(/\s+/).every((parte) => /^(0|auto|var\(--crm-(esp-\d|botao-padding-x)\))$/.test(parte)));
    expect(fora).toEqual([]);
  });

  it('o preset do Tailwind substitui a escala: só 0, px e os passos dos tokens', () => {
    const spacing = (presetTailwind(resolvido).theme as { spacing: Record<string, string> }).spacing;
    expect(spacing).toEqual({
      0: '0px',
      px: '1px',
      1: 'var(--crm-esp-1)',
      2: 'var(--crm-esp-2)',
      3: 'var(--crm-esp-3)',
      4: 'var(--crm-esp-4)',
      6: 'var(--crm-esp-5)',
      8: 'var(--crm-esp-6)',
      12: 'var(--crm-esp-7)',
      16: 'var(--crm-esp-8)',
    });
  });
});
