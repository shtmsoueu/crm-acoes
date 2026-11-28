import { describe, expect, it } from 'vitest';
import { variaveisDoMapeamento } from '../src/index';

describe('variaveisDoMapeamento', () => {
  it('sempre: nome, CPF final e as variáveis da ação; o resto só se mapeado', () => {
    const v = variaveisDoMapeamento({ campos: { nome_completo: 'NOME', cpf_cnpj: 'DOC' }, fixos: {} });
    expect(v).toEqual(expect.arrayContaining(['primeiro_nome', 'cpf_final', 'data_limite', 'link', 'whatsapp']));
    expect(v).not.toContain('valor_proposta');
    expect(v).not.toContain('banco_origem');
  });

  it('campos mapeados por coluna ou valor fixo viram variáveis', () => {
    const v = variaveisDoMapeamento({ campos: { valor_proposta: 'VLR' }, fixos: { banco_origem: 'GERAL' } });
    expect(v).toEqual(expect.arrayContaining(['valor_proposta', 'banco_origem']));
  });
});
