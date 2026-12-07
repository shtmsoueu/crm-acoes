// Utilitários dos testes e2e. Dados SEMPRE fictícios (nomes inventados, domínio .exemplo, CNPJ gerado).
import 'reflect-metadata';
import { calcularDvCnpj, type Papel } from '@crm/contracts';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import {
  EnviadorEmailMemoria,
  LimitadorMemoria,
  type LimitesDoPlano,
  type LimitesPlanoProvider,
} from '../src/comum/infra.js';
import { EMAIL, LIMITADOR, LIMITES_PLANO, SENHA_VAZADA } from '../src/comum/infra.module.js';
import { configurarApp } from '../src/configurar.js';
import { ListaLocalSenhas } from '../src/seguranca/senhas.js';
import { criarExecutorJobs, type ExecutorJobs } from '../src/jobs/index.js';
import type { DespachoJobs } from '../src/jobs/despacho.js';
import { DESPACHO_JOBS } from '../src/jobs/jobs.service.js';
import type { JobPublico } from '@crm/contracts';

export const CSRF = { 'x-crm-requisicao': '1' };
export const SENHA = 'Senha-Ficticia-Forte-2026';

export interface Contexto {
  app: INestApplication;
  http: () => ReturnType<typeof request>;
  caixa: EnviadorEmailMemoria;
  admin: pg.Client;
  auth: AuthService;
  /** Executor de jobs ligado ao banco de teste (faz o papel do worker). */
  executor: ExecutorJobs;
  fechar: () => Promise<void>;
}

/**
 * Nos testes, o "worker" roda no mesmo processo: o despacho chama o executor em segundo plano,
 * exatamente como o worker faria ao receber o id pelo BullMQ. A tela (e o teste) acompanha por GET /v1/jobs/:id.
 */
class DespachoInline implements DespachoJobs {
  readonly descricao = 'inline (testes)';
  readonly emCurso = new Set<Promise<unknown>>();
  constructor(private readonly executor: ExecutorJobs) {}
  async enviar(id: string): Promise<void> {
    const p = this.executor.executarPorId(id).finally(() => this.emCurso.delete(p));
    this.emCurso.add(p);
  }
  async fechar(): Promise<void> {
    await Promise.allSettled([...this.emCurso]);
  }
}

export async function criarApp(opcoes: { limites?: Partial<LimitesDoPlano> } = {}): Promise<Contexto> {
  process.env.DATABASE_URL = inject('urlApp');
  const caixa = new EnviadorEmailMemoria();
  const jobs = criarExecutorJobs({ ...process.env, DATABASE_URL: inject('urlApp') });
  const despacho = new DespachoInline(jobs.executor);
  let construtor = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EMAIL)
    .useValue(caixa)
    .overrideProvider(LIMITADOR)
    .useValue(new LimitadorMemoria())
    .overrideProvider(SENHA_VAZADA)
    .useValue(new ListaLocalSenhas())
    .overrideProvider(DESPACHO_JOBS)
    .useValue(despacho);
  if (opcoes.limites) {
    const limites: LimitesPlanoProvider = {
      obter: async () => ({
        plano: 'starter',
        usuarios: 3,
        acoesPorMes: 30,
        leadsPorMes: 100_000,
        geracoesIaPorMes: 300,
        brandKits: 2,
        conexoesBd: 1,
        linhasPorConsulta: 100_000,
        timeoutConsultaMs: 120_000,
        ...opcoes.limites,
      }),
    };
    construtor = construtor.overrideProvider(LIMITES_PLANO).useValue(limites);
  }
  const modulo = await construtor.compile();
  const app = modulo.createNestApplication({ logger: false });
  configurarApp(app);
  await app.init();
  const admin = new pg.Client({ connectionString: inject('urlAdmin') });
  await admin.connect();
  return {
    app,
    http: () => request(app.getHttpServer()),
    caixa,
    admin,
    auth: app.get(AuthService),
    executor: jobs.executor,
    fechar: async () => {
      await despacho.fechar();
      await app.close();
      await jobs.fechar();
      await admin.end();
    },
  };
}

let sequencia = 0;
/** IP fictício (faixa de documentação 192.0.2.0/24 + 10.x) único por chamada: evita o rate limit entre testes. */
export function ipFicticio(): string {
  sequencia++;
  return `10.${(sequencia >> 16) & 255}.${(sequencia >> 8) & 255}.${sequencia & 255}`;
}

/** CNPJ fictício gerado pelo algoritmo, único por chamada. */
export function cnpjFicticio(): string {
  sequencia++;
  const base = `9${String(Date.now() % 1e7).padStart(7, '0')}${String(sequencia).padStart(4, '0')}`.slice(
    0,
    12,
  );
  return base + calcularDvCnpj(base);
}

export function emailUnico(prefixo: string): string {
  return `${prefixo}.${Date.now().toString(36)}${(sequencia++).toString(36)}@empresa.exemplo`;
}

/** Extrai o token do último e-mail enviado para o destinatário (link com #token=). */
export function tokenDoEmail(caixa: EnviadorEmailMemoria, para: string): string {
  const m = [...caixa.caixa].reverse().find((e) => e.para === para);
  const token = m && /#token=([A-Za-z0-9_-]+)/.exec(m.texto)?.[1];
  if (!token) throw new Error(`sem e-mail com token para ${para}`);
  return token;
}

export function cookies(res: request.Response): string[] {
  const c = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  return Array.isArray(c) ? c : c ? [c] : [];
}

/** "nome=valor" dos Set-Cookie, prontos para o cabeçalho Cookie. */
export function cabecalhoCookie(res: request.Response): string {
  return cookies(res)
    .map((c) => c.split(';')[0]!)
    .filter((c) => !c.endsWith('='))
    .join('; ');
}

