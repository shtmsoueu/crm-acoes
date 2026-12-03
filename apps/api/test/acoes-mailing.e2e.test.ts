// Fase 1c de ponta a ponta (doc 05 com §6.1) contra o PostgreSQL de teste, com 100 mil linhas FICTÍCIAS:
// arquivo → segmento → Ação (fase obrigatória) → snapshot no worker → qualidade do lote → exportação
// bloqueada sem autorização → exportação (um arquivo por variação) → download por link de uso único →
// retorno com opt-out → nova exportação sem os opt-outs.
import { createHash } from 'node:crypto';
import { calcularDvCpf, type JobPublico, type QualidadeLote } from '@crm/contracts';
import { analisarSms } from '@crm/sms-counter';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, esperarJob, novaEmpresa, novoUsuario, type Conta, type Contexto } from './ajuda.js';

const N = 100_000;
const LINK = 'https://negocie.exemplo.com.br/a1b2c3d4';
const TEXTO_A =
  '{primeiro_nome}, a Loja Exemplo tem condicao para quitar {valor_divida}. Fale no WhatsApp {whatsapp} ate {data_limite}. SAIR p/ cancelar';
// 159 caracteres no pior caso: valores acima do pior caso (R$ 1.234.567,89) estouram e viram exceção.
const TEXTO_B =
  '{primeiro_nome}, sua divida de {valor_divida} na Loja Exemplo pode ser quitada. Acesse {link} ate {data_limite} e resolva. SAIR p/ cancelar';

const NOMES = [
  'Ana',
  'Bruno',
  'Carla',
  'Diego',
  'Elisa',
  'Fabio',
  'Gabriela',
  'Heitor',
  'Iara',
  'Joao',
  'Karina',
  'Lucas',
  'Marina',
  'Nelson',
  'Olivia',
  'Paulo',
];
const SOBRENOMES = ['Exemplo', 'Ficticio', 'Teste', 'Modelo', 'Amostra'];
const celular = (n: number) => `(11) 9${String(n).padStart(8, '0')}`;
const cpf = (n: number) => {
  const base = String(300_000_000 + n);
  return base + calcularDvCpf(base);
};

/** Massa fictícia: sem celular (i % 50 = 25), telefone repetido (i % 97 = 0), 2º celular (i % 10 = 0), valor gigante (i % 1000 = 7). */
function gerarCsv(): Buffer {
  const linhas = ['contrato;cpf;nome;credor;dias_atraso;valor;celular;celular2'];
  for (let i = 0; i < N; i++) {
    const gigante = i % 1000 === 7;
    const nome = gigante
      ? 'Maximilianos Teste'
      : `${NOMES[i % NOMES.length]} ${SOBRENOMES[i % SOBRENOMES.length]}`;
    const valor = gigante ? '1234567,89' : (100 + ((i * 13) % 9000) + 0.5).toFixed(2).replace('.', ',');
    const cel = i % 50 === 25 ? '' : i % 97 === 0 && i > 0 ? celular(i - 1) : celular(i);
    const cel2 = i % 10 === 0 ? celular(500_000 + i) : '';
    linhas.push(`CT-${i};${cpf(i)};${nome};Loja Exemplo;${(i * 37) % 400};${valor};${cel};${cel2}`);
  }
  return Buffer.from(linhas.join('\r\n'), 'utf8');
}

let ctx: Contexto;
let owner: Conta;
let analista: Conta;
let aprovador: Conta;
let visualizador: Conta;
let kitId: string;
let segmentoId: string;
let perfilId: string;
let textoA: string;
let textoB: string;
let acaoId: string;
let exportacaoId: string;

const req = (conta: Conta) => ({
  get: (u: string) => ctx.http().get(u).set('Cookie', conta.cookie),
  post: (u: string, corpo?: object) =>
    ctx
      .http()
      .post(u)
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .send(corpo ?? {}),
  put: (u: string, corpo: object) => ctx.http().put(u).set(CSRF).set('Cookie', conta.cookie).send(corpo),
});

const ATIVO = { tipo: 'ativo', objetivo: 'quitacao' };
const so = (...ids: string[]) => ids.map((fraseologiaId) => ({ fraseologiaId, grupo: null }));

