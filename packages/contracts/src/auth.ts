import { z } from 'zod';
import { validarCnpj, normalizarCnpj } from './documentos';
import { Papel } from './papeis';

/** Versões vigentes dos documentos legais aceitos no cadastro (doc 01 §2.1). */
export const DOCUMENTOS_LEGAIS = Object.freeze({
  termos_uso: '2026-11-01',
  politica_privacidade: '2026-11-01',
  dpa: '2026-11-01',
} as const);
export type DocumentoLegal = keyof typeof DOCUMENTOS_LEGAIS;

export const SENHA_MINIMO = 10;
export const SENHA_MAXIMO = 128;

export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'E-mail inválido' }).max(254));

export const Senha = z
  .string()
  .min(SENHA_MINIMO, `A senha precisa ter pelo menos ${SENHA_MINIMO} caracteres`)
  .max(SENHA_MAXIMO, `A senha pode ter no máximo ${SENHA_MAXIMO} caracteres`);

export const Cnpj = z
  .string()
  .trim()
  .refine(validarCnpj, 'CNPJ inválido (confira os dígitos)')
  .transform(normalizarCnpj);

const texto = (min: number, max: number, campo: string) =>
  z.string().trim().min(min, `${campo} é obrigatório`).max(max, `${campo} muito longo`);

/** Cadastro da empresa: wizard em 3 passos (empresa → responsável → aceites). */
export const CadastroEmpresa = z.object({
  empresa: z.object({
    razaoSocial: texto(2, 200, 'Razão social'),
    nomeFantasia: z.string().trim().max(200).optional(),
    cnpj: Cnpj,
  }),
  responsavel: z.object({
    nome: texto(2, 120, 'Nome'),
    email: Email,
    senha: Senha,
  }),
  aceites: z.object({
    termos_uso: z.literal(true, 'Aceite os Termos de Uso'),
    politica_privacidade: z.literal(true, 'Aceite a Política de Privacidade'),
    dpa: z.literal(true, 'Aceite o DPA (contrato de operador LGPD)'),
  }),
});
export type CadastroEmpresa = z.infer<typeof CadastroEmpresa>;

export const Login = z.object({ email: Email, senha: z.string().min(1).max(SENHA_MAXIMO) });
export type Login = z.infer<typeof Login>;

export const LoginMfa = z.object({ desafio: z.string().min(1), codigo: z.string().regex(/^\d{6}$/) });
export type LoginMfa = z.infer<typeof LoginMfa>;

export const UsuarioSessao = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  nome: z.string(),
  email: z.string(),
  papel: Papel,
  empresa: z.string(),
});
export type UsuarioSessao = z.infer<typeof UsuarioSessao>;

/** Resposta do login. MFA (Fase 3): quando ativo, vem `mfa_pendente` com um desafio em vez da sessão. */
export const RespostaLogin = z.discriminatedUnion('etapa', [
  z.object({ etapa: z.literal('autenticado'), usuario: UsuarioSessao }),
  z.object({ etapa: z.literal('mfa_pendente'), desafio: z.string() }),
]);
export type RespostaLogin = z.infer<typeof RespostaLogin>;

export const SolicitarRecuperacao = z.object({ email: Email });
export const RedefinirSenha = z.object({ token: z.string().min(20).max(200), novaSenha: Senha });
export const ConfirmarEmail = z.object({ token: z.string().min(20).max(200) });
export const AlterarSenha = z.object({ senhaAtual: z.string().min(1).max(SENHA_MAXIMO), novaSenha: Senha });

export const StatusUsuario = z.enum(['pendente', 'ativo', 'bloqueado']);
export const UsuarioPublico = z.object({
  id: z.uuid(),
  nome: z.string(),
  email: z.string(),
  papel: Papel,
  status: StatusUsuario,
  ultimoLoginEm: z.string().nullable(),
  criadoEm: z.string(),
});
export type UsuarioPublico = z.infer<typeof UsuarioPublico>;

/** Criação de usuário pelo Owner/Admin. O usuário recebe um link para definir a senha. Convite com assento: Fase 3. */
export const CriarUsuario = z.object({ nome: texto(2, 120, 'Nome'), email: Email, papel: Papel });
export const AlterarUsuario = z.object({ papel: Papel.optional(), status: z.enum(['ativo', 'bloqueado']).optional() });

/** Mensagens fixas: nunca revelam se o e-mail existe. */
export const MENSAGENS_AUTH = Object.freeze({
  credenciaisInvalidas: 'E-mail ou senha inválidos.',
  recuperacaoEnviada: 'Se houver uma conta com esse e-mail, enviamos um link para redefinir a senha. Ele vale por 30 minutos.',
  muitasTentativas: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
  emailNaoConfirmado: 'Confirme seu e-mail antes de entrar. Reenviamos o link de confirmação.',
  tokenInvalido: 'Link inválido ou expirado. Peça um novo.',
});
