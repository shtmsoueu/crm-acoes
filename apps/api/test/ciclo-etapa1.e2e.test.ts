// Etapa 1: ciclo de vida da ação, tipo Vencimentos com várias etapas, credor pronto para disparo,
// bloqueio de arquivo com regras antigas e aviso de worker parado. Dados FICTÍCIOS.
import { calcularDvCpf, type JobPublico, type QualidadeLote } from '@crm/contracts';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, esperarJob, novaEmpresa, novoUsuario, type Conta, type Contexto } from './ajuda.js';

// 10 clientes por situação: 2 dias antes, no dia, 3 dias depois e 20 dias depois (fora das etapas).
const DIAS = [-2, 0, 3, 20];
const N = 40;
const cpf = (n: number) => {
  const base = String(500_000_000 + n);
  return base + calcularDvCpf(base);
};
const celular = (n: number) => `(31) 9${String(80_000_000 + n).padStart(8, '0')}`;

let ctx: Contexto;
let owner: Conta;
let aprovador: Conta;
let kitId: string;
let segmentoId: string;
let perfilId: string;
let acaoId: string;
let codacao: string;
let exportacaoId: string;
const textos: Record<string, string> = {};

const get = (u: string, conta = owner) => ctx.http().get(u).set('Cookie', conta.cookie);
const post = (u: string, corpo: object = {}, conta = owner) =>
  ctx.http().post(u).set(CSRF).set('Cookie', conta.cookie).send(corpo);
const put = (u: string, corpo: object) => ctx.http().put(u).set(CSRF).set('Cookie', owner.cookie).send(corpo);
const acao = async () => (await get(`/v1/acoes/${acaoId}`).expect(200)).body;

async function rodar(pedido: request.Response): Promise<JobPublico> {
  expect(pedido.status, JSON.stringify(pedido.body)).toBe(202);
  const job = await esperarJob(ctx, owner.cookie, pedido.body.id);
  expect(job.erro, `job ${job.tipo} falhou`).toBeNull();
  return job;
}

const corpoAcao = () => ({
  nome: 'Vencimentos ficticia',
  tipo: 'vencimentos',
  brandKitId: kitId,
  segmentoId,
  perfilId,
  variacoes: ['antecipacao', 'preventivo', 'atraso'].map((e) => ({ fraseologiaId: textos[e], grupo: e })),
  dataLimite: '2026-12-20',
  dataDisparo: '2026-12-07',
  horaInicio: '09:00',
  modoLote: '1000_min',
  link: 'https://pagar.lojaciclo.com.br/x',
});

