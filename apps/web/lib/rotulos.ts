import type { CampoEscalar, FlagLead } from '@crm/contracts';

const MOTIVOS: Record<string, string> = {
  linha_vazia: 'Linha vazia',
  id_externo_ausente: 'Sem identificador',
  cpf_cnpj_ausente: 'Sem CPF/CNPJ',
  cpf_cnpj_invalido: 'CPF/CNPJ inválido',
  nome_ausente: 'Sem nome',
  credor_ausente: 'Sem credor',
  dias_atraso_invalido: 'Dias de atraso inválido',
  valor_invalido: 'Valor inválido',
  fora_credor: 'Fora dos credores escolhidos',
  fora_faixa: 'Fora das faixas escolhidas',
  atraso_fora_intervalo: 'Atraso fora do intervalo',
  valor_fora_intervalo: 'Valor fora do intervalo',
  sem_celular: 'Sem celular válido',
  sem_email: 'Sem e-mail válido',
  opt_out: 'Opt-out',
  acordo_ativo: 'Acordo ativo',
  obito: 'Óbito',
  judicial: 'Judicial',
  lista_supressao: 'Lista de supressão',
  sem_celular_apos_supressao: 'Sem celular após supressão',
  sem_email_apos_supressao: 'Sem e-mail após supressão',
  duplicado_cpf_cnpj: 'CPF/CNPJ duplicado',
  telefone_invalido: 'Telefone inválido removido',
  telefone_suprimido: 'Telefone suprimido removido',
  email_invalido: 'E-mail inválido removido',
  email_dominio_invalido: 'E-mail com domínio digitado errado',
  email_suprimido: 'E-mail suprimido removido',
  link_invalido: 'Link de negociação inválido',
};

/** Rótulo de motivo de descarte/aviso do funil; desconhecido vira texto legível. */
export function rotuloMotivo(chave: string): string {
  if (MOTIVOS[chave]) return MOTIVOS[chave];
  const t = chave.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const ROTULO_CAMPO: Record<CampoEscalar, string> = {
  id_externo: 'Identificador (contrato)',
  cpf_cnpj: 'CPF/CNPJ',
  nome_completo: 'Nome completo',
  credor: 'Credor',
  produto: 'Produto',
  dias_atraso: 'Dias de atraso',
  valor_divida: 'Valor da dívida',
  valor_proposta: 'Valor da proposta',
  link_negociacao: 'Link de negociação',
  banco_origem: 'Banco de origem',
};

export const ROTULO_FLAG: Record<FlagLead, string> = {
  opt_out: 'Opt-out',
  acordo_ativo: 'Acordo ativo',
  obito: 'Óbito',
  judicial: 'Judicial',
  cpc: 'CPC (informativo)',
};

export const ROTULO_TIPO_CONEXAO: Record<string, string> = { postgresql: 'PostgreSQL', sqlserver: 'SQL Server', arquivo: 'Arquivo' };

export const dataHora = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—';

export const numero = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR'));

export const moeda = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

/** Preço por SMS: 3 casas (R$ 0,047) para a conta bater; a 4ª aparece quando o cadastro a usa. */
export const precoUnitario = (n: number | null | undefined) =>
  n == null
    ? '—'
    : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 3, maximumFractionDigits: 4 });
