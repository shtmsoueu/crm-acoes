// Layout 2489 do Kolmeya (docs/12 §3.2): a mensagem é digitada no formulário com variáveis da plataforma
// (@NOME, @PRODUTO, @COD_BARRAS, @_PRIMEIRO_NOME). O contador do Kolmeya mostra "0 / 160 (sem contar as
// variáveis)": quem conta o pior caso é o CRM. TODO(confirmar-doc-oficial): a confirmar com arquivo de exemplo.
import { validarSmsDf01, type ValidacaoSms } from './pior-caso';

/** Pior caso de cada variável do Kolmeya. Valores fictícios. */
export const PIOR_CASO_KOLMEYA = {
  _PRIMEIRO_NOME: 'Maximilianos', // 12 letras, igual ao {primeiro_nome} do CRM
  NOME: 'Maximilianos Albuquerque Vasconcelos', // 36 caracteres
  PRODUTO: 'Cartao de Credito Internacional', // 31 caracteres
  COD_BARRAS: '99999999999999999999999999999999999999999999999', // 47 dígitos (linha digitável)
} as const;

/** Marcador do CRM → variável do Kolmeya. O que não está aqui não tem equivalente no layout 2489. */
export const MARCADORES_PARA_KOLMEYA: Readonly<Record<string, string>> = Object.freeze({
  primeiro_nome: '@_PRIMEIRO_NOME',
  nome: '@NOME',
  produto: '@PRODUTO',
  cod_barras: '@COD_BARRAS',
});

const MARCADOR = /\{([a-z0-9_]+)\}/g;
const VARIAVEL = /@(_PRIMEIRO_NOME|NOME|PRODUTO|COD_BARRAS)(?![A-Z_])/g;

/** Texto aprovado (com {marcadores}) → mensagem para colar no formulário do Kolmeya. */
export function converterParaKolmeya(modelo: string): { texto: string; semEquivalente: string[] } {
  const sem = new Set<string>();
  const texto = modelo.replace(MARCADOR, (bruto, nome: string) => {
    const v = MARCADORES_PARA_KOLMEYA[nome];
    if (!v) sem.add(nome);
    return v ?? bruto;
  });
  return { texto, semEquivalente: [...sem] };
}

/** Mesma validação DF-01 (GSM-7, sem acento, 160), com cada @VARIAVEL no pior caso. */
export function validarSmsKolmeya(mensagem: string, opcoes: { maxSegmentos?: number } = {}): ValidacaoSms {
  const expandida = mensagem.replace(
    VARIAVEL,
    (_m, nome: keyof typeof PIOR_CASO_KOLMEYA) => PIOR_CASO_KOLMEYA[nome],
  );
  // No layout 2489 só valem as variáveis do Kolmeya: um {marcador} do CRM que sobrou é MARCADOR SOBRANDO.
  return validarSmsDf01(expandida, { maxSegmentos: opcoes.maxSegmentos, semPadrao: true });
}