async function aprovarTexto(codigo: string, texto: string): Promise<string> {
  const r = await req(analista)
    .post('/v1/fraseologias', { brandKitId: kitId, tipo: 'ativo', objetivo: 'quitacao', codigo, texto })
    .expect(201);
  expect(r.body.validacao.status).toBe('OK');
  await req(analista).post(`/v1/fraseologias/${r.body.id}/enviar`).expect(200);
  await req(aprovador)
    .post(`/v1/fraseologias/${r.body.id}/aprovar`, {
      justificativa: 'Texto ficticio revisado para o teste da Fase 1c.',
    })
    .expect(200);
  return r.body.id;
}

async function rodar(conta: Conta, pedido: request.Response): Promise<JobPublico> {
  expect(pedido.status, JSON.stringify(pedido.body)).toBe(202);
  const job = await esperarJob(ctx, conta.cookie, pedido.body.id);
  expect(job.erro, `job ${job.tipo} falhou`).toBeNull();
  expect(job).toMatchObject({ status: 'concluido', progresso: 100 });
  return job;
}

/** Item 2: link de uso único (15 min) para um arquivo da exportação ('0', '1', …, 'excecoes', 'ficha'). */
async function pedirLink(conta: Conta, arquivo: string | number, exportacao = exportacaoId): Promise<string> {
  const r = await req(conta).post(`/v1/exportacoes/${exportacao}/arquivos/${arquivo}/link`).expect(200);
  return r.body.url;
}

/** Corpo cru (bytes) do download, para conferir o SHA-256 do manifesto. Exige sessão. */
async function baixar(
  url: string,
  conta: Conta | null = analista,
): Promise<request.Response & { body: Buffer }> {
  const pedido = ctx.http().get(url.replace(/^\/api/, ''));
  if (conta) pedido.set('Cookie', conta.cookie);
  return (await pedido.buffer(true).parse((res, cb) => {
    const partes: Buffer[] = [];
    res.on('data', (c: Buffer) => partes.push(c));
    res.on('end', () => cb(null, Buffer.concat(partes)));
  })) as request.Response & { body: Buffer };
}

function lerCsv(conteudo: Buffer): Record<string, string>[] {
  const [cab, ...linhas] = conteudo.toString('utf8').split('\r\n').filter(Boolean);
  const colunas = cab!.split(';');
  return linhas.map((l) => {
    // Mensagem pode ter ; dentro de aspas
    const valores: string[] = [];
    let atual = '';
    let aspas = false;
    for (const ch of l) {
      if (ch === '"') aspas = !aspas;
      else if (ch === ';' && !aspas) {
        valores.push(atual);
        atual = '';
      } else atual += ch;
    }
    valores.push(atual);
    return Object.fromEntries(colunas.map((c, i) => [c, valores[i] ?? '']));
  });
}

beforeAll(async () => {
  ctx = await criarApp();
  owner = await novaEmpresa(ctx, 'Assessoria Mailing Ficticia');
  analista = await novoUsuario(ctx, owner, 'analista');
  aprovador = await novoUsuario(ctx, owner, 'aprovador');
  visualizador = await novoUsuario(ctx, owner, 'visualizador');

  await req(owner).get('/v1/marcas').expect(200); // sementes
  const kit = await req(owner)
    .post('/v1/marcas', {
      tipo: 'credor',
      nome: 'Loja Exemplo',
      dominiosPermitidos: ['negocie.exemplo.com.br'],
      janelaDisparo: [
        { dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '20:00' },
        { dias: [6], inicio: '08:00', fim: '14:00' },
      ],
    })
    .expect(201);
  kitId = kit.body.id;
  expect(kit.body.janelaDisparo).toHaveLength(2);
  for (const numero of ['(11) 98888-0001', '(11) 98888-0002', '(11) 98888-0003']) {
    await req(owner)
      .post(`/v1/marcas/${kitId}/canais`, {
        tipo: 'whatsapp',
        valor: numero,
        fonte: 'Contrato ficticio',
        validoDe: '2026-01-01',
      })
      .expect(201);
  }

  // Item 10: canal "a confirmar" (como os das fichas de marca) nunca entra no rodízio do disparo.
  await ctx.admin.query(
    `INSERT INTO canais_oficiais (tenant_id, brand_kit_id, tipo, valor, fonte, valido_de, conferido)
     SELECT tenant_id, id, 'whatsapp', '(11) 98888-0009', 'Ficha ficticia.pdf', '2026-01-01', false
       FROM brand_kits WHERE id = $1`,
    [kitId],
  );

  const up = await ctx
    .http()
    .post('/v1/conexoes/arquivo')
    .set(CSRF)
    .set('Cookie', owner.cookie)
    .field('nome', 'Carteira ficticia 100 mil')
    .attach('arquivo', gerarCsv(), 'carteira-ficticia.csv')
    .expect(201);
  const seg = await req(owner)
    .post('/v1/segmentos', {
      nome: 'Atraso Loja Exemplo',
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
          telefones: ['celular', 'celular2'],
        },
      },
    })
    .expect(201);
  segmentoId = seg.body.id;

  const perfil = await req(analista)
    .post('/v1/perfis-exportacao', {
      nome: 'Plataforma SMS Ficticia',
      plataforma: 'SMS Ficticio',
      colunas: [
        { titulo: 'telefone', campo: 'telefone' },
        { titulo: 'mensagem', campo: 'mensagem' },
        { titulo: 'Cod_Modelo', campo: 'cod_modelo' },
        { titulo: 'variacao', campo: 'variacao' },
        { titulo: 'id_cliente', campo: 'id_cliente' },
        { titulo: 'whatsapp', campo: 'whatsapp' },
        { titulo: 'janela', campo: 'janela' },
        { titulo: 'centro_custo', campo: 'fixo', valor: 'CC-FICTICIO' },
      ],
      limiteLinhas: 40_000,
    })
    .expect(201);
  perfilId = perfil.body.id;

  textoA = await aprovarTexto('SMS-ATR-A', TEXTO_A);
  textoB = await aprovarTexto('SMS-ATR-B', TEXTO_B);
}, 300_000);

