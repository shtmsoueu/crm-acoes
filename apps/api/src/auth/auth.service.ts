import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  DOCUMENTOS_LEGAIS,
  MENSAGENS_AUTH,
  Papel,
  type CadastroEmpresa,
  type UsuarioSessao,
} from '@crm/contracts';
import { SignJWT, jwtVerify } from 'jose';
import type pg from 'pg';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, type SessaoAtual } from '../comum/http.js';
import type { EnviadorEmail, Limitador } from '../comum/infra.js';
import { CONFIG, EMAIL, LIMITADOR, SENHA_VAZADA } from '../comum/infra.module.js';
import type { Config } from '../config.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import { gerarToken, hashToken } from '../seguranca/cifra.js';
import { avaliarSenha, conferirSenha, gerarHashSenha, MENSAGEM_SENHA, type VerificadorSenhaVazada } from '../seguranca/senhas.js';

const MIN = 60_000;
export const DURACAO_ACESSO_S = 15 * 60;
export const DURACAO_RENOVACAO_MS = 7 * 24 * 60 * MIN;
const VALIDADE_TOKEN: Record<'confirmacao_email' | 'redefinir_senha' | 'definir_senha', number> = {
  confirmacao_email: 24 * 60 * MIN,
  redefinir_senha: 30 * MIN, // doc 01 §2.2
  definir_senha: 72 * 60 * MIN,
};

/** Limites de taxa (por IP e por conta). */
const LIMITES = {
  loginIp: [30, 15 * MIN],
  falhasEmail: [5, 15 * MIN],
  recuperacaoIp: [10, 15 * MIN],
  recuperacaoEmail: [3, 60 * MIN],
  cadastroIp: [10, 60 * MIN],
  redefinirIp: [20, 15 * MIN],
  alterarSenha: [10, 15 * MIN],
} as const satisfies Record<string, readonly [number, number]>;

/** Bloqueio progressivo: a partir da 5ª falha seguida, 1, 2, 4… minutos, até 60. */
export function minutosBloqueio(tentativas: number): number {
  if (tentativas < 5) return 0;
  return Math.min(2 ** (tentativas - 5), 60);
}

export interface Credenciais {
  acesso: string;
  renovacao: string;
  usuario: UsuarioSessao;
}

interface ContextoRequisicao {
  ip: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuthService {
  private readonly segredo: Uint8Array;
  /** Tarefas disparadas sem aguardar (e-mail de recuperação), para igualar o tempo de resposta. */
  private readonly pendentes = new Set<Promise<unknown>>();

  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(LIMITADOR) private readonly limitador: Limitador,
    @Inject(EMAIL) private readonly email: EnviadorEmail,
    @Inject(SENHA_VAZADA) private readonly senhaVazada: VerificadorSenhaVazada,
  ) {
    this.segredo = new TextEncoder().encode(config.JWT_SEGREDO);
  }

  async aguardarTarefas(): Promise<void> {
    await Promise.allSettled([...this.pendentes]);
  }

  private emSegundoPlano(p: Promise<unknown>) {
    const t = p.catch((e: Error) => console.error(`[auth] tarefa em segundo plano falhou: ${e.message}`)).finally(() => this.pendentes.delete(t));
    this.pendentes.add(t);
  }

  private limitar(chave: keyof typeof LIMITES, sufixo: string) {
    const [limite, janela] = LIMITES[chave];
    if (!this.limitador.consumir(`${chave}:${sufixo}`, limite, janela)) {
      throw new ErroApi(HttpStatus.TOO_MANY_REQUESTS, 'muitas_tentativas', MENSAGENS_AUTH.muitasTentativas);
    }
  }

  private async exigirSenhaBoa(senha: string, email: string) {
    const problema = await avaliarSenha(senha, email, this.senhaVazada);
    if (problema) throw new ErroApi(HttpStatus.BAD_REQUEST, `senha_${problema}`, MENSAGEM_SENHA[problema], [{ campo: 'senha', mensagem: MENSAGEM_SENHA[problema] }]);
  }

