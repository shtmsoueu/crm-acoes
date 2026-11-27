import { FAIXAS_ATRASO_PADRAO, FiltrosSegmento, type Funil } from '@crm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executarPipeline, mascararLead, validarMapeamento, type ConfigPipeline } from '../src/index';
import { aleatorio, cpfFicticio, linhaFicticia, MAPEAMENTO, type Linha } from './fixtures';

const config = (extra: Partial<ConfigPipeline> = {}): ConfigPipeline => ({
  mapeamento: MAPEAMENTO,
  faixasAtraso: [...FAIXAS_ATRASO_PADRAO],
  filtros: FiltrosSegmento.parse({}),
  bancosOrigem: [{ codigo: '001', nome: 'Banco Ficticio Alfa', exibirNome: true }],
  ...extra,
});

/** entrada − descartes = saída em cada etapa, etapas encadeadas e totais coerentes. */
function conferirFunil(funil: Funil) {
  expect(funil.etapas.map((e) => e.etapa)).toEqual(['extrair', 'mapear', 'normalizar', 'validar', 'enriquecer', 'filtrar', 'suprimir', 'deduplicar']);
  for (const e of funil.etapas) {
    const descartes = Object.values(e.descartes).reduce((a, b) => a + b, 0);
    expect(e.entrada - descartes, e.etapa).toBe(e.saida);
  }
  for (let i = 1; i < funil.etapas.length; i++) {
    expect(funil.etapas[i]!.entrada).toBe(funil.etapas[i - 1]!.saida);
  }
  expect(funil.entrada).toBe(funil.etapas[0]!.entrada);
  expect(funil.saida).toBe(funil.etapas.at(-1)!.saida);
}

const etapa = (funil: Funil, nome: string) => funil.etapas.find((e) => e.etapa === nome)!;

describe('validarMapeamento', () => {
  const colunas = Object.keys(linhaFicticia(1));

  it('mapeamento completo é válido', () => {
    expect(validarMapeamento(colunas, MAPEAMENTO)).toEqual([]);
  });

  it('coluna inexistente na origem é apontada', () => {
    const erros = validarMapeamento(colunas, { ...MAPEAMENTO, telefones: ['NAO_EXISTE'] });
    expect(erros.join(' ')).toContain('NAO_EXISTE');
  });

  it('campo obrigatório sem coluna nem valor fixo é apontado', () => {
    const { credor: _c, ...campos } = MAPEAMENTO.campos;
    const erros = validarMapeamento(colunas, { ...MAPEAMENTO, campos });
    expect(erros.join(' ')).toContain('credor');
  });

  it('valor fixo supre campo obrigatório (segmento de um credor só)', () => {
    const { credor: _c, ...campos } = MAPEAMENTO.campos;
    expect(validarMapeamento(colunas, { ...MAPEAMENTO, campos, fixos: { credor: 'Credor Ficticio' } })).toEqual([]);
  });

  it('pipeline recusa mapeamento inválido sem ecoar dados', async () => {
    await expect(executarPipeline([linhaFicticia(1)], config({ mapeamento: { ...MAPEAMENTO, emails: ['X'] } }))).rejects.toThrow(
      /Mapeamento inválido/,
    );
  });
});

