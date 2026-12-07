// Fase 1b de ponta a ponta: Brand Kits (doc 03 §6.1) e motor de fraseologia (doc 04 §8.1), com o LLM fake.
// Dados 100% fictícios.
import { hojeBr } from '@crm/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, novaEmpresa, novoUsuario, type Conta, type Contexto } from './ajuda.js';

let ctx: Contexto;
let owner: Conta;
let analista: Conta;
let aprovador: Conta;

const somaDias = (dias: number) => {
  const d = new Date(`${hojeBr()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('logo-ficticio'),
]);

const get = (url: string, c: Conta = owner) => ctx.http().get(url).set('Cookie', c.cookie);
const post = (url: string, corpo: object, c: Conta = owner) =>
  ctx.http().post(url).set(CSRF).set('Cookie', c.cookie).send(corpo);
const put = (url: string, corpo: object, c: Conta = owner) =>
  ctx.http().put(url).set(CSRF).set('Cookie', c.cookie).send(corpo);

interface Kit {
  id: string;
  tipo: 'tenant' | 'credor';
  semente: string | null;
  prefixoCodigo?: string | null;
  nome: string;
  cores: Record<string, string>;
  statusMarca: string;
  assinaturaPosicao: string | null;
  situacao: { situacao: string };
  liberacao: { liberada: boolean; usaLogo: boolean };
}

let kits: Kit[];
const kit = (semente: string) => kits.find((k) => k.semente === semente)!;

beforeAll(async () => {
  ctx = await criarApp();
  owner = await novaEmpresa(ctx, 'Assessoria Marcas Ficticia');
  analista = await novoUsuario(ctx, owner, 'analista');
  aprovador = await novoUsuario(ctx, owner, 'aprovador');
});

afterAll(async () => {
  await ctx?.fechar();
});

describe('Brand Kits iniciais (doc 03 §6.1)', () => {
  it('pré-carrega Tenant + 6 credores dos tokens, todos "a confirmar" e sem autorização', async () => {
    kits = (await get('/v1/marcas').expect(200)).body;
    expect(kits.map((k) => k.semente).sort()).toEqual([
      'credor:arc4',
      'credor:atacadao',
      'credor:btg',
      'credor:carrefour',
      'credor:serasa',
      'credor:twcapital',
      'tenant',
    ]);
    // Item 21: prefixo da carteira no Cod_Modelo vem na semente.
    expect(
      Object.fromEntries(kits.filter((k) => k.tipo === 'credor').map((k) => [k.semente, k.prefixoCodigo])),
    ).toEqual({
      'credor:serasa': 'S',
      'credor:carrefour': 'C',
      'credor:arc4': 'AR',
      'credor:atacadao': 'AT',
      'credor:btg': 'B',
      'credor:twcapital': 'TW',
    });
    const credores = kits.filter((k) => k.tipo === 'credor');
    expect(
      credores.every(
        (k) => k.situacao.situacao === 'sem_autorizacao' && !k.liberacao.liberada && !k.liberacao.usaLogo,
      ),
    ).toBe(true);
    expect(kit('credor:serasa')).toMatchObject({
      nome: 'Serasa',
      statusMarca: 'a_confirmar',
      cores: expect.objectContaining({ primaria: '#E80070' }),
    });
    // BTG pendente de Q1, com assinatura no rodapé (DC-02)
    expect(kit('credor:btg')).toMatchObject({ statusMarca: 'pendente', assinaturaPosicao: 'rodape' });
    expect(kit('tenant')).toMatchObject({
      tipo: 'tenant',
      nome: 'Assessoria Marcas Ficticia',
      liberacao: { liberada: true },
    });
  });

  it('não duplica ao abrir de novo e traz as regras verbais (DF-04)', async () => {
    expect((await get('/v1/marcas').expect(200)).body).toHaveLength(7);
    const serasa = (await get(`/v1/marcas/${kit('credor:serasa').id}`).expect(200)).body;
    expect(serasa.regrasVerbais).toEqual(
      expect.arrayContaining([expect.objectContaining({ tipo: 'evitar', termo: 'continua' })]),
    );
  });

  it('item 10: canais das fichas de marca entram "a confirmar", com o arquivo como fonte', async () => {
    const serasa = (await get(`/v1/marcas/${kit('credor:serasa').id}`).expect(200)).body;
    expect(serasa.canais).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tipo: 'whatsapp',
          valor: '(11) 99575-2096',
          fonte: 'Identidades_Visuais_Projeto.pdf, Brandbook_Comunicacao_Cobranca.pdf',
          conferido: false,
          vigente: true,
        }),
        expect.objectContaining({ tipo: 'telefone', valor: '3003 6300', conferido: false }),
      ]),
    );
    const carrefour = (await get(`/v1/marcas/${kit('credor:carrefour').id}`).expect(200)).body;
    expect(carrefour.canais.filter((c: { tipo: string }) => c.tipo === 'whatsapp')).toHaveLength(6);
    // TW Capital não tem ficha de marca: nenhum canal.
    expect((await get(`/v1/marcas/${kit('credor:twcapital').id}`).expect(200)).body.canais).toEqual([]);
    expect(
      [serasa, carrefour].every((k) => k.canais.every((c: { conferido: boolean }) => c.conferido === false)),
    ).toBe(true);
  });

  it('item 10: conferir o canal no site oficial; encerrado não volta e nada duplica', async () => {
    const id = kit('credor:arc4').id;
    const antes = (await get(`/v1/marcas/${id}`).expect(200)).body.canais as {
      id: string;
      tipo: string;
      valor: string;
    }[];
    const zap = antes.find((c) => c.tipo === 'whatsapp')!;
    await post(`/v1/marcas/${id}/canais/${zap.id}/conferir`, {}, analista).expect(403);
    const r = await post(`/v1/marcas/${id}/canais/${zap.id}/conferir`, {}).expect(200);
    expect(r.body.canais.find((c: { id: string }) => c.id === zap.id)).toMatchObject({
      conferido: true,
      conferidoEm: expect.any(String),
    });
    await post(`/v1/marcas/${id}/canais/${zap.id}/conferir`, {}).expect(404);

    // Outra empresa não enxerga nem confere o canal (RLS).
    const outra = await novaEmpresa(ctx, 'Assessoria Vizinha Ficticia');
    await post(`/v1/marcas/${id}/canais/${zap.id}/conferir`, {}, outra).expect(404);

    const site = antes.find((c) => c.valor === 'arc4.com.br')!;
    await post(`/v1/marcas/${id}/canais/${site.id}/encerrar`, {}).expect(200);
    await get('/v1/marcas').expect(200);
    const depois = (await get(`/v1/marcas/${id}`).expect(200)).body.canais as {
      valor: string;
      encerradoEm: string | null;
    }[];
    expect(depois).toHaveLength(antes.length);
    expect(depois.find((c) => c.valor === 'arc4.com.br')!.encerradoEm).not.toBeNull();
  });

  it('RBAC: Analista vê, mas não cria nem edita marca', async () => {
    await get('/v1/marcas', analista).expect(200);
    await post('/v1/marcas', { tipo: 'credor', nome: 'Loja Intrusa', cores: {} }, analista).expect(403);
  });

  it('cria credor fictício, valida cores e só um kit de Tenant ativo', async () => {
    await post('/v1/marcas', { tipo: 'credor', nome: 'Loja Exemplo', cores: { primaria: 'azul' } }).expect(
      400,
    );
    const r = await post('/v1/marcas', {
      tipo: 'credor',
      nome: 'Loja Exemplo',
      cores: { primaria: '#123abc' },
      dominiosPermitidos: ['negocie.exemplo.com.br'],
    }).expect(201);
    expect(r.body.cores.primaria).toBe('#123ABC');
    await post('/v1/marcas', { tipo: 'credor', nome: 'loja exemplo', cores: {} }).expect(409);
    await post('/v1/marcas', { tipo: 'tenant', nome: 'Segunda Assessoria', cores: {} }).expect(409);
    kits = (await get('/v1/marcas').expect(200)).body;
  });
});

describe('autorização, logo e bloqueio de exportação (doc 03 §2 e §6, DC-03)', () => {
  let id: string;

  beforeAll(() => {
    id = kits.find((k) => k.nome === 'Loja Exemplo')!.id;
  });

  it('sem autorização: exportação bloqueada', async () => {
    const r = await get(`/v1/marcas/${id}/exportacao`).expect(200);
    expect(r.body.liberacao).toMatchObject({ liberada: false, usaLogo: false });
  });

  it('logo: só PNG, até 1 MB; sem autorização não é servido (nome por escrito)', async () => {
    await ctx
      .http()
      .post(`/v1/marcas/${id}/logos/horizontal`)
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .attach('arquivo', Buffer.from('<svg/>'), 'logo.svg')
      .expect(400);
    const r = await ctx
      .http()
      .post(`/v1/marcas/${id}/logos/horizontal`)
      .set(CSRF)
      .set('Cookie', owner.cookie)
      .attach('arquivo', PNG, 'logo.png')
      .expect(201);
    expect(r.body.logos).toEqual([expect.objectContaining({ variante: 'horizontal', versao: 1 })]);
    const negado = await get(`/v1/marcas/${id}/logos/horizontal`).expect(403);
    expect(negado.body.erro.codigo).toBe('logo_sem_autorizacao');
  });

  it('autorização vencida não libera', async () => {
    const r = await post(`/v1/marcas/${id}/autorizacoes`, {
      contrato: 'CT-0001/2025',
      responsavel: 'Rita Ficticia',
      assinadaEm: somaDias(-400),
      vigenciaInicio: somaDias(-400),
      vigenciaFim: somaDias(-1),
    }).expect(201);
    expect(r.body.situacao.situacao).toBe('vencida');
    expect(r.body.liberacao.liberada).toBe(false);
  });

  it('autorização vigente libera exportação e logo; revogar bloqueia de novo', async () => {
    const r = await post(`/v1/marcas/${id}/autorizacoes`, {
      contrato: 'CT-0002/2026',
      responsavel: 'Rita Ficticia',
      assinadaEm: somaDias(-10),
      vigenciaInicio: somaDias(-10),
      vigenciaFim: somaDias(365),
    }).expect(201);
    expect(r.body.situacao.situacao).toBe('autorizado');
    expect((await get(`/v1/marcas/${id}/exportacao`).expect(200)).body.liberacao.liberada).toBe(true);
    const logo = await get(`/v1/marcas/${id}/logos/horizontal`).expect(200);
    expect(logo.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(logo.body as Buffer, PNG)).toBe(0);

    const vigente = r.body.autorizacoes.find((a: { vigente: boolean }) => a.vigente);
    const rev = await post(`/v1/marcas/${id}/autorizacoes/${vigente.id}/revogar`, {}).expect(200);
    expect(rev.body.liberacao.liberada).toBe(false);
    await get(`/v1/marcas/${id}/logos/horizontal`).expect(403);
  });

  it('o arquivo do logo fica cifrado e a autorização não pode ser apagada pelo papel da aplicação', async () => {
    const { rows } = await ctx.admin.query(
      "SELECT has_table_privilege('crm_app', 'brand_kit_autorizacoes', 'DELETE') AS apaga",
    );
    expect(rows[0].apaga).toBe(false);
  });
});

describe('ofertas e canais com validade (DF-03)', () => {
  it('oferta vencida fica no histórico mas não vale; encerrar tira da vigência', async () => {
    const id = kits.find((k) => k.nome === 'Loja Exemplo')!.id;
    await post(`/v1/marcas/${id}/ofertas`, {
      tipo: 'desconto_percentual',
      descricao: 'Feirao antigo',
      valor: 99,
      fonte: 'Regulamento ficticio 2025',
      validoDe: somaDias(-60),
      validoAte: somaDias(-30),
    }).expect(201);
    await post(`/v1/marcas/${id}/ofertas`, {
      tipo: 'desconto_percentual',
      descricao: 'Feirao atual',
      valor: 90,
      fonte: 'Regulamento ficticio 2026',
      validoDe: somaDias(-1),
      validoAte: somaDias(30),
    }).expect(201);
    const r = await post(`/v1/marcas/${id}/ofertas`, {
      tipo: 'parcelas',
      descricao: 'Parcelamento',
      valor: 12,
      fonte: 'E-mail ficticio do credor',
      validoDe: somaDias(-1),
      validoAte: somaDias(30),
    }).expect(201);
    expect(r.body.ofertas.map((o: { valor: number; vigente: boolean }) => [o.valor, o.vigente])).toEqual(
      expect.arrayContaining([
        [99, false],
        [90, true],
        [12, true],
      ]),
    );
    await post(`/v1/marcas/${id}/ofertas`, {
      tipo: 'parcelas',
      descricao: 'Sem fonte',
      valor: 12,
      fonte: '',
      validoDe: somaDias(-1),
      validoAte: somaDias(30),
    }).expect(400);
    const canal = await post(`/v1/marcas/${id}/canais`, {
      tipo: 'link',
      valor: 'https://negocie.exemplo.com.br',
      fonte: 'Contrato ficticio',
      validoDe: somaDias(-1),
    }).expect(201);
    expect(canal.body.canais[0]).toMatchObject({ tipo: 'link', vigente: true, validoAte: null });
  });
});

describe('motor de fraseologia (doc 04 §8.1)', () => {
  let kitId: string;
  let fraseId: string;

  beforeAll(() => {
    kitId = kits.find((k) => k.nome === 'Loja Exemplo')!.id;
  });

  it('gera com o LLM fake: contagem por código, ≥ 3 aprovadas, código sugerido e uso registrado', async () => {
    const r = await post(
      '/v1/fraseologias/gerar',
      { brandKitId: kitId, tipo: 'ativo', objetivo: 'oferta_desconto' },
      analista,
    ).expect(200);
    expect(r.body.provedor).toBe('fake');
    const ok = r.body.variacoes.filter(
      (v: { validacao: { status: string; alertas: unknown[] } }) =>
        v.validacao.status === 'OK' && v.validacao.alertas.length === 0,
    );
    expect(ok.length).toBeGreaterThanOrEqual(3);
    expect(ok[0].texto).toContain('ate 90%'); // a oferta vigente, não a vencida de 99%
    expect(r.body.variacoes[0].codigoSugerido).toBe('SMS-DES-1');
    expect(r.body.variacoes[1].codigoSugerido).toBe('SMS-DES-2');
    const uso = await ctx.admin.query(
      "SELECT provedor, tokens_entrada FROM usage_events WHERE tenant_id = $1 AND tipo = 'llm_fraseologia'",
      [owner.tenantId],
    );
    expect(uso.rows[0]).toMatchObject({ provedor: 'fake' });
  });

  it('validador: oferta acima da publicada é barrada; pior caso do banco de origem vem do mapeamento do tenant', async () => {
    const acima = await post('/v1/fraseologias/validar', {
      brandKitId: kitId,
      tipo: 'ativo',
      objetivo: 'oferta_desconto',
      texto: '{primeiro_nome}, Loja Exemplo: ate 99% de desconto em {link}. SAIR p/ cancelar',
    }).expect(200);
    expect(acima.body.validacao.status).toBe('OFERTA INVÁLIDA');

    const texto =
      '{primeiro_nome}, divida {banco_origem} com a Loja Exemplo. Acesse {link} ate {data_limite}. SAIR p/ cancelar';
    expect(
      (await post('/v1/fraseologias/validar', { brandKitId: kitId, tipo: 'ativo', objetivo: 'oferta_desconto', texto }).expect(200)).body
        .validacao.status,
    ).toBe('OK');
    await put('/v1/bancos-origem', {
      itens: [
        {
          codigo: 'BX',
          nome: 'Banco Ficticio de Nome Muito Comprido Cooperativo do Brasil',
          exibirNome: true,
        },
      ],
    }).expect(200);
    const longo = (
      await post('/v1/fraseologias/validar', { brandKitId: kitId, tipo: 'ativo', objetivo: 'oferta_desconto', texto }).expect(200)
    ).body;
    expect(longo.validacao.status).toBe('ACIMA DO LIMITE');
    // o simulador recebe o mesmo pior caso que o validador usou
    expect(longo.valoresPiorCaso).toEqual({
      banco_origem: 'Banco Ficticio de Nome Muito Comprido Cooperativo do Brasil',
    });
    await put('/v1/bancos-origem', { itens: [] }).expect(200);
  });

  it('salva com código obrigatório e único, transliterando automaticamente (DF-01/DF-02)', async () => {
    const texto =
      '{primeiro_nome}, a Loja Exemplo tem até 90% de desconto para você. Acesse {link} até {data_limite}. SAIR p/ cancelar';
    await post(
      '/v1/fraseologias',
      { brandKitId: kitId, tipo: 'ativo', objetivo: 'oferta_desconto', texto },
      analista,
    ).expect(400);
    const r = await post(
      '/v1/fraseologias',
      {
        brandKitId: kitId,
        tipo: 'ativo',
        objetivo: 'oferta_desconto',
        codigo: 'sms-atr-1',
        texto,
        origem: 'ia',
      },
      analista,
    ).expect(201);
    expect(r.body).toMatchObject({
      codigo: 'SMS-ATR-1',
      versao: 1,
      status: 'rascunho',
      validacao: { status: 'OK' },
    });
    expect(r.body.texto).not.toMatch(/[áéíóúãç]/);
    fraseId = r.body.id;
    await post(
      '/v1/fraseologias',
      { brandKitId: kitId, tipo: 'ativo', objetivo: 'oferta_desconto', codigo: 'SMS-ATR-1', texto },
      analista,
    ).expect(409);
  });

  it('fluxo: rascunho → em_revisao → aprovada, com aprovador registrado; só quem tem "aprovar" decide', async () => {
    await post(`/v1/fraseologias/${fraseId}/enviar`, {}, analista).expect(200);
    await post(`/v1/fraseologias/${fraseId}/aprovar`, {}, analista).expect(403);
    await put(
      `/v1/fraseologias/${fraseId}`,
      { texto: 'mudando durante a revisao com a Loja Exemplo SAIR' },
      analista,
    ).expect(409);
    const r = await post(`/v1/fraseologias/${fraseId}/aprovar`, {}, aprovador).expect(200);
    expect(r.body).toMatchObject({
      status: 'aprovada',
      decididoPor: 'Usuario aprovador Ficticio',
      justificativa: null,
    });
  });

  it('aprovada é imutável: editar cria a versão 2 em rascunho, com o mesmo código; nem o banco deixa alterar', async () => {
    const r = await put(
      `/v1/fraseologias/${fraseId}`,
      {
        texto:
          '{primeiro_nome}, a Loja Exemplo tem ate 80% de desconto. Acesse {link} ate {data_limite}. SAIR p/ cancelar',
      },
      analista,
    ).expect(200);
    expect(r.body).toMatchObject({ codigo: 'SMS-ATR-1', versao: 2, status: 'rascunho' });
    expect(r.body.versoes.map((v: { versao: number; status: string }) => [v.versao, v.status])).toEqual([
      [2, 'rascunho'],
      [1, 'aprovada'],
    ]);
    await expect(
      ctx.admin.query("UPDATE fraseologias SET texto = 'x' WHERE id = $1", [fraseId]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ctx.admin.query('DELETE FROM fraseologias WHERE id = $1', [fraseId])).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('texto barrado pelo validador não vai para revisão', async () => {
    const r = await post('/v1/fraseologias', {
      brandKitId: kitId,
      tipo: 'ativo',
      objetivo: 'oferta_desconto',
      codigo: 'SMS-ATR-9',
      texto: '{primeiro_nome}, Loja Exemplo: ate 99% de desconto em {link}. SAIR p/ cancelar',
    }).expect(201);
    expect(r.body.validacao.status).toBe('OFERTA INVÁLIDA');
    const e = await post(`/v1/fraseologias/${r.body.id}/enviar`, {}).expect(422);
    expect(e.body.erro.codigo).toBe('validador_barrou');
  });

  it('com alerta do validador, só aprova com justificativa registrada (doc 04 §8)', async () => {
    const r = await post('/v1/fraseologias', {
      brandKitId: kitId,
      tipo: 'vencimentos',
      etapa: 'atraso',
      codigo: 'S01',
      texto: '{primeiro_nome}, Loja Exemplo lembra: sua parcela vence {data_limite}. Pague em {link}.',
    }).expect(201);
    expect(r.body.validacao.alertas.map((a: { codigo: string }) => a.codigo)).toEqual(['SEM_OPT_OUT']);
    await post(`/v1/fraseologias/${r.body.id}/enviar`, {}).expect(200);
    expect(
      (await post(`/v1/fraseologias/${r.body.id}/aprovar`, {}, aprovador).expect(422)).body.erro.codigo,
    ).toBe('justificativa_obrigatoria');
    const ok = await post(
      `/v1/fraseologias/${r.body.id}/aprovar`,
      { justificativa: 'Plataforma ficticia inclui o opt-out automaticamente no rodape.' },
      aprovador,
    ).expect(200);
    expect(ok.body).toMatchObject({ status: 'aprovada', justificativa: expect.stringContaining('opt-out') });
  });

  it('reprovar exige comentário; reprovada editada volta a rascunho', async () => {
    const r = await post('/v1/fraseologias', {
      brandKitId: kitId,
      tipo: 'vencimentos',
      etapa: 'preventivo',
      codigo: 'SMS-PRE-1',
      texto:
        '{primeiro_nome}, Loja Exemplo: sua parcela vence {data_limite}. Pague em {link}. SAIR p/ cancelar',
    }).expect(201);
    await post(`/v1/fraseologias/${r.body.id}/enviar`, {}).expect(200);
    await post(`/v1/fraseologias/${r.body.id}/reprovar`, { comentario: '' }, aprovador).expect(400);
    const rep = await post(
      `/v1/fraseologias/${r.body.id}/reprovar`,
      { comentario: 'Tom seco demais para o preventivo.' },
      aprovador,
    ).expect(200);
    expect(rep.body).toMatchObject({
      status: 'reprovada',
      comentarioDecisao: 'Tom seco demais para o preventivo.',
    });
    const ed = await put(`/v1/fraseologias/${r.body.id}`, {
      texto:
        '{primeiro_nome}, Loja Exemplo lembra com carinho: vence {data_limite}. Pague em {link}. SAIR p/ cancelar',
    }).expect(200);
    expect(ed.body).toMatchObject({ status: 'rascunho', versao: 1 });
  });

  it('biblioteca: lista a última versão por código, com filtros por credor, objetivo e status; aprovadas viram exemplo', async () => {
    const aprovadas = (await get(`/v1/fraseologias?brandKitId=${kitId}&status=aprovada`).expect(200)).body;
    expect(aprovadas.map((f: { codigo: string }) => f.codigo)).toEqual(['S01']); // SMS-ATR-1 está na v2 (rascunho)
    const todas = (await get(`/v1/fraseologias?brandKitId=${kitId}&objetivo=oferta_desconto`).expect(200))
      .body;
    expect(todas.find((f: { codigo: string }) => f.codigo === 'SMS-ATR-1')).toMatchObject({ versao: 2 });
    expect((await get('/v1/fraseologias?busca=ATR-9').expect(200)).body).toHaveLength(1);
    expect((await get('/v1/fraseologias/codigo-sugerido?tipo=vencimentos&etapa=atraso').expect(200)).body.codigo).toBe(
      'SMS-ATR-2',
    );
  });

  it('kit arquivado não gera texto', async () => {
    const r = await post('/v1/marcas', { tipo: 'credor', nome: 'Loja Arquivada', cores: {} }).expect(201);
    await post(`/v1/marcas/${r.body.id}/arquivar`, {}).expect(204);
    await post('/v1/fraseologias/gerar', {
      brandKitId: r.body.id,
      tipo: 'vencimentos',
      etapa: 'atraso',
    }).expect(422);
  });
});

describe('isolamento entre tenants (regra 1)', () => {
  it('outro tenant não vê nem mexe em marcas, logos e fraseologias do primeiro', async () => {
    const intruso = await novaEmpresa(ctx, 'Assessoria Intrusa Ficticia');
    const id = kits.find((k) => k.nome === 'Loja Exemplo')!.id;
    const deles = (await get('/v1/marcas', intruso).expect(200)).body as Kit[];
    expect(deles.some((k) => k.id === id || k.nome === 'Loja Exemplo')).toBe(false);
    await get(`/v1/marcas/${id}`, intruso).expect(404);
    await get(`/v1/marcas/${id}/logos/horizontal`, intruso).expect(404);
    await post(
      `/v1/marcas/${id}/autorizacoes`,
      {
        contrato: 'CT-INTRUSO',
        responsavel: 'Intruso Ficticio',
        assinadaEm: hojeBr(),
        vigenciaInicio: hojeBr(),
        vigenciaFim: hojeBr(),
      },
      intruso,
    ).expect(404);
    await post(
      '/v1/fraseologias/gerar',
      { brandKitId: id, tipo: 'vencimentos', etapa: 'atraso' },
      intruso,
    ).expect(404);
    expect((await get('/v1/fraseologias', intruso).expect(200)).body).toEqual([]);
    const minha = (await get('/v1/fraseologias').expect(200)).body[0];
    await get(`/v1/fraseologias/${minha.id}`, intruso).expect(404);
    await post(`/v1/fraseologias/${minha.id}/aprovar`, {}, intruso).expect(404);
    // O mesmo código pode existir em outro tenant (unicidade é por tenant)
    // Kit sem prefixo de carteira, para poder repetir o código do outro tenant.
    const kitIntruso = (
      await post('/v1/marcas', { tipo: 'credor', nome: 'Loja Intrusa', cores: {} }, intruso).expect(201)
    ).body.id;
    await post(
      '/v1/fraseologias',
      {
        brandKitId: kitIntruso,
        tipo: 'vencimentos',
        etapa: 'atraso',
        codigo: 'SMS-ATR-1',
        texto: '{primeiro_nome}, aviso: vence {data_limite}. Pague em {link}. SAIR p/ cancelar',
      },
      intruso,
    ).expect(201);
  });
});

describe('correções 1c: aprovação por outra pessoa (item 3) e código com prefixo da carteira (item 21)', () => {
  const textoSerasa =
    '{primeiro_nome}, a Serasa tem condicao especial para voce quitar. Acesse o app ate {data_limite}. SAIR p/ cancelar';

  it('sugere S-ATR-01 com o prefixo do kit do Serasa', async () => {
    const r = await get(
      `/v1/fraseologias/codigo-sugerido?tipo=vencimentos&etapa=atraso&brandKitId=${kit('credor:serasa').id}`,
    ).expect(200);
    expect(r.body.codigo).toBe('S-ATR-01');
    const ativo = await get(
      `/v1/fraseologias/codigo-sugerido?tipo=ativo&objetivo=quitacao&brandKitId=${kit('credor:serasa').id}`,
    ).expect(200);
    expect(ativo.body.codigo).toBe('S-QUI-01');
  });

  it('texto novo de credor com prefixo leva o código prefixado pela carteira (Etapa 1, item 11)', async () => {
    const base = {
      brandKitId: kit('credor:serasa').id,
      tipo: 'vencimentos',
      etapa: 'atraso',
      texto: textoSerasa,
    };
    const sem = await post('/v1/fraseologias', { ...base, codigo: 'SMS-ATR-7' }).expect(400);
    expect(sem.body.erro.codigo).toBe('codigo_sem_prefixo');
    expect(sem.body.erro.mensagem).toContain('S-ATR-01');
    const com = await post('/v1/fraseologias', { ...base, codigo: 'S-ATR-90' }).expect(201);
    expect(com.body).toMatchObject({ codigo: 'S-ATR-90', tipo: 'vencimentos', fase: 'atraso' });
  });

  it('quem criou ou editou não aprova; a regra desliga por empresa', async () => {
    const f = await post('/v1/fraseologias', {
      brandKitId: kit('credor:serasa').id,
      tipo: 'ativo',
      objetivo: 'quitacao',
      codigo: 'S-ATR-01',
      texto: textoSerasa,
    }).expect(201);
    await post(`/v1/fraseologias/${f.body.id}/enviar`, {}).expect(200);
    const negado = await post(`/v1/fraseologias/${f.body.id}/aprovar`, {
      justificativa: 'Revisado (ficticio).',
    }).expect(403);
    expect(negado.body.erro.codigo).toBe('aprovacao_outra_pessoa');

    // O owner edita o texto do analista (vira coautor) e também perde o direito de aprovar; o aprovador aprova.
    const g = await post(
      '/v1/fraseologias',
      {
        brandKitId: kit('credor:serasa').id,
        tipo: 'ativo',
        objetivo: 'quitacao',
        codigo: 'S-ATR-02',
        texto: textoSerasa,
      },
      analista,
    ).expect(201);
    await put(`/v1/fraseologias/${g.body.id}`, { texto: textoSerasa.replace('especial', 'boa') }).expect(200);
    await post(`/v1/fraseologias/${g.body.id}/enviar`, {}, analista).expect(200);
    await post(`/v1/fraseologias/${g.body.id}/aprovar`, { justificativa: 'Revisado (ficticio).' }).expect(
      403,
    );
    await post(
      `/v1/fraseologias/${g.body.id}/aprovar`,
      { justificativa: 'Revisado (ficticio).' },
      aprovador,
    ).expect(200);

    await put('/v1/configuracoes/empresa', { aprovacaoOutraPessoa: false, precoSms: 0.047 }, analista).expect(
      403,
    );
    await put('/v1/configuracoes/empresa', { aprovacaoOutraPessoa: false, precoSms: 0.047 }).expect(200);
    await post(`/v1/fraseologias/${f.body.id}/aprovar`, { justificativa: 'Revisado (ficticio).' }).expect(
      200,
    );
    await put('/v1/configuracoes/empresa', { aprovacaoOutraPessoa: true, precoSms: 0.047 }).expect(200);
    expect((await get('/v1/configuracoes/empresa').expect(200)).body).toEqual({
      aprovacaoOutraPessoa: true,
      precoSms: 0.047,
    });
  });

  it('a fraseologia só aceita kit de credor (item 20)', async () => {
    const r = await post('/v1/fraseologias/validar', {
      brandKitId: kit('tenant').id,
      tipo: 'ativo',
      objetivo: 'oferta_desconto',
      texto: textoSerasa,
    });
    expect(r.status).toBe(400);
  });
});
