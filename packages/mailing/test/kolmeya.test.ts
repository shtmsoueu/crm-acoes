// Formatos do Kolmeya (docs/12 §4–§6): só arquivo, sem integração. Dados 100% fictícios.
import { describe, expect, it } from 'vitest';
import { normalizarCabecalhosRetorno } from '../src/index';
import {
  arquivoBlacklist,
  codacaoDoNome,
  ehRelatorioDisparosKolmeya,
  EXTENSOES_BLACKLIST,
  fichaMarkdown,
  montarFicha,
  nomeArquivo,
  normalizarEvento,
  soDigitos,
  telefoneKolmeya,
  temDelimitadorOuAspas,
  type EntradaFicha,
} from '../src/index';

describe('nome do arquivo (item 23)', () => {
  it('{codacao}_{carteira}_{fase}_{codmodelo}_{data}_{seq} em maiúsculas, sem acento', () => {
    expect(
      nomeArquivo(
        '{codacao}_{carteira}_{fase}_{codmodelo}_{data}_{seq}',
        { codacao: 'A0142', carteira: 'Serasa', fase: 'atraso', codmodelo: 'S-ATR-04', data: '20261128', seq: '01' },
        'txt',
        { maiusculas: true },
      ),
    ).toBe('A0142_SERASA_ATRASO_S-ATR-04_20261128_01.txt');
  });

  it('o "_" dentro de um valor vira "-": o nome continua separável por "_" na volta', () => {
    expect(
      nomeArquivo(
        '{codacao}_{carteira}_{fase}_{codmodelo}_{data}_{seq}',
        { codacao: 'A0007', carteira: 'Cartão Atacadão', fase: 'ultimo_aviso', codmodelo: 'AT-ULT-01', data: '20261201', seq: '02' },
        'txt',
        { maiusculas: true },
      ),
    ).toBe('A0007_CARTAO-ATACADAO_ULTIMO-AVISO_AT-ULT-01_20261201_02.txt');
  });

  it('{parte} continua valendo como sinônimo de {seq}', () => {
    expect(nomeArquivo('{credor}_{parte}', { credor: 'X', seq: '03' }, 'csv')).toBe('X_03.csv');
  });

  it('acha o CODACAO no começo do nome do job ou do arquivo', () => {
    expect(codacaoDoNome('A0142_SERASA_ATRASO_S-ATR-04_20261128_01.txt')).toBe('A0142');
    expect(codacaoDoNome('relatorios/A0142_SERASA_ATRASO_S-ATR-04_20261128_01')).toBe('A0142');
    expect(codacaoDoNome('[SMS] [27-11] CARREFOUR- ANTECIPACAO')).toBeNull();
    expect(codacaoDoNome('A12_x')).toBeNull();
  });
});

describe('campos do Layout Leal (item 22)', () => {
  it('telefone 55 + DDD + celular de 9 dígitos = 13 dígitos; fora disso, null', () => {
    expect(telefoneKolmeya('+5511987654321')).toBe('5511987654321');
    expect(telefoneKolmeya('+551133334444')).toBeNull(); // fixo: 12 dígitos
    expect(telefoneKolmeya('+5501987654321')).toBeNull(); // DDD inválido
  });

  it('CPF/CNPJ só com dígitos', () => {
    expect(soDigitos('123.456.789-09')).toBe('12345678909');
    expect(soDigitos('12.345.678/0001-95')).toBe('12345678000195');
  });

  it('mensagem com ";" ou aspas não pode ir para o arquivo (o Kolmeya não lê aspas)', () => {
    expect(temDelimitadorOuAspas('Serasa: pague; obrigado', ';')).toBe(true);
    expect(temDelimitadorOuAspas('Serasa: "oficial"', ';')).toBe(true);
    expect(temDelimitadorOuAspas('Serasa: pague, obrigado', ';')).toBe(false);
  });
});

describe('retorno do Kolmeya (item 5)', () => {
  it('status em texto do relatório "Disparos", em qualquer caixa', () => {
    expect(normalizarEvento('entregue', null)).toBe('entregue');
    expect(normalizarEvento('não entregue', null)).toBe('nao_entregue');
    expect(normalizarEvento('rejeitado no broker', null)).toBe('nao_entregue');
    expect(normalizarEvento('enviado', null)).toBe('enviado');
    expect(normalizarEvento('EXPIRADA', null)).toBe('nao_entregue');
    expect(normalizarEvento('Tentando Enviar', null)).toBe('pendente');
  });

  it('CSV genérico em inglês', () => {
    expect(normalizarEvento('Delivered', null)).toBe('entregue');
    expect(normalizarEvento('FAILED', null)).toBe('nao_entregue');
    expect(normalizarEvento('sent', null)).toBe('enviado');
    expect(normalizarEvento('expired', null)).toBe('nao_entregue');
  });

  it('reconhece o relatório "Disparos" pelo cabeçalho (com a coluna produto repetida)', () => {
    const brutos = 'telefone;nome;cpf;mensagem;status;enviada_em;lote;job;centro_custo;operadora;api;broker;produto;codigo;produto;cod_barras'.split(';');
    const colunas = normalizarCabecalhosRetorno(brutos);
    expect(colunas.filter((c) => c.startsWith('produto'))).toEqual(['produto', 'produto_2']);
    expect(ehRelatorioDisparosKolmeya(colunas)).toBe(true);
    expect(ehRelatorioDisparosKolmeya(['telefone', 'status'])).toBe(false);
  });

  it('arquivo de blacklist telefone;cpf para subir no Kolmeya', () => {
    const b = arquivoBlacklist([
      { telefone: '5511987654321', cpf: '12345678909' },
      { telefone: '5521912345678', cpf: null },
    ]);
    expect(b).toBe('telefone;cpf\r\n5511987654321;12345678909\r\n5521912345678;\r\n');
  });

  it('blacklist (P84): telefone obrigatório, CPF opcional; linha sem telefone fica de fora', () => {
    const b = arquivoBlacklist([
      { telefone: '', cpf: '12345678909' },
      { telefone: '  ', cpf: null },
      { telefone: '5511987654321', cpf: '' },
    ]);
    expect(b).toBe('telefone;cpf\r\n5511987654321;\r\n');
    expect(EXTENSOES_BLACKLIST).toEqual(['.csv', '.txt']);
  });
});

