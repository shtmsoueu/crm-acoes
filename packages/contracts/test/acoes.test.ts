import { describe, expect, it } from 'vitest';
import { AcaoEntrada, descreverJanela, JanelaDisparo, PerfilExportacaoEntrada } from '../src/index';

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('janela de disparo (DF-07)', () => {
  it('descreve faixas contínuas e soltas, em ordem', () => {
    expect(
      descreverJanela([
        { dias: [6], inicio: '08:00', fim: '14:00' },
        { dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '20:00' },
      ]),
    ).toBe('seg-sex 08:00-20:00; sab 08:00-14:00');
    expect(descreverJanela([{ dias: [1, 3, 5], inicio: '09:00', fim: '18:00' }])).toBe(
      'seg,qua,sex 09:00-18:00',
    );
    expect(descreverJanela([])).toBe('sem janela cadastrada');
  });

  it('recusa fim antes do início, hora inválida e dia repetido entre faixas', () => {
    expect(JanelaDisparo.safeParse([{ dias: [1], inicio: '20:00', fim: '08:00' }]).success).toBe(false);
    expect(JanelaDisparo.safeParse([{ dias: [1], inicio: '8h', fim: '20:00' }]).success).toBe(false);
    expect(
      JanelaDisparo.safeParse([
        { dias: [1, 2], inicio: '08:00', fim: '12:00' },
        { dias: [2], inicio: '13:00', fim: '18:00' },
      ]).success,
    ).toBe(false);
  });
});

describe('perfil de exportação (doc 05 §2)', () => {
  const base = {
    nome: 'Perfil ficticio',
    plataforma: 'Plataforma ficticia',
    colunas: [
      { titulo: 'tel', campo: 'telefone' },
      { titulo: 'msg', campo: 'mensagem' },
      { titulo: 'Cod_Modelo', campo: 'cod_modelo' },
    ],
  };

  it('aceita o mínimo e preenche os padrões', () => {
    const p = PerfilExportacaoEntrada.parse(base);
    expect(p).toMatchObject({
      formato: 'csv',
      delimitador: ';',
      codificacao: 'utf8',
      limiteLinhas: 50_000,
      formatoTelefone: 'ddi',
    });
  });

  it('exige telefone, mensagem e Cod_Modelo (DF-02); valor fixo precisa de valor', () => {
    expect(PerfilExportacaoEntrada.safeParse({ ...base, colunas: base.colunas.slice(0, 2) }).success).toBe(
      false,
    );
    expect(
      PerfilExportacaoEntrada.safeParse({
        ...base,
        colunas: [...base.colunas, { titulo: 'cc', campo: 'fixo' }],
      }).success,
    ).toBe(false);
    expect(
      PerfilExportacaoEntrada.safeParse({
        ...base,
        colunas: [...base.colunas, { titulo: 'TEL', campo: 'id_cliente' }],
      }).success,
    ).toBe(false);
  });

  it('nome de arquivo sem barra nem espaço', () => {
    expect(PerfilExportacaoEntrada.safeParse({ ...base, nomeArquivo: '../x' }).success).toBe(false);
    expect(PerfilExportacaoEntrada.safeParse({ ...base, nomeArquivo: 'sms_{credor}_{parte}' }).success).toBe(
      true,
    );
  });
});

describe('Ação', () => {
  const texto = (n: number, grupo: string | null = null) => ({ fraseologiaId: UUID(n), grupo });
  const base = { nome: 'Acao ficticia', brandKitId: UUID(1), segmentoId: UUID(2), variacoes: [texto(3)] };

  it('tipo é obrigatório; Ativo pede objetivo', () => {
    expect(AcaoEntrada.safeParse(base).success).toBe(false);
    expect(AcaoEntrada.safeParse({ ...base, tipo: 'ativo' }).success).toBe(false);
    expect(AcaoEntrada.safeParse({ ...base, tipo: 'ativo', objetivo: 'quitacao' }).success).toBe(true);
    expect(AcaoEntrada.parse({ ...base, tipo: 'vencimentos' })).toMatchObject({
      regraTelefone: 'melhor_celular',
      maxTelefones: 1,
      estratificarPor: 'faixa_atraso',
      perfilId: null,
      objetivo: null,
      regua: [],
    });
  });

  it('de 1 a 12 textos, sem repetir no mesmo grupo; não mistura "todos" com "por etapa"; link só https', () => {
    const v = (variacoes: unknown) => AcaoEntrada.safeParse({ ...base, tipo: 'vencimentos', variacoes }).success;
    expect(v([])).toBe(false);
    expect(v([texto(3), texto(3)])).toBe(false);
    expect(v([texto(3, 'atraso'), texto(3, 'preventivo')])).toBe(true);
    expect(v([texto(3, 'atraso'), texto(4)])).toBe(false);
    expect(v(Array.from({ length: 13 }, (_, i) => texto(i + 1)))).toBe(false);
    expect(AcaoEntrada.safeParse({ ...base, tipo: 'vencimentos', link: 'http://negocie.exemplo.com.br' }).success).toBe(
      false,
    );
  });
});