  // -------------------------------------------------------------------------
  // Cadastro e confirmação de e-mail
  // -------------------------------------------------------------------------

  async cadastrar(dados: CadastroEmpresa, ctx: ContextoRequisicao): Promise<void> {
    this.limitar('cadastroIp', ctx.ip ?? '-');
    const { empresa, responsavel } = dados;
    await this.exigirSenhaBoa(responsavel.senha, responsavel.email);
    const senhaHash = await gerarHashSenha(responsavel.senha);
    let ids: { tenant_id: string; user_id: string };
    try {
      const r = await this.banco.consultaTecnica<{ tenant_id: string; user_id: string }>(
        'SELECT * FROM onboarding_criar_empresa($1, $2, $3, $4, $5, $6, $7, $8)',
        [empresa.razaoSocial, empresa.nomeFantasia ?? null, empresa.cnpj, responsavel.nome, responsavel.email, senhaHash, JSON.stringify(DOCUMENTOS_LEGAIS), ctx.ip],
      );
      ids = r.rows[0]!;
    } catch (erro) {
      const e = erro as { code?: string; constraint?: string };
      if (e.code === '23505' && e.constraint === 'tenants_cnpj_key') {
        throw new ErroApi(HttpStatus.CONFLICT, 'cnpj_em_uso', 'Já existe uma empresa cadastrada com esse CNPJ.', [{ campo: 'empresa.cnpj', mensagem: 'CNPJ já cadastrado' }]);
      }
      if (e.code === '23505' && e.constraint === 'users_email_global_uidx') {
        throw new ErroApi(HttpStatus.CONFLICT, 'email_em_uso', 'Esse e-mail já está em uso. Entre ou recupere a senha.', [
          { campo: 'responsavel.email', mensagem: 'E-mail já cadastrado' },
        ]);
      }
      throw erro;
    }
    await this.banco.comTenant(ids.tenant_id, async (c) => {
      const token = await this.criarToken(c, ids.tenant_id, ids.user_id, 'confirmacao_email');
      await this.email.enviar({
        para: responsavel.email,
        assunto: 'Confirme seu e-mail no CRM de Ações',
        texto: `Olá, ${responsavel.nome}.\n\nConfirme seu e-mail para ativar a conta de ${empresa.razaoSocial}:\n${this.config.WEB_URL}/confirmar-email#token=${token}\n\nO link vale por 24 horas.`,
      });
    });
  }

  private async criarToken(c: pg.PoolClient, tenantId: string, userId: string, tipo: keyof typeof VALIDADE_TOKEN): Promise<string> {
    // Um link ativo por tipo: os anteriores deixam de valer.
    await c.query('UPDATE auth_tokens SET usado_em = now() WHERE user_id = $1 AND tipo = $2 AND usado_em IS NULL', [userId, tipo]);
    const token = gerarToken();
    await c.query('INSERT INTO auth_tokens (tenant_id, user_id, tipo, token_hash, expira_em) VALUES ($1, $2, $3, $4, $5)', [
      tenantId,
      userId,
      tipo,
      hashToken(token),
      new Date(Date.now() + VALIDADE_TOKEN[tipo]),
    ]);
    return token;
  }

  private async tenantDoToken(token: string): Promise<string> {
    const r = await this.banco.consultaTecnica<{ tenant_id: string }>('SELECT tenant_id FROM auth_resolver_token($1)', [hashToken(token)]);
    const tenantId = r.rows[0]?.tenant_id;
    if (!tenantId) throw new ErroApi(HttpStatus.BAD_REQUEST, 'token_invalido', MENSAGENS_AUTH.tokenInvalido);
    return tenantId;
  }

