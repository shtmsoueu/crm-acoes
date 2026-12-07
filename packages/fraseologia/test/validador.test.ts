// Validador determinístico (doc 04 §4 e §8.1). Marcas, nomes e domínios 100% fictícios.
import { describe, expect, it } from 'vitest';
import { validarFraseologia, type ContextoValidacao } from '../src/index';

const BASE: ContextoValidacao = {
  fase: 'atraso',
  remetentes: ['Loja Exemplo', 'Assessoria Ficticia'],
  dominiosPermitidos: ['negocie.exemplo.com.br'],
  palavrasProibidas: [],
  ofertasVigentes: [
    { tipo: 'desconto_percentual', valor: 90 },
    { tipo: 'parcelas', valor: 12 },
    { tipo: 'valor_minimo', valor: 9.9 },
  ],
};

const BOM = '{primeiro_nome}, a Loja Exemplo tem condicao especial para regularizar seu cartao. Acesse {link} ate {data_limite}. SAIR p/ cancelar';

const v = (texto: string, ctx: Partial<ContextoValidacao> = {}) => validarFraseologia(texto, { ...BASE, ...ctx });
const codigos = (texto: string, ctx: Partial<ContextoValidacao> = {}) => v(texto, ctx).alertas.map((a) => a.codigo);

describe('texto correto', () => {
  it('passa sem problemas nem alertas, com a contagem feita por código no pior caso', () => {
    const r = v(BOM);
    expect(r.status).toBe('OK');
    expect(r.alertas).toEqual([]);
    expect(r.bloqueante).toBe(false);
    expect(r.exigeJustificativa).toBe(false);
    expect(r.codificacao).toBe('GSM-7');
    expect(r.segmentos).toBe(1);
    expect(r.textoPiorCaso).toContain('Maximilianos');
    expect(r.variaveis).toEqual(['primeiro_nome', 'link', 'data_limite']);
  });
});

describe('regras técnicas (DF-01, via @crm/sms-counter)', () => {
  it('acento → CARACTERE INVÁLIDO (bloqueante)', () => {
    const r = v(BOM.replace('condicao', 'condição'));
    expect(r.status).toBe('CARACTERE INVÁLIDO');
    expect(r.bloqueante).toBe(true);
  });

  it('acima de 160 no pior caso → ACIMA DO LIMITE', () => {
    const r = v(`${BOM} Procure a Loja Exemplo pelos canais oficiais e confira as condicoes.`);
    expect(r.status).toBe('ACIMA DO LIMITE');
  });

  it('o pior caso do banco de origem vem do contexto (maior nome do mapeamento do tenant)', () => {
    const texto = '{primeiro_nome}, divida {banco_origem} com a Loja Exemplo: acesse {link} ate {data_limite}. SAIR p/ cancelar';
    expect(v(texto, { valoresPiorCaso: { banco_origem: 'Banco X' } }).status).toBe('OK');
    expect(v(texto, { valoresPiorCaso: { banco_origem: 'Banco Ficticio de Nome Muito Comprido Cooperativo S/A' } }).status).toBe('ACIMA DO LIMITE');
  });
});

describe('variáveis (doc 04 §4: todas existem no segmento)', () => {
  it('variável fora da lista do segmento → MARCADOR SOBRANDO', () => {
    const r = v(BOM, { variaveisDisponiveis: ['primeiro_nome', 'link'] });
    expect(r.status).toBe('MARCADOR SOBRANDO');
    expect(r.problemas[0]?.detalhe).toContain('{data_limite}');
  });

  it('sem lista do segmento, vale o pior caso padrão', () => {
    expect(v(BOM).status).toBe('OK');
  });
});

describe('ofertas (DF-03: comparadas com as vigentes do credor)', () => {
  const comOferta = (trecho: string) => `{primeiro_nome}, Loja Exemplo: ${trecho} para quitar. Acesse {link}. SAIR p/ cancelar`;

  it('desconto dentro do publicado e com "até" → OK', () => {
    expect(v(comOferta('ate 90% de desconto')).status).toBe('OK');
    expect(v(comOferta('desconto de ate 60%')).status).toBe('OK');
  });

  it('desconto acima do publicado → OFERTA INVÁLIDA', () => {
    const r = v(comOferta('ate 95% de desconto'));
    expect(r.status).toBe('OFERTA INVÁLIDA');
    expect(r.bloqueante).toBe(true);
  });

  it('desconto sem "até" → OFERTA INVÁLIDA', () => {
    expect(v(comOferta('90% de desconto')).status).toBe('OFERTA INVÁLIDA');
  });

  it('desconto sem oferta vigente (vencida não entra no contexto) → OFERTA INVÁLIDA', () => {
    expect(v(comOferta('ate 50% de desconto'), { ofertasVigentes: [] }).status).toBe('OFERTA INVÁLIDA');
  });

  it('parcelas acima do publicado ou sem "até" → OFERTA INVÁLIDA', () => {
    expect(v(comOferta('em ate 12x')).status).toBe('OK');
    expect(v(comOferta('em ate 24x')).status).toBe('OFERTA INVÁLIDA');
    expect(v(comOferta('em 10x')).status).toBe('OFERTA INVÁLIDA');
  });

  it('"a partir de" abaixo do mínimo publicado → OFERTA INVÁLIDA', () => {
    expect(v(comOferta('parcelas a partir de R$ 9,90')).status).toBe('OK');
    expect(v(comOferta('parcelas a partir de R$ 5,00')).status).toBe('OFERTA INVÁLIDA');
  });

  it('valor mínimo sem "a partir de" → OFERTA INVÁLIDA', () => {
    expect(v(comOferta('parcelas de R$ 9,90')).status).toBe('OFERTA INVÁLIDA');
  });

  it('variáveis de valor ({valor_proposta}) são dados do lead e não entram na checagem de oferta', () => {
    expect(v('{primeiro_nome}, Loja Exemplo: quite por {valor_proposta}. Acesse {link}. SAIR p/ cancelar').status).toBe('OK');
  });
});