beforeAll(async () => {
  ctx = await criarApp();
  owner = await novaEmpresa(ctx, 'Assessoria Ciclo Ficticia');
  aprovador = await novoUsuario(ctx, owner, 'aprovador');
  kitId = (
    await post('/v1/marcas', {
      tipo: 'credor',
      nome: 'Loja Ciclo',
      prefixoCodigo: 'LC',
      janelaDisparo: [{ dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '20:00' }],
    }).expect(201)
  ).body.id;

  const csv = ['contrato;cpf;nome;credor;dias_atraso;valor;celular'];
  for (let i = 0; i < N; i++)
    csv.push(`C-${i};${cpf(i)};Ana Ficticia;Loja Ciclo;${DIAS[i % 4]};100,00;${celular(i)}`);
  const up = await ctx
    .http()
    .post('/v1/conexoes/arquivo')
    .set(CSRF)
    .set('Cookie', owner.cookie)
    .field('nome', 'Carteira Ciclo ficticia')
    .attach('arquivo', Buffer.from(csv.join('\r\n')), 'carteira-ciclo-ficticia.csv')
    .expect(201);
  const seg = await post('/v1/segmentos', {
    nome: 'Parcelas Loja Ciclo',
    conexaoId: up.body.id,
    definicao: {
      mapeamento: {
        campos: {
          id_externo: 'contrato',
          cpf_cnpj: 'cpf',
          nome_completo: 'nome',
          credor: 'credor',
          dias_atraso: 'dias_atraso',
          valor_divida: 'valor',
        },
        telefones: ['celular'],
      },
    },
  });
  expect(seg.status, JSON.stringify(seg.body)).toBe(201);
  segmentoId = seg.body.id;

  for (const etapa of ['antecipacao', 'preventivo', 'atraso']) {
    const codigo = `LC-${etapa.slice(0, 3).toUpperCase()}-01`;
    const r = await post('/v1/fraseologias', {
      brandKitId: kitId,
      tipo: 'vencimentos',
      etapa,
      codigo,
      texto: '{primeiro_nome}, Loja Ciclo: sua parcela de {valor_divida}. Fale conosco. SAIR p/ cancelar',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await post(`/v1/fraseologias/${r.body.id}/enviar`).expect(200);
    await post(`/v1/fraseologias/${r.body.id}/aprovar`, { justificativa: 'Revisado (ficticio).' }, aprovador).expect(200);
    textos[etapa] = r.body.id;
  }
  const perfis = (await get('/v1/perfis-exportacao').expect(200)).body;
  perfilId = perfis.find((p: { sistema: boolean; padrao: boolean }) => p.sistema && p.padrao).id;
}, 300_000);

afterAll(async () => {
  await ctx?.fechar();
});

describe('credor pronto para disparo (item 3)', () => {
  it('diz o que falta, item a item, com o link para corrigir', async () => {
    const r = (await get(`/v1/acoes/prontidao-credor/${kitId}`).expect(200)).body;
    expect(r.pronto).toBe(false);
    expect(r.itens.map((i: { id: string; ok: boolean }) => [i.id, i.ok])).toEqual([
      ['autorizacao', false],
      ['dominio', false],
      ['horario', true],
      ['centro_custo', false],
    ]);
    expect(r.itens[0].href).toBe(`/marcas/${kitId}`);
  });
});

describe('tipo de ação e ciclo de vida (itens 1 e 8)', () => {
  it('texto de uma etapa não entra em outra; o erro diz qual', async () => {
    const r = await post('/v1/acoes', {
      ...corpoAcao(),
      link: null,
      variacoes: [{ fraseologiaId: textos.atraso, grupo: 'preventivo' }],
    }).expect(400);
    expect(r.body.erro.mensagem).toContain('LC-ATR-01 é de outra etapa');
    expect(r.body.erro.mensagem).not.toMatch(/Confira os campos/);
  });

  it('cria com várias etapas, nasce rascunho e não pode ser marcada como disparada', async () => {
    const r = await post('/v1/acoes', { ...corpoAcao(), link: null });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    acaoId = r.body.id;
    codacao = r.body.codigo;
    expect(r.body).toMatchObject({
      status: 'rascunho',
      tipo: 'vencimentos',
      tipoDescrito: 'Vencimentos · Antecipação, Preventivo, Atraso da parcela',
    });
    const cedo = await post(`/v1/acoes/${acaoId}/disparada`, {
      disparadaEm: '2026-12-01T10:00:00-03:00',
      quemSubiu: 'Pessoa Ficticia',
    }).expect(409);
    expect(cedo.body.erro.codigo).toBe('transicao_invalida');
  });

  it('conferência distribui por etapa, separa quem está fora da régua e deixa a ação pronta', async () => {
    await post(`/v1/marcas/${kitId}/autorizacoes`, {
      contrato: 'Contrato ficticio Ciclo',
      responsavel: 'Responsavel Ficticio',
      assinadaEm: '2026-01-01',
      vigenciaInicio: '2026-01-01',
      vigenciaFim: '2027-12-31',
    }).expect(201);
    await rodar(await post(`/v1/acoes/${acaoId}/snapshot`, { parametros: {} }));
    await post(`/v1/acoes/${acaoId}/exportacoes`).expect(422); // sem centro de custo / perfil Kolmeya
    await post('/v1/kolmeya/centros-custo', { brandKitId: kitId, centroId: 9911, nome: 'LOJA CICLO' }).expect(201);
    const q = (await rodar(await post(`/v1/acoes/${acaoId}/qualidade`))).resultado as QualidadeLote;
    expect(q.porMotivo.fora_da_regua).toBe(10);
    expect(q.linhas).toBe(30);
    expect((await acao()).status).toBe('pronta');
  }, 600_000);

  it('gera um arquivo por etapa; editar volta a rascunho e exige conferir de novo', async () => {
    const job = await rodar(await post(`/v1/acoes/${acaoId}/exportacoes`));
    exportacaoId = (job.resultado as { exportacaoId: string }).exportacaoId;
    const exp = (await get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    expect(exp.arquivos.map((a: { codModelo: string; linhas: number }) => [a.codModelo, a.linhas])).toEqual([
      ['LC-ANT-01', 10],
      ['LC-PRE-01', 10],
      ['LC-ATR-01', 10],
    ]);
    expect(exp.arquivos[1].nome).toContain('PREVENTIVO');
    expect((await acao()).status).toBe('arquivo_gerado');

    await put(`/v1/acoes/${acaoId}`, { ...corpoAcao(), link: null, nome: 'Vencimentos editada' }).expect(200);
    expect((await acao()).status).toBe('rascunho');
    expect((await post(`/v1/acoes/${acaoId}/exportacoes`).expect(409)).body.erro.codigo).toBe('conferir_antes');
    await rodar(await post(`/v1/acoes/${acaoId}/qualidade`));
    const novo = await rodar(await post(`/v1/acoes/${acaoId}/exportacoes`));
    exportacaoId = (novo.resultado as { exportacaoId: string }).exportacaoId;
  }, 600_000);

  it('arquivo gerado com regras antigas: etiqueta e download bloqueado (item 6)', async () => {
    await ctx.admin.query('UPDATE action_exports SET versao_regras = 1 WHERE id = $1', [exportacaoId]);
    const r = await post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(410);
    expect(r.body.erro.codigo).toBe('regras_antigas');
    expect((await get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body).toMatchObject({
      regrasAntigas: true,
      disponivel: false,
    });
    const lista = (await get('/v1/acoes').expect(200)).body;
    expect(lista.find((a: { id: string }) => a.id === acaoId).regrasAntigas).toBe(true);
    await ctx.admin.query('UPDATE action_exports SET versao_regras = 2 WHERE id = $1', [exportacaoId]);
  });

  it('marcar como disparada pede data/hora e quem subiu; depois disso a ação não muda', async () => {
    const semQuem = await post(`/v1/acoes/${acaoId}/disparada`, {
      disparadaEm: '2026-12-01T10:00:00-03:00',
      quemSubiu: '',
    }).expect(400);
    expect(semQuem.body.erro.mensagem).not.toMatch(/Confira os campos/);
    await post(`/v1/acoes/${acaoId}/disparada`, {
      disparadaEm: '2099-01-01T10:00:00-03:00',
      quemSubiu: 'Pessoa Ficticia',
    }).expect(400);
    const r = await post(`/v1/acoes/${acaoId}/disparada`, {
      disparadaEm: '2026-12-01T10:00:00-03:00',
      quemSubiu: 'Pessoa Ficticia',
    }).expect(200);
    expect(r.body).toMatchObject({
      status: 'disparada',
      quemSubiu: 'Pessoa Ficticia',
      disparadaEm: '2026-12-01T13:00:00.000Z',
    });
    expect((await put(`/v1/acoes/${acaoId}`, corpoAcao()).expect(409)).body.erro.codigo).toBe('ja_disparada');
    await post(`/v1/acoes/${acaoId}/concluir`).expect(409);
  });

  it('o retorno avança a etapa; concluir fecha; tudo fica na auditoria', async () => {
    const csv = `telefone;status\r\n55${celular(0).replace(/\D/g, '')};Entregue\r\n`;
    const r = await ctx
      .http()
      .post('/v1/retornos')
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .attach('arquivo', Buffer.from(csv), `${codacao}_ficticio.csv`);
    await rodar(r);
    expect((await acao()).status).toBe('retorno_importado');
    expect((await get('/v1/retornos').expect(200)).body[0]).toMatchObject({ acaoCodigo: codacao });
    expect((await post(`/v1/acoes/${acaoId}/concluir`).expect(200)).body.status).toBe('concluida');

    const aud = await ctx.admin.query<{ acao: string }>(
      "SELECT acao FROM audit_logs WHERE tenant_id = $1 AND entidade_id = $2 ORDER BY criado_em",
      [owner.tenantId, acaoId],
    );
    expect(aud.rows.map((x) => x.acao)).toEqual(
      expect.arrayContaining([
        'acao.criada',
        'acao.pronta',
        'acao.arquivo_gerado',
        'acao.disparada',
        'acao.retorno_importado',
        'acao.concluida',
      ]),
    );
  }, 600_000);

  it('isolamento: outro tenant não marca, não conclui, não vê prontidão nem retornos', async () => {
    const outro = await novaEmpresa(ctx, 'Assessoria Intrusa Ciclo');
    await post(
      `/v1/acoes/${acaoId}/disparada`,
      { disparadaEm: '2026-12-01T10:00:00-03:00', quemSubiu: 'Intruso Ficticio' },
      outro,
    ).expect(404);
    await post(`/v1/acoes/${acaoId}/concluir`, {}, outro).expect(404);
    await get(`/v1/acoes/prontidao-credor/${kitId}`, outro).expect(404);
    expect((await get('/v1/retornos', outro).expect(200)).body).toEqual([]);
  });
});

describe('worker parado (item 13)', () => {
  it('job esperando há mais de 30 s sem sinal do worker é marcado; com sinal recente, não', async () => {
    const id = (
      await ctx.admin.query<{ id: string }>(
        `INSERT INTO jobs (tenant_id, tipo, acao_id, criado_em, atualizado_em)
         VALUES ($1, 'qualidade', $2, now() - interval '1 minute', now() - interval '1 minute') RETURNING id`,
        [owner.tenantId, acaoId],
      )
    ).rows[0]!.id;
    await ctx.admin.query("SELECT setval('worker_sinal', 1)");
    expect((await get(`/v1/jobs/${id}`).expect(200)).body.workerParado).toBe(true);
    await ctx.executor.sinal();
    expect((await get(`/v1/jobs/${id}`).expect(200)).body.workerParado).toBe(false);
    await ctx.admin.query("UPDATE jobs SET status = 'falhou' WHERE id = $1", [id]);
  });
});
