// Fase 1c de ponta a ponta (doc 05 com §6.1) contra o PostgreSQL de teste, com 100 mil linhas FICTÍCIAS:
// arquivo → segmento → Ação (fase obrigatória) → snapshot no worker → qualidade do lote → exportação
// bloqueada sem autorização → exportação → URL assinada → retorno com opt-out → nova exportação sem os opt-outs.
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

async function aprovarTexto(codigo: string, texto: string): Promise<string> {
  const r = await req(analista)
    .post('/v1/fraseologias', { brandKitId: kitId, fase: 'atraso', objetivo: 'quitacao', codigo, texto })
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

/** Corpo cru (bytes) do download, para conferir o SHA-256 do manifesto. */
async function baixar(url: string): Promise<request.Response & { body: Buffer }> {
  return (await ctx
    .http()
    .get(url.replace(/^\/api/, ''))
    .buffer(true)
    .parse((res, cb) => {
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
    expect((await req(visualizador).get('/v1/perfis-exportacao').expect(200)).body).toHaveLength(1);
  });
});

describe('Ação (DC-04)', () => {
  it('fase é obrigatória e o texto precisa ser aprovado, da mesma fase e do mesmo credor', async () => {
    const base = { nome: 'Acao ficticia', brandKitId: kitId, segmentoId, perfilId, variacoes: [textoA] };
    await req(analista).post('/v1/acoes', base).expect(400);
    const outraFase = await req(analista)
      .post('/v1/acoes', { ...base, fase: 'preventivo' })
      .expect(400);
    expect(JSON.stringify(outraFase.body)).toContain('DC-04');
    const rascunho = await req(analista)
      .post('/v1/fraseologias', {
        brandKitId: kitId,
        fase: 'atraso',
        objetivo: 'quitacao',
        codigo: 'SMS-ATR-R',
        texto: TEXTO_A,
      })
      .expect(201);
    const naoAprovado = await req(analista)
      .post('/v1/acoes', { ...base, fase: 'atraso', variacoes: [rascunho.body.id] })
      .expect(400);
    expect(JSON.stringify(naoAprovado.body)).toContain('não está aprovado');
    await req(aprovador)
      .post('/v1/acoes', { ...base, fase: 'atraso' })
      .expect(403);
  });

  it('a escolha de texto lista a última versão APROVADA de cada código, mesmo com versão nova em rascunho', async () => {
    const v2 = await req(analista)
      .put(`/v1/fraseologias/${textoA}`, { texto: TEXTO_A.replace('condicao', 'condicao especial') })
      .expect(200);
    expect(v2.body).toMatchObject({ versao: 2, status: 'rascunho' });
    const vigentes = (
      await req(analista).get(`/v1/fraseologias?brandKitId=${kitId}&fase=atraso&vigentes=1`).expect(200)
    ).body;
    expect(
      vigentes.map((f: { codigo: string; versao: number }) => `${f.codigo} v${f.versao}`).sort(),
    ).toEqual(['SMS-ATR-A v1', 'SMS-ATR-B v1']);
  });

  it('cria com variações A/B e mostra o que falta antes de exportar', async () => {
    const r = await req(analista)
      .post('/v1/acoes', {
        nome: 'Atraso dezembro (ficticia)',
        fase: 'atraso',
        brandKitId: kitId,
        segmentoId,
        perfilId,
        variacoes: [textoA, textoB],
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
    expect(r.body.bloqueiosQualidade).toEqual(['Gere o snapshot do público antes.']);
    expect(r.body.bloqueiosExportacao.join(' ')).toMatch(/autorização/);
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
    expect(exp.arquivos.length).toBe(Math.ceil(qualidade.linhas / 40_000));
    expect(exp.arquivos.reduce((s: number, a: { linhas: number }) => s + a.linhas, 0)).toBe(qualidade.linhas);
    expect(exp.arquivos[0].nome).toMatch(/^Loja-Exemplo_Atraso-dezembro-ficticia_\d{8}_01\.csv$/);
    for (const i of [0, 1, 7, 25, 97, N - 1]) expect(JSON.stringify(m)).not.toContain(cpf(i)); // nenhum CPF no manifesto
    const linhasBanco = await ctx.admin.query(
      'SELECT count(*)::int AS n, count(DISTINCT cod_modelo)::int AS cods FROM export_linhas WHERE export_id = $1',
      [exportacaoId],
    );
    expect(linhasBanco.rows[0]).toEqual({ n: qualidade.linhas, cods: 2 });
    const acao = (await req(analista).get(`/v1/acoes/${acaoId}`).expect(200)).body;
    expect(acao.status).toBe('exportada');
  }, 600_000);

  it('URL assinada: baixa sem sessão, confere o SHA-256 e cada linha é recontada ≤ 160 sem acento', async () => {
    await req(visualizador).post(`/v1/exportacoes/${exportacaoId}/links`).expect(403);
    const links = (await req(analista).post(`/v1/exportacoes/${exportacaoId}/links`).expect(200)).body;
    expect(Date.parse(links.expiraEm) - Date.now()).toBeLessThanOrEqual(24 * 3600 * 1000 + 5000);

    const zaps = new Map<string, number>();
    let total = 0;
    for (const a of links.arquivos) {
      const r = await baixar(a.url);
      expect(r.status).toBe(200);
      expect(r.headers['content-disposition']).toContain(a.nome);
      expect(createHash('sha256').update(r.body).digest('hex')).toBe(a.sha256);
      const linhas = lerCsv(r.body);
      expect(linhas).toHaveLength(a.linhas);
      total += linhas.length;
      for (const l of linhas) {
        const analise = analisarSms(l.mensagem!);
        if (analise.codificacao !== 'GSM-7' || analise.unidades > 160 || /[{}]/.test(l.mensagem!))
          throw new Error(`linha inválida: ${l.mensagem}`);
        expect(['SMS-ATR-A', 'SMS-ATR-B']).toContain(l.Cod_Modelo);
        expect(l.telefone).toMatch(/^5511\d{9}$/);
        expect(l.janela).toBe('seg-sex 08:00-20:00; sab 08:00-14:00');
        expect(l.centro_custo).toBe('CC-FICTICIO');
        zaps.set(l.whatsapp!, (zaps.get(l.whatsapp!) ?? 0) + 1);
      }
    }
    expect(total).toBe(qualidade.linhas);
    expect([...zaps.keys()].sort()).toEqual(['(11) 98888-0001', '(11) 98888-0002', '(11) 98888-0003']);
    expect(Math.max(...zaps.values()) - Math.min(...zaps.values())).toBeLessThanOrEqual(1);

    const rel = await baixar(links.excecoes.url);
    expect(createHash('sha256').update(rel.body).digest('hex')).toBe(links.excecoes.sha256);
    const excecoes = lerCsv(rel.body);
    expect(excecoes).toHaveLength(qualidade.excecoes);
    expect(new Set(excecoes.map((e) => e.motivo))).toContain('Mensagem acima de 160 caracteres');
    expect(rel.body.toString()).not.toMatch(/\b\d{11}\b/); // telefone e CPF nunca completos no relatório

    // Assinatura adulterada, outro arquivo com a mesma assinatura ou expiração alterada: 403
    const u = new URL(`http://x${links.arquivos[0].url}`);
    const adulterada = `${u.pathname}?expira=${u.searchParams.get('expira')}&assinatura=${'A'.repeat(43)}`;
    expect((await baixar(adulterada)).status).toBe(403);
    expect((await baixar(links.arquivos[0].url.replace('/0?', '/1?'))).status).toBe(403);
    expect(
      (
        await baixar(
          links.arquivos[0].url.replace(/expira=\d+/, `expira=${Math.floor(Date.now() / 1000) + 3600}`),
        )
      ).status,
    ).toBe(403);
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
    });
    return rodar(analista, r);
  }

  it('SAIR vai para a supressão; número inválido conta ocorrência; eventos guardam o Cod_Modelo', async () => {
    const links = (await req(analista).post(`/v1/exportacoes/${exportacaoId}/links`).expect(200)).body;
    const linhas = lerCsv((await baixar(links.arquivos[0].url)).body).slice(0, 400);
    optOuts = linhas.slice(0, 50).map((l) => l.telefone!);
    invalidos = linhas.slice(50, 80).map((l) => l.telefone!);
    const corpo = [
      ...optOuts.map((t, i) => `${t};ENTREGUE;${i % 2 ? 'Sair' : 'PARE de mandar'}`),
      ...invalidos.map((t) => `${t};Numero Invalido;`),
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
        fase: 'atraso',
        brandKitId: kitId,
        segmentoId,
        perfilId,
        variacoes: [textoA],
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
    expect(suprimidos).toBe(51);
    // Inválido em 2 retornos: o mailing descarta (o snapshot não sabe de retorno; o gerador sabe).
    const q = (await rodar(analista, await req(analista).post(`/v1/acoes/${outra.body.id}/qualidade`)))
      .resultado as QualidadeLote;
    expect(q.porMotivo.telefone_invalido_recorrente).toBe(30);
    expect(q.porMotivo.telefone_suprimido ?? 0).toBe(0);
    expect(q.entradas).toBe(q.linhas + q.excecoes);
  }, 600_000);
});

describe('arquivos expiram e só o manifesto fica (doc 05 §4)', () => {
  it('manutenção remove os arquivos vencidos; links passam a responder 410', async () => {
    const links = (await req(analista).post(`/v1/exportacoes/${exportacaoId}/links`).expect(200)).body;
    await ctx.admin.query("UPDATE action_exports SET expira_em = now() - interval '1 minute' WHERE id = $1", [
      exportacaoId,
    ]);
    const r = await ctx.executor.manutencao();
    expect(r.expirados).toBeGreaterThanOrEqual(1);
    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    expect(exp).toMatchObject({ status: 'expirada', disponivel: false });
    expect(exp.manifesto.contagens.conferencia).toBe(true);
    await req(analista).post(`/v1/exportacoes/${exportacaoId}/links`).expect(410);
    expect((await baixar(links.arquivos[0].url)).status).toBe(403);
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
    expect((await req(outro).get('/v1/perfis-exportacao').expect(200)).body).toEqual([]);
  });
});
