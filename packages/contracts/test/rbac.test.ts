import { describe, expect, it } from 'vitest';
import { Papel, Permissao, PERMISSOES_POR_PAPEL, pode } from '../src/index';

// Tabela do doc 01 §2.3, linha por linha. Cada célula é um teste.
const MATRIZ: Record<Papel, Record<Permissao, boolean>> = {
  owner: { faturamento: true, usuarios: true, conexoes_bd: true, marcas: true, criar_acao: true, aprovar: true, exportar: true, ver: true },
  admin: { faturamento: false, usuarios: true, conexoes_bd: true, marcas: true, criar_acao: true, aprovar: true, exportar: true, ver: true },
  analista: { faturamento: false, usuarios: false, conexoes_bd: false, marcas: false, criar_acao: true, aprovar: false, exportar: true, ver: true },
  aprovador: { faturamento: false, usuarios: false, conexoes_bd: false, marcas: false, criar_acao: false, aprovar: true, exportar: false, ver: true },
  visualizador: { faturamento: false, usuarios: false, conexoes_bd: false, marcas: false, criar_acao: false, aprovar: false, exportar: false, ver: true },
};

describe('RBAC (doc 01 §2.3)', () => {
  const celulas = Papel.options.flatMap((papel) => Permissao.options.map((perm) => [papel, perm, MATRIZ[papel][perm]] as const));

  it('a matriz cobre 5 papéis × 8 permissões', () => {
    expect(celulas).toHaveLength(40);
  });

  it.each(celulas)('%s → %s = %s', (papel, permissao, esperado) => {
    expect(pode(papel, permissao)).toBe(esperado);
  });

  it('a matriz exportada é somente leitura', () => {
    expect(Object.isFrozen(PERMISSOES_POR_PAPEL)).toBe(true);
    expect(Object.isFrozen(PERMISSOES_POR_PAPEL.analista)).toBe(true);
  });
});