const ENTRADA: EntradaFicha = {
  acao: { codigo: 'A0142', nome: 'Serasa atraso dezembro', fase: 'atraso', credor: 'Serasa' },
  layoutKolmeya: 7,
  centro: { centroId: 900001, nome: 'SERASA FICTICIO', produto: 'sms-score-short-code', faixaScore: 3, removerNaoPerturbe: true },
  modoLote: '1000_min',
  dataDisparo: '2026-12-01',
  horaInicio: '09:00',
  janela: [{ dias: [1, 2, 3, 4, 5], inicio: '07:00', fim: '21:00' }],
  arquivos: [
    { nome: 'A0142_SERASA_ATRASO_S-ATR-04_20261128_01.txt', variacao: 'A', codModelo: 'S-ATR-04', linhas: 1000 },
    { nome: 'A0142_SERASA_ATRASO_S-ATR-05_20261128_01.txt', variacao: 'B', codModelo: 'S-ATR-05', linhas: 999 },
  ],
  textos: [
    { variacao: 'A', codModelo: 'S-ATR-04', texto: 'Serasa: {primeiro_nome}, regularize em {link}. SAIR p/ cancelar' },
    { variacao: 'B', codModelo: 'S-ATR-05', texto: 'Serasa: {primeiro_nome}, condicao especial em {link}. SAIR p/ cancelar' },
  ],
  precoSms: 0.047,
};

describe('ficha de disparo (item 26)', () => {
  it('segue o formulário "Novo envio" com os valores fixos de segurança', () => {
    const f = montarFicha(ENTRADA);
    expect(f.produto.rotulo).toBe('SMS Score (short code)');
    expect(f.centroCusto).toEqual({ id: 900001, nome: 'SERASA FICTICIO' });
    expect(f.faixaScore).toEqual({ valor: 3, rotulo: 'Alta' });
    expect(f.removerHistoricoNegativo).toBe(true);
    expect(f.ignorarBlacklist).toBe(false);
    expect(f.removerNaoPerturbe).toBe(true);
    expect(f.removerDuplicados).toBe('Telefones');
    expect(f.layout).toEqual({ id: 7, rotulo: 'Leal' });
    expect(f.broker.id).toBe(47);
    expect(f.inicio.janela).toBe('seg-sex 08:00-20:00');
  });

  it('linhas, custo estimado e o texto de cada Cod_Modelo no pior caso', () => {
    const f = montarFicha(ENTRADA);
    expect(f.linhas).toBe(1999);
    expect(f.custoEstimado).toBe(93.95);
    expect(f.textos[0]!.piorCaso).toContain('Maximilianos');
    expect(f.textos[0]!.caracteres).toBeLessThanOrEqual(160);
    expect(f.textos[0]!.mensagemPlataforma).toBeNull();
    expect(f.checklist.length).toBeGreaterThanOrEqual(5);
    expect(f.avisos).toEqual([]);
  });

  it('avisa: sem centro de custo, horário fora da janela, layout 2489 a confirmar', () => {
    const f = montarFicha({ ...ENTRADA, centro: null, horaInicio: '07:30', layoutKolmeya: 2489 });
    expect(f.avisos.join(' ')).toMatch(/centro de custo/i);
    expect(f.avisos.join(' ')).toMatch(/fora da janela/i);
    expect(f.avisos.join(' ')).toMatch(/2489/);
    expect(f.textos[0]!.mensagemPlataforma).toBe('Serasa: @_PRIMEIRO_NOME, regularize em {link}. SAIR p/ cancelar');
  });

  it('em .md, o preço unitário tem 3 casas e não perde a 4ª (item 11)', () => {
    expect(fichaMarkdown(montarFicha(ENTRADA))).toContain('(R$ 0,047 por SMS');
    expect(fichaMarkdown(montarFicha({ ...ENTRADA, precoSms: 0.0475 }))).toContain('(R$ 0,0475 por SMS');
  });

  it('em .md, legível para o operador', () => {
    const md = fichaMarkdown(montarFicha(ENTRADA));
    expect(md).toContain('# Ficha de disparo · A0142');
    expect(md).toContain('Ignorar blacklist: **NÃO**');
    expect(md).toContain('Remover histórico negativo: **SIM**');
    expect(md).toContain('S-ATR-04');
    expect(md).toContain('R$ 93,95');
    expect(md).toContain('R$ 0,047 por SMS');
    expect(md).toContain('- [ ]');
    expect(md).not.toMatch(/\d{11}/); // nenhum CPF/telefone
  });
});
