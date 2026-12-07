import { TOM_FASE, type Fase, type Objetivo } from '@crm/contracts';
import type { LlmProvider, PedidoLlm, RespostaLlm } from './llm';
import type { ContextoGeracao } from './prompt';

const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Abertura curta que marca o tom da fase (TOM_FASE). Vazia nas fases em que o texto-base já tem o tom. */
export const ABERTURA_FASE: Readonly<Record<Fase, string>> = Object.freeze({
  antecipacao: 'Lembrete: ',
  preventivo: '',
  atraso: '',
  ultimo_aviso: 'Ultimo aviso. ',
  pos_quebra: 'Recomece: ',
});

function textos(ctx: ContextoGeracao): { texto: string; intencao: string }[] {
  const c = ctx.credor;
  const tem = (v: string) => ctx.variaveis.includes(v);
  const prazo = tem('data_limite') ? ' ate {data_limite}' : '';
  const nome = tem('primeiro_nome') ? '{primeiro_nome}, ' : '';
  const desconto = ctx.ofertasVigentes.find((o) => o.tipo === 'desconto_percentual' && o.valor !== null)?.valor;
  const parcelas = ctx.ofertasVigentes.find((o) => o.tipo === 'parcelas' && o.valor !== null)?.valor;
  const minimo = ctx.ofertasVigentes.find((o) => o.tipo === 'valor_minimo' && o.valor !== null)?.valor;
  const fim = 'SAIR p/ cancelar';

  const porObjetivo: Record<Objetivo, string[]> = {
    lembrete: [
      `${c}: ${nome}sua parcela vence${prazo}. Pague pelo {link} e evite juros. ${fim}`,
      `${nome}lembrete da ${c}: o vencimento e${prazo}. Veja como pagar em {link}. ${fim}`,
      `${c} informa: ${nome}falta pouco para o vencimento. Pague em {link}. ${fim}`,
    ],
    oferta_desconto: desconto
      ? [
          `${nome}a ${c} tem ate ${desconto}% de desconto para voce${prazo}. Acesse {link}. ${fim}`,
          `${c}: ${nome}regularize com ate ${desconto}% de desconto. Acesse {link}${prazo}. ${fim}`,
          `${nome}condicao especial da ${c}: ate ${desconto}% de desconto em {link}. ${fim}`,
        ]
      : [
          `${nome}a ${c} tem uma condicao especial para voce${prazo}. Acesse {link}. ${fim}`,
          `${c}: ${nome}veja a condicao especial para regularizar em {link}. ${fim}`,
          `${nome}condicao especial da ${c} disponivel${prazo}. Acesse {link}. ${fim}`,
        ],
    quitacao: [
      `${c}: ${nome}quite seu debito${tem('valor_proposta') ? ' por {valor_proposta}' : ''}${prazo}. Acesse {link}. ${fim}`,
      `${nome}a ${c} preparou uma proposta de quitacao a vista. Veja em {link}. ${fim}`,
      `${nome}quite com a ${c}${prazo} e fique em dia. Acesse {link}. ${fim}`,
    ],
    parcelamento: [
      `${c}: ${nome}parcele seu debito${parcelas ? ` em ate ${parcelas}x` : ''}${minimo ? ` a partir de ${reais(minimo)}` : ''}. Veja em {link}. ${fim}`,
      `${nome}a ${c} tem parcelamento${parcelas ? ` em ate ${parcelas}x` : ''} para voce. Simule em {link}. ${fim}`,
      `${nome}regularize com a ${c} em parcelas. Simule em {link}${prazo}. ${fim}`,
    ],
    reativacao: [
      `${nome}a ${c} quer falar com voce sobre sua conta. Acesse {link}. ${fim}`,
      `${c}: ${nome}temos novidades para voce regularizar. Veja em {link}. ${fim}`,
      `${nome}retome seu acordo com a ${c} quando quiser em {link}. ${fim}`,
    ],
  };

  const abertura = ctx.fase ? ABERTURA_FASE[ctx.fase] : '';
  const comAbertura = (t: string) => abertura + t;
  const base = porObjetivo[ctx.objetivo].map((texto) => ({
    texto: comAbertura(texto),
    intencao: `modelo fake (${ctx.objetivo}; tom: ${ctx.fase ? TOM_FASE[ctx.fase] : 'ativo'})`,
  }));
  // Uma variação comprida de propósito: mostra o validador barrando por código (ACIMA DO LIMITE).
  const longa = {
    texto: `${base[0]!.texto.replace(` ${fim}`, '')} Procure a ${c} pelos canais oficiais e confira todas as condicoes antes de pagar. ${fim}`,
    intencao: 'versao longa (o validador deve barrar)',
  };
  return [...base, longa].slice(0, Math.max(ctx.quantidade, 3));
}

/**
 * Provedor fake, determinístico e sem rede: padrão em desenvolvimento e nos testes.
 * Usa só o contexto estruturado (sem dado de lead). TODO(confirmar-doc-oficial) não se aplica: não chama API.
 */
export class LlmFake implements LlmProvider {
  readonly nome = 'fake';

  async gerar(pedido: PedidoLlm): Promise<RespostaLlm> {
    const variacoes = textos(pedido.contexto).map((v) => ({ ...v, variaveis: [...v.texto.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1]!) }));
    const texto = JSON.stringify({ variacoes });
    return {
      texto,
      uso: { provedor: this.nome, modelo: 'fake-1', tokensEntrada: Math.ceil((pedido.sistema.length + pedido.usuario.length) / 4), tokensSaida: Math.ceil(texto.length / 4) },
    };
  }
}
