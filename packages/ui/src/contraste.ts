/** Contraste WCAG 2.x (relative luminance), usado no CI (DT-05) e no editor de Brand Kit. */

export type Rgb = [number, number, number];

export function hexParaRgb(hex: string): Rgb {
  const h = hex.trim().replace('#', '');
  const cheio = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}$/.test(cheio)) throw new Error(`Cor hex inválida: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(cheio.slice(i, i + 2), 16)) as Rgb;
}

function canalLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminancia(rgb: Rgb): number {
  const [r, g, b] = rgb.map(canalLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function razaoContraste(a: string | Rgb, b: string | Rgb): number {
  const la = luminancia(typeof a === 'string' ? hexParaRgb(a) : a);
  const lb = luminancia(typeof b === 'string' ? hexParaRgb(b) : b);
  const [claro, escuro] = la > lb ? [la, lb] : [lb, la];
  return (claro + 0.05) / (escuro + 0.05);
}

/** Equivalente a `color-mix(in srgb, cor P%, base)`: interpolação nos valores sRGB codificados. */
export function misturar(cor: string, porcentagem: number, base: string): Rgb {
  const a = hexParaRgb(cor);
  const b = hexParaRgb(base);
  const p = porcentagem / 100;
  return a.map((v, i) => Math.round(v * p + (b[i] as number) * (1 - p))) as Rgb;
}

export const MINIMO_TEXTO_AA = 4.5;