describe('pipeline de higienização', () => {
  it('lead válido sai no formato canônico, normalizado e enriquecido', async () => {
    const { leads, funil } = await executarPipeline([linhaFicticia(7, { FIXO: '(21) 3456-7890' })], config());
    conferirFunil(funil);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toEqual({
      id_externo: 'CT-000007',
      cpf_cnpj: cpfFicticio(7),
      nome_completo: 'Carla Teste Rocha',
      primeiro_nome: 'Carla',
      telefones: [
        { e164: expect.stringMatching(/^\+5511\d{9}$/), celular: true },
        { e164: '+552134567890', celular: false },
      ],
      emails: ['cliente7@carteira.exemplo'],
      credor: 'Credor Ficticio',
      produto: 'Cartao',
      dias_atraso: 17,
      faixa_atraso: '0-30',
      valor_divida: 1234.56,
      valor_proposta: 617.28,
      link_negociacao: 'https://neg.exemplo/c/7',
      banco_origem: '001',
      banco_origem_nome: 'Banco Ficticio Alfa',
      flags: { acordo_ativo: false, opt_out: false, obito: false, judicial: false },
    });
  });

  it('primeiro nome sem título e sem acento (DF-01)', async () => {
    const { leads } = await executarPipeline([linhaFicticia(3, { NOME: 'Dra. Íris Fictícia' })], config());
    expect(leads[0]!.primeiro_nome).toBe('Iris');
  });

  it('cenário misto: cada descarte cai na etapa e no motivo certos', async () => {
    const linhas: Linha[] = [
      linhaFicticia(1), // ok
      linhaFicticia(2, { DOCUMENTO: '123.456.789-00' }), // cpf inválido
      linhaFicticia(3, { DOCUMENTO: '' }), // cpf ausente
      linhaFicticia(4, { NOME: '   ' }), // nome ausente
      linhaFicticia(5, { CONTRATO: '' }), // id ausente
      linhaFicticia(6, { OPTOUT: 'S' }), // opt-out
      linhaFicticia(8, { ACORDO: 'SIM' }), // acordo ativo
      linhaFicticia(9, { OBITO: '1' }), // óbito
      linhaFicticia(10, { JUDICIAL: 'X' }), // judicial
      linhaFicticia(1, { CONTRATO: 'CT-OUTRO' }), // mesmo CPF do 1 → duplicado
      {}, // linha vazia
      linhaFicticia(11, { CREDOR: '' }), // credor ausente
    ];
    const { leads, funil } = await executarPipeline(linhas, config());
    conferirFunil(funil);
    expect(funil.entrada).toBe(12);
    expect(etapa(funil, 'extrair').descartes).toEqual({ linha_vazia: 1 });
    expect(etapa(funil, 'validar').descartes).toEqual({
      cpf_cnpj_invalido: 1,
      cpf_cnpj_ausente: 1,
      nome_ausente: 1,
      id_externo_ausente: 1,
      credor_ausente: 1,
    });
    expect(etapa(funil, 'suprimir').descartes).toEqual({ opt_out: 1, acordo_ativo: 1, obito: 1, judicial: 1 });
    expect(etapa(funil, 'deduplicar').descartes).toEqual({ duplicado_cpf_cnpj: 1 });
    expect(leads.map((l) => l.id_externo)).toEqual(['CT-000001']);
    expect(funil.saida).toBe(1);
  });

  it('telefone inválido sai da lista sem descartar o lead (vira aviso)', async () => {
    const { leads, funil } = await executarPipeline([linhaFicticia(1, { FIXO: '(20) 1234-5678' })], config());
    expect(leads[0]!.telefones).toHaveLength(1);
    expect(etapa(funil, 'normalizar').avisos).toMatchObject({ telefone_invalido: 1 });
    conferirFunil(funil);
  });

  it('telefones repetidos no mesmo lead ficam uma vez só', async () => {
    const { leads } = await executarPipeline([linhaFicticia(1, { FIXO: '+55 (11) 98000-0001', CELULAR: '11 98000-0001' })], config());
    expect(leads[0]!.telefones.map((t) => t.e164)).toEqual(['+5511980000001']);
  });

  it('CPF sem zero à esquerda (Excel) é recomposto e validado', async () => {
    const cpf = cpfFicticio(5).replace(/^1/, '0'); // força base iniciando em zero
    const base = cpf.slice(0, 9);
    const { calcularDvCpf } = await import('@crm/contracts');
    const valido = base + calcularDvCpf(base);
    const { leads } = await executarPipeline([linhaFicticia(5, { DOCUMENTO: Number(valido) })], config());
    expect(leads[0]!.cpf_cnpj).toBe(valido);
  });

  it('valor fixo de credor do segmento é aplicado', async () => {
    const { credor: _c, ...campos } = MAPEAMENTO.campos;
    const { leads } = await executarPipeline([linhaFicticia(1)], config({ mapeamento: { ...MAPEAMENTO, campos, fixos: { credor: 'Credor Fixo Ficticio' } } }));
    expect(leads[0]!.credor).toBe('Credor Fixo Ficticio');
  });

  it('banco de origem não mapeado sai sem nome (DC-03)', async () => {
    const { leads } = await executarPipeline([linhaFicticia(1, { BANCO: 'DESENROLA' })], config());
    expect(leads[0]).toMatchObject({ banco_origem: 'DESENROLA', banco_origem_nome: null });
  });
});

describe('filtros visuais do segmento', () => {
  const linhas = [
    linhaFicticia(1, { DIAS: '20', SALDO: '100,00', CREDOR: 'Credor A Ficticio' }),
    linhaFicticia(2, { DIAS: '45', SALDO: '2.000,00', CREDOR: 'Credor A Ficticio' }),
    linhaFicticia(3, { DIAS: '200', SALDO: '50,00', CREDOR: 'Credor B Ficticio' }),
    linhaFicticia(4, { DIAS: '45', SALDO: '300,00', CREDOR: 'Credor A Ficticio', CELULAR: '(21) 3456-7890', EMAIL: '' }),
  ];

  it('credor, faixa, atraso, valor, celular e e-mail', async () => {
    const filtros = FiltrosSegmento.parse({ credores: ['Credor A Ficticio'], faixas: ['31-60'], valorMin: 200, exigirCelular: true });
    const { leads, funil } = await executarPipeline(linhas, config({ filtros }));
    conferirFunil(funil);
    expect(leads.map((l) => l.id_externo)).toEqual(['CT-000002']);
    expect(etapa(funil, 'filtrar').descartes).toEqual({ fora_credor: 1, fora_faixa: 1, sem_celular: 1 });
  });

  it('comparação de credor ignora caixa e espaços', async () => {
    const filtros = FiltrosSegmento.parse({ credores: ['  credor b ficticio '] });
    const { leads } = await executarPipeline(linhas, config({ filtros }));
    expect(leads.map((l) => l.id_externo)).toEqual(['CT-000003']);
  });

  it('exigirEmail descarta lead sem e-mail válido', async () => {
    const { funil } = await executarPipeline(linhas, config({ filtros: FiltrosSegmento.parse({ exigirEmail: true }) }));
    expect(etapa(funil, 'filtrar').descartes).toEqual({ sem_email: 1 });
  });
});

