import { describe, expect, it } from 'vitest';
import {
  MARCADORES_PARA_KOLMEYA,
  PIOR_CASO_KOLMEYA,
  converterParaKolmeya,
  validarSmsKolmeya,
} from '../src/kolmeya';

describe('Layout 2489 do Kolmeya: variáveis da plataforma', () => {
  it('converte {primeiro_nome} em @_PRIMEIRO_NOME e aponta marcadores que a plataforma não tem', () => {
    const r = converterParaKolmeya('Serasa: Ola {primeiro_nome}, pague em {link}');
    expect(r.texto).toBe('Serasa: Ola @_PRIMEIRO_NOME, pague em {link}');
    expect(r.semEquivalente).toEqual(['link']);
  });

  it('sem marcador sem equivalente, o texto fica pronto para colar no formulário', () => {
    const r = converterParaKolmeya('Ola {primeiro_nome}, boleto {cod_barras}');
    expect(r.semEquivalente).toEqual([]);
    expect(r.texto).toBe('Ola @_PRIMEIRO_NOME, boleto @COD_BARRAS');
    expect(MARCADORES_PARA_KOLMEYA.primeiro_nome).toBe('@_PRIMEIRO_NOME');
  });

  it('mede cada variável no pior caso (o contador do Kolmeya não conta as variáveis)', () => {
    const v = validarSmsKolmeya('Ola @_PRIMEIRO_NOME');
    expect(v.textoPiorCaso).toBe(`Ola ${PIOR_CASO_KOLMEYA._PRIMEIRO_NOME}`);
    expect(v.status).toBe('OK');
    expect(PIOR_CASO_KOLMEYA._PRIMEIRO_NOME).toHaveLength(12);
  });

  it('@NOME não é confundido com @_PRIMEIRO_NOME', () => {
    const v = validarSmsKolmeya('@NOME/@_PRIMEIRO_NOME');
    expect(v.textoPiorCaso).toBe(`${PIOR_CASO_KOLMEYA.NOME}/${PIOR_CASO_KOLMEYA._PRIMEIRO_NOME}`);
  });

  it('barra o texto que estoura 160 no pior caso das variáveis', () => {
    const base = 'x'.repeat(160 - PIOR_CASO_KOLMEYA.COD_BARRAS.length);
    expect(validarSmsKolmeya(`${base}@COD_BARRAS`).status).toBe('OK');
    expect(validarSmsKolmeya(`${base}x@COD_BARRAS`).status).toBe('ACIMA DO LIMITE');
  });

  it('acento continua barrado', () => {
    expect(validarSmsKolmeya('Olá @NOME').status).toBe('CARACTERE INVÁLIDO');
  });

  it('marcador do CRM que sobrou é apontado', () => {
    expect(validarSmsKolmeya('Ola @NOME {link}').status).toBe('MARCADOR SOBRANDO');
  });
});
