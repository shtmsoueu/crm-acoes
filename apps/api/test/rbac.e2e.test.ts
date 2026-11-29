import type { Papel } from '@crm/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, emailUnico, novaEmpresa, novoUsuario, type Conta, type Contexto } from './ajuda.js';

let ctx: Contexto;
let owner: Conta;
const contas = {} as Record<Papel, Conta>;

beforeAll(async () => {
  ctx = await criarApp();
  owner = await novaEmpresa(ctx, 'Assessoria RBAC Ficticia');
  contas.owner = owner;
  for (const papel of ['admin', 'analista', 'aprovador', 'visualizador'] as const)
    contas[papel] = await novoUsuario(ctx, owner, papel);
});
afterAll(async () => {
  await ctx?.fechar();
});

// Uma rota real por permissão que já existe nesta fase. A matriz completa (40 células) é testada em @crm/contracts.
const ROTAS = {
  usuarios: (c: Conta) => ctx.http().get('/v1/usuarios').set('Cookie', c.cookie),
  conexoes_bd: (c: Conta) => ctx.http().get('/v1/supressoes').set('Cookie', c.cookie),
  criar_acao: (c: Conta) =>
    ctx
      .http()
      .post('/v1/sql/validar')
      .set(CSRF)
      .set('Cookie', c.cookie)
      .send({ sql: 'SELECT a FROM t', dialeto: 'postgresql' }),
  ver: (c: Conta) => ctx.http().get('/v1/segmentos').set('Cookie', c.cookie),
};
const ESPERADO: Record<Papel, Record<keyof typeof ROTAS, boolean>> = {
  owner: { usuarios: true, conexoes_bd: true, criar_acao: true, ver: true },
  admin: { usuarios: true, conexoes_bd: true, criar_acao: true, ver: true },
  analista: { usuarios: false, conexoes_bd: false, criar_acao: true, ver: true },
  aprovador: { usuarios: false, conexoes_bd: false, criar_acao: false, ver: true },
  visualizador: { usuarios: false, conexoes_bd: false, criar_acao: false, ver: true },
};

describe('RBAC na API: 5 papéis × rotas protegidas', () => {
  const casos = (Object.keys(ESPERADO) as Papel[]).flatMap((p) =>
    (Object.keys(ROTAS) as (keyof typeof ROTAS)[]).map((r) => [p, r, ESPERADO[p][r]] as const),
  );

  it.each(casos)('%s em %s → permitido=%s', async (papel, rota, permitido) => {
    const r = await ROTAS[rota](contas[papel]);
    if (permitido) expect(r.status).toBe(200);
    else {
      expect(r.status).toBe(403);
      expect(r.body.erro.codigo).toBe('sem_permissao');
    }
  });

  it('/eu devolve as permissões do papel para a interface esconder o que não pode', async () => {
    const r = await ctx.http().get('/v1/auth/eu').set('Cookie', contas.analista.cookie).expect(200);
    expect(r.body.permissoes.sort()).toEqual(['criar_acao', 'exportar', 'ver']);
  });
});

