import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AlterarUsuario, CriarUsuario, type UsuarioPublico } from '@crm/contracts';
import type { z } from 'zod';
import { auditar } from '../auditoria/auditoria.js';
import { AuthService } from '../auth/auth.service.js';
import { ErroApi, HttpStatus, Ip, Requer, Sessao, ValidacaoZod, type SessaoAtual } from '../comum/http.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';

type LinhaUsuario = { id: string; nome: string; email: string; papel: UsuarioPublico['papel']; status: UsuarioPublico['status']; ultimo_login_em: Date | null; criado_em: Date };

const publico = (u: LinhaUsuario): UsuarioPublico => ({
  id: u.id,
  nome: u.nome,
  email: u.email,
  papel: u.papel,
  status: u.status,
  ultimoLoginEm: u.ultimo_login_em?.toISOString() ?? null,
  criadoEm: u.criado_em.toISOString(),
});

const COLUNAS = 'id, nome, email, papel, status, ultimo_login_em, criado_em';

@Controller('v1/usuarios')
export class UsuariosController {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get()
  @Requer('usuarios')
  async listar(@Sessao() s: SessaoAtual): Promise<UsuarioPublico[]> {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query<LinhaUsuario>(`SELECT ${COLUNAS} FROM users ORDER BY nome`);
      return rows.map(publico);
    });
  }

  @Post()
  @Requer('usuarios')
  @HttpCode(201)
  async criar(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(CriarUsuario)) dados: z.infer<typeof CriarUsuario>, @Ip() ip: string | null) {
    if (dados.papel === 'owner' && s.papel !== 'owner') {
      throw new ErroApi(HttpStatus.FORBIDDEN, 'sem_permissao', 'Só um Owner pode criar outro Owner.');
    }
    try {
      return await this.banco.comTenant(s.tenantId, async (c) => {
        const { rows } = await c.query<LinhaUsuario>(
          `INSERT INTO users (tenant_id, email, nome, papel, status) VALUES ($1, $2, $3, $4, 'pendente') RETURNING ${COLUNAS}`,
          [s.tenantId, dados.email, dados.nome, dados.papel],
        );
        const u = rows[0]!;
        await this.auth.enviarDefinicaoSenha(c, s.tenantId, u, s.empresa);
        await auditar(c, { tenantId: s.tenantId, usuarioId: s.usuarioId, acao: 'usuario.criado', entidade: 'user', entidadeId: u.id, ip, metadados: { papel: u.papel } });
        return publico(u);
      });
    } catch (erro) {
      if ((erro as { code?: string }).code === '23505') {
        throw new ErroApi(HttpStatus.CONFLICT, 'email_em_uso', 'Esse e-mail já está em uso na plataforma.', [{ campo: 'email', mensagem: 'E-mail já cadastrado' }]);
      }
      throw erro;
    }
  }

  @Patch(':id')
  @Requer('usuarios')
  async alterar(
    @Sessao() s: SessaoAtual,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacaoZod(AlterarUsuario)) dados: z.infer<typeof AlterarUsuario>,
    @Ip() ip: string | null,
  ): Promise<UsuarioPublico> {
    if (id === s.usuarioId) throw new ErroApi(HttpStatus.BAD_REQUEST, 'proprio_usuario', 'Você não pode alterar o próprio papel ou status.');
    return this.banco.comTenant(s.tenantId, async (c) => {
      const atual = (await c.query<LinhaUsuario>(`SELECT ${COLUNAS} FROM users WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!atual) throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Usuário não encontrado.');
      const mexeEmOwner = atual.papel === 'owner' || dados.papel === 'owner';
      if (mexeEmOwner && s.papel !== 'owner') throw new ErroApi(HttpStatus.FORBIDDEN, 'sem_permissao', 'Só um Owner pode alterar Owners.');
      const deixaDeSerOwnerAtivo = atual.papel === 'owner' && atual.status === 'ativo' && ((dados.papel && dados.papel !== 'owner') || dados.status === 'bloqueado');
      if (deixaDeSerOwnerAtivo) {
        const { rows } = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM users WHERE papel = 'owner' AND status = 'ativo'");
        if ((rows[0]?.n ?? 0) <= 1) throw new ErroApi(HttpStatus.CONFLICT, 'ultimo_owner', 'A conta precisa de pelo menos um Owner ativo.');
      }
      if (dados.status === 'ativo' && atual.status === 'pendente') {
        throw new ErroApi(HttpStatus.BAD_REQUEST, 'usuario_pendente', 'O usuário fica ativo ao definir a senha pelo link enviado.');
      }
      const { rows } = await c.query<LinhaUsuario>(
        `UPDATE users SET papel = coalesce($2, papel), status = coalesce($3, status) WHERE id = $1 RETURNING ${COLUNAS}`,
        [id, dados.papel ?? null, dados.status ?? null],
      );
      if (dados.status === 'bloqueado') await c.query('UPDATE sessions SET revogada_em = coalesce(revogada_em, now()) WHERE user_id = $1', [id]);
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'usuario.alterado',
        entidade: 'user',
        entidadeId: id,
        ip,
        metadados: { antes: { papel: atual.papel, status: atual.status }, depois: dados },
      });
      return publico(rows[0]!);
    });
  }
}

@Controller('v1/auditoria')
export class AuditoriaController {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  @Get()
  @Requer('usuarios')
  async listar(@Sessao() s: SessaoAtual, @Query('limite') limite?: string) {
    const n = Math.min(Math.max(Number(limite) || 100, 1), 500);
    return this.banco.comTenant(s.tenantId, async (c) => {
      const { rows } = await c.query(
        `SELECT a.id::text, a.acao, a.entidade, a.entidade_id AS "entidadeId", host(a.ip) AS ip, a.metadados, a.criado_em AS "criadoEm",
                u.nome AS "usuarioNome"
           FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
          ORDER BY a.criado_em DESC, a.id DESC LIMIT $1`,
        [n],
      );
      return rows;
    });
  }
}
