import { describe, expect, it, vi } from 'vitest';
import {
  garantirSemDadosDeLead,
  gerarVariacoes,
  LlmFake,
  montarPrompt,
  sugerirCodigo,
  validarFraseologia,
  type ContextoGeracao,
  type ContextoValidacao,
  type LlmProvider,
  type PedidoLlm,
} from '../src/index';
import { ABERTURA_FASE } from '../src/fake';
import { OBJETIVOS_POR_FASE, TOM_FASE } from '@crm/contracts';

const CTX: ContextoGeracao = {
  credor: 'Loja Exemplo',
  assessoria: 'Assessoria Ficticia',
  fase: 'atraso',
  objetivo: 'oferta_desconto',
  quantidade: 5,
  tomVoz: 'Respeitoso, direto, sem jargao',
  palavrasProibidas: ['SPC'],
  regrasVerbais: [{ tipo: 'usar', termo: 'condicao especial', orientacao: null }],
  ofertasVigentes: [{ tipo: 'desconto_percentual', valor: 90, descricao: 'Feirao ficticio' }],
  variaveis: ['primeiro_nome', 'link', 'data_limite', 'valor_proposta'],
  exemplos: ['{primeiro_nome}, a Loja Exemplo tem ate 90% off. Acesse {link}. SAIR p/ cancelar'],
};

const VAL: ContextoValidacao = {
  fase: 'atraso',
  remetentes: ['Loja Exemplo', 'Assessoria Ficticia'],
  dominiosPermitidos: [],
  palavrasProibidas: ['SPC'],
  ofertasVigentes: [{ tipo: 'desconto_percentual', valor: 90 }],
  variaveisDisponiveis: CTX.variaveis,
};
const validar = (t: string) => validarFraseologia(t, VAL);

const resposta = (textos: string[]) => ({
  texto: JSON.stringify({ variacoes: textos.map((t) => ({ texto: t, variaveis: [], intencao: 'teste' })) }),
  uso: { provedor: 'teste', modelo: 'teste', tokensEntrada: 10, tokensSaida: 20 },
});

const BOAS = [
  '{primeiro_nome}, a Loja Exemplo tem ate 90% de desconto para voce. Acesse {link} ate {data_limite}. SAIR p/ cancelar',
  '{primeiro_nome}, regularize com a Loja Exemplo com ate 80% de desconto: {link}. SAIR p/ cancelar',
  'Loja Exemplo: {primeiro_nome}, quite por {valor_proposta} ate {data_limite} em {link}. SAIR p/ cancelar',
];

describe('montarPrompt (regra 3: só placeholders)', () => {
  it('leva fase com tom, objetivo, regras, ofertas, variáveis e exemplos', () => {
    const { sistema, usuario } = montarPrompt(CTX);
    expect(sistema).toMatch(/160/);
    expect(sistema).toMatch(/sem acento/i);
    expect(usuario).toContain('acolhedor'); // tom da fase atraso (DC-05)
    expect(usuario).toContain('Loja Exemplo');
    expect(usuario).toContain('SPC');
    expect(usuario).toContain('ate 90%');
    expect(usuario).toContain('{primeiro_nome}');
    expect(usuario).toContain(CTX.exemplos[0]);
  });

  it('inclui o feedback da tentativa anterior', () => {
    expect(montarPrompt({ ...CTX, feedback: ['Texto 2: ACIMA DO LIMITE'] }).usuario).toContain('ACIMA DO LIMITE');
  });
});

describe('garantirSemDadosDeLead', () => {
  it.each([
    ['CPF', 'cliente 123.456.789-09'],
    ['CPF sem máscara', 'doc 12345678909'],
    ['e-mail', 'mande para fulano@exemplo.com'],
    ['celular', 'ligue (11) 98765-4321'],
  ])('recusa %s', (_n, texto) => {
    expect(() => garantirSemDadosDeLead(texto)).toThrow(/dado de lead/i);
  });

  it('aceita placeholders e o pior caso fictício', () => {
    expect(() => garantirSemDadosDeLead(montarPrompt(CTX).usuario)).not.toThrow();
  });
});

