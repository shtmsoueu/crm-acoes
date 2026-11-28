// Regras puras do mailing (doc 05 §3, §6.1). Dados 100% fictícios.
import { describe, expect, it } from 'vitest';
import {
  avaliarMensagem,
  codificar,
  cpfFinal,
  criarDistribuidorAB,
  criarRodizio,
  ehOptOut,
  formatarDataCurta,
  formatarMoeda,
  formatarTelefone,
  formatarTelefoneVisivel,
  linhaCsv,
  mesclarTexto,
  nomeArquivo,
  normalizarEvento,
} from '../src/index';

describe('formatos', () => {
  it('telefone nos três formatos do perfil', () => {
    expect(formatarTelefone('+5511987654321', 'ddi')).toBe('5511987654321');
    expect(formatarTelefone('+5511987654321', 'nacional')).toBe('11987654321');
    expect(formatarTelefone('+5511987654321', 'e164')).toBe('+5511987654321');
  });

  it('WhatsApp visível no padrão do pior caso: (11) 99999-9999', () => {
    expect(formatarTelefoneVisivel('+5511987654321')).toBe('(11) 98765-4321');
    expect(formatarTelefoneVisivel('+551133334444')).toBe('(11) 3333-4444');
  });

  it('moeda em pt-BR com espaço comum (o NBSP do Intl não é GSM-7)', () => {
    expect(formatarMoeda(1234.5)).toBe('R$ 1.234,50');
    expect(formatarMoeda(99999.99)).toBe('R$ 99.999,99');
    expect(formatarMoeda(0.9)).toBe('R$ 0,90');
    expect(formatarMoeda(1_000_000)).toBe('R$ 1.000.000,00');
  });

  it('data curta dd/mm e final do CPF ddd-dd', () => {
    expect(formatarDataCurta('2026-12-31')).toBe('31/12');
    expect(cpfFinal('52998224725')).toBe('247-25');
  });
});

describe('mesclarTexto', () => {
  it('troca marcadores e translitera só os valores', () => {
    const r = mesclarTexto('{primeiro_nome}, pague em {banco_origem}', {
      primeiro_nome: 'Joana',
      banco_origem: 'Banco Ficção',
    });
    expect(r).toEqual({ texto: 'Joana, pague em Banco Ficcao', semValor: [] });
  });

  it('marcador sem valor (ausente, null ou vazio) é listado e não some do texto', () => {
    const r = mesclarTexto('Oi {primeiro_nome}, acesse {link} ate {data_limite}', {
      primeiro_nome: 'Ana',
      link: null,
      data_limite: '',
    });
    expect(r.semValor).toEqual(['link', 'data_limite']);
    expect(r.texto).toContain('{link}');
  });
});

describe('avaliarMensagem (recontagem por linha, DF-01)', () => {
  it('160 caracteres passa; 161 estoura', () => {
    expect(avaliarMensagem('a'.repeat(160))).toEqual({ motivo: null, unidades: 160 });
    expect(avaliarMensagem('a'.repeat(161)).motivo).toBe('acima_do_limite');
  });

  it('acento ou caractere de extensão barra mesmo dentro do limite', () => {
    expect(avaliarMensagem('Ola José').motivo).toBe('caractere_invalido');
    expect(avaliarMensagem('valor {x}').motivo).toBe('caractere_invalido');
  });
});

describe('criarDistribuidorAB (estratificado)', () => {
  it('é determinístico pela semente', () => {
    const a = criarDistribuidorAB(['A', 'B'], 'semente-1');
    const b = criarDistribuidorAB(['A', 'B'], 'semente-1');
    const seq = (d: typeof a) => Array.from({ length: 50 }, () => d.atribuir('0-30'));
    expect(seq(a)).toEqual(seq(b));
  });

  it('cada estrato fica dividido em partes iguais (diferença máxima 1)', () => {
    const d = criarDistribuidorAB(['A', 'B', 'C'], 'teste');
    const contagem: Record<string, Record<string, number>> = {};
    const estratos = ['0-30', '31-60', '61-90'];
    for (let i = 0; i < 9_001; i++) {
      const e = estratos[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0]!;
      const r = d.atribuir(e);
      contagem[e] ??= {};
      contagem[e][r] = (contagem[e][r] ?? 0) + 1;
    }
    for (const e of estratos) {
      const v = Object.values(contagem[e]!);
      expect(v).toHaveLength(3);
      expect(Math.max(...v) - Math.min(...v)).toBeLessThanOrEqual(1);
    }
  });

  it('não é uma alternância fixa A, B, A, B', () => {
    const d = criarDistribuidorAB(['A', 'B'], 'aleatorio');
    const seq = Array.from({ length: 40 }, () => d.atribuir(null)).join('');
    expect(seq).not.toBe('AB'.repeat(20));
    expect(seq).not.toBe('BA'.repeat(20));
  });

  it('uma variação só: sempre ela', () => {
    const d = criarDistribuidorAB(['A'], 'x');
    expect(new Set(Array.from({ length: 10 }, () => d.atribuir('qualquer')))).toEqual(new Set(['A']));
  });
});

