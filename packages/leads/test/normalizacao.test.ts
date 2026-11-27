import { describe, expect, it } from 'vitest';
import {
  converterBooleano,
  converterInteiro,
  converterNumeroBr,
  normalizarEmail,
  normalizarTelefoneBr,
} from '../src/index';

describe('telefone BR → E.164 com flag de celular', () => {
  it.each([
    ['(11) 98765-4321', '+5511987654321', true],
    ['11987654321', '+5511987654321', true],
    ['+55 11 98765-4321', '+5511987654321', true],
    ['5511987654321', '+5511987654321', true],
    ['011 98765-4321', '+5511987654321', true],
    ['0 21 11 98765-4321', '+5511987654321', true], // código de operadora (021) + DDD
    ['(21) 3456-7890', '+552134567890', false],
    ['2134567890', '+552134567890', false],
    ['055 21 3456-7890', '+552134567890', false],
  ])('%s → %s (celular=%s)', (entrada, e164, celular) => {
    expect(normalizarTelefoneBr(entrada)).toEqual({ e164, celular });
  });

  it('celular legado de 8 dígitos (começa com 6–9) ganha o nono dígito', () => {
    expect(normalizarTelefoneBr('(31) 8765-4321')).toEqual({ e164: '+5531987654321', celular: true });
  });

  it('número vindo do Excel como número (sem formatação) funciona', () => {
    expect(normalizarTelefoneBr(11987654321)).toEqual({ e164: '+5511987654321', celular: true });
  });

  it.each([
    ['DDD inexistente', '(20) 98765-4321'],
    ['DDD inexistente 10', '(10) 3456-7890'],
    ['curto demais', '98765-4321'],
    ['longo demais', '1198765432109'],
    ['todos iguais', '(11) 99999-9999'],
    ['fixo começando com 0/1', '(11) 1234-5678'],
    ['celular de 11 dígitos sem 9', '(11) 88765-4321'],
    ['vazio', ''],
    ['texto', 'sem telefone'],
    ['0800', '0800 123 4567'],
  ])('rejeita %s', (_caso, entrada) => {
    expect(normalizarTelefoneBr(entrada)).toBeNull();
  });
});

describe('e-mail: sintaxe + domínio', () => {
  it('normaliza caixa e espaços', () => {
    expect(normalizarEmail('  Ana.Teste@Exemplo.COM.br ')).toBe('ana.teste@exemplo.com.br');
  });

  it.each(['ana@exemplo', 'ana@@exemplo.com', 'ana@exemplo..com', '@exemplo.com', 'ana@-exemplo.com', 'ana@exemplo.c', 'ana exemplo@x.com', ''])(
    'rejeita %s',
    (e) => {
      expect(normalizarEmail(e)).toBeNull();
    },
  );

  it.each(['gmial.com', 'gmail.con', 'hotmial.com', 'hotmail.con', 'yaho.com.br'])('rejeita domínio com erro de digitação comum: %s', (d) => {
    expect(normalizarEmail(`ana@${d}`)).toBeNull();
  });

  it('aceita subdomínio e +tag', () => {
    expect(normalizarEmail('ana+cobranca@mail.exemplo.com.br')).toBe('ana+cobranca@mail.exemplo.com.br');
  });
});

describe('números no formato brasileiro', () => {
  it.each([
    ['1.234,56', 1234.56],
    ['R$ 1.234,56', 1234.56],
    ['R$ 99.999,99', 99999.99],
    ['1234,5', 1234.5],
    ['1234.56', 1234.56],
    ['1,234.56', 1234.56],
    ['1.500', 1500],
    ['99.90', 99.9],
    ['0', 0],
    [1234.56, 1234.56],
  ] as const)('%s → %s', (entrada, esperado) => {
    expect(converterNumeroBr(entrada)).toBe(esperado);
  });

  it.each(['', 'abc', '1,2,3', null, undefined, Number.NaN])('inválido/vazio %s → null', (e) => {
    expect(converterNumeroBr(e as string)).toBeNull();
  });

  it('inteiro aceita "45", 45 e "45,0"; rejeita 4.5', () => {
    expect(converterInteiro('45')).toBe(45);
    expect(converterInteiro(45)).toBe(45);
    expect(converterInteiro('45,0')).toBe(45);
    expect(converterInteiro('4,5')).toBeNull();
  });
});

describe('flags booleanas da carteira', () => {
  it.each(['S', 'sim', 'SIM', 'Y', '1', 'true', 'X', 1, true])('%s → true', (v) => {
    expect(converterBooleano(v)).toBe(true);
  });
  it.each(['N', 'nao', 'NÃO', '0', 'false', '', null, undefined, 0, false])('%s → false', (v) => {
    expect(converterBooleano(v)).toBe(false);
  });
});
