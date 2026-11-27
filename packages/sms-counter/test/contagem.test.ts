import { describe, expect, it } from 'vitest';
import { analisarSms } from '../src/index';

const a = (n: number) => 'a'.repeat(n);
const til = (n: number) => 'ã'.repeat(n); // "ã" não existe no GSM-7: força UCS-2

describe('analisarSms · detecção de codificação', () => {
  it('texto vazio: GSM-7, 0 unidades, 0 segmentos', () => {
    const r = analisarSms('');
    expect(r).toMatchObject({ codificacao: 'GSM-7', unidades: 0, caracteres: 0, segmentos: 0 });
  });

  it('ASCII simples é GSM-7 e conta 1 unidade por caractere', () => {
    expect(analisarSms('Pague hoje')).toMatchObject({ codificacao: 'GSM-7', unidades: 10, segmentos: 1 });
  });

  it('"$" e "@" pertencem ao alfabeto básico (1 unidade cada)', () => {
    const r = analisarSms('R$ 99.999,99 @');
    expect(r).toMatchObject({ codificacao: 'GSM-7', unidades: 14, extensao: [] });
  });

  it('"é" pertence ao GSM-7 básico: "café" continua GSM-7', () => {
    expect(analisarSms('café')).toMatchObject({ codificacao: 'GSM-7', unidades: 4 });
  });

  it('"á" não pertence ao GSM-7: "Olá" vira UCS-2', () => {
    const r = analisarSms('Olá');
    expect(r).toMatchObject({ codificacao: 'UCS-2', unidades: 3, foraDoGsm: ['á'] });
  });

  it('"Ç" maiúsculo é GSM-7 (posição 0x09 da 3GPP TS 23.038), "ç" minúsculo não é', () => {
    expect(analisarSms('Ç').codificacao).toBe('GSM-7');
    expect(analisarSms('ç').codificacao).toBe('UCS-2');
  });

  it('"ñ", "ü", "Ä" e "Ö" são GSM-7 básico', () => {
    expect(analisarSms('ñüÄÖ')).toMatchObject({ codificacao: 'GSM-7', unidades: 4 });
  });

  it('"ã", "õ", "â", "ê", "í", "ó", "ú" forçam UCS-2', () => {
    for (const c of ['ã', 'õ', 'â', 'ê', 'í', 'ó', 'ú']) {
      expect(analisarSms(`a${c}`).codificacao, c).toBe('UCS-2');
    }
  });

  it('aspas curvas forçam UCS-2', () => {
    expect(analisarSms('“oferta”')).toMatchObject({ codificacao: 'UCS-2', foraDoGsm: ['“', '”'] });
  });

  it('tabulação não pertence ao GSM-7; quebra de linha pertence', () => {
    expect(analisarSms('a\nb')).toMatchObject({ codificacao: 'GSM-7', unidades: 3 });
    expect(analisarSms('a\tb').codificacao).toBe('UCS-2');
  });

  it('um único caractere fora do GSM-7 converte a mensagem inteira', () => {
    const r = analisarSms(`${a(100)}õ`);
    expect(r).toMatchObject({ codificacao: 'UCS-2', unidades: 101, segmentos: 2 });
  });
});

describe('analisarSms · caracteres de extensão (contam 2)', () => {
  it('cada caractere de extensão ocupa 2 septetos', () => {
    for (const c of ['^', '{', '}', '\\', '[', ']', '~', '|', '€', '\f']) {
      expect(analisarSms(c), JSON.stringify(c)).toMatchObject({ codificacao: 'GSM-7', unidades: 2 });
    }
  });

  it('extensão listada sem repetição', () => {
    expect(analisarSms('{a}{b}').extensao).toEqual(['{', '}']);
  });

  it('158 letras + "[" = 160 septetos = 1 segmento', () => {
    expect(analisarSms(`${a(158)}[`)).toMatchObject({ unidades: 160, segmentos: 1 });
  });

  it('159 letras + "[" = 161 septetos = 2 segmentos', () => {
    expect(analisarSms(`${a(159)}[`)).toMatchObject({ unidades: 161, segmentos: 2 });
  });

  it('par de escape nunca é partido entre segmentos (empurra para o próximo)', () => {
    // 152 + "€"(2) + 152 = 306 septetos. A conta ingênua daria 2 segmentos.
    // O "€" não cabe no 153º septeto, então o 1º segmento fecha com 152 e sobra 1 letra para o 3º.
    expect(analisarSms(`${a(152)}€${a(152)}`)).toMatchObject({ unidades: 306, segmentos: 3 });
  });
});

describe('analisarSms · segmentação GSM-7 (160 / 153)', () => {
  it.each([
    [160, 1],
    [161, 2],
    [306, 2],
    [307, 3],
    [459, 3],
    [460, 4],
  ])('%i letras → %i segmento(s)', (n, seg) => {
    expect(analisarSms(a(n))).toMatchObject({ codificacao: 'GSM-7', segmentos: seg });
  });

  it('informa limite por segmento e unidades restantes', () => {
    expect(analisarSms(a(150))).toMatchObject({ limitePorSegmento: 160, restantes: 10 });
    expect(analisarSms(a(161))).toMatchObject({ limitePorSegmento: 153, restantes: 145 });
  });
});

describe('analisarSms · segmentação UCS-2 (70 / 67)', () => {
  it.each([
    [70, 1],
    [71, 2],
    [134, 2],
    [135, 3],
    [201, 3],
    [202, 4],
  ])('%i caracteres não-GSM → %i segmento(s)', (n, seg) => {
    expect(analisarSms(til(n))).toMatchObject({ codificacao: 'UCS-2', segmentos: seg });
  });

  it('emoji conta 2 unidades UTF-16 e 1 caractere', () => {
    expect(analisarSms('oi 😀')).toMatchObject({ codificacao: 'UCS-2', unidades: 5, caracteres: 4 });
  });

  it('emoji (par substituto) nunca é partido entre segmentos', () => {
    // 66 + 😀(2) + 66 = 134 unidades. A conta ingênua daria 2 segmentos.
    expect(analisarSms(`${til(66)}😀${til(66)}`)).toMatchObject({ unidades: 134, segmentos: 3 });
  });

  it('35 emojis = 70 unidades = 1 segmento; 36 = 2 segmentos', () => {
    expect(analisarSms('😀'.repeat(35)).segmentos).toBe(1);
    expect(analisarSms('😀'.repeat(36)).segmentos).toBe(2);
  });
});