export interface Conta {
  tenantId: string;
  email: string;
  cookie: string;
  usuarioId: string;
}

/** Cadastra uma empresa fictícia, confirma o e-mail e entra como Owner. */
export async function novaEmpresa(ctx: Contexto, nome = 'Assessoria Ficticia'): Promise<Conta> {
  const email = emailUnico('owner');
  const ip = ipFicticio();
  await ctx
    .http()
    .post('/v1/auth/cadastro')
    .set(CSRF)
    .set('X-Forwarded-For', ip)
    .send({
      empresa: { razaoSocial: `${nome} Ltda`, nomeFantasia: nome, cnpj: cnpjFicticio() },
      responsavel: { nome: 'Olivia Owner Ficticia', email, senha: SENHA },
      aceites: { termos_uso: true, politica_privacidade: true, dpa: true },
    })
    .expect(201);
  await ctx
    .http()
    .post('/v1/auth/confirmar-email')
    .set(CSRF)
    .set('X-Forwarded-For', ip)
    .send({ token: tokenDoEmail(ctx.caixa, email) })
    .expect(200);
  const login = await ctx
    .http()
    .post('/v1/auth/login')
    .set(CSRF)
    .set('X-Forwarded-For', ip)
    .send({ email, senha: SENHA })
    .expect(200);
  return {
    tenantId: login.body.usuario.tenantId,
    email,
    cookie: cabecalhoCookie(login),
    usuarioId: login.body.usuario.id,
  };
}

/** Owner cria um usuário com o papel; o usuário define a senha pelo link e entra. */
export async function novoUsuario(ctx: Contexto, owner: Conta, papel: Papel): Promise<Conta> {
  const email = emailUnico(papel);
  const ip = ipFicticio();
  const r = await ctx
    .http()
    .post('/v1/usuarios')
    .set(CSRF)
    .set('Cookie', owner.cookie)
    .send({ nome: `Usuario ${papel} Ficticio`, email, papel })
    .expect(201);
  await ctx
    .http()
    .post('/v1/auth/redefinir-senha')
    .set(CSRF)
    .set('X-Forwarded-For', ip)
    .send({ token: tokenDoEmail(ctx.caixa, email), novaSenha: SENHA })
    .expect(200);
  const login = await ctx
    .http()
    .post('/v1/auth/login')
    .set(CSRF)
    .set('X-Forwarded-For', ip)
    .send({ email, senha: SENHA })
    .expect(200);
  return { tenantId: owner.tenantId, email, cookie: cabecalhoCookie(login), usuarioId: r.body.id };
}

/** Acompanha o job pela API (como a tela) até concluir ou falhar. */
export async function esperarJob(
  ctx: Contexto,
  cookie: string,
  jobId: string,
  limiteMs = 600_000,
): Promise<JobPublico> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const r = await ctx.http().get(`/v1/jobs/${jobId}`).set('Cookie', cookie).expect(200);
    const job = r.body as JobPublico;
    if (job.status === 'concluido' || job.status === 'falhou') return job;
    if (Date.now() > fim)
      throw new Error(
        `job ${jobId} não terminou em ${limiteMs} ms (status ${job.status}, ${job.progresso}%)`,
      );
    await new Promise((ok) => setTimeout(ok, 50));
  }
}

/**
 * Item 19: o snapshot só nasce pela Ação. Para os testes que só precisam do snapshot, cria uma Ação mínima:
 * kit de credor fictício + um texto aprovado (gravado direto pelo admin, sem passar pela revisão).
 */
export async function acaoParaSnapshot(ctx: Contexto, conta: Conta, segmentoId: string): Promise<string> {
  const http = (u: string, corpo: object) =>
    ctx.http().post(u).set(CSRF).set('Cookie', conta.cookie).send(corpo);
  const sufixo = Math.random().toString(36).slice(2, 7);
  const kit = await http('/v1/marcas', { tipo: 'credor', nome: `Credor Snapshot ${sufixo}` });
  if (kit.status !== 201) throw new Error(`kit: ${kit.status} ${JSON.stringify(kit.body)}`);
  const texto = 'Credor Snapshot: {primeiro_nome}, regularize sua conta. SAIR p/ cancelar';
  const usuario = (
    await ctx.admin.query<{ id: string }>(
      'SELECT id FROM users WHERE tenant_id = $1 ORDER BY criado_em LIMIT 1',
      [conta.tenantId],
    )
  ).rows[0]!.id;
  const f = await ctx.admin.query<{ id: string }>(
    `INSERT INTO fraseologias (tenant_id, familia_id, versao, codigo, brand_kit_id, tipo_acao, objetivo, texto, origem, status, status_validador, validacao,
       criado_por, decidido_por, decidido_em)
     VALUES ($1, gen_random_uuid(), 1, $2, $3, 'ativo', 'quitacao', $4, 'manual', 'aprovada', 'OK', '{"alertas": []}', $5, $5, now()) RETURNING id`,
    [conta.tenantId, `SNAP-${sufixo.toUpperCase()}`, kit.body.id, texto, usuario],
  );
  const acao = await http('/v1/acoes', {
    nome: `Ação para snapshot ${sufixo}`,
    tipo: 'ativo',
    objetivo: 'quitacao',
    brandKitId: kit.body.id,
    segmentoId,
    variacoes: [{ fraseologiaId: f.rows[0]!.id, grupo: null }],
  });
  if (acao.status !== 201) throw new Error(`ação: ${acao.status} ${JSON.stringify(acao.body)}`);
  return acao.body.id;
}
