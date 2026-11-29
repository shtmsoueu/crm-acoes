import { analisarSms, type AnaliseSms } from './contagem';
import { ehGsm7 } from './gsm7';

/**
 * Pior caso padrão de cada marcador (DF-01 / doc 04 §8.1).
 * Valores fictícios. `banco_origem` é premissa até existir a tabela de mapeamento
 * da ARC4 (DF-08): 30 caracteres, configurável por chamada.
 */
export const PIOR_CASO_PADRAO = {
  primeiro_nome: 'Maximilianos', // 12 letras
  valor: 'R$ 99.999,99',
  valor_proposta: 'R$ 99.999,99',
  valor_divida: 'R$ 99.999,99',
  valor_parcela: 'R$ 99.999,99',
  banco_origem: 'Banco Ficticio Cooperativo S/A', // 30 caracteres
  data_limite: '31/12',
  data: '31/12',
  link: 'https://negocie.exemplo.com.br/a1b2c3d4', // 39 caracteres
  whatsapp: '(11) 99999-9999',
  cpf_final: '999-99',
} as const;

export type ValoresPiorCaso = Record<string, string>;

const MARCADOR = /\{([a-z0-9_]+)\}/g;

export interface ResultadoPiorCaso {
  texto: string;
  marcadoresSemValor: string[];
}

export function aplicarPiorCaso(
  modelo: string,
  opcoes: { valores?: ValoresPiorCaso; semPadrao?: boolean } = {},
): ResultadoPiorCaso {
  const valores: ValoresPiorCaso = { ...(opcoes.semPadrao ? {} : PIOR_CASO_PADRAO), ...opcoes.valores };
  const semValor = new Set<string>();
  const texto = modelo.replace(MARCADOR, (bruto, nome: string) => {
    const v = valores[nome];
    if (v === undefined) {
      semValor.add(nome);
      return bruto;
    }
    return v;
  });
  return { texto, marcadoresSemValor: [...semValor] };
}

/** Nomes de status iguais aos da gramática do produto (doc 04 §8.1). */
export type StatusValidacaoSms = 'OK' | 'ACIMA DO LIMITE' | 'CARACTERE INVÁLIDO' | 'MARCADOR SOBRANDO';

export interface ProblemaSms {
  status: Exclude<StatusValidacaoSms, 'OK'>;
  detalhe: string;
}

export interface ValidacaoSms {
  status: StatusValidacaoSms;
  problemas: ProblemaSms[];
  textoPiorCaso: string;
  analise: AnaliseSms;
}

/** Proibidos pelo DF-01 mesmo sendo GSM-7 (extensão). */
const PROIBIDOS_DF01 = new Set(['^', '{', '}', '[', ']', '~', '\\', '|']);
/** Fora do ASCII imprimível (exceto quebra de linha): acento, cedilha, emoji, tipografia, tab, form feed. */
const FORA_DO_ASCII = /[^\n\r -~]/;

const GRAVIDADE: ProblemaSms['status'][] = ['CARACTERE INVÁLIDO', 'MARCADOR SOBRANDO', 'ACIMA DO LIMITE'];

/**
 * Validação de SMS conforme DF-01: GSM-7, sem acento/cedilha/emoji, sem `^ { } [ ] ~ \ |`,
 * medido no pior caso. Por padrão 1 segmento (160 caracteres).
 */
export function validarSmsDf01(
  modelo: string,
  opcoes: { maxSegmentos?: number; valores?: ValoresPiorCaso; semPadrao?: boolean } = {},
): ValidacaoSms {
  const maxSegmentos = opcoes.maxSegmentos ?? 1;
  const { texto, marcadoresSemValor } = aplicarPiorCaso(modelo, {
    valores: opcoes.valores,
    semPadrao: opcoes.semPadrao,
  });
  const analise = analisarSms(texto);
  const problemas: ProblemaSms[] = [];

  // Marcadores não resolvidos não entram na checagem de caracteres proibidos.
  const textoSemMarcadores = texto.replace(MARCADOR, '');
  const invalidos = [...new Set(Array.from(textoSemMarcadores))].filter(
    (c) => PROIBIDOS_DF01.has(c) || FORA_DO_ASCII.test(c) || !ehGsm7(c),
  );
  if (invalidos.length > 0) {
    problemas.push({ status: 'CARACTERE INVÁLIDO', detalhe: `Caracteres não permitidos: ${invalidos.join(' ')}` });
  } else if (analise.codificacao !== 'GSM-7') {
    // Garantia estrutural: OK nunca pode ser UCS-2, seja qual for o caractere que escapou das regras acima.
    problemas.push({ status: 'CARACTERE INVÁLIDO', detalhe: `Fora do GSM-7: ${analise.foraDoGsm.join(' ')}` });
  }
  if (marcadoresSemValor.length > 0) {
    problemas.push({
      status: 'MARCADOR SOBRANDO',
      detalhe: `Marcadores sem valor de pior caso: ${marcadoresSemValor.map((m) => `{${m}}`).join(', ')}`,
    });
  }
  if (analise.segmentos > maxSegmentos) {
    problemas.push({
      status: 'ACIMA DO LIMITE',
      detalhe: `${analise.unidades} unidades (${analise.codificacao}) = ${analise.segmentos} segmentos; máximo ${maxSegmentos}`,
    });
  }

  const status = GRAVIDADE.find((g) => problemas.some((p) => p.status === g)) ?? 'OK';
  return { status, problemas, textoPiorCaso: texto, analise };
}
