import { describe, expect, it } from 'vitest';
import { mapearAutomatico } from './mapeamento';

describe('mapeamento automático (item 13)', () => {
  it('reconhece as colunas pelo nome, com acento, maiúscula e espaço', () => {
    const m = mapearAutomatico(['Contrato', 'CPF', 'Nome Cliente', 'Credor', 'Dias em Atraso', 'Saldo', 'Celular', 'Celular 2', 'E-mail']);
    expect(m.campos).toEqual({
      id_externo: 'Contrato',
      cpf_cnpj: 'CPF',
      nome_completo: 'Nome Cliente',
      credor: 'Credor',
      dias_atraso: 'Dias em Atraso',
      valor_divida: 'Saldo',
    });
    expect(m.telefones).toEqual(['Celular', 'Celular 2']);
    expect(m.emails).toEqual(['E-mail']);
  });

  it('usa o modelo salvo da fonte, sem as colunas que sumiram', () => {
    const modelo = { campos: { cpf_cnpj: 'doc_x', nome_completo: 'sumiu' }, fixos: {}, telefones: ['tel_x', 'sumiu'], emails: [], flags: {} };
    const m = mapearAutomatico(['doc_x', 'tel_x', 'nome'], modelo);
    expect(m.campos).toEqual({ cpf_cnpj: 'doc_x' });
    expect(m.telefones).toEqual(['tel_x']);
  });

  it('não usa a mesma coluna para dois campos', () => {
    const m = mapearAutomatico(['valor']);
    expect(m.campos).toEqual({ valor_divida: 'valor' });
  });
});