describe('regras de conteúdo (alertas: aprovação só com justificativa)', () => {
  it('sem identificação do remetente', () => {
    const r = v(BOM.replace('a Loja Exemplo tem', 'temos'));
    expect(r.status).toBe('OK');
    expect(r.alertas.map((a) => a.codigo)).toEqual(['SEM_REMETENTE']);
    expect(r.exigeJustificativa).toBe(true);
    expect(r.bloqueante).toBe(false);
  });

  it('remetente reconhecido sem acento e sem diferenciar maiúsculas', () => {
    expect(codigos(BOM, { remetentes: ['LOJA EXEMPLO'] })).toEqual([]);
    expect(codigos(BOM.replace('Loja Exemplo', 'Cartao Exemplo'), { remetentes: ['Cartão Exemplo'] })).toEqual([]);
  });

  it('link de domínio não permitido; subdomínio do permitido passa', () => {
    expect(codigos(BOM.replace('{link}', 'pague.golpe.exemplo.net'))).toEqual(['LINK_NAO_PERMITIDO']);
    expect(codigos(BOM.replace('{link}', 'https://app.negocie.exemplo.com.br/x'))).toEqual([]);
    expect(codigos(BOM.replace('{link}', 'negocie.exemplo.com.br.golpe.net'))).toEqual(['LINK_NAO_PERMITIDO']);
  });

  it('palavras proibidas globais (doc 04 §8.1)', () => {
    expect(codigos(BOM.replace('condicao especial', 'condicao gratis'))).toEqual(['PALAVRA_PROIBIDA']);
    expect(codigos(BOM.replace('condicao especial', 'evite o processo'))).toEqual(['PALAVRA_PROIBIDA']);
    expect(codigos(BOM.replace('condicao especial', 'saia do nome sujo'))).toEqual(['PALAVRA_PROIBIDA']);
  });

  it('"urgente" só no último aviso', () => {
    const t = BOM.replace('condicao especial', 'aviso urgente');
    expect(codigos(t)).toEqual(['PALAVRA_PROIBIDA']);
    expect(codigos(t, { fase: 'ultimo_aviso' })).toEqual([]);
  });

  it('palavras proibidas do credor e regras verbais "evitar" (DF-04), sem acento e por palavra inteira', () => {
    expect(codigos(BOM.replace('condicao especial', 'condicao continua'), { palavrasProibidas: ['contínua'] })).toEqual(['PALAVRA_PROIBIDA']);
    expect(codigos(BOM, { palavrasProibidas: ['cart'] })).toEqual([]);
  });

  it('linguagem de ameaça ou exposição (CDC arts. 42 e 71)', () => {
    expect(codigos(BOM.replace('condicao especial', 'antes da policia'))).toEqual(['LINGUAGEM_DE_RISCO']);
    expect(codigos(BOM.replace('condicao especial', 'aviso ao seu empregador'))).toEqual(['LINGUAGEM_DE_RISCO']);
  });

  it('CPF completo no texto → DADO_SENSIVEL', () => {
    expect(codigos(BOM.replace('seu cartao', 'CPF 123.456.789-09'))).toContain('DADO_SENSIVEL');
    expect(codigos(BOM.replace('seu cartao', 'CPF 12345678909'))).toContain('DADO_SENSIVEL');
    expect(codigos(BOM.replace('seu cartao', 'CPF final {cpf_final}'))).toEqual([]);
  });

  it('sem instrução de opt-out (quando exigida)', () => {
    const t = BOM.replace(' SAIR p/ cancelar', '');
    expect(codigos(t)).toEqual(['SEM_OPT_OUT']);
    expect(codigos(t, { exigirOptOut: false })).toEqual([]);
  });

  it('problema técnico e alerta juntos: continua bloqueante', () => {
    const r = v(BOM.replace('condicao especial', 'condição grátis'));
    expect(r.bloqueante).toBe(true);
    expect(r.alertas.map((a) => a.codigo)).toContain('PALAVRA_PROIBIDA');
  });
});

describe('objetivo × fase (correções 1c, item 9)', () => {
  it('avisa quando o objetivo não combina com a fase (alerta, não bloqueia)', () => {
    const r = v(BOM, { fase: 'antecipacao', objetivo: 'reativacao' });
    expect(r.alertas.map((a) => a.codigo)).toContain('OBJETIVO_FORA_DA_FASE');
    expect(r.alertas.find((a) => a.codigo === 'OBJETIVO_FORA_DA_FASE')!.detalhe).toContain('Antecipação');
    expect(r.bloqueante).toBe(false);
    expect(r.exigeJustificativa).toBe(true);
  });

  it('objetivo que combina com a fase não gera aviso', () => {
    expect(codigos(BOM, { fase: 'atraso', objetivo: 'oferta_desconto' })).not.toContain('OBJETIVO_FORA_DA_FASE');
  });

  it('sem objetivo informado (validação só do texto), não avisa', () => {
    expect(codigos(BOM)).not.toContain('OBJETIVO_FORA_DA_FASE');
  });
});
