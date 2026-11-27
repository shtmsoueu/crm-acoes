import { describe, expect, it } from 'vitest';
import { analisarSms, normalizarPrimeiroNome, transliterarPtBr } from '../src/index';

describe('transliterarPtBr', () => {
  it('remove acentos e cedilha do português', () => {
    expect(transliterarPtBr('Olá, João! Você está em ação: preço único, ônibus, avô, Ítalo, Úrsula')).toBe(
      'Ola, Joao! Voce esta em acao: preco unico, onibus, avo, Italo, Ursula',
    );
  });

  it('remove também acentos que o GSM-7 aceitaria (DF-01: SMS sem acento)', () => {
    expect(transliterarPtBr('café à vista, Ç')).toBe('cafe a vista, C');
  });

  it('aspas curvas viram retas', () => {
    expect(transliterarPtBr('“Oferta” ‘ok’ «x»')).toBe('"Oferta" \'ok\' "x"');
  });

  it('reticências tipográficas viram três pontos (muda o tamanho)', () => {
    const r = transliterarPtBr('Aguarde…');
    expect(r).toBe('Aguarde...');
    expect(analisarSms(r).unidades).toBe(10);
  });

  it('travessão e meia-risca viram hífen', () => {
    expect(transliterarPtBr('a – b — c')).toBe('a - b - c');
  });

  it('ordinais º/ª viram o/a', () => {
    expect(transliterarPtBr('nº 1, 1ª parcela, 13º')).toBe('no 1, 1a parcela, 13o');
  });

  it('espaço inquebrável vira espaço comum', () => {
    expect(transliterarPtBr('R$ 99,90')).toBe('R$ 99,90');
  });

  it('não esconde o que não sabe converter (emoji fica para o validador barrar)', () => {
    expect(transliterarPtBr('Oi 😀')).toBe('Oi 😀');
  });

  it('frase acentuada típica cai de UCS-2 (3 segmentos) para GSM-7 (1 segmento)', () => {
    const original =
      'Olá! Sua fatura do cartão está disponível com condição especial de negociação. Não perca: acesse o link oficial, faça o acordo e evite cobranças. Responda SAIR p/ não receber.';
    const convertido = transliterarPtBr(original);
    expect(analisarSms(original)).toMatchObject({ codificacao: 'UCS-2', segmentos: 3 });
    expect(analisarSms(convertido)).toMatchObject({ codificacao: 'GSM-7', segmentos: 2 });
    expect(convertido.length).toBe(original.length);
  });
});

describe('normalizarPrimeiroNome (DF-01)', () => {
  it('pega o primeiro nome, tira acento e capitaliza', () => {
    expect(normalizarPrimeiroNome('JOSÉ DA SILVA')).toBe('Jose');
    expect(normalizarPrimeiroNome('  ana   maria ')).toBe('Ana');
  });

  it('vazio ou só espaços vira "Cliente"', () => {
    expect(normalizarPrimeiroNome('')).toBe('Cliente');
    expect(normalizarPrimeiroNome('   ')).toBe('Cliente');
    expect(normalizarPrimeiroNome(null)).toBe('Cliente');
  });

  it('corta em 12 letras', () => {
    expect(normalizarPrimeiroNome('Maximilianoooooo Teste')).toBe('Maximilianoo');
  });

  it('remove o que não é letra (dígitos, pontuação)', () => {
    expect(normalizarPrimeiroNome('Sr. Joao')).toBe('Joao');
    expect(normalizarPrimeiroNome('123')).toBe('Cliente');
  });
});
