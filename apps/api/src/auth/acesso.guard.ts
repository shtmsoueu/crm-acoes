import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { pode, type Permissao } from '@crm/contracts';
import { CHAVE_PERMISSAO, CHAVE_PUBLICO, ErroApi, HttpStatus, lerCookies, type RequisicaoCrm } from '../comum/http.js';
import { AuthService } from './auth.service.js';

export const COOKIE_ACESSO = 'crm_acesso';
export const COOKIE_RENOVAR = 'crm_renovar';
export const CABECALHO_CSRF = 'x-crm-requisicao';

const SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Guard global:
 * 1. CSRF: métodos que alteram estado exigem o cabeçalho X-CRM-Requisicao (um formulário de outro site não
 *    consegue enviá-lo sem CORS, e a API não libera CORS). Soma-se ao SameSite=Strict dos cookies.
 * 2. Autenticação: access token (cookie HttpOnly ou Bearer) + usuário e sessão ativos no banco.
 * 3. Autorização: permissão da matriz RBAC declarada com @Requer().
 */
@Injectable()
export class AcessoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<RequisicaoCrm>();
    if (!SEGUROS.has(req.method) && req.headers[CABECALHO_CSRF] !== '1') {
      throw new ErroApi(HttpStatus.FORBIDDEN, 'csrf', 'Requisição recusada.');
    }

    const alvos = [ctx.getHandler(), ctx.getClass()];
    const publico = this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvos) ?? false;
    const token = this.extrairToken(req);
    const sessao = token ? await this.auth.autenticar(token) : null;
    if (sessao) req.sessao = sessao;
    if (publico) return true;
    if (!sessao) throw new ErroApi(HttpStatus.UNAUTHORIZED, 'nao_autenticado', 'Entre para continuar.');

    const permissao = this.reflector.getAllAndOverride<Permissao | undefined>(CHAVE_PERMISSAO, alvos);
    if (permissao && !pode(sessao.papel, permissao)) {
      throw new ErroApi(HttpStatus.FORBIDDEN, 'sem_permissao', 'Seu papel não tem permissão para esta ação.');
    }
    return true;
  }

  private extrairToken(req: RequisicaoCrm): string | null {
    const cabecalho = req.headers.authorization;
    if (cabecalho?.startsWith('Bearer ')) return cabecalho.slice(7);
    return lerCookies(req)[COOKIE_ACESSO] ?? null;
  }
}