  async confirmarEmail(token: string, ctx: ContextoRequisicao): Promise<void> {
    this.limitar('redefinirIp', ctx.ip ?? '-');
    const tenantId = await this.tenantDoToken(token);
    await this.banco.comTenant(tenantId, async (c) => {
      const r = await c.query<{ user_id: string }>(
        `UPDATE auth_tokens SET usado_em = now()
          WHERE token_hash = $1 AND tipo = 'confirmacao_email' AND usado_em IS NULL AND expira_em > now()
          RETURNING user_id`,
        [hashToken(token)],
      );
      const userId = r.rows[0]?.user_id;
      if (!userId) throw new ErroApi(HttpStatus.BAD_REQUEST, 'token_invalido', MENSAGENS_AUTH.tokenInvalido);
      await c.query(
        `UPDATE users SET email_confirmado_em = coalesce(email_confirmado_em, now()),
                          status = CASE WHEN status = 'pendente' THEN 'ativo' ELSE status END
          WHERE id = $1`,
        [userId],
      );
      await auditar(c, { tenantId, usuarioId: userId, acao: 'auth.email_confirmado', entidade: 'user', entidadeId: userId, ip: ctx.ip });
    });
  }

  // -------------------------------------------------------------------------
  // Login, sessão e renovação
  // -------------------------------------------------------------------------

  async login(email: string, senha: string, ctx: ContextoRequisicao): Promise<Credenciais> {
    this.limitar('loginIp', ctx.ip ?? '-');
    const [limiteFalhas, janelaFalhas] = LIMITES.falhasEmail;
    const chaveFalhas = `falhasEmail:${email}`;
    if (this.limitador.excedido(chaveFalhas, limiteFalhas, janelaFalhas)) {
      throw new ErroApi(HttpStatus.TOO_MANY_REQUESTS, 'muitas_tentativas', MENSAGENS_AUTH.muitasTentativas);
    }
    const falhar = (): never => {
      this.limitador.consumir(chaveFalhas, limiteFalhas, janelaFalhas);
      throw new ErroApi(HttpStatus.UNAUTHORIZED, 'credenciais_invalidas', MENSAGENS_AUTH.credenciaisInvalidas);
    };

    const loc = await this.banco.consultaTecnica<{ tenant_id: string; user_id: string }>('SELECT * FROM auth_localizar_login($1)', [email]);
    const alvo = loc.rows[0];
    if (!alvo) {
      await conferirSenha(null, senha); // mesmo custo de tempo
      return falhar();
    }

    type Linha = {
      id: string;
      nome: string;
      email: string;
      papel: Papel;
      status: string;
      senha_hash: string | null;
      email_confirmado_em: Date | null;
      tentativas_falhas: number;
      bloqueado_ate: Date | null;
      mfa_ativo: boolean;
      empresa: string;
    };
    const resultado = await this.banco.comTenant(alvo.tenant_id, async (c) => {
      const { rows } = await c.query<Linha>(
        `SELECT u.id, u.nome, u.email, u.papel, u.status, u.senha_hash, u.email_confirmado_em, u.tentativas_falhas,
                u.bloqueado_ate, u.mfa_ativo, coalesce(t.nome_fantasia, t.razao_social) AS empresa
           FROM users u JOIN tenants t ON t.id = u.tenant_id
          WHERE u.id = $1 FOR UPDATE OF u`,
        [alvo.user_id],
      );
      const u = rows[0];
      if (!u) return { erro: 'credenciais' as const };
      if (u.bloqueado_ate && u.bloqueado_ate > new Date()) {
        await auditar(c, { tenantId: alvo.tenant_id, usuarioId: u.id, acao: 'auth.login_bloqueado', entidade: 'user', entidadeId: u.id, ip: ctx.ip });
        return { erro: 'bloqueado' as const };
      }
      if (!(await conferirSenha(u.senha_hash, senha))) {
        const tentativas = u.tentativas_falhas + 1;
        const minutos = minutosBloqueio(tentativas);
        await c.query('UPDATE users SET tentativas_falhas = $2, bloqueado_ate = $3 WHERE id = $1', [
          u.id,
          tentativas,
          minutos ? new Date(Date.now() + minutos * MIN) : null,
        ]);
        await auditar(c, {
          tenantId: alvo.tenant_id,
          usuarioId: u.id,
          acao: 'auth.login_falhou',
          entidade: 'user',
          entidadeId: u.id,
          ip: ctx.ip,
          metadados: { tentativas, bloqueioMinutos: minutos },
        });
        return { erro: 'credenciais' as const };
      }
      if (u.status === 'bloqueado') return { erro: 'desativado' as const };
      if (!u.email_confirmado_em) {
        const token = await this.criarToken(c, alvo.tenant_id, u.id, 'confirmacao_email');
        await this.email.enviar({
          para: u.email,
          assunto: 'Confirme seu e-mail no CRM de Ações',
          texto: `Olá, ${u.nome}.\n\nConfirme seu e-mail para entrar:\n${this.config.WEB_URL}/confirmar-email#token=${token}\n\nO link vale por 24 horas.`,
        });
        return { erro: 'nao_confirmado' as const };
      }
      if (u.mfa_ativo) return { erro: 'mfa' as const };

      await c.query('UPDATE users SET tentativas_falhas = 0, bloqueado_ate = NULL, ultimo_login_em = now() WHERE id = $1', [u.id]);
      const credenciais = await this.abrirSessao(c, alvo.tenant_id, u, ctx, null);
      await auditar(c, { tenantId: alvo.tenant_id, usuarioId: u.id, acao: 'auth.login', entidade: 'user', entidadeId: u.id, ip: ctx.ip });
      return { credenciais };
    });

    if ('credenciais' in resultado && resultado.credenciais) {
      this.limitador.limpar(chaveFalhas);
      return resultado.credenciais;
    }
    switch (resultado.erro) {
      case 'credenciais':
        return falhar();
      case 'bloqueado':
        throw new ErroApi(HttpStatus.TOO_MANY_REQUESTS, 'muitas_tentativas', MENSAGENS_AUTH.muitasTentativas);
      case 'desativado':
        throw new ErroApi(HttpStatus.FORBIDDEN, 'usuario_desativado', 'Seu acesso foi desativado. Fale com o administrador da conta.');
      case 'nao_confirmado':
        throw new ErroApi(HttpStatus.FORBIDDEN, 'email_nao_confirmado', MENSAGENS_AUTH.emailNaoConfirmado);
      case 'mfa':
        // TODO(fase-3): devolver { etapa: 'mfa_pendente', desafio } e validar TOTP via ProvedorMfa.
        throw new ErroApi(HttpStatus.NOT_IMPLEMENTED, 'mfa_indisponivel', 'MFA ainda não está disponível nesta versão.');
    }
  }

