import {
  ArgumentsHost,
  Catch,
  createParamDecorator,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  PipeTransform,
  SetMetadata,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Papel, Permissao } from '@crm/contracts';
import type { Request, Response } from 'express';
import type { ZodType } from 'zod';

/** Erro de negócio com código estável e mensagem em português para a tela. */
export class ErroApi extends HttpException {
  constructor(status: HttpStatus, codigo: string, mensagem: string, detalhes?: unknown) {
    super({ erro: { codigo, mensagem, ...(detalhes === undefined ? {} : { detalhes }) } }, status);
  }
}

const NOME_CAMPO: Record<string, string> = {
  nome: 'Nome',
  email: 'E-mail',
  senha: 'Senha',
  texto: 'Texto',
  codigo: 'Código',
  brandKitId: 'Credor',
  segmentoId: 'Público',
  link: 'Link',
  dataLimite: 'Data limite',
  dataDisparo: 'Data do disparo',
  horaInicio: 'Horário de início',
  variacoes: 'Textos',
};

/** Diz o que está errado, campo a campo: nunca um "confira os campos" genérico. */
export function mensagemDeValidacao(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  const frases = issues.map((i) => {
    const campo = i.path.filter((p) => typeof p === 'string').join('.');
    // Mensagem nossa já é uma frase; a genérica do zod (em inglês) vira o nome do campo.
    return /^(Invalid|Too |Unrecognized)/.test(i.message) ? `${NOME_CAMPO[campo] ?? campo}: valor inválido.` : i.message;
  });
  return [...new Set(frases)].join(' ');
}

@Injectable()
export class ValidacaoZod<T> implements PipeTransform<unknown, T> {
  constructor(private readonly esquema: ZodType<T>) {}
  transform(valor: unknown): T {
    const r = this.esquema.safeParse(valor);
    if (!r.success) {
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'validacao',
        mensagemDeValidacao(r.error.issues),
        r.error.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
      );
    }
    return r.data;
  }
}

/** Nunca devolve stack, SQL ou detalhe de conexão ao cliente. */
@Catch()
export class FiltroErros implements ExceptionFilter {
  catch(erro: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (erro instanceof HttpException) {
      const corpo = erro.getResponse();
      const status = erro.getStatus();
      if (typeof corpo === 'object' && corpo !== null && 'erro' in corpo) {
        res.status(status).json(corpo);
        return;
      }
      const mensagem = typeof corpo === 'string' ? corpo : ((corpo as { message?: string }).message ?? 'Erro');
      res.status(status).json({ erro: { codigo: `http_${status}`, mensagem: String(mensagem) } });
      return;
    }
    console.error('[api] erro não tratado:', (erro as Error)?.message);
    res.status(500).json({ erro: { codigo: 'interno', mensagem: 'Algo deu errado do nosso lado. Tente de novo em instantes.' } });
  }
}

// ---------------------------------------------------------------------------
// Sessão autenticada e decorators de acesso
// ---------------------------------------------------------------------------

export interface SessaoAtual {
  usuarioId: string;
  tenantId: string;
  sessaoId: string;
  papel: Papel;
  nome: string;
  email: string;
  empresa: string;
}

export interface RequisicaoCrm extends Request {
  sessao?: SessaoAtual;
}

export const CHAVE_PUBLICO = 'crm:publico';
export const CHAVE_PERMISSAO = 'crm:permissao';

/** Rota sem login (cadastro, login, recuperação, health). */
export const Publico = () => SetMetadata(CHAVE_PUBLICO, true);
/** Exige a permissão da matriz RBAC (doc 01 §2.3). */
export const Requer = (permissao: Permissao) => SetMetadata(CHAVE_PERMISSAO, permissao);

export const Sessao = createParamDecorator((_d: unknown, ctx: ExecutionContext): SessaoAtual => {
  const req = ctx.switchToHttp().getRequest<RequisicaoCrm>();
  if (!req.sessao) throw new ErroApi(HttpStatus.UNAUTHORIZED, 'nao_autenticado', 'Entre para continuar.');
  return req.sessao;
});

export const Ip = createParamDecorator((_d: unknown, ctx: ExecutionContext): string | null => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const ip = req.ip ?? req.socket.remoteAddress ?? null;
  return ip?.startsWith('::ffff:') ? ip.slice(7) : ip;
});

export function lerCookies(req: Request): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const i = parte.indexOf('=');
    if (i <= 0) continue;
    const nome = parte.slice(0, i).trim();
    try {
      saida[nome] = decodeURIComponent(parte.slice(i + 1).trim());
    } catch {
      // cookie malformado: ignora
    }
  }
  return saida;
}

export { HttpStatus };
