import { mascararCpfCnpj, type LeadCanonico, type LeadMascarado } from '@crm/contracts';

/** "Bruno Exemplo Lima" → "Bruno E. L." */
export function mascararNome(nome: string): string {
  const partes = nome.split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '';
  return [partes[0], ...partes.slice(1).map((p) => `${p[0]}.`)].join(' ');
}

/** "+5511987654321" → "+55 11 9****-4321"; fixo "+552134567890" → "+55 21 ****-7890" */
export function mascararTelefone(e164: string): string {
  const m = /^\+55(\d{2})(\d{8,9})$/.exec(e164);
  if (!m) return '****';
  const [, ddd, numero] = m as unknown as [string, string, string];
  const fim = numero.slice(-4);
  return numero.length === 9 ? `+55 ${ddd} 9****-${fim}` : `+55 ${ddd} ****-${fim}`;
}

/** "cliente7@carteira.exemplo" → "c***@carteira.exemplo" */
export function mascararEmail(email: string): string {
  const arroba = email.lastIndexOf('@');
  if (arroba <= 0) return '***';
  return `${email[0]}***${email.slice(arroba)}`;
}

/** Lead para tela/prévia: nunca CPF completo (regra 9), contatos parciais. */
export function mascararLead(lead: LeadCanonico): LeadMascarado {
  return {
    ...lead,
    cpf_cnpj: mascararCpfCnpj(lead.cpf_cnpj),
    nome_completo: mascararNome(lead.nome_completo),
    telefones: lead.telefones.map((t) => ({ ...t, e164: mascararTelefone(t.e164) })),
    emails: lead.emails.map(mascararEmail),
  };
}