  private async abrirSessao(
    c: pg.PoolClient,
    tenantId: string,
    u: { id: string; nome: string; email: string; papel: Papel; empresa: string },
    ctx: ContextoRequisicao,
    familia: string | null,
  ): Promise<Credenciais & { sessaoId: string }> {
    const renovacao = gerarToken();
    const { rows } = await c.query<{ id: string; familia: string }>(
      `INSERT INTO sessions (tenant_id, user_id, familia, refresh_hash, expira_em, ip, user_agent)
       VALUES ($1, $2, coalesce($3::uuid, gen_random_uuid()), $4, $5, $6, $7) RETURNING id, familia`,
      [tenantId, u.id, familia, hashToken(renovacao), new Date(Date.now() + DURACAO_RENOVACAO_MS), ctx.ip, ctx.userAgent?.slice(0, 300) ?? null],
    );
    const sessao = rows[0]!;
    const acesso = await new SignJWT({ tid: tenantId, fam: sessao.familia, sid: sessao.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(u.id)
      .setIssuer('crm-acoes')
      .setAudience('crm-api')
      .setIssuedAt()
      .setExpirationTime(`${DURACAO_ACESSO_S}s`)
      .sign(this.segredo);
    return {
      acesso,
      renovacao,
      sessaoId: sessao.id,
      usuario: { id: u.id, tenantId, nome: u.nome, email: u.email, papel: u.papel, empresa: u.empresa },
    };
  }

  async renovar(renovacao: string, ctx: ContextoRequisicao): Promise<Credenciais> {
    const negar = () => new ErroApi(HttpStatus.UNAUTHORIZED, 'sessao_expirada', 'Sua sessão expirou. Entre de novo.');
    const hash = hashToken(renovacao);
    const r = await this.banco.consultaTecnica<{ tenant_id: string }>('SELECT tenant_id FROM auth_resolver_sessao($1)', [hash]);
    const tenantId = r.rows[0]?.tenant_id;
    if (!tenantId) throw negar();

    const resultado = await this.banco.comTenant(tenantId, async (c) => {
      const { rows } = await c.query<{
        id: string;
        user_id: string;
        familia: string;
        expira_em: Date;
        revogada_em: Date | null;
        substituida_por: string | null;
      }>('SELECT id, user_id, familia, expira_em, revogada_em, substituida_por FROM sessions WHERE refresh_hash = $1 FOR UPDATE', [hash]);
      const s = rows[0];
      if (!s) return null;
      if (s.revogada_em || s.substituida_por) {
        // Reuso de refresh já trocado: alguém copiou o token. Derruba a família inteira.
        await c.query('UPDATE sessions SET revogada_em = coalesce(revogada_em, now()) WHERE familia = $1', [s.familia]);
        await auditar(c, { tenantId, usuarioId: s.user_id, acao: 'auth.sessao_reuso', entidade: 'session', entidadeId: s.familia, ip: ctx.ip });
        return 'reuso' as const;
      }
      if (s.expira_em <= new Date()) return null;
      const u = await c.query<{ id: string; nome: string; email: string; papel: Papel; status: string; empresa: string }>(
        `SELECT u.id, u.nome, u.email, u.papel, u.status, coalesce(t.nome_fantasia, t.razao_social) AS empresa
           FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`,
        [s.user_id],
      );
      const usuario = u.rows[0];
      if (!usuario || usuario.status !== 'ativo') return null;
      const nova = await this.abrirSessao(c, tenantId, usuario, ctx, s.familia);
      await c.query('UPDATE sessions SET revogada_em = now(), substituida_por = $2 WHERE id = $1', [s.id, nova.sessaoId]);
      return nova;
    });
    // O commit acima precisa acontecer mesmo no reuso (a revogação tem que valer): por isso o erro sai daqui.
    if (!resultado || resultado === 'reuso') throw negar();
    return resultado;
  }

  async logout(renovacao: string | undefined, sessao: SessaoAtual | undefined, ctx: ContextoRequisicao): Promise<void> {
    if (sessao) {
      await this.banco.comTenant(sessao.tenantId, async (c) => {
        await c.query('UPDATE sessions SET revogada_em = coalesce(revogada_em, now()) WHERE familia = (SELECT familia FROM sessions WHERE id = $1)', [sessao.sessaoId]);
        await auditar(c, { tenantId: sessao.tenantId, usuarioId: sessao.usuarioId, acao: 'auth.logout', entidade: 'session', entidadeId: sessao.sessaoId, ip: ctx.ip });
      });
      return;
    }
    if (!renovacao) return;
    const r = await this.banco.consultaTecnica<{ tenant_id: string }>('SELECT tenant_id FROM auth_resolver_sessao($1)', [hashToken(renovacao)]);
    const tenantId = r.rows[0]?.tenant_id;
    if (!tenantId) return;
    await this.banco.comTenant(tenantId, (c) =>
      c.query('UPDATE sessions SET revogada_em = coalesce(revogada_em, now()) WHERE familia = (SELECT familia FROM sessions WHERE refresh_hash = $1)', [
        hashToken(renovacao),
      ]),
    );
  }

  /** Valida o access token e confirma no banco que usuário e sessão continuam ativos. */
  async autenticar(acesso: string): Promise<SessaoAtual | null> {
    let claims: { sub?: string; tid?: unknown; fam?: unknown; sid?: unknown };
    try {
      ({ payload: claims } = await jwtVerify(acesso, this.segredo, { issuer: 'crm-acoes', audience: 'crm-api', algorithms: ['HS256'] }));
    } catch {
      return null;
    }
    const { sub, tid, fam, sid } = claims;
    if (typeof sub !== 'string' || typeof tid !== 'string' || typeof fam !== 'string' || typeof sid !== 'string') return null;
    return this.banco.comTenant(tid, async (c) => {
      const { rows } = await c.query<{ nome: string; email: string; papel: Papel; empresa: string }>(
        `SELECT u.nome, u.email, u.papel, coalesce(t.nome_fantasia, t.razao_social) AS empresa
           FROM users u JOIN tenants t ON t.id = u.tenant_id
          WHERE u.id = $1 AND u.status = 'ativo'
            AND EXISTS (SELECT 1 FROM sessions s WHERE s.familia = $2 AND s.user_id = u.id AND s.revogada_em IS NULL AND s.expira_em > now())`,
        [sub, fam],
      );
      const u = rows[0];
      return u ? { usuarioId: sub, tenantId: tid, sessaoId: sid, papel: u.papel, nome: u.nome, email: u.email, empresa: u.empresa } : null;
    });
  }

  // -------------------------------------------------------------------------
  // Senhas
  // -------------------------------------------------------------------------

  /** Sempre a mesma resposta e o mesmo tempo, exista ou não o e-mail (o trabalho roda em segundo plano). */
  solicitarRecuperacao(email: string, ctx: ContextoRequisicao): void {
    const [limIp, janIp] = LIMITES.recuperacaoIp;
    const [limEmail, janEmail] = LIMITES.recuperacaoEmail;
    // Acima do limite: mesma resposta, nada acontece.
    if (!this.limitador.consumir(`recuperacaoIp:${ctx.ip ?? '-'}`, limIp, janIp)) return;
    if (!this.limitador.consumir(`recuperacaoEmail:${email}`, limEmail, janEmail)) return;
    this.emSegundoPlano(
      (async () => {
        const loc = await this.banco.consultaTecnica<{ tenant_id: string; user_id: string }>('SELECT * FROM auth_localizar_login($1)', [email]);
        const alvo = loc.rows[0];
        if (!alvo) return;
        await this.banco.comTenant(alvo.tenant_id, async (c) => {
          const u = await c.query<{ nome: string; status: string }>('SELECT nome, status FROM users WHERE id = $1', [alvo.user_id]);
          if (!u.rows[0] || u.rows[0].status === 'bloqueado') return;
          const token = await this.criarToken(c, alvo.tenant_id, alvo.user_id, 'redefinir_senha');
          await this.email.enviar({
            para: email,
            assunto: 'Redefinição de senha do CRM de Ações',
            texto: `Olá, ${u.rows[0].nome}.\n\nPara criar uma nova senha, acesse:\n${this.config.WEB_URL}/redefinir-senha#token=${token}\n\nO link vale por 30 minutos e só pode ser usado uma vez. Se não foi você, ignore este e-mail.`,
          });
          await auditar(c, { tenantId: alvo.tenant_id, usuarioId: alvo.user_id, acao: 'auth.recuperacao_solicitada', entidade: 'user', entidadeId: alvo.user_id, ip: ctx.ip });
        });
      })(),
    );
  }

  /** Redefinição (esqueci a senha) e definição inicial (usuário criado por um Admin). */
  async redefinirSenha(token: string, novaSenha: string, ctx: ContextoRequisicao): Promise<void> {
    this.limitar('redefinirIp', ctx.ip ?? '-');
    const tenantId = await this.tenantDoToken(token);
    const hash = hashToken(token);
    const email = await this.banco.comTenant(tenantId, async (c) => {
      const { rows } = await c.query<{ id: string; user_id: string; tipo: string; email: string }>(
        `SELECT t.id, t.user_id, t.tipo, u.email FROM auth_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = $1 AND t.tipo IN ('redefinir_senha', 'definir_senha') AND t.usado_em IS NULL AND t.expira_em > now()
          FOR UPDATE OF t`,
        [hash],
      );
      const t = rows[0];
      if (!t) throw new ErroApi(HttpStatus.BAD_REQUEST, 'token_invalido', MENSAGENS_AUTH.tokenInvalido);
      await this.exigirSenhaBoa(novaSenha, t.email);
      await c.query('UPDATE auth_tokens SET usado_em = now() WHERE id = $1', [t.id]);
      await c.query(
        `UPDATE users SET senha_hash = $2, senha_alterada_em = now(), tentativas_falhas = 0, bloqueado_ate = NULL,
                          email_confirmado_em = coalesce(email_confirmado_em, now()),
                          status = CASE WHEN status = 'pendente' THEN 'ativo' ELSE status END
          WHERE id = $1`,
        [t.user_id, await gerarHashSenha(novaSenha)],
      );
      await c.query('UPDATE sessions SET revogada_em = coalesce(revogada_em, now()) WHERE user_id = $1', [t.user_id]);
      await auditar(c, {
        tenantId,
        usuarioId: t.user_id,
        acao: t.tipo === 'definir_senha' ? 'auth.senha_definida' : 'auth.senha_redefinida',
        entidade: 'user',
        entidadeId: t.user_id,
        ip: ctx.ip,
      });
      return t.email;
    });
    this.limitador.limpar(`falhasEmail:${email}`);
  }

  async alterarSenha(sessao: SessaoAtual, senhaAtual: string, novaSenha: string, ctx: ContextoRequisicao): Promise<void> {
    this.limitar('alterarSenha', sessao.usuarioId);
    await this.banco.comTenant(sessao.tenantId, async (c) => {
      const { rows } = await c.query<{ senha_hash: string | null; email: string }>('SELECT senha_hash, email FROM users WHERE id = $1 FOR UPDATE', [sessao.usuarioId]);
      const u = rows[0];
      if (!u || !(await conferirSenha(u.senha_hash, senhaAtual))) {
        throw new ErroApi(HttpStatus.BAD_REQUEST, 'senha_atual_incorreta', 'A senha atual não confere.', [{ campo: 'senhaAtual', mensagem: 'Senha atual incorreta' }]);
      }
      await this.exigirSenhaBoa(novaSenha, u.email);
      await c.query('UPDATE users SET senha_hash = $2, senha_alterada_em = now() WHERE id = $1', [sessao.usuarioId, await gerarHashSenha(novaSenha)]);
      // Outras sessões caem; a atual continua.
      await c.query(
        `UPDATE sessions SET revogada_em = coalesce(revogada_em, now())
          WHERE user_id = $1 AND familia <> (SELECT familia FROM sessions WHERE id = $2)`,
        [sessao.usuarioId, sessao.sessaoId],
      );
      await auditar(c, { tenantId: sessao.tenantId, usuarioId: sessao.usuarioId, acao: 'auth.senha_alterada', entidade: 'user', entidadeId: sessao.usuarioId, ip: ctx.ip });
    });
  }

  /** Link para o usuário criado por Owner/Admin definir a primeira senha (72 h). */
  async enviarDefinicaoSenha(c: pg.PoolClient, tenantId: string, usuario: { id: string; nome: string; email: string }, empresa: string): Promise<void> {
    const token = await this.criarToken(c, tenantId, usuario.id, 'definir_senha');
    await this.email.enviar({
      para: usuario.email,
      assunto: `Seu acesso ao CRM de Ações (${empresa})`,
      texto: `Olá, ${usuario.nome}.\n\nVocê recebeu acesso à conta de ${empresa}. Defina sua senha em:\n${this.config.WEB_URL}/redefinir-senha#token=${token}\n\nO link vale por 72 horas.`,
    });
  }
}
