import { describe, expect, it } from 'vitest';
import {
  degrauDoLead,
  descreverTipo,
  podeTransitar,
  prontidaoCredor,
  proximoPasso,
  REGUA_ATIVO_PADRAO,
  REGUA_VENCIMENTOS_PADRAO,
  usaRegua,
  variaveisDoTipo,
} from '../src';

describe('ciclo de vida da ação', () => {
  it('segue rascunho → pronta → arquivo_gerado → disparada → retorno_importado → concluida', () => {
    const caminho = ['rascunho', 'pronta', 'arquivo_gerado', 'disparada', 'retorno_importado', 'concluida'] as const;
    for (let i = 1; i < caminho.length; i++) expect(podeTransitar(caminho[i - 1]!, caminho[i]!)).toBe(true);
  });
  it('não pula etapas nem volta depois de disparada', () => {
    expect(podeTransitar('rascunho', 'arquivo_gerado')).toBe(false);
    expect(podeTransitar('pronta', 'disparada')).toBe(false);
    expect(podeTransitar('disparada', 'rascunho')).toBe(false);
    expect(podeTransitar('disparada', 'concluida')).toBe(false);
    expect(podeTransitar('arquivada', 'rascunho')).toBe(false);
  });
  it('o retorno prova o disparo; editar antes de disparar volta a rascunho', () => {
    expect(podeTransitar('arquivo_gerado', 'retorno_importado')).toBe(true);
    expect(podeTransitar('arquivo_gerado', 'rascunho')).toBe(true);
    expect(podeTransitar('pronta', 'rascunho')).toBe(true);
  });
  it('cada etapa tem um próximo passo; concluída e arquivada não', () => {
    expect(proximoPasso('rascunho')).toBe('Conferir');
    expect(proximoPasso('pronta')).toBe('Gerar arquivo');
    expect(proximoPasso('arquivo_gerado')).toBe('Marcar como disparada');
    expect(proximoPasso('disparada')).toBe('Importar retorno');
    expect(proximoPasso('retorno_importado')).toBe('Concluir');
    expect(proximoPasso('concluida')).toBeNull();
    expect(proximoPasso('arquivada')).toBeNull();
  });
});

describe('régua (qual texto cada cliente recebe)', () => {
  it('vencimentos: D-3 a D-1, D0, D+1 em diante, véspera da quebra (M3)', () => {
    const de = (d: number | null) => degrauDoLead(REGUA_VENCIMENTOS_PADRAO, d);
    expect([de(-3), de(-1), de(0), de(1), de(5), de(6)]).toEqual([
      'antecipacao',
      'antecipacao',
      'preventivo',
      'atraso',
      'atraso',
      'ultimo_aviso',
    ]);
    expect(de(-4)).toBeNull();
    expect(de(7)).toBeNull();
    expect(de(null)).toBeNull();
  });
  it('ativo: faixas de atraso padrão', () => {
    expect(degrauDoLead(REGUA_ATIVO_PADRAO, 45)).toBe('31-60');
    expect(degrauDoLead(REGUA_ATIVO_PADRAO, 999)).toBe('360+');
  });
  it('só filtra quando há mais de uma etapa, ou texto por faixa no ativo', () => {
    expect(usaRegua('vencimentos', ['preventivo', 'preventivo'])).toBe(false);
    expect(usaRegua('vencimentos', ['preventivo', 'atraso'])).toBe(true);
    expect(usaRegua('ativo', [null, null])).toBe(false);
    expect(usaRegua('ativo', ['0-30'])).toBe(true);
    // ação antiga (textos sem grupo): todos recebem
    expect(usaRegua('vencimentos', [null])).toBe(false);
  });
});

describe('tipo de ação', () => {
  it('vencimentos não oferece valor de proposta', () => {
    expect(variaveisDoTipo('vencimentos')).not.toContain('valor_proposta');
    expect(variaveisDoTipo('ativo')).toContain('valor_proposta');
  });
  it('descreve o tipo para a tela', () => {
    expect(descreverTipo({ tipo: 'vencimentos', objetivo: null, grupos: ['atraso', 'preventivo'] })).toBe(
      'Vencimentos · Preventivo, Atraso da parcela',
    );
    expect(descreverTipo({ tipo: 'ativo', objetivo: 'quitacao', grupos: [null] })).toBe('Ativo · Quitação');
  });
});

describe('credor pronto para disparo', () => {
  it('aponta cada item que falta e onde corrigir', () => {
    const r = prontidaoCredor('kit1', { autorizado: false, dominio: false, horario: true, centroCusto: false });
    expect(r.pronto).toBe(false);
    expect(r.itens.map((i) => [i.id, i.ok])).toEqual([
      ['autorizacao', false],
      ['dominio', false],
      ['horario', true],
      ['centro_custo', false],
    ]);
    expect(r.itens[0]!.href).toBe('/marcas/kit1');
    expect(r.itens[3]!.href).toBe('/configuracoes/kolmeya');
  });
});
