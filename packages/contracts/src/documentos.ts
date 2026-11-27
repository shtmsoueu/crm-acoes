/**
 * CPF e CNPJ: normalização, dígito verificador e máscara.
 * CNPJ aceita o formato alfanumérico da Receita Federal (12 posições [0-9A-Z] + 2 DVs numéricos);
 * o valor de cada caractere no módulo 11 é (código ASCII − 48), o que mantém o cálculo antigo para dígitos.
 */

export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, '');
}

/** CNPJ sem máscara, em maiúsculas (aceita alfanumérico). */
export function normalizarCnpj(valor: string): string {
  return valor.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/**
 * Normaliza CPF/CNPJ vindo de planilha ou banco: tira máscara e repõe zeros à esquerda
 * perdidos pelo Excel (até 11 → CPF; 12–14 → CNPJ).
 */
export function normalizarCpfCnpj(valor: string | number | null | undefined): string {
  if (valor == null) return '';
  const bruto = normalizarCnpj(String(valor).trim());
  if (/^\d+$/.test(bruto)) {
    if (bruto.length <= 11) return bruto.padStart(11, '0');
    if (bruto.length <= 14) return bruto.padStart(14, '0');
  }
  return bruto;
}

function valorCaractere(c: string): number {
  return c.charCodeAt(0) - 48;
}

function dvModulo11(base: string, pesos: number[]): number {
  let soma = 0;
  for (let i = 0; i < base.length; i++) soma += valorCaractere(base[i]!) * pesos[i]!;
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Dígitos verificadores de um CPF a partir dos 9 primeiros dígitos. */
export function calcularDvCpf(base9: string): string {
  const d1 = dvModulo11(base9, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dvModulo11(base9 + d1, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${d1}${d2}`;
}

/** Dígitos verificadores de um CNPJ (numérico ou alfanumérico) a partir das 12 primeiras posições. */
export function calcularDvCnpj(base12: string): string {
  const d1 = dvModulo11(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dvModulo11(base12 + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${d1}${d2}`;
}

const repetido = (s: string) => /^(.)\1*$/.test(s);

export function validarCpf(valor: string): boolean {
  const cpf = somenteDigitos(valor);
  if (cpf.length !== 11 || repetido(cpf)) return false;
  return calcularDvCpf(cpf.slice(0, 9)) === cpf.slice(9);
}

export function validarCnpj(valor: string): boolean {
  const cnpj = normalizarCnpj(valor);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || repetido(cnpj)) return false;
  return calcularDvCnpj(cnpj.slice(0, 12)) === cnpj.slice(12);
}

/**
 * Máscara para tela e log (regra inegociável 9).
 * CPF: ***.456.789-**  ·  CNPJ: **.ABC.345/01DE-**  ·  qualquer outra coisa: ***
 */
export function mascararCpfCnpj(valor: string | null | undefined): string {
  const v = normalizarCpfCnpj(valor ?? '');
  if (/^\d{11}$/.test(v)) return `***.${v.slice(3, 6)}.${v.slice(6, 9)}-**`;
  if (/^[0-9A-Z]{12}\d{2}$/.test(v)) return `**.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-**`;
  return '***';
}