afterAll(async () => {
  await ctx?.fechar();
});

describe('perfis de exportação (doc 05 §2)', () => {
  it('exige telefone, mensagem e Cod_Modelo; visualizador não cria', async () => {
    const r = await req(analista)
      .post('/v1/perfis-exportacao', {
        nome: 'Sem codigo',
        plataforma: 'X',
        colunas: [
          { titulo: 'tel', campo: 'telefone' },
          { titulo: 'msg', campo: 'mensagem' },
        ],
      })
      .expect(400);
    expect(JSON.stringify(r.body)).toContain('Cod_Modelo');
    await req(visualizador)
      .post('/v1/perfis-exportacao', { nome: 'X', plataforma: 'X', colunas: [] })
      .expect(403);
    // Os 3 perfis fixos do Kolmeya (item 22) + o criado no teste; os antigos de teste foram arquivados.
    const perfis = (await req(visualizador).get('/v1/perfis-exportacao').expect(200)).body;
    expect(perfis).toHaveLength(4);
    expect(
      perfis.filter((p: { sistema: boolean }) => p.sistema).map((p: { nome: string }) => p.nome),
    ).toHaveLength(3);
  });

  it('perfil do sistema não se edita nem arquiva; duplicar cria uma cópia editável', async () => {
    const perfis = (await req(analista).get('/v1/perfis-exportacao').expect(200)).body;
    const leal3 = perfis.find((p: { sistema: boolean; padrao: boolean }) => p.sistema && p.padrao);
    expect(leal3).toMatchObject({ formato: 'txt', delimitador: ';', codificacao: 'utf8', semAspas: true });
    expect(leal3.colunas.map((c: { titulo: string }) => c.titulo)).toEqual(['Telefone', 'Msg', 'CPF/CNPJ']);
    const { sistema: _s, padrao: _p, id: _i, ...corpo } = leal3;
    expect(
      (await req(analista).put(`/v1/perfis-exportacao/${leal3.id}`, corpo).expect(409)).body.erro.codigo,
    ).toBe('perfil_sistema');
    await req(analista).post(`/v1/perfis-exportacao/${leal3.id}/arquivar`).expect(409);
    const copia = await req(analista).post(`/v1/perfis-exportacao/${leal3.id}/duplicar`).expect(201);
    expect(copia.body).toMatchObject({ sistema: false, nome: `${leal3.nome} (cópia)` });
    await req(analista).post(`/v1/perfis-exportacao/${copia.body.id}/arquivar`).expect(204);
  });
});

