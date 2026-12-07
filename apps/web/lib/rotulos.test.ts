import { describe, expect, it } from 'vitest';
import { precoUnitario } from './rotulos';

const semNbsp = (s: string) => s.replace(/\u00a0/g, ' ');

describe('preço unitário na ficha (item 11)', () => {
  it('mostra pelo menos 3 casas, para a conta bater', () => {
    expect(semNbsp(precoUnitario(0.047))).toBe('R$ 0,047');
    expect(semNbsp(precoUnitario(0.05))).toBe('R$ 0,050');
  });

  it('não arredonda a 4ª casa que o cadastro aceita', () => {
    expect(semNbsp(precoUnitario(0.0475))).toBe('R$ 0,0475');
  });
});