describe('gerarVariacoes (doc 04 §5)', () => {
  it('valida cada variação por código e para quando há 3 aprovadas', async () => {
    const provedor: LlmProvider = { nome: 'teste', gerar: vi.fn().mockResolvedValue(resposta(BOAS)) };
    const r = await gerarVariacoes({ provedor, contexto: CTX, validar });
    expect(r.tentativas).toBe(1);
    expect(r.variacoes).toHaveLength(3);
    expect(r.variacoes.every((v) => v.validacao.status === 'OK')).toBe(true);
    expect(r.usos).toHaveLength(1);
  });

  it('a contagem vem do validador, nunca do LLM', async () => {
    const mentiroso = JSON.stringify({ variacoes: [{ texto: BOAS[0], variaveis: [], intencao: 'x', caracteres: 3, segmentos: 1 }] });
    const provedor: LlmProvider = { nome: 'teste', gerar: async () => ({ texto: mentiroso, uso: resposta([]).uso }) };
    const r = await gerarVariacoes({ provedor, contexto: CTX, validar });
    expect(r.variacoes[0]!.validacao.caracteres).toBeGreaterThan(100);
  });

  it('regenera com o feedback dos erros (máx. 2 novas tentativas) quando há menos de 3 aprovadas', async () => {
    const longo = `${BOAS[0]} e mais um texto bem comprido para estourar o limite de caracteres de um SMS`;
    const gerar = vi
      .fn()
      .mockResolvedValueOnce(resposta([longo, BOAS[0]!]))
      .mockResolvedValueOnce(resposta([longo]))
      .mockResolvedValueOnce(resposta([BOAS[1]!]));
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar }, contexto: CTX, validar });
    expect(gerar).toHaveBeenCalledTimes(3);
    expect(r.tentativas).toBe(3);
    const segundo = gerar.mock.calls[1]![0] as PedidoLlm;
    expect(segundo.usuario).toContain('ACIMA DO LIMITE');
    // aprovadas primeiro, depois as que falharam (o humano vê o motivo)
    expect(r.variacoes.map((v) => v.validacao.status)).toEqual(['OK', 'OK', 'ACIMA DO LIMITE']);
  });

  it('exemplo aprovado com cara de dado de lead não vai ao LLM e não trava a geração (regra 3)', async () => {
    const gerar = vi.fn().mockResolvedValue(resposta(BOAS));
    const contexto = { ...CTX, exemplos: [...CTX.exemplos, 'Ana, CPF 123.456.789-09: acesse {link}. SAIR'] };
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar }, contexto, validar });
    expect(r.variacoes).toHaveLength(3);
    const pedido = gerar.mock.calls[0]![0] as PedidoLlm;
    expect(pedido.usuario).toContain(CTX.exemplos[0]);
    expect(pedido.usuario).not.toContain('123.456.789-09');
  });

  it('JSON inválido conta como tentativa e gera feedback, sem derrubar a geração', async () => {
    const gerar = vi
      .fn()
      .mockResolvedValueOnce({ texto: 'aqui estao as frases: ...', uso: resposta([]).uso })
      .mockResolvedValueOnce(resposta(BOAS));
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar }, contexto: CTX, validar });
    expect(r.tentativas).toBe(2);
    expect(r.variacoes).toHaveLength(3);
    expect(r.falhas[0]).toMatch(/JSON/);
  });

  it('aceita JSON cercado de bloco de código', async () => {
    const texto = '```json\n' + resposta(BOAS).texto + '\n```';
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar: async () => ({ texto, uso: resposta([]).uso }) }, contexto: CTX, validar });
    expect(r.variacoes).toHaveLength(3);
  });

  it('translitera automaticamente (DF-01: sem acento é obrigatório, sem toggle)', async () => {
    const comAcento = BOAS.map((t) => t.replace('voce', 'você').replace('regularize', 'regularizé'));
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar: async () => resposta(comAcento) }, contexto: CTX, validar });
    expect(r.variacoes.map((v) => v.texto).join(' ')).not.toMatch(/[éê]/);
    expect(r.variacoes.every((v) => v.validacao.status === 'OK')).toBe(true);
  });

  it('recusa montar pedido com dado de lead', async () => {
    const gerar = vi.fn();
    await expect(gerarVariacoes({ provedor: { nome: 'teste', gerar }, contexto: { ...CTX, regrasVerbais: [{ tipo: 'usar', termo: 'cliente', orientacao: 'Ana, CPF 123.456.789-09' }] }, validar })).rejects.toThrow(/dado de lead/i);
    expect(gerar).not.toHaveBeenCalled();
  });

  it('remove duplicadas e respeita a quantidade pedida', async () => {
    const r = await gerarVariacoes({ provedor: { nome: 'teste', gerar: async () => resposta([...BOAS, ...BOAS]) }, contexto: { ...CTX, quantidade: 3 }, validar });
    expect(r.variacoes).toHaveLength(3);
  });
});

