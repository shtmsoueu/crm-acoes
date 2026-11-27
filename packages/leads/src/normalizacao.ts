import type { Telefone } from '@crm/contracts';

/** DDDs válidos no Brasil (ANATEL). */
const DDDS = new Set(
  [
    '11-19',
    '21',
    '22',
    '24',
    '27',
    '28',
    '31-35',
    '37',
    '38',
    '41-46',
    '47-49',
    '51',
    '53-55',
    '61-69',
    '71',
    '73-75',
    '77',
    '79',
    '81-89',
    '91-99',
  ].flatMap((faixa) => {
    const [ini, fim] = faixa.split('-').map(Number) as [number, number?];
    return Array.from({ length: (fim ?? ini) - ini + 1 }, (_, k) => String(ini + k));
  }),
);

/**
 * Normaliza telefone brasileiro para E.164 (+55DDDNÚMERO) e indica se é celular.
 * Aceita +55, 0 de tronco, código de operadora (0XX), máscara, e número vindo do Excel.
 * Celular legado de 8 dígitos (começa com 6–9) ganha o nono dígito.
 */
export function normalizarTelefoneBr(valor: unknown): Telefone | null {
  if (valor == null || typeof valor === 'boolean') return null;
  let d = String(valor).replace(/\D/g, '');
  if (d === '') return null;

  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    d = d.slice(2);
  } else if (d.startsWith('0')) {
    d = d.replace(/^0+/, '');
    if (d.length === 12 || d.length === 13) d = d.slice(2); // código de operadora
  }

  const ddd = d.slice(0, 2);
  let numero = d.slice(2);
  let celular: boolean;
  if (d.length === 11) {
    if (numero[0] !== '9') return null;
    celular = true;
  } else if (d.length === 10) {
    const primeiro = numero[0]!;
    if ('6789'.includes(primeiro)) {
      numero = `9${numero}`;
      celular = true;
    } else if ('2345'.includes(primeiro)) {
      celular = false;
    } else return null;
  } else return null;

  if (!DDDS.has(ddd)) return null;
  if (/^(\d)\1+$/.test(numero) || /^9(\d)\1+$/.test(numero)) return null;
  return { e164: `+55${ddd}${numero}`, celular };
}

const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const ROTULO = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Erros de digitação frequentes em carteiras brasileiras. Domínio assim nunca entrega. */
const DOMINIOS_COM_ERRO = new Set([
  'gmial.com',
  'gmai.com',
  'gmal.com',
  'gmail.con',
  'gmail.co',
  'gmail.com.br',
  'hotmial.com',
  'hotmal.com',
  'hotmail.con',
  'hotmail.co',
  'yaho.com.br',
  'yahoo.con',
  'outlok.com',
  'outlook.con',
]);

/** Validação de sintaxe + domínio (formato e erros de digitação). Verificação de MX é plugável no pipeline. */
export function normalizarEmail(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const s = valor.trim().toLowerCase();
  if (s.length === 0 || s.length > 254) return null;
  const arroba = s.lastIndexOf('@');
  if (arroba <= 0 || s.indexOf('@') !== arroba) return null;
  const local = s.slice(0, arroba);
  const dominio = s.slice(arroba + 1);
  if (local.length > 64 || !LOCAL.test(local)) return null;
  const rotulos = dominio.split('.');
  if (rotulos.length < 2 || !rotulos.every((r) => ROTULO.test(r))) return null;
  if (!/^[a-z]{2,}$/.test(rotulos.at(-1)!)) return null;
  if (DOMINIOS_COM_ERRO.has(dominio)) return null;
  return s;
}

/**
 * Número no formato brasileiro ou internacional: "1.234,56", "R$ 99.999,99", "1234.56", "1,234.56".
 * Só pontos no padrão de milhar ("1.500") são lidos como milhar. Inválido ou vazio → null.
 */
export function converterNumeroBr(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'bigint') return Number(valor);
  if (typeof valor !== 'string') return null;
  let s = valor.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (s === '' || !/^-?[\d.,]+$/.test(s)) return null;
  const ponto = s.lastIndexOf('.');
  const virgula = s.lastIndexOf(',');
  const conta = (c: string) => s.split(c).length - 1;
  if (ponto >= 0 && virgula >= 0) {
    const [decimal, milhar] = ponto > virgula ? ['.', ','] : [',', '.'];
    if (conta(decimal) > 1) return null;
    s = s.split(milhar).join('').replace(decimal, '.');
  } else if (virgula >= 0) {
    if (conta(',') > 1) return null;
    s = s.replace(',', '.');
  } else if (ponto >= 0) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.split('.').join('');
    else if (conta('.') > 1) return null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function converterInteiro(valor: unknown): number | null {
  const n = converterNumeroBr(valor);
  return n !== null && Number.isSafeInteger(n) ? n : null;
}

const VERDADEIROS = new Set(['s', 'sim', 'y', 'yes', '1', 'true', 'x', 'verdadeiro', 'v']);

export function converterBooleano(valor: unknown): boolean {
  if (typeof valor === 'boolean') return valor;
  if (typeof valor === 'number') return valor === 1;
  if (typeof valor !== 'string') return false;
  const s = valor
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return VERDADEIROS.has(s);
}

/** Texto limpo: trim + espaços internos colapsados. null/undefined → ''. */
export function texto(valor: unknown): string {
  if (valor == null) return '';
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? '' : valor.toISOString().slice(0, 10);
  return String(valor).replace(/\s+/g, ' ').trim();
}

/** Link de negociação: só http(s) com host. */
export function normalizarLink(valor: unknown): string | null {
  const s = texto(valor);
  if (!s) return null;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? s : null;
  } catch {
    return null;
  }
}
