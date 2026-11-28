import { z } from 'zod';
import type { ContextoGeracao } from './prompt';

/** Doc 04 §5: saída SEMPRE em JSON com schema (texto, variáveis usadas, intenção), nunca texto livre. */
export const SaidaLlm = z.object({
  variacoes: z
    .array(
      z.object({
        texto: z.string().min(1).max(1000),
        variaveis: z.array(z.string()).default([]),
        intencao: z.string().max(200).default(''),
      }),
    )
    .min(1)
    .max(10),
});
export type SaidaLlm = z.infer<typeof SaidaLlm>;

export interface UsoLlm {
  provedor: string;
  modelo: string;
  tokensEntrada: number;
  tokensSaida: number;
}

export interface PedidoLlm {
  sistema: string;
  usuario: string;
  /** Mesmo conteúdo do prompt, estruturado (sem dado de lead). O fake usa; o provedor real usa só o texto. */
  contexto: ContextoGeracao;
  esquema: typeof SaidaLlm;
}

export interface RespostaLlm {
  /** JSON (pode vir cercado de bloco de código): o gerador valida com o schema. */
  texto: string;
  uso: UsoLlm;
}

/**
 * ADR-06: abstração do provedor de LLM. A geração nunca recebe dados reais de lead (regra 3):
 * só placeholders como {primeiro_nome}; o merge acontece no worker de mailing.
 */
export interface LlmProvider {
  readonly nome: string;
  gerar(pedido: PedidoLlm): Promise<RespostaLlm>;
}
