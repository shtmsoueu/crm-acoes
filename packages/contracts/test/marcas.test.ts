import { describe, expect, it } from 'vitest';
import {
  AutorizacaoEntrada,
  BrandKitEntrada,
  CodigoModelo,
  liberacaoExportacao,
  OfertaEntrada,
  situacaoAutorizacao,
  vigenteEm,
  type AutorizacaoVigencia,
} from '../src/index';

const aut = (inicio: string, fim: string, revogadaEm: string | null = null): AutorizacaoVigencia => ({ vigenciaInicio: inicio, vigenciaFim: fim, revogadaEm });

describe('situacaoAutorizacao (doc 03 §2, DC-03)', () => {
  it('sem nenhuma autorização → sem_autorizacao', () => {
    expect(situacaoAutorizacao([], '2026-11-27').situacao).toBe('sem_autorizacao');
  });

  it('vigente com folga → autorizado', () => {
    const s = situacaoAutorizacao([aut('2026-01-01', '2027-12-31')], '2026-11-27');
    expect(s).toMatchObject({ situacao: 'autorizado', vigenteAte: '2027-12-31' });
  });

  it('vence em até 30 dias → vencendo (ainda libera)', () => {
    const s = situacaoAutorizacao([aut('2026-01-01', '2026-12-20')], '2026-11-27');
    expect(s).toMatchObject({ situacao: 'vencendo', diasRestantes: 23 });
  });

  it('o último dia da vigência ainda vale; o dia seguinte não', () => {
    expect(situacaoAutorizacao([aut('2026-01-01', '2026-11-27')], '2026-11-27').situacao).toBe('vencendo');
    expect(situacaoAutorizacao([aut('2026-01-01', '2026-11-26')], '2026-11-27').situacao).toBe('vencida');
  });

  it('autorização que ainda não começou não vale', () => {
    expect(situacaoAutorizacao([aut('2026-12-01', '2027-12-01')], '2026-11-27').situacao).toBe('sem_autorizacao');
  });

  it('revogada não vale, mesmo dentro da vigência', () => {
    expect(situacaoAutorizacao([aut('2026-01-01', '2027-12-31', '2026-06-01T10:00:00Z')], '2026-11-27').situacao).toBe('sem_autorizacao');
  });

  it('com várias, vale a vigente que vai mais longe', () => {
    const s = situacaoAutorizacao([aut('2025-01-01', '2025-12-31'), aut('2026-01-01', '2026-12-10'), aut('2026-06-01', '2027-06-01')], '2026-11-27');
    expect(s).toMatchObject({ situacao: 'autorizado', vigenteAte: '2027-06-01' });
  });
});

describe('liberacaoExportacao (doc 03 §6: ação com kit sem autorização válida não exporta)', () => {
  it('credor sem autorização: bloqueado', () => {
    const r = liberacaoExportacao({ tipo: 'credor', arquivado: false }, situacaoAutorizacao([], '2026-11-27'));
    expect(r.liberada).toBe(false);
    expect(r.motivo).toMatch(/autoriza/i);
  });

  it('credor com autorização vencida: bloqueado', () => {
    expect(liberacaoExportacao({ tipo: 'credor', arquivado: false }, situacaoAutorizacao([aut('2025-01-01', '2025-12-31')], '2026-11-27')).liberada).toBe(false);
  });

  it('credor autorizado ou vencendo: liberado', () => {
    expect(liberacaoExportacao({ tipo: 'credor', arquivado: false }, situacaoAutorizacao([aut('2026-01-01', '2026-12-01')], '2026-11-27')).liberada).toBe(true);
  });

  it('kit arquivado nunca exporta', () => {
    expect(liberacaoExportacao({ tipo: 'credor', arquivado: true }, situacaoAutorizacao([aut('2026-01-01', '2027-12-01')], '2026-11-27')).liberada).toBe(false);
  });

  it('kit de tenant (a própria assessoria) não depende de autorização', () => {
    expect(liberacaoExportacao({ tipo: 'tenant', arquivado: false }, situacaoAutorizacao([], '2026-11-27')).liberada).toBe(true);
  });
});