describe('lista de supressão (blacklist)', () => {
  it('documento na lista descarta o lead; telefone/e-mail na lista saem só do lead', async () => {
    const bloqueado = cpfFicticio(2);
    const { leads, funil } = await executarPipeline([linhaFicticia(1, { FIXO: '(21) 3456-7890' }), linhaFicticia(2)], config({
      supressao: {
        documento: (d) => d === bloqueado,
        telefone: (t) => t === '+552134567890',
        email: (e) => e === 'cliente1@carteira.exemplo',
      },
    }));
    conferirFunil(funil);
    expect(etapa(funil, 'suprimir').descartes).toEqual({ lista_supressao: 1 });
    expect(etapa(funil, 'suprimir').avisos).toMatchObject({ telefone_suprimido: 1, email_suprimido: 1 });
    expect(leads[0]!.telefones.map((t) => t.e164)).not.toContain('+552134567890');
    expect(leads[0]!.emails).toEqual([]);
  });

  it('se a supressão tirar o único celular e o segmento exige celular, o lead sai', async () => {
    const { leads, funil } = await executarPipeline([linhaFicticia(1)], config({
      filtros: FiltrosSegmento.parse({ exigirCelular: true }),
      supressao: { telefone: () => true },
    }));
    expect(leads).toEqual([]);
    expect(etapa(funil, 'suprimir').descartes).toEqual({ sem_celular_apos_supressao: 1 });
  });
});

describe('propriedade: o funil sempre bate (entrada − descartes = saída)', () => {
  it.each([1, 2, 3, 4, 5])('semente %i, 500 linhas com defeitos aleatórios', async (semente) => {
    const r = aleatorio(semente);
    const defeitos: ((n: number) => Linha)[] = [
      (n) => linhaFicticia(n),
      (n) => linhaFicticia(n, { DOCUMENTO: '000.000.000-00' }),
      (n) => linhaFicticia(n, { NOME: '' }),
      (n) => linhaFicticia(n, { OPTOUT: 'S' }),
      (n) => linhaFicticia(Math.floor(n / 3)), // duplicados
      (n) => linhaFicticia(n, { CELULAR: 'x', FIXO: '' }),
      (n) => linhaFicticia(n, { DIAS: 'abc', SALDO: 'abc' }),
      () => ({}),
    ];
    const linhas = Array.from({ length: 500 }, (_, i) => defeitos[Math.floor(r() * defeitos.length)]!(i));
    const filtros = FiltrosSegmento.parse({ exigirCelular: r() > 0.5, valorMin: r() > 0.5 ? 10 : null });
    const { leads, funil } = await executarPipeline(linhas, config({ filtros }));
    conferirFunil(funil);
    expect(funil.entrada).toBe(500);
    expect(leads).toHaveLength(funil.saida);
    expect(new Set(leads.map((l) => l.cpf_cnpj)).size).toBe(leads.length);
  });

  it('aceita fonte assíncrona (streaming)', async () => {
    async function* fonte() {
      for (let i = 0; i < 50; i++) yield linhaFicticia(i);
    }
    const { funil } = await executarPipeline(fonte(), config());
    conferirFunil(funil);
    expect(funil.entrada).toBe(50);
  });
});

describe('mascaramento e vazamento (regra 9)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('mascararLead esconde CPF, nome, telefones e e-mails', async () => {
    const { leads } = await executarPipeline([linhaFicticia(7)], config());
    const m = mascararLead(leads[0]!);
    expect(m.cpf_cnpj).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
    expect(m.nome_completo).toBe('Carla T. R.');
    expect(m.telefones[0]!.e164).toMatch(/^\+55 11 9\*{4}-\d{4}$/);
    expect(m.emails[0]).toBe('c***@carteira.exemplo');
    expect(JSON.stringify(m)).not.toContain(cpfFicticio(7));
  });

  it('o pipeline não escreve nada no console, nem com linhas defeituosas', async () => {
    const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    await executarPipeline([linhaFicticia(1, { DOCUMENTO: '123.456.789-00' }), linhaFicticia(2, { DIAS: '???' })], config());
    for (const e of espioes) expect(e).not.toHaveBeenCalled();
  });
});
