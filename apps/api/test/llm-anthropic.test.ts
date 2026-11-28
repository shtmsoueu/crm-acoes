// Provedor real com o cliente do SDK simulado: nenhuma chamada de rede nos testes.
import type Anthropic from '@anthropic-ai/sdk';
import { gerarVariacoes, LlmFake, montarPrompt, SaidaLlm, validarFraseologia, type ContextoGeracao } from '@crm/fraseologia';
import { describe, expect, it, vi } from 'vitest';
import { LlmAnthropic } from '../src/fraseologia/llm-anthropic.js';

const CTX: ContextoGeracao = {
  credor: 'Loja Exemplo',
  assessoria: 'Assessoria Ficticia',
  fase: 'atraso',
  objetivo: 'lembrete',
  quantidade: 3,
  tomVoz: null,
  palavrasProibidas: [],
  regrasVerbais: [],
  ofertasVigentes: [],
  variaveis: ['primeiro_nome', 'link', 'data_limite'],
  exemplos: [],
};

function clienteFalso(resposta: object) {
  const parse = vi.fn().mockResolvedValue(resposta);
  return { cliente: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

const pedido = () => ({ ...montarPrompt(CTX), contexto: CTX, esquema: SaidaLlm });

describe('LlmAnthropic', () => {
  it('manda só o prompt (sem dados de lead), com saída estruturada, effort e fallback de recusa', async () => {
    const saida = { variacoes: [{ texto: '{primeiro_nome}, Loja Exemplo: vence {data_limite}. Pague em {link}. SAIR p/ cancelar', variaveis: [], intencao: 'x' }] };
    const { cliente, parse } = clienteFalso({ stop_reason: 'end_turn', parsed_output: saida, content: [], model: 'claude-opus-5-5', usage: { input_tokens: 100, output_tokens: 50 } });
    const r = await new LlmAnthropic('claude-opus-5-5', cliente).gerar(pedido());
    const params = parse.mock.calls[0]![0];
    expect(params).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'], output_config: { effort: 'medium' } });
    expect(params.output_config.format).toBeDefined();
    expect(params.messages).toEqual([{ role: 'user', content: pedido().usuario }]);
    expect(JSON.parse(r.texto)).toEqual(saida);
    expect(r.uso).toEqual({ provedor: 'anthropic', modelo: 'claude-opus-5-5', tokensEntrada: 100, tokensSaida: 50 });
  });

  it('recusa vira erro claro (a API devolve 502 llm_falhou)', async () => {
    const { cliente } = clienteFalso({ stop_reason: 'refusal', parsed_output: null, content: [], model: 'x', usage: { input_tokens: 1, output_tokens: 0 } });
    await expect(new LlmAnthropic('claude-opus-5-5', cliente).gerar(pedido())).rejects.toThrow(/recusou/);
  });

  it('o gerador revalida a saída mesmo quando o provedor diz que ela segue o schema', async () => {
    const { cliente } = clienteFalso({ stop_reason: 'end_turn', parsed_output: null, content: [{ type: 'text', text: 'nao e json' }], model: 'x', usage: { input_tokens: 1, output_tokens: 1 } });
    const r = await gerarVariacoes({ provedor: new LlmAnthropic('x', cliente), contexto: CTX, validar: (t) => validarFraseologia(t, { fase: 'atraso', remetentes: ['Loja Exemplo'], dominiosPermitidos: [], palavrasProibidas: [], ofertasVigentes: [] }) });
    expect(r.variacoes).toEqual([]);
    expect(r.tentativas).toBe(3);
    expect(new LlmFake().nome).toBe('fake');
  });
});