describe('criarRodizio (DF-06)', () => {
  it('distribui em partes iguais, na ordem', () => {
    const r = criarRodizio(['w1', 'w2', 'w3']);
    const saida = Array.from({ length: 10 }, () => r.proximo());
    expect(saida.slice(0, 6)).toEqual(['w1', 'w2', 'w3', 'w1', 'w2', 'w3']);
    const cont = saida.reduce<Record<string, number>>((a, x) => ({ ...a, [x!]: (a[x!] ?? 0) + 1 }), {});
    expect(cont).toEqual({ w1: 4, w2: 3, w3: 3 });
  });

  it('sem números: null', () => {
    expect(criarRodizio([]).proximo()).toBeNull();
  });
});

describe('CSV e arquivo', () => {
  it('aspas só quando precisa e aspas internas dobradas', () => {
    expect(linhaCsv(['a', 'b;c', 'd"e', 'f\ng'], ';')).toBe('a;"b;c";"d""e";"f\ng"\r\n');
    expect(linhaCsv(['a', 'b;c'], ',')).toBe('a,b;c\r\n');
  });

  it('protege contra injeção de fórmula em planilha', () => {
    expect(linhaCsv(['=1+1', '+55', '-x', '@y'], ';')).toBe("'=1+1;'+55;'-x;'@y\r\n");
  });

  it('telefone com + não vira texto com apóstrofo quando é o formato E.164', () => {
    expect(linhaCsv(['+5511987654321'], ';', { semProtecao: [0] })).toBe('+5511987654321\r\n');
  });

  it('nome de arquivo sem caractere perigoso', () => {
    expect(
      nomeArquivo(
        '{credor}_{acao}_{data}_{parte}',
        { credor: 'Cartão Atacadão', acao: 'Régua/Dez 1', data: '20261128', parte: '01' },
        'csv',
      ),
    ).toBe('Cartao-Atacadao_Regua-Dez-1_20261128_01.csv');
  });

  it('latin1 grava 1 byte por letra acentuada; utf8 grava 2', () => {
    expect(codificar('ção', 'latin1')).toHaveLength(3);
    expect(codificar('ção', 'utf8')).toHaveLength(5);
  });
});

describe('retorno', () => {
  it('normaliza status da plataforma (sem acento e sem caixa)', () => {
    expect(normalizarEvento('ENTREGUE', null)).toBe('entregue');
    expect(normalizarEvento('Não Entregue', null)).toBe('nao_entregue');
    expect(normalizarEvento('numero invalido', null)).toBe('invalido');
    expect(normalizarEvento('click', null)).toBe('clique');
    expect(normalizarEvento('qualquer coisa', null)).toBeNull();
  });

  it('resposta SAIR e afins vira opt-out, mesmo com status de entregue', () => {
    for (const r of [
      'SAIR',
      'sair',
      ' Sair. ',
      'PARE',
      'pare de mandar',
      'stop',
      'Cancelar',
      'descadastrar',
      'NÃO QUERO MAIS',
      'remover',
    ]) {
      expect(ehOptOut(r), r).toBe(true);
      expect(normalizarEvento('entregue', r), r).toBe('opt_out');
    }
  });

  it('resposta comum não é opt-out', () => {
    for (const r of ['quero negociar', 'ok obrigado', 'qual o valor?', 'saiu o boleto?']) {
      expect(ehOptOut(r), r).toBe(false);
      expect(normalizarEvento('entregue', r), r).toBe('resposta');
    }
  });
});