describe('Ação (DC-04)', () => {
  it('tipo é obrigatório e o texto precisa ser aprovado, do mesmo tipo, objetivo e credor', async () => {
    const base = { nome: 'Acao ficticia', brandKitId: kitId, segmentoId, perfilId, variacoes: so(textoA) };
    await req(analista).post('/v1/acoes', base).expect(400);
    const outraFase = await req(analista)
      .post('/v1/acoes', { ...base, tipo: 'vencimentos', variacoes: [{ fraseologiaId: textoA, grupo: 'preventivo' }] })
      .expect(400);
    expect(JSON.stringify(outraFase.body)).toContain('outro tipo de ação');
    const rascunho = await req(analista)
      .post('/v1/fraseologias', {
        brandKitId: kitId,
        tipo: 'ativo',
        objetivo: 'quitacao',
        codigo: 'SMS-ATR-R',
        texto: TEXTO_A,
      })
      .expect(201);
    const naoAprovado = await req(analista)
      .post('/v1/acoes', { ...base, ...ATIVO, variacoes: so(rascunho.body.id) })
      .expect(400);
    expect(JSON.stringify(naoAprovado.body)).toContain('não está aprovado');
    await req(aprovador)
      .post('/v1/acoes', { ...base, ...ATIVO })
      .expect(403);
  });

  it('a escolha de texto lista a última versão APROVADA de cada código, mesmo com versão nova em rascunho', async () => {
    const v2 = await req(analista)
      .put(`/v1/fraseologias/${textoA}`, { texto: TEXTO_A.replace('condicao', 'condicao especial') })
      .expect(200);
    expect(v2.body).toMatchObject({ versao: 2, status: 'rascunho' });
    const vigentes = (
      await req(analista).get(`/v1/fraseologias?brandKitId=${kitId}&tipo=ativo&vigentes=1`).expect(200)
    ).body;
    expect(
      vigentes.map((f: { codigo: string; versao: number }) => `${f.codigo} v${f.versao}`).sort(),
    ).toEqual(['SMS-ATR-A v1', 'SMS-ATR-B v1']);
  });

  it('cria com variações A/B e mostra o que falta antes de exportar', async () => {
    const r = await req(analista)
      .post('/v1/acoes', {
        nome: 'Atraso dezembro (ficticia)',
        ...ATIVO,
        brandKitId: kitId,
        segmentoId,
        perfilId,
        variacoes: so(textoA, textoB),
        regraTelefone: 'todos_celulares',
        maxTelefones: 2,
        estratificarPor: 'faixa_atraso',
        dataLimite: '2026-12-31',
        link: LINK,
      })
      .expect(201);
    acaoId = r.body.id;
    expect(
      r.body.variacoes.map((v: { rotulo: string; codigo: string }) => `${v.rotulo}:${v.codigo}`),
    ).toEqual(['A:SMS-ATR-A', 'B:SMS-ATR-B']);
    expect(r.body.credor.janelaTexto).toBe('seg-sex 08:00-20:00; sab 08:00-14:00');
    expect(r.body.bloqueiosQualidade).toEqual(['Faça o retrato do público antes.']);
    expect(r.body.bloqueiosExportacao.join(' ')).toMatch(/autorização/);
    // Item 27: cada bloqueio diz onde se resolve (o assistente usa para voltar ao passo certo).
    expect(r.body.pendencias).toEqual(
      expect.arrayContaining([
        { mensagem: 'Faça o retrato do público antes.', onde: 'publico', etapa: 'qualidade' },
        expect.objectContaining({ onde: 'marca', etapa: 'exportacao', mensagem: expect.stringMatching(/autorização/) }),
      ]),
    );
    const e = await req(analista).post(`/v1/acoes/${acaoId}/qualidade`).expect(422);
    expect(e.body.erro.codigo).toBe('acao_bloqueada');
  });
});

