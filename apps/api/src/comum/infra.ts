import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// ---------------------------------------------------------------------------
// Limitador de taxa (doc 01 §2.2: rate limit por IP e por conta)
// ---------------------------------------------------------------------------

export interface Limitador {
  /** Registra uma tentativa e diz se ainda está dentro do limite. */
  consumir(chave: string, limite: number, janelaMs: number): boolean;
  /** Só consulta, sem registrar. */
  excedido(chave: string, limite: number, janelaMs: number): boolean;
  limpar(chave: string): void;
}

/**
 * Janela deslizante em memória. Serve para uma instância da API.
 * TODO(escala): implementação em Redis quando houver mais de uma instância.
 */
export class LimitadorMemoria implements Limitador {
  private readonly eventos = new Map<string, number[]>();

  private janela(chave: string, janelaMs: number): number[] {
    const agora = Date.now();
    const lista = (this.eventos.get(chave) ?? []).filter((t) => agora - t < janelaMs);
    this.eventos.set(chave, lista);
    return lista;
  }

  consumir(chave: string, limite: number, janelaMs: number): boolean {
    const lista = this.janela(chave, janelaMs);
    if (lista.length >= limite) return false;
    lista.push(Date.now());
    return true;
  }

  excedido(chave: string, limite: number, janelaMs: number): boolean {
    return this.janela(chave, janelaMs).length >= limite;
  }

  limpar(chave: string): void {
    this.eventos.delete(chave);
  }
}

// ---------------------------------------------------------------------------
// E-mail transacional
// ---------------------------------------------------------------------------

export interface MensagemEmail {
  para: string;
  assunto: string;
  texto: string;
}

/** TODO(confirmar-doc-oficial): provedor real de e-mail transacional (SES, SendGrid…) atrás desta interface. */
export interface EnviadorEmail {
  enviar(m: MensagemEmail): Promise<void>;
}

/** Desenvolvimento: grava cada e-mail como arquivo .txt em .data/caixa-saida (fora do git). */
export class EnviadorEmailArquivo implements EnviadorEmail {
  constructor(private readonly pasta: string) {}
  async enviar(m: MensagemEmail): Promise<void> {
    mkdirSync(this.pasta, { recursive: true });
    const arquivo = join(this.pasta, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.txt`);
    writeFileSync(arquivo, `Para: ${m.para}\nAssunto: ${m.assunto}\n\n${m.texto}\n`, 'utf8');
    console.info(`[email] mensagem gravada em ${arquivo}`);
  }
}

/** Testes: guarda em memória. */
export class EnviadorEmailMemoria implements EnviadorEmail {
  readonly caixa: MensagemEmail[] = [];
  async enviar(m: MensagemEmail): Promise<void> {
    this.caixa.push(m);
  }
}

// ---------------------------------------------------------------------------
// Planos, franquia e pagamento: interfaces prontas, implementação na Fase 3
// ---------------------------------------------------------------------------

export interface LimitesDoPlano {
  plano: 'starter' | 'pro' | 'enterprise';
  usuarios: number | null;
  acoesPorMes: number | null;
  leadsPorMes: number | null;
  geracoesIaPorMes: number | null;
  brandKits: number | null;
  conexoesBd: number | null;
  /** Limite de linhas extraídas por consulta de segmento (doc 02 §7). */
  linhasPorConsulta: number;
  /** Timeout padrão de consulta no banco do cliente (doc 02 §7: 120 s). */
  timeoutConsultaMs: number;
}

export interface LimitesPlanoProvider {
  obter(tenantId: string): Promise<LimitesDoPlano>;
}

/** Fase 1a: todo tenant tem limites do Starter (doc 01 §2.5). Fase 3 lê de plans/subscriptions. */
export class LimitesStarter implements LimitesPlanoProvider {
  constructor(private readonly linhasPorConsulta: number) {}
  async obter(): Promise<LimitesDoPlano> {
    return {
      plano: 'starter',
      usuarios: 3,
      acoesPorMes: 30,
      leadsPorMes: 100_000,
      geracoesIaPorMes: 300,
      brandKits: 2,
      conexoesBd: 1,
      linhasPorConsulta: this.linhasPorConsulta,
      timeoutConsultaMs: 120_000,
    };
  }
}

export type MetricaUso = 'acao' | 'lead_processado' | 'geracao_ia';

/** Metering (doc 01 §2.5). Fase 3: grava em usage_events e avisa em 80%/100%. */
export interface VerificadorFranquia {
  registrar(tenantId: string, metrica: MetricaUso, quantidade: number, refId?: string): Promise<void>;
  /** ok=false bloqueia com mensagem clara e opção de upgrade. */
  verificar(tenantId: string, metrica: MetricaUso, quantidade: number): Promise<{ ok: boolean; mensagem?: string }>;
}

export class FranquiaSemLimite implements VerificadorFranquia {
  async registrar(): Promise<void> {}
  async verificar(): Promise<{ ok: boolean }> {
    return { ok: true };
  }
}

/**
 * Gateway de pagamento (doc 01 §2.5). Nenhuma API de gateway foi implementada.
 * TODO(confirmar-doc-oficial): escolher entre Asaas, Pagar.me, Stripe, Iugu e implementar a partir da doc oficial.
 */
export interface PaymentProvider {
  criarAssinatura(entrada: { tenantId: string; plano: string; ciclo: 'mensal' | 'anual'; meio: 'cartao' | 'pix' | 'boleto' }): Promise<{ referencia: string; urlPagamento: string }>;
  cancelarAssinatura(referencia: string): Promise<void>;
  /** Valida assinatura do webhook e devolve evento normalizado com id único (idempotência). */
  interpretarWebhook(cabecalhos: Record<string, string>, corpoBruto: Buffer): Promise<{ idEvento: string; referencia: string; status: 'trial' | 'active' | 'past_due' | 'suspended' | 'canceled' }>;
}

/** MFA TOTP (doc 01 §2.2). Fase 3: obrigatório para Owner e Admin. */
export interface ProvedorMfa {
  gerarSegredo(email: string): Promise<{ segredo: string; uriOtpauth: string }>;
  verificar(segredo: string, codigo: string): boolean;
}
