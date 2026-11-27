import { describe, expect, it } from 'vitest';
import {
  calcularDvCnpj,
  calcularDvCpf,
  mascararCpfCnpj,
  normalizarCnpj,
  normalizarCpfCnpj,
  validarCnpj,
  validarCpf,
} from '../src/index';

// Números gerados pelo próprio algoritmo a partir de bases sequenciais: fictícios por construção.
const cpf = (base9: string) => base9 + calcularDvCpf(base9);
const cnpj = (base12: string) => base12 + calcularDvCnpj(base12);

describe('CPF', () => {
  it('123.456.789-09 é válido (exemplo didático clássico)', () => {
    expect(validarCpf('123.456.789-09')).toBe(true);
    expect(validarCpf('12345678909')).toBe(true);
  });

  it('dígito verificador errado é inválido', () => {
    expect(validarCpf('123.456.789-08')).toBe(false);
  });

  it('sequências repetidas passam no módulo 11 mas são inválidas', () => {
    for (let d = 0; d <= 9; d++) expect(validarCpf(String(d).repeat(11))).toBe(false);
  });

  it('tamanho diferente de 11 é inválido', () => {
    expect(validarCpf('1234567890')).toBe(false);
    expect(validarCpf('123456789012')).toBe(false);
    expect(validarCpf('')).toBe(false);
  });

  it('CPF vindo do Excel sem zero à esquerda é recomposto com padStart', () => {
    const comZero = cpf('012345678');
    expect(comZero.startsWith('0')).toBe(true);
    expect(normalizarCpfCnpj(Number(comZero).toString())).toBe(comZero);
    expect(validarCpf(normalizarCpfCnpj(Number(comZero).toString()))).toBe(true);
  });
});

describe('CNPJ', () => {
  it('CNPJ numérico gerado pelo algoritmo é válido, com ou sem máscara', () => {
    const n = cnpj('112223330001');
    expect(validarCnpj(n)).toBe(true);
    expect(validarCnpj(`${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`)).toBe(true);
  });

  it('exemplo oficial de CNPJ alfanumérico da Receita (12.ABC.345/01DE-35) é válido', () => {
    expect(validarCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(normalizarCnpj('12.abc.345/01de-35')).toBe('12ABC34501DE35');
  });

  it('dígito verificador errado é inválido', () => {
    const n = cnpj('112223330001');
    const errado = n.slice(0, 13) + String((Number(n[13]) + 1) % 10);
    expect(validarCnpj(errado)).toBe(false);
  });

  it('sequências repetidas são inválidas', () => {
    for (let d = 0; d <= 9; d++) expect(validarCnpj(String(d).repeat(14))).toBe(false);
  });

  it('letra nos dígitos verificadores é inválida', () => {
    expect(validarCnpj('12ABC34501DE3A')).toBe(false);
  });

  it('tamanho errado é inválido', () => {
    expect(validarCnpj('1122233300018')).toBe(false);
  });
});

describe('máscara de CPF/CNPJ (nunca completo em tela ou log)', () => {
  it('CPF vira ***.456.789-**', () => {
    expect(mascararCpfCnpj('123.456.789-09')).toBe('***.456.789-**');
  });

  it('CNPJ esconde raiz inicial e dígitos verificadores', () => {
    expect(mascararCpfCnpj('12.ABC.345/01DE-35')).toBe('**.ABC.345/01DE-**');
  });

  it('valor fora de formato não vaza nada', () => {
    expect(mascararCpfCnpj('abc')).toBe('***');
    expect(mascararCpfCnpj('')).toBe('***');
  });
});
