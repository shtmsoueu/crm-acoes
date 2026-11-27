import { describe, expect, it } from 'vitest';
import { aplicarPiorCaso, PIOR_CASO_PADRAO, validarSmsDf01 } from '../src/index';

const a = (n: number) => 'a'.repeat(n);

describe('aplicarPiorCaso', () => {
  it('valores padrão seguem DF-01: nome de 12 letras e R$ 99.999,99', () => {
    expect(PIOR_CASO_PADRAO.primeiro_nome).toHaveLength(12);
    expect(PIOR_CASO_PADRAO.valor).toBe('R$ 99.999,99');
    expect(PIOR_CASO_PADRAO.valor_proposta).toBe('R$ 99.999,99');
  });

  it('substitui os marcadores pelo pior caso', () => {
    const r = aplicarPiorCaso('{primeiro_nome}, pague {valor}');
    expect(r.texto).toBe(`${PIOR_CASO_PADRAO.primeiro_nome}, pague R$ 99.999,99`);
    expect(r.marcadoresSemValor).toEqual([]);
  });

  it('maior nome de banco é configurável (premissa até existir a tabela DF-08)', () => {
    expect(aplicarPiorCaso('{banco_origem}').texto).toHaveLength(PIOR_CASO_PADRAO.banco_origem.length);
    expect(aplicarPiorCaso('{banco_origem}', { valores: { banco_origem: 'Banco Z' } }).texto).toBe('Banco Z');
  });

  it('marcador sem pior caso definido fica no texto e é reportado', () => {
    const r = aplicarPiorCaso('Oi {apelido}');
    expect(r.texto).toBe('Oi {apelido}');
    expect(r.marcadoresSemValor).toEqual(['apelido']);
  });
});

describe('validarSmsDf01', () => {
  it('texto curto, sem acento, com marcadores conhecidos → OK', () => {
    const r = validarSmsDf01('{primeiro_nome}, regularize ate {data_limite}: {link}. SAIR p/ cancelar');
    expect(r.status).toBe('OK');
    expect(r.analise).toMatchObject({ codificacao: 'GSM-7', segmentos: 1 });
  });

  it('cabe com o marcador cru, mas estoura no pior caso → ACIMA DO LIMITE', () => {
    const modelo = `${a(150)}{valor}`; // 157 com o marcador; 162 no pior caso
    expect(modelo.length).toBeLessThanOrEqual(160);
    const r = validarSmsDf01(modelo);
    expect(r.status).toBe('ACIMA DO LIMITE');
    expect(r.analise.unidades).toBe(162);
  });

  it('acento barrado mesmo quando o GSM-7 aceitaria ("é") → CARACTERE INVÁLIDO', () => {
    const r = validarSmsDf01('Pague o café');
    expect(r.status).toBe('CARACTERE INVÁLIDO');
    expect(r.problemas[0]?.detalhe).toContain('é');
  });

  it('caracteres proibidos pelo DF-01 (^ { } [ ] ~ \\ |) → CARACTERE INVÁLIDO', () => {
    for (const c of ['^', '[', ']', '~', '\\', '|']) {
      expect(validarSmsDf01(`Pague ${c} hoje`).status, c).toBe('CARACTERE INVÁLIDO');
    }
  });

  it('emoji → CARACTERE INVÁLIDO', () => {
    expect(validarSmsDf01('Pague hoje 😀').status).toBe('CARACTERE INVÁLIDO');
  });

  it('marcador desconhecido → MARCADOR SOBRANDO (e não conta "{" como proibido)', () => {
    const r = validarSmsDf01('Oi {apelido}, pague hoje');
    expect(r.status).toBe('MARCADOR SOBRANDO');
    expect(r.problemas.map((p) => p.status)).toEqual(['MARCADOR SOBRANDO']);
  });

  it('crase (ASCII, mas fora do GSM-7) → CARACTERE INVÁLIDO', () => {
    const r = validarSmsDf01('Pague `hoje`');
    expect(r.analise.codificacao).toBe('UCS-2');
    expect(r.status).toBe('CARACTERE INVÁLIDO');
  });

  it('invariante: todo resultado OK é GSM-7 (varre o ASCII imprimível)', () => {
    for (let c = 0x20; c <= 0x7e; c++) {
      const ch = String.fromCharCode(c);
      if (ch === '{' || ch === '}') continue; // delimitadores de marcador, cobertos à parte
      const r = validarSmsDf01(`Pague ${ch} hoje`);
      if (r.status === 'OK') expect(r.analise.codificacao, JSON.stringify(ch)).toBe('GSM-7');
    }
  });

  it('limite de segmentos configurável', () => {
    const modelo = a(300);
    expect(validarSmsDf01(modelo).status).toBe('ACIMA DO LIMITE');
    expect(validarSmsDf01(modelo, { maxSegmentos: 2 }).status).toBe('OK');
  });

  it('acumula vários problemas e o status principal segue a ordem de gravidade', () => {
    const r = validarSmsDf01(`Olá {apelido} ${a(200)}`);
    expect(r.problemas.map((p) => p.status).sort()).toEqual(
      ['ACIMA DO LIMITE', 'CARACTERE INVÁLIDO', 'MARCADOR SOBRANDO'].sort(),
    );
    expect(r.status).toBe('CARACTERE INVÁLIDO');
  });
});
