import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  AlterarSenha,
  CadastroEmpresa,
  ConfirmarEmail,
  Login,
  MENSAGENS_AUTH,
  PERMISSOES_POR_PAPEL,
  RedefinirSenha,
  SolicitarRecuperacao,
  type RespostaLogin,
} from '@crm/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { ErroApi, HttpStatus, Ip, lerCookies, Publico, Sessao, ValidacaoZod, type RequisicaoCrm, type SessaoAtual } from '../comum/http.js';
import { CONFIG } from '../comum/infra.module.js';
import type { Config } from '../config.js';
import { COOKIE_ACESSO, COOKIE_RENOVAR } from './acesso.guard.js';
import { AuthService, DURACAO_ACESSO_S, DURACAO_RENOVACAO_MS, type Credenciais } from './auth.service.js';

@Controller('v1/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private gravarCookies(res: Response, c: Credenciais) {
    const base = { httpOnly: true, secure: !this.config.COOKIE_INSEGURO, sameSite: 'strict' as const };
    res.cookie(COOKIE_ACESSO, c.acesso, { ...base, path: '/', maxAge: DURACAO_ACESSO_S * 1000 });
    res.cookie(COOKIE_RENOVAR, c.renovacao, { ...base, path: this.config.COOKIE_CAMINHO_RENOVAR, maxAge: DURACAO_RENOVACAO_MS });
  }

  private limparCookies(res: Response) {
    const base = { httpOnly: true, secure: !this.config.COOKIE_INSEGURO, sameSite: 'strict' as const };
    res.clearCookie(COOKIE_ACESSO, { ...base, path: '/' });
    res.clearCookie(COOKIE_RENOVAR, { ...base, path: this.config.COOKIE_CAMINHO_RENOVAR });
  }

  @Publico()
  @Post('cadastro')
  @HttpCode(201)
  async cadastrar(@Body(new ValidacaoZod(CadastroEmpresa)) dados: CadastroEmpresa, @Ip() ip: string | null) {
    await this.auth.cadastrar(dados, { ip });
    return { mensagem: `Conta criada. Enviamos um link de confirmação para ${dados.responsavel.email}.` };
  }

  @Publico()
  @Post('confirmar-email')
  @HttpCode(200)
  async confirmarEmail(@Body(new ValidacaoZod(ConfirmarEmail)) { token }: z.infer<typeof ConfirmarEmail>, @Ip() ip: string | null) {
    await this.auth.confirmarEmail(token, { ip });
    return { mensagem: 'E-mail confirmado. Você já pode entrar.' };
  }

  @Publico()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ValidacaoZod(Login)) { email, senha }: Login,
    @Ip() ip: string | null,
    @Req() req: RequisicaoCrm,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RespostaLogin> {
    const c = await this.auth.login(email, senha, { ip, userAgent: req.headers['user-agent'] ?? null });
    this.gravarCookies(res, c);
    return { etapa: 'autenticado', usuario: c.usuario };
  }

  @Publico()
  @Post('renovar')
  @HttpCode(200)
  async renovar(@Ip() ip: string | null, @Req() req: RequisicaoCrm, @Res({ passthrough: true }) res: Response): Promise<RespostaLogin> {
    const token = lerCookies(req)[COOKIE_RENOVAR];
    try {
      if (!token) throw new ErroApi(HttpStatus.UNAUTHORIZED, 'sessao_expirada', 'Sua sessão expirou. Entre de novo.');
      const c = await this.auth.renovar(token, { ip, userAgent: req.headers['user-agent'] ?? null });
      this.gravarCookies(res, c);
      return { etapa: 'autenticado', usuario: c.usuario };
    } catch (erro) {
      this.limparCookies(res);
      throw erro;
    }
  }

  @Publico()
  @Post('sair')
  @HttpCode(204)
  async sair(@Ip() ip: string | null, @Req() req: RequisicaoCrm, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(lerCookies(req)[COOKIE_RENOVAR], req.sessao, { ip });
    this.limparCookies(res);
  }

  @Publico()
  @Post('recuperar-senha')
  @HttpCode(202)
  recuperar(@Body(new ValidacaoZod(SolicitarRecuperacao)) { email }: z.infer<typeof SolicitarRecuperacao>, @Ip() ip: string | null) {
    this.auth.solicitarRecuperacao(email, { ip });
    return { mensagem: MENSAGENS_AUTH.recuperacaoEnviada };
  }

  @Publico()
  @Post('redefinir-senha')
  @HttpCode(200)
  async redefinir(@Body(new ValidacaoZod(RedefinirSenha)) { token, novaSenha }: z.infer<typeof RedefinirSenha>, @Ip() ip: string | null) {
    await this.auth.redefinirSenha(token, novaSenha, { ip });
    return { mensagem: 'Senha salva. Entre com a nova senha.' };
  }

  @Get('eu')
  eu(@Sessao() s: SessaoAtual) {
    return {
      usuario: { id: s.usuarioId, tenantId: s.tenantId, nome: s.nome, email: s.email, papel: s.papel, empresa: s.empresa },
      permissoes: [...PERMISSOES_POR_PAPEL[s.papel]],
    };
  }

  @Post('alterar-senha')
  @HttpCode(200)
  async alterarSenha(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(AlterarSenha)) { senhaAtual, novaSenha }: z.infer<typeof AlterarSenha>,
    @Ip() ip: string | null,
  ) {
    await this.auth.alterarSenha(s, senhaAtual, novaSenha, { ip });
    return { mensagem: 'Senha alterada. As outras sessões foram encerradas.' };
  }
}