describe('100 mil linhas fictícias: snapshot, qualidade e exportação no worker', () => {
  let qualidade: QualidadeLote;

  it('snapshot roda no worker, com progresso, e nasce ligado à Ação (acao_id)', async () => {
    const pedido = await req(analista).post(`/v1/acoes/${acaoId}/snapshot`, { parametros: {} });
    expect(pedido.body).toMatchObject({ tipo: 'snapshot', progresso: expect.any(Number) });
    await req(analista).post(`/v1/acoes/${acaoId}/snapshot`, { parametros: {} }).expect(409); // um por vez
    const job = await rodar(analista, pedido);
    const snap = job.resultado as { id: string; total: number };
    expect(snap.total).toBe(N);
    const { rows } = await ctx.admin.query('SELECT acao_id FROM segment_snapshots WHERE id = $1', [snap.id]);
    expect(rows[0].acao_id).toBe(acaoId);
    const acao = (await req(analista).get(`/v1/acoes/${acaoId}`).expect(200)).body;
    expect(acao.snapshot).toMatchObject({ id: snap.id, total: N });
  }, 600_000);

  it('qualidade do lote: contagem fechada, nenhuma linha acima de 160 e exceções por motivo', async () => {
    // Supressão DEPOIS do snapshot: o mailing reaplica a lista na geração (doc 05 §3.3, "supressões finais").
    await req(owner)
      .post('/v1/supressoes', { tipo: 'telefone', valor: celular(3), motivo: 'Pedido do cliente ficticio' })
      .expect(201);
    const job = await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/qualidade`));
    qualidade = job.resultado as QualidadeLote;
    expect(qualidade.leads).toBe(N);
    expect(qualidade.entradas).toBe(qualidade.linhas + qualidade.excecoes);
    expect(qualidade.porMotivo.sem_celular).toBe(N / 50);
    expect(qualidade.porMotivo.telefone_repetido).toBeGreaterThan(900);
    expect(qualidade.porMotivo.telefone_suprimido).toBe(1);
    expect(qualidade.porMotivo.acima_do_limite).toBeGreaterThan(0);
    expect(qualidade.maiorMensagem!.unidades).toBeLessThanOrEqual(160);
    expect(qualidade.amostra).toHaveLength(5);
    expect(qualidade.amostra[0]!.telefone).toMatch(/\*{4}/);
    // DF-06: rodízio em partes iguais (diferença máxima 1)
    const zaps = Object.values(qualidade.porWhatsapp);
    expect(zaps).toHaveLength(3);
    expect(Math.max(...zaps) - Math.min(...zaps)).toBeLessThanOrEqual(1);
    // A/B estratificado: cada faixa de atraso dividida quase meio a meio
    expect(Object.keys(qualidade.porEstrato).length).toBeGreaterThanOrEqual(5);
    for (const [faixa, porVar] of Object.entries(qualidade.porEstrato)) {
      const a = porVar.A ?? 0;
      const b = porVar.B ?? 0;
      expect(Math.abs(a - b) / (a + b), faixa).toBeLessThan(0.02);
    }
  }, 600_000);

  it('sem autorização de marca vigente a exportação é bloqueada (P45)', async () => {
    const r = await req(analista).post(`/v1/acoes/${acaoId}/exportacoes`).expect(422);
    expect(r.body.erro.mensagem).toMatch(/autorização/);
    await req(visualizador).post(`/v1/acoes/${acaoId}/exportacoes`).expect(403);
  });

  it('com autorização: exporta em partes, com manifesto, SHA-256, Cod_Modelo por linha e janela', async () => {
    await req(owner)
      .post(`/v1/marcas/${kitId}/autorizacoes`, {
        contrato: 'Contrato ficticio 2026',
        responsavel: 'Responsavel Ficticio',
        assinadaEm: '2026-01-01',
        vigenciaInicio: '2026-01-01',
        vigenciaFim: '2027-12-31',
      })
      .expect(201);
    // Liberada a autorização, a ação ainda precisa ser conferida de novo para ficar "pronta".
    const semConferir = await req(analista).post(`/v1/acoes/${acaoId}/exportacoes`).expect(409);
    expect(semConferir.body.erro.codigo).toBe('conferir_antes');
    await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/qualidade`));
    expect((await req(analista).get(`/v1/acoes/${acaoId}`).expect(200)).body.status).toBe('pronta');
    const job = await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/exportacoes`));
    exportacaoId = (job.resultado as { exportacaoId: string }).exportacaoId;

    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    const m = exp.manifesto;
    expect(m.contagens).toMatchObject({
      leads: N,
      conferencia: true,
      linhas: qualidade.linhas,
      excecoes: qualidade.excecoes,
    });
    expect(m.contagens.porVariacao).toEqual(qualidade.porVariacao); // mesmo sorteio da qualidade
    expect(
      m.fraseologias.map((f: { codModelo: string; aprovadoPor: string }) => [f.codModelo, f.aprovadoPor]),
    ).toEqual([
      ['SMS-ATR-A', 'Usuario aprovador Ficticio'],
      ['SMS-ATR-B', 'Usuario aprovador Ficticio'],
    ]);
    expect(m.janelaDisparo.texto).toBe('seg-sex 08:00-20:00; sab 08:00-14:00');
    expect(m.credor.autorizadoAte).toBe('2027-12-31');
    // Item 24: uma variação = um arquivo (dividido em partes de até 40 mil linhas dentro da variação).
    expect(exp.arquivos.length).toBe(
      Object.values(qualidade.porVariacao).reduce((t, v) => t + Math.ceil(v.linhas / 40_000), 0),
    );
    expect(exp.arquivos.reduce((s: number, a: { linhas: number }) => s + a.linhas, 0)).toBe(qualidade.linhas);
    for (const a of exp.arquivos) {
      expect(a.codModelo).toBe(a.variacao === 'A' ? 'SMS-ATR-A' : 'SMS-ATR-B');
      expect(a.nome).toMatch(
        new RegExp(`^Loja-Exemplo_Atraso-dezembro-ficticia_\\d{8}_${a.codModelo}-0\\d\\.csv$`),
      );
    }
    expect(new Set(exp.arquivos.map((a: { nome: string }) => a.nome)).size).toBe(exp.arquivos.length);
    // Item 6: a data do nome é a de São Paulo.
    const hojeSp = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
      .format(new Date())
      .replace(/-/g, '');
    expect(exp.arquivos[0].nome).toContain(`_${hojeSp}_`);
    for (const i of [0, 1, 7, 25, 97, N - 1]) expect(JSON.stringify(m)).not.toContain(cpf(i)); // nenhum CPF no manifesto
    const linhasBanco = await ctx.admin.query(
      'SELECT count(*)::int AS n, count(DISTINCT cod_modelo)::int AS cods FROM export_linhas WHERE export_id = $1',
      [exportacaoId],
    );
    expect(linhasBanco.rows[0]).toEqual({ n: qualidade.linhas, cods: 2 });
    const acao = (await req(analista).get(`/v1/acoes/${acaoId}`).expect(200)).body;
    expect(acao.status).toBe('arquivo_gerado');
  }, 600_000);

  it('download (item 2): link de uso único, só para quem pediu; confere o SHA-256 e cada linha ≤ 160 sem acento', async () => {
    await req(visualizador).post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(403);
    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;

    const zaps = new Map<string, number>();
    let total = 0;
    for (const [i, a] of exp.arquivos.entries()) {
      const pedido = await req(analista)
        .post(`/v1/exportacoes/${exportacaoId}/arquivos/${i}/link`)
        .expect(200);
      expect(Date.parse(pedido.body.expiraEm) - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000 + 5000);
      const r = await baixar(pedido.body.url);
      expect(r.status).toBe(200);
      expect(r.headers['content-disposition']).toContain(a.nome);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(createHash('sha256').update(r.body).digest('hex')).toBe(a.sha256);
      const linhas = lerCsv(r.body);
      expect(linhas).toHaveLength(a.linhas);
      total += linhas.length;
      for (const l of linhas) {
        const analise = analisarSms(l.mensagem!);
        if (analise.codificacao !== 'GSM-7' || analise.unidades > 160 || /[{}]/.test(l.mensagem!))
          throw new Error(`linha inválida: ${l.mensagem}`);
        expect(l.Cod_Modelo).toBe(a.codModelo);
        expect(l.telefone).toMatch(/^5511\d{9}$/);
        expect(l.janela).toBe('seg-sex 08:00-20:00; sab 08:00-14:00');
        expect(l.centro_custo).toBe('CC-FICTICIO');
        zaps.set(l.whatsapp!, (zaps.get(l.whatsapp!) ?? 0) + 1);
      }
    }
    expect(total).toBe(qualidade.linhas);
    expect([...zaps.keys()].sort()).toEqual(['(11) 98888-0001', '(11) 98888-0002', '(11) 98888-0003']);
    expect(Math.max(...zaps.values()) - Math.min(...zaps.values())).toBeLessThanOrEqual(1);

    const urlExc = await pedirLink(analista, 'excecoes');
    const rel = await baixar(urlExc);
    expect(createHash('sha256').update(rel.body).digest('hex')).toBe(exp.excecoes.sha256);
    const excecoes = lerCsv(rel.body);
    expect(excecoes).toHaveLength(qualidade.excecoes);
    expect(new Set(excecoes.map((e) => e.motivo))).toContain('Mensagem acima de 160 caracteres');
    expect(rel.body.toString()).not.toMatch(/\b\d{11}\b/); // telefone e CPF nunca completos no relatório

    // Usado = 403; sem sessão = barrado; de outro usuário = 403; token inventado = 403.
    expect((await baixar(urlExc)).status).toBe(403);
    const outro = await pedirLink(analista, 0);
    expect([401, 403]).toContain((await baixar(outro, null)).status);
    expect((await baixar(outro, owner)).status).toBe(403);
    expect((await baixar(`/api/v1/downloads/${'A'.repeat(43)}`)).status).toBe(403);
    expect((await baixar(outro)).status).toBe(200); // a tentativa de outro usuário não queimou o link
    // Vencido (15 min) = 403.
    const vencido = await pedirLink(analista, 0);
    await ctx.admin.query(
      "UPDATE download_tokens SET expira_em = now() - interval '1 second' WHERE tenant_id = $1 AND usado_em IS NULL",
      [owner.tenantId],
    );
    expect((await baixar(vencido)).status).toBe(403);
    // Auditoria: quem, IP e horário de cada download.
    const aud = await ctx.admin.query(
      "SELECT user_id, ip, metadados FROM audit_logs WHERE tenant_id = $1 AND acao = 'exportacao.baixada'",
      [owner.tenantId],
    );
    expect(aud.rows.length).toBe(exp.arquivos.length + 2);
    expect(aud.rows.every((r) => r.user_id === analista.usuarioId && r.ip && r.metadados.baixadoEm)).toBe(
      true,
    );
    const usados = await ctx.admin.query(
      'SELECT count(*)::int AS n FROM download_tokens WHERE tenant_id = $1 AND usado_em IS NOT NULL AND usado_ip IS NOT NULL',
      [owner.tenantId],
    );
    expect(usados.rows[0].n).toBe(exp.arquivos.length + 2);
  }, 600_000);
});

describe('retorno com opt-out automático (doc 05 §5)', () => {
  let optOuts: string[];
  let invalidos: string[];

  async function enviarRetorno(linhas: string[]) {
    const csv = Buffer.from(['numero;situacao;resposta', ...linhas].join('\n'), 'utf8');
    const r = await ctx
      .http()
      .post(`/v1/acoes/${acaoId}/retornos`)
      .set(CSRF)
      .set('Cookie', analista.cookie)
      .attach('arquivo', csv, 'retorno-ficticio.csv');
    expect(r.body.mapeamento).toEqual({
      colunaTelefone: 'numero',
      colunaStatus: 'situacao',
      colunaResposta: 'resposta',
      colunaCpf: null,
      formato: 'generico',
    });
    return rodar(analista, r);
  }

  it('SAIR vai para a supressão; número inválido conta ocorrência; eventos guardam o Cod_Modelo', async () => {
    // Um arquivo por variação: metade das linhas do primeiro arquivo (A) e metade do último (B).
    const ultimo =
      (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body.arquivos.length - 1;
    const doA = lerCsv((await baixar(await pedirLink(analista, 0))).body);
    const doB = lerCsv((await baixar(await pedirLink(analista, ultimo))).body);
    const linhas = doA.slice(0, 200).flatMap((l, i) => [l, doB[i]!]);
    optOuts = linhas.slice(0, 50).map((l) => l.telefone!);
    invalidos = linhas.slice(50, 80).map((l) => l.telefone!);
    const corpo = [
      ...optOuts.map((t, i) => `${t};ENTREGUE;${i % 2 ? 'Sair' : 'PARE de mandar'}`),
      ...invalidos.map((t) => `${t};Numero Invalido;`),
      `${linhas[399]!.telefone};Status Que Ninguem Conhece;`,
      ...linhas.slice(80).map((l) => `${l.telefone};entregue;`),
      '11999;entregue;',
      `5521999990000;entregue;quero negociar`,
    ];
    const job = await enviarRetorno(corpo);
    expect(job.resultado).toMatchObject({
      linhas: corpo.length,
      optOutsNovos: 50,
      invalidosMarcados: 30,
      semTelefone: 1,
      foraDoMailing: 1,
      porEvento: { opt_out: 50, invalido: 30, entregue: 320, resposta: 1 },
      // Item 5: o status que não reconheci aparece com o valor e a contagem.
      statusDesconhecido: 1,
      statusNaoReconhecidos: { 'Status Que Ninguem Conhece': 1 },
      blacklist: 50,
    });
    const porCod = (job.resultado as { porCodModelo: Record<string, Record<string, number>> }).porCodModelo;
    expect(Object.keys(porCod).sort()).toEqual(['SMS-ATR-A', 'SMS-ATR-B']);
    const sup = await ctx.admin.query(
      "SELECT count(*)::int AS n FROM suppression_list WHERE tenant_id = $1 AND motivo LIKE 'Opt-out no retorno%'",
      [owner.tenantId],
    );
    expect(sup.rows[0].n).toBe(50);
    const arquivo = await ctx.admin.query('SELECT arquivo_chave FROM retornos WHERE tenant_id = $1', [
      owner.tenantId,
    ]);
    expect(arquivo.rows.every((r) => r.arquivo_chave === null)).toBe(true); // o arquivo enviado é apagado
  }, 300_000);

  it('opt-out bloqueia o contato em TODAS as ações futuras; inválido recorrente sai na 2ª ocorrência', async () => {
    await enviarRetorno(invalidos.map((t) => `${t};invalido;`));
    const outra = await req(analista)
      .post('/v1/acoes', {
        nome: 'Outra acao ficticia',
        ...ATIVO,
        brandKitId: kitId,
        segmentoId,
        perfilId,
        variacoes: so(textoA),
        regraTelefone: 'todos_celulares',
        maxTelefones: 2,
        dataLimite: '2026-12-31',
      })
      .expect(201);
    // Nova ação, novo snapshot: os 50 opt-outs + 1 supressão manual já saem na higienização do público.
    const snap = (
      await rodar(
        analista,
        await req(analista).post(`/v1/acoes/${outra.body.id}/snapshot`, { parametros: {} }),
      )
    ).resultado as {
      funil: { etapas: { descartes?: Record<string, number>; avisos?: Record<string, number> }[] };
    };
    const suprimidos = snap.funil.etapas.reduce(
      (s, e) => s + (e.avisos?.telefone_suprimido ?? 0) + (e.descartes?.telefone_suprimido ?? 0),
      0,
    );
    // 50 opt-outs + 1 supressão manual; um telefone pode estar em mais de um lead (a massa repete telefone).
    expect(suprimidos).toBeGreaterThanOrEqual(51);
    expect(suprimidos).toBeLessThanOrEqual(60);
    // Inválido em 2 retornos: o mailing descarta (o snapshot não sabe de retorno; o gerador sabe).
    const q = (await rodar(analista, await req(analista).post(`/v1/acoes/${outra.body.id}/qualidade`)))
      .resultado as QualidadeLote;
    expect(q.porMotivo.telefone_invalido_recorrente).toBe(30);
    expect(q.porMotivo.telefone_suprimido ?? 0).toBe(0);
    expect(q.entradas).toBe(q.linhas + q.excecoes);
  }, 600_000);
});

describe('arquivos expiram e só o manifesto fica (doc 05 §4)', () => {
  it('manutenção remove os arquivos vencidos; pedir link ou baixar passa a responder 410', async () => {
    const pendente = await pedirLink(analista, 0);
    await ctx.admin.query("UPDATE action_exports SET expira_em = now() - interval '1 minute' WHERE id = $1", [
      exportacaoId,
    ]);
    const r = await ctx.executor.manutencao();
    expect(r.expirados).toBeGreaterThanOrEqual(1);
    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    expect(exp).toMatchObject({ status: 'expirada', disponivel: false });
    expect(exp.manifesto.contagens.conferencia).toBe(true);
    await req(analista).post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(410);
    expect((await baixar(pendente)).status).toBe(410);
    const { rows } = await ctx.admin.query('SELECT arquivos FROM action_exports WHERE id = $1', [
      exportacaoId,
    ]);
    expect(rows[0].arquivos.every((a: { chave: string | null }) => a.chave === null)).toBe(true);
  });
});

describe('isolamento entre tenants (regra 1)', () => {
  it('outro tenant não vê ação, job, exportação nem baixa com a URL de outro tenant', async () => {
    const outro = await novaEmpresa(ctx, 'Assessoria Intrusa Ficticia');
    const job = (await req(owner).get(`/v1/acoes/${acaoId}`).expect(200)).body.jobs[0].id;
    await req(outro).get(`/v1/acoes/${acaoId}`).expect(404);
    await req(outro).get(`/v1/jobs/${job}`).expect(404);
    await req(outro).get(`/v1/exportacoes/${exportacaoId}`).expect(404);
    await req(outro).post(`/v1/acoes/${acaoId}/exportacoes`).expect(404);
    expect((await req(outro).get('/v1/acoes').expect(200)).body).toEqual([]);
    // O outro tenant só vê os próprios perfis fixos do Kolmeya, nunca o perfil criado aqui.
    const perfisOutro = (await req(outro).get('/v1/perfis-exportacao').expect(200)).body;
    expect(perfisOutro.every((p: { sistema: boolean; id: string }) => p.sistema && p.id !== perfilId)).toBe(
      true,
    );
    await req(outro).post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(404);
  });
});