describe('LlmFake', () => {
  it.each(['lembrete', 'oferta_desconto', 'quitacao', 'parcelamento', 'reativacao'] as const)('%s: devolve JSON no schema, com pelo menos 3 aprovadas pelo validador', async (objetivo) => {
    const r = await gerarVariacoes({ provedor: new LlmFake(), contexto: { ...CTX, objetivo }, validar });
    expect(r.variacoes.filter((v) => v.validacao.status === 'OK' && v.validacao.alertas.length === 0).length).toBeGreaterThanOrEqual(3);
    expect(r.usos[0]!.provedor).toBe('fake');
  });

  it.each(['lembrete', 'oferta_desconto', 'quitacao', 'parcelamento', 'reativacao'] as const)('%s: cabe em 160 com o nome de credor mais longo dos kits iniciais', async (objetivo) => {
    const credor = 'Cartao Atacadao';
    const ofertas = [
      { tipo: 'desconto_percentual' as const, valor: 99, descricao: 'x' },
      { tipo: 'parcelas' as const, valor: 30, descricao: 'x' },
      { tipo: 'valor_minimo' as const, valor: 9.9, descricao: 'x' },
    ];
    const r = await gerarVariacoes({
      provedor: new LlmFake(),
      contexto: { ...CTX, credor, objetivo, ofertasVigentes: ofertas },
      validar: (t) => validarFraseologia(t, { ...VAL, remetentes: [credor], ofertasVigentes: ofertas }),
    });
    expect(r.variacoes.filter((v) => v.validacao.status === 'OK' && v.validacao.alertas.length === 0).length).toBeGreaterThanOrEqual(3);
  });

  it.each(['antecipacao', 'preventivo', 'atraso', 'ultimo_aviso', 'pos_quebra'] as const)(
    '%s: segue o tom da fase e cabe em 160 nos objetivos que combinam com ela',
    async (fase) => {
      for (const objetivo of OBJETIVOS_POR_FASE[fase]) {
        const credor = 'Cartao Atacadao';
        const r = await gerarVariacoes({
          provedor: new LlmFake(),
          contexto: { ...CTX, credor, fase, objetivo },
          validar: (t) => validarFraseologia(t, { ...VAL, fase, remetentes: [credor], objetivo }),
        });
        const ok = r.variacoes.filter((v) => v.validacao.status === 'OK' && v.validacao.alertas.length === 0);
        expect(ok.length, `${fase}/${objetivo}`).toBeGreaterThanOrEqual(3);
        expect(r.variacoes[0]!.intencao).toContain(TOM_FASE[fase]);
        if (ABERTURA_FASE[fase]) expect(ok.every((v) => v.texto.startsWith(ABERTURA_FASE[fase]))).toBe(true);
      }
    },
  );

  it('não cita desconto sem oferta vigente', async () => {
    const semOferta = { ...CTX, ofertasVigentes: [] };
    const r = await gerarVariacoes({ provedor: new LlmFake(), contexto: semOferta, validar: (t) => validarFraseologia(t, { ...VAL, ofertasVigentes: [] }) });
    expect(r.variacoes.some((v) => v.texto.includes('%'))).toBe(false);
  });
});

describe('sugerirCodigo (DF-02)', () => {
  it('com prefixo da carteira: <prefixo>-<sigla da fase>-<nn>, o menor livre', () => {
    expect(sugerirCodigo('S', 'atraso', [])).toBe('S-ATR-01');
    expect(sugerirCodigo('C', 'preventivo', ['C-PRE-01', 'C-PRE-03'])).toBe('C-PRE-02');
    expect(sugerirCodigo('AR', 'atraso', ['S-ATR-01'])).toBe('AR-ATR-01');
  });

  it('os códigos antigos continuam ocupando o número', () => {
    expect(sugerirCodigo('S', 'atraso', ['S-ATR-01', 'SMS-ATR-1'])).toBe('S-ATR-02');
  });

  it('sem prefixo cadastrado, segue o padrão antigo SMS-<sigla>-<n>', () => {
    expect(sugerirCodigo(null, 'preventivo', [])).toBe('SMS-PRE-1');
    expect(sugerirCodigo(null, 'preventivo', ['SMS-PRE-1', 'SMS-PRE-3'])).toBe('SMS-PRE-2');
  });

  it('pula os já reservados na mesma geração', () => {
    expect(sugerirCodigo('S', 'atraso', ['S-ATR-01'], 2)).toBe('S-ATR-03');
    expect(sugerirCodigo(null, 'atraso', ['SMS-ATR-1'], 2)).toBe('SMS-ATR-3');
  });
});
