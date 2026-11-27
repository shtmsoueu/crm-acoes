import { FAIXAS_ATRASO_PADRAO } from '@crm/contracts';
import { describe, expect, it } from 'vitest';
import { calcularFaixa, maiorNomeBancoOrigem, resolverBancoOrigem, type MapeamentoBancoOrigem } from '../src/index';

describe('faixa de atraso (regras configuráveis)', () => {
  it.each([
    [0, '0-30'],
    [30, '0-30'],
    [31, '31-60'],
    [90, '61-90'],
    [361, '360+'],
    [5000, '360+'],
  ])('%s dias → %s', (dias, faixa) => {
    expect(calcularFaixa(dias, FAIXAS_ATRASO_PADRAO)).toBe(faixa);
  });

  it('sem dias ou negativo (antecipação) → null', () => {
    expect(calcularFaixa(null, FAIXAS_ATRASO_PADRAO)).toBeNull();
    expect(calcularFaixa(-5, FAIXAS_ATRASO_PADRAO)).toBeNull();
  });

  it('faixas personalizadas', () => {
    const faixas = [
      { rotulo: 'curta', min: 0, max: 15 },
      { rotulo: 'longa', min: 16, max: null },
    ];
    expect(calcularFaixa(15, faixas)).toBe('curta');
    expect(calcularFaixa(16, faixas)).toBe('longa');
  });
});

describe('banco_origem (DF-08) com regra de exibição (DC-03)', () => {
  // Tabela fictícia de mapeamento da carteira.
  const tabela: MapeamentoBancoOrigem[] = [
    { codigo: '001', nome: 'Banco Ficticio Alfa', exibirNome: true },
    { codigo: 'BETA', nome: 'Banco Ficticio Beta Cooperativo', exibirNome: true },
    { codigo: 'OCULTO', nome: 'Banco Ficticio Oculto', exibirNome: false },
    { codigo: 'GERAL', nome: 'Geral', exibirNome: true },
  ];

  it('código mapeado devolve o nome exibível', () => {
    expect(resolverBancoOrigem('001', tabela)).toBe('Banco Ficticio Alfa');
  });

  it('compara sem diferenciar caixa e espaços', () => {
    expect(resolverBancoOrigem('  beta ', tabela)).toBe('Banco Ficticio Beta Cooperativo');
  });

  it('código não mapeado → sem nome de banco', () => {
    expect(resolverBancoOrigem('999', tabela)).toBeNull();
  });

  it('GERAL e DESENROLA nunca exibem nome, mesmo se mapeados', () => {
    expect(resolverBancoOrigem('GERAL', tabela)).toBeNull();
    expect(resolverBancoOrigem('desenrola', [{ codigo: 'DESENROLA', nome: 'Desenrola', exibirNome: true }])).toBeNull();
  });

  it('mapeado com exibirNome=false → sem nome', () => {
    expect(resolverBancoOrigem('OCULTO', tabela)).toBeNull();
  });

  it('vazio → null', () => {
    expect(resolverBancoOrigem(null, tabela)).toBeNull();
    expect(resolverBancoOrigem('', tabela)).toBeNull();
  });

  it('maior nome exibível alimenta o pior caso do SMS (P9)', () => {
    expect(maiorNomeBancoOrigem(tabela)).toBe('Banco Ficticio Beta Cooperativo');
    expect(maiorNomeBancoOrigem([])).toBeNull();
  });
});
