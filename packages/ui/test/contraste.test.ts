// DT-05: o build falha se algum par semântico de texto ficar abaixo de 4,5:1.
// As cores são lidas de docs/11-design-tokens.json no momento do teste (nada copiado aqui).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MINIMO_TEXTO_AA,
  misturar,
  PARES_CONTRASTE,
  PARES_PROIBIDOS,
  razaoContraste,
  resolverTokens,
  token,
  type ArquivoTokens,
} from '../src/index';

const tokens = resolverTokens(
  JSON.parse(readFileSync(new URL('../../../docs/11-design-tokens.json', import.meta.url), 'utf8')) as ArquivoTokens,
);

describe('razaoContraste (sanidade da fórmula WCAG)', () => {
  it('preto × branco = 21:1 e cor × ela mesma = 1:1', () => {
    expect(razaoContraste('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(razaoContraste('#16202B', '#16202B')).toBeCloseTo(1, 5);
  });

  it('confere as medições registradas no ROD (A1, A2)', () => {
    expect(razaoContraste('#FFFFFF', '#D99A00')).toBeCloseTo(2.45, 1);
    expect(razaoContraste('#1F8F5F', '#FFFFFF')).toBeCloseTo(4.08, 1);
  });
});

describe('controle negativo: o verificador consegue reprovar', () => {
  it.each(PARES_PROIBIDOS.map((p) => [p.nome, p] as const))('proibido continua reprovando: %s', (_n, par) => {
    expect(razaoContraste(token(tokens, par.texto), token(tokens, par.fundo))).toBeLessThan(MINIMO_TEXTO_AA);
  });

  it('branco sobre Preventivo (regra antiga de M3, A1) reprova', () => {
    const preventivo = token(tokens, 'primitivo.fase.preventivo');
    expect(razaoContraste(token(tokens, 'primitivo.neutro.branco'), preventivo)).toBeLessThan(MINIMO_TEXTO_AA);
  });

  it('estado OK de fundo usado como texto (A2) reprova', () => {
    expect(razaoContraste(token(tokens, 'primitivo.estado.ok'), token(tokens, 'primitivo.neutro.branco'))).toBeLessThan(
      MINIMO_TEXTO_AA,
    );
  });
});

describe('pares semânticos de texto do shell ≥ 4,5:1 (DT-05)', () => {
  it('a lista de pares não está vazia e cobre todas as fases', () => {
    const fases = Object.keys((tokens.primitivo as Record<string, Record<string, string>>).fase ?? {});
    for (const f of fases) {
      expect(PARES_CONTRASTE.some((p) => p.fundo === `primitivo.fase.${f}`), f).toBe(true);
    }
  });

  it.each(PARES_CONTRASTE.map((p) => [p.nome, p] as const))('%s', (_nome, par) => {
    const texto = token(tokens, par.texto);
    const fundo = par.mistura
      ? misturar(token(tokens, par.fundo), par.mistura.porcentagem, token(tokens, par.mistura.base))
      : token(tokens, par.fundo);
    const razao = razaoContraste(texto, fundo);
    expect(razao, `${par.texto} sobre ${par.fundo}: ${razao.toFixed(2)}:1`).toBeGreaterThanOrEqual(MINIMO_TEXTO_AA);
  });
});
