import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { LlmProvider, PedidoLlm, RespostaLlm } from '@crm/fraseologia';

/**
 * Provedor real (ADR-06), ligado só com LLM_PROVEDOR=anthropic. Usa o SDK oficial; a credencial vem do
 * ambiente (ANTHROPIC_API_KEY ou perfil do `ant auth login`). Recebe SÓ o prompt com placeholders:
 * o gerador já barrou qualquer dado de lead antes de chegar aqui (regra 3).
 * - saída estruturada validada pelo schema zod (output_config.format) e revalidada no gerador;
 * - fallback de recusa no servidor ("default"), para não travar a geração por um falso positivo.
 */
export class LlmAnthropic implements LlmProvider {
  readonly nome = 'anthropic';
  private readonly cliente: Anthropic;

  constructor(
    private readonly modelo: string,
    cliente?: Anthropic,
  ) {
    this.cliente = cliente ?? new Anthropic({ timeout: 60_000, maxRetries: 2 });
  }

  async gerar(pedido: PedidoLlm): Promise<RespostaLlm> {
    const r = await this.cliente.beta.messages.parse({
      model: this.modelo,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: pedido.sistema,
      messages: [{ role: 'user', content: pedido.usuario }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(pedido.esquema) },
    });
    if (r.stop_reason === 'refusal') throw new Error('O provedor de IA recusou o pedido. Tente outro objetivo ou escreva o texto à mão.');
    const texto = r.parsed_output
      ? JSON.stringify(r.parsed_output)
      : r.content
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('');
    return { texto, uso: { provedor: this.nome, modelo: r.model, tokensEntrada: r.usage.input_tokens, tokensSaida: r.usage.output_tokens } };
  }
}