describe('gestão de usuários sem escalada de privilégio', () => {
  it('usuário criado nasce pendente e só ativa ao definir a senha; criação é auditada', async () => {
    const email = emailUnico('pend');
    const r = await ctx
      .http()
      .post('/v1/usuarios')
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .send({ nome: 'Paula Pendente Ficticia', email, papel: 'analista' })
      .expect(201);
    expect(r.body).toMatchObject({ status: 'pendente', papel: 'analista' });
    const log = (
      await ctx.admin.query("SELECT 1 FROM audit_logs WHERE acao = 'usuario.criado' AND entidade_id = $1", [
        r.body.id,
      ])
    ).rowCount;
    expect(log).toBe(1);
  });

  it('Admin não cria Owner nem promove a Owner', async () => {
    await ctx
      .http()
      .post('/v1/usuarios')
      .set(CSRF)
      .set('Cookie', contas.admin.cookie)
      .send({ nome: 'Novo Dono Ficticio', email: emailUnico('o2'), papel: 'owner' })
      .expect(403);
    await ctx
      .http()
      .patch(`/v1/usuarios/${contas.visualizador.usuarioId}`)
      .set(CSRF)
      .set('Cookie', contas.admin.cookie)
      .send({ papel: 'owner' })
      .expect(403);
  });

  it('Admin não altera o Owner', async () => {
    await ctx
      .http()
      .patch(`/v1/usuarios/${owner.usuarioId}`)
      .set(CSRF)
      .set('Cookie', contas.admin.cookie)
      .send({ status: 'bloqueado' })
      .expect(403);
  });

  it('ninguém altera o próprio papel', async () => {
    await ctx
      .http()
      .patch(`/v1/usuarios/${contas.admin.usuarioId}`)
      .set(CSRF)
      .set('Cookie', contas.admin.cookie)
      .send({ papel: 'owner' })
      .expect(400);
  });

  // A trava de 'último Owner ativo' no serviço é defesa contra corrida: pela API quem altera um Owner já é outro Owner ativo.
  it('Owner rebaixa outro Owner; quem deixou de ser Owner não mexe mais no Owner', async () => {
    const outroOwner = await novoUsuario(ctx, owner, 'owner');
    await ctx
      .http()
      .patch(`/v1/usuarios/${outroOwner.usuarioId}`)
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .send({ papel: 'admin' })
      .expect(200);
    await ctx
      .http()
      .patch(`/v1/usuarios/${owner.usuarioId}`)
      .set(CSRF)
      .set('Cookie', outroOwner.cookie)
      .send({ papel: 'admin' })
      .expect(403);
  });

  it('bloquear um usuário derruba a sessão dele na hora e é auditado', async () => {
    const vitima = await novoUsuario(ctx, owner, 'visualizador');
    await ctx.http().get('/v1/auth/eu').set('Cookie', vitima.cookie).expect(200);
    await ctx
      .http()
      .patch(`/v1/usuarios/${vitima.usuarioId}`)
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .send({ status: 'bloqueado' })
      .expect(200);
    await ctx.http().get('/v1/auth/eu').set('Cookie', vitima.cookie).expect(401);
    const log = await ctx.admin.query(
      "SELECT metadados FROM audit_logs WHERE acao = 'usuario.alterado' AND entidade_id = $1",
      [vitima.usuarioId],
    );
    expect(log.rows[0].metadados).toMatchObject({
      antes: { status: 'ativo' },
      depois: { status: 'bloqueado' },
    });
  });

  it('trilha de auditoria visível para quem gerencia usuários', async () => {
    const r = await ctx.http().get('/v1/auditoria').set('Cookie', owner.cookie).expect(200);
    expect(r.body.itens.map((e: { acao: string }) => e.acao)).toEqual(
      expect.arrayContaining(['empresa.cadastrada', 'usuario.criado', 'auth.login']),
    );
    // Item 17: rótulo legível, filtros e paginação.
    expect(r.body.itens.find((e: { acao: string }) => e.acao === 'auth.login')).toMatchObject({
      rotulo: 'Entrou no sistema',
    });
    expect(r.body).toMatchObject({ pagina: 1, porPagina: 50 });
    const so = await ctx.http().get('/v1/auditoria?evento=usuario.').set('Cookie', owner.cookie).expect(200);
    expect(so.body.itens.length).toBeGreaterThan(0);
    expect(so.body.itens.every((e: { acao: string }) => e.acao.startsWith('usuario.'))).toBe(true);
    const futuro = await ctx
      .http()
      .get('/v1/auditoria?de=2099-01-01')
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(futuro.body).toMatchObject({ total: 0, itens: [] });
    await ctx.http().get('/v1/auditoria?de=ontem').set('Cookie', owner.cookie).expect(400);
    await ctx.http().get('/v1/auditoria').set('Cookie', contas.analista.cookie).expect(403);
  });
});