describe('vigenteEm (DF-03: ofertas e canais com validade)', () => {
  it('respeita início e fim inclusivos; fim nulo = sem prazo', () => {
    expect(vigenteEm({ validoDe: '2026-11-01', validoAte: '2026-11-30' }, '2026-11-30')).toBe(true);
    expect(vigenteEm({ validoDe: '2026-11-01', validoAte: '2026-11-30' }, '2026-12-01')).toBe(false);
    expect(vigenteEm({ validoDe: '2026-11-28', validoAte: null }, '2026-11-27')).toBe(false);
    expect(vigenteEm({ validoDe: '2026-01-01', validoAte: null }, '2030-01-01')).toBe(true);
  });
});

describe('schemas', () => {
  it('Brand Kit: cores só em hex de 6 dígitos e raio na escala 16/24/32', () => {
    const base = { tipo: 'credor', nome: 'Loja Ficticia', cores: { primaria: '#123ABC' }, raioBloco: 16 };
    expect(BrandKitEntrada.safeParse(base).success).toBe(true);
    expect(BrandKitEntrada.safeParse({ ...base, cores: { primaria: 'red' } }).success).toBe(false);
    expect(BrandKitEntrada.safeParse({ ...base, raioBloco: 20 }).success).toBe(false);
  });

  it('Brand Kit: domínios permitidos sem esquema nem caminho', () => {
    const base = { tipo: 'credor', nome: 'Loja Ficticia', cores: {}, raioBloco: 24 };
    expect(BrandKitEntrada.safeParse({ ...base, dominiosPermitidos: ['negocie.exemplo.com.br'] }).success).toBe(true);
    expect(BrandKitEntrada.safeParse({ ...base, dominiosPermitidos: ['https://negocie.exemplo.com.br/x'] }).success).toBe(false);
  });

  it('Autorização: fim não pode ser antes do início', () => {
    const base = { contrato: 'CT-0001/2026', responsavel: 'Rita Ficticia', assinadaEm: '2026-01-10', vigenciaInicio: '2026-01-10', vigenciaFim: '2027-01-09' };
    expect(AutorizacaoEntrada.safeParse(base).success).toBe(true);
    expect(AutorizacaoEntrada.safeParse({ ...base, vigenciaFim: '2025-12-31' }).success).toBe(false);
  });

  it('Oferta: exige fonte e valor (exceto selo)', () => {
    const base = { tipo: 'desconto_percentual', descricao: 'Feirao', valor: 90, fonte: 'Regulamento Feirao 2026', validoDe: '2026-11-01', validoAte: '2026-11-30' };
    expect(OfertaEntrada.safeParse(base).success).toBe(true);
    expect(OfertaEntrada.safeParse({ ...base, fonte: '' }).success).toBe(false);
    expect(OfertaEntrada.safeParse({ ...base, valor: null }).success).toBe(false);
    expect(OfertaEntrada.safeParse({ ...base, tipo: 'selo', valor: null }).success).toBe(true);
    expect(OfertaEntrada.safeParse({ ...base, valor: 120 }).success).toBe(false);
  });

  it('Código do texto (DF-02): SMS-PRE-1, S01, A01, C01, EML-ULT', () => {
    for (const c of ['SMS-PRE-1', 'S01', 'A01', 'C01', 'EML-ULT']) expect(CodigoModelo.safeParse(c).success, c).toBe(true);
    expect(CodigoModelo.parse('sms-pre-2')).toBe('SMS-PRE-2');
    for (const c of ['', '-A', 'SMS PRE', 'SMS--1', 'Á01', 'X'.repeat(30)]) expect(CodigoModelo.safeParse(c).success, c).toBe(false);
  });
});
