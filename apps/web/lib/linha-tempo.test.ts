import { describe, expect, it } from 'vitest';
import { estadoDasEtapas } from './linha-tempo';

const estados = (status: Parameters<typeof estadoDasEtapas>[0]['status'], temRetrato = true, regrasAntigas = false) =>
  Object.values(estadoDasEtapas({ status, temRetrato, regrasAntigas }));

describe('linha do tempo da ação (Etapa 1, item 4): retrato, conferência, arquivo, disparo, retorno, conclusão', () => {
  it('rascunho sem retrato começa no retrato; com retrato, na conferência', () => {
    expect(estados('rascunho', false)).toEqual(['atual', 'espera', 'espera', 'espera', 'espera', 'espera']);
    expect(estados('rascunho')).toEqual(['ok', 'atual', 'espera', 'espera', 'espera', 'espera']);
  });

  it('cada status deixa exatamente uma etapa como a próxima', () => {
    expect(estados('pronta')).toEqual(['ok', 'ok', 'atual', 'espera', 'espera', 'espera']);
    expect(estados('arquivo_gerado')).toEqual(['ok', 'ok', 'ok', 'atual', 'espera', 'espera']);
    expect(estados('disparada')).toEqual(['ok', 'ok', 'ok', 'ok', 'atual', 'espera']);
    expect(estados('retorno_importado')).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'atual']);
    expect(estados('concluida')).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  });

  it('arquivo com regras antigas volta a ser o próximo passo', () => {
    expect(estados('arquivo_gerado', true, true)).toEqual(['ok', 'ok', 'atual', 'espera', 'espera', 'espera']);
  });

  it('arquivada não tem próximo passo', () => {
    expect(estados('arquivada')).not.toContain('atual');
  });
});
