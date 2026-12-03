// Item 30 das correções 1c: Kolmeya SÓ POR ARQUIVO, de ponta a ponta, com dados FICTÍCIOS.
// Nenhuma chamada de rede ao Kolmeya: o CRM gera o .txt + a ficha, e importa o relatório baixado à mão.
// arquivo → segmento → textos (aprovados por outra pessoa) → ação com perfil fixo "Leal 3 colunas" →
// bloqueios (janela, domínio, centro de custo) → exportação (1 arquivo por variação) → bytes → ficha →
// download de uso único → relatório "Disparos" em Latin-1 → CODACAO → opt-out → blacklist → painel.
import { calcularDvCpf, type JobPublico, type QualidadeLote } from '@crm/contracts';
import { analisarSms } from '@crm/sms-counter';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, esperarJob, novaEmpresa, novoUsuario, type Conta, type Contexto } from './ajuda.js';

const N = 1200;
const NOMES = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fabio', 'Gabriela', 'Heitor'];
const cpf = (n: number) => {
  const base = String(400_000_000 + n);
  return base + calcularDvCpf(base);
};
const CPFS = new Set(Array.from({ length: N }, (_, i) => cpf(i)));
const celular = (n: number) => `(21) 9${String(70_000_000 + n).padStart(8, '0')}`;
const TEXTO_A =
  '{primeiro_nome}, a Loja Kolmeya tem condicao para voce quitar {valor_divida} ate {data_limite}. Fale conosco. SAIR p/ cancelar';
const TEXTO_B =
  '{primeiro_nome}, sua conta na Loja Kolmeya pode ser regularizada ate {data_limite} com desconto. Responda SIM. SAIR p/ cancelar';
// Segunda-feira, dentro da janela seg-sex 08-20.
const DATA_DISPARO = '2026-12-07';

let ctx: Contexto;
let owner: Conta;
let analista: Conta;
let aprovador: Conta;
let kitId: string;
let segmentoId: string;
let perfilLeal3: string;
let textoA: string;
let textoB: string;
let acaoId: string;
let codacao: string;
let exportacaoId: string;
let arquivos: { nome: string; linhas: number; variacao: string; codModelo: string; sha256: string }[];
const linhasPorArquivo: string[][][] = [];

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

async function rodar(conta: Conta, pedido: request.Response): Promise<JobPublico> {
  expect(pedido.status, JSON.stringify(pedido.body)).toBe(202);
  const job = await esperarJob(ctx, conta.cookie, pedido.body.id);
  expect(job.erro, `job ${job.tipo} falhou`).toBeNull();
  return job;
}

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

async function aprovarTexto(codigo: string, texto: string): Promise<string> {
  const r = await req(analista)
    .post('/v1/fraseologias', { brandKitId: kitId, tipo: 'ativo', objetivo: 'quitacao', codigo, texto })
    .expect(201);
  expect(r.body.validacao.status, JSON.stringify(r.body.validacao)).toBe('OK');
  await req(analista).post(`/v1/fraseologias/${r.body.id}/enviar`).expect(200);
  // Item 3: quem criou não aprova.
  await req(analista).post(`/v1/fraseologias/${r.body.id}/aprovar`, { justificativa: null }).expect(403);
  await req(aprovador).post(`/v1/fraseologias/${r.body.id}/aprovar`, {}).expect(200);
  return r.body.id;
}

function enviarRetorno(conta: Conta, conteudo: Buffer, nome: string, campos: Record<string, string> = {}) {
  const p = ctx.http().post('/v1/retornos').set(CSRF).set('Cookie', conta.cookie);
  for (const [k, v] of Object.entries(campos)) p.field(k, v);
  return p.attach('arquivo', conteudo, nome);
}

beforeAll(async () => {
  ctx = await criarApp();
  owner = await novaEmpresa(ctx, 'Assessoria Kolmeya Ficticia');
  analista = await novoUsuario(ctx, owner, 'analista');
  aprovador = await novoUsuario(ctx, owner, 'aprovador');

  await req(owner).get('/v1/marcas').expect(200);
  const kit = await req(owner)
    .post('/v1/marcas', {
      tipo: 'credor',
      nome: 'Loja Kolmeya',
      prefixoCodigo: 'LK',
      dominiosPermitidos: ['negocie.lojakolmeya.com.br'],
      // 06–22 é cortado para 08–20 (item 4).
      janelaDisparo: [{ dias: [1, 2, 3, 4, 5], inicio: '06:00', fim: '22:00' }],
    })
    .expect(201);
  kitId = kit.body.id;
  await req(owner)
    .post(`/v1/marcas/${kitId}/autorizacoes`, {
      contrato: 'Contrato ficticio Kolmeya',
      responsavel: 'Responsavel Ficticio',
      assinadaEm: '2026-01-01',
      vigenciaInicio: '2026-01-01',
      vigenciaFim: '2027-12-31',
    })
    .expect(201);

  const csv = ['contrato;cpf;nome;credor;dias_atraso;valor;celular'];
  for (let i = 0; i < N; i++)
    csv.push(
      `K-${i};${cpf(i)};${NOMES[i % NOMES.length]} Ficticio;Loja Kolmeya;${30 + (i % 90)};${(150 + i).toFixed(2).replace('.', ',')};${celular(i)}`,
    );
  const up = await ctx
    .http()
    .post('/v1/conexoes/arquivo')
    .set(CSRF)
    .set('Cookie', owner.cookie)
    .field('nome', 'Carteira Kolmeya ficticia')
    .attach('arquivo', Buffer.from(csv.join('\r\n'), 'utf8'), 'carteira-kolmeya-ficticia.csv')
    .expect(201);
  const seg = await req(owner).post('/v1/segmentos', {
    nome: 'Atraso Loja Kolmeya',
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

  // Item 21: o código sugerido usa o prefixo da carteira.
  const sug = await req(analista)
    .get(`/v1/fraseologias/codigo-sugerido?tipo=vencimentos&etapa=atraso&brandKitId=${kitId}`)
    .expect(200);
  expect(sug.body.codigo).toBe('LK-ATR-01');
  textoA = await aprovarTexto('LK-ATR-01', TEXTO_A);
  textoB = await aprovarTexto('LK-ATR-02', TEXTO_B);

  const perfis = (await req(analista).get('/v1/perfis-exportacao').expect(200)).body;
  perfilLeal3 = perfis.find((p: { sistema: boolean; padrao: boolean }) => p.sistema && p.padrao).id;
}, 300_000);

afterAll(async () => {
  await ctx?.fechar();
});

describe('ação Kolmeya: bloqueios antes do arquivo (itens 1, 4 e 25)', () => {
  const base = () => ({
    nome: 'Atraso Kolmeya dezembro',
    tipo: 'ativo',
    objetivo: 'quitacao',
    brandKitId: kitId,
    segmentoId,
    perfilId: perfilLeal3,
    variacoes: [textoA, textoB].map((fraseologiaId) => ({ fraseologiaId, grupo: null })),
    dataLimite: '2026-12-20',
    dataDisparo: DATA_DISPARO,
    horaInicio: '09:00',
    modoLote: '1000_min',
  });

  it('tipo vazio, link fora do domínio e horário fora da janela efetiva são recusados', async () => {
    await req(analista)
      .post('/v1/acoes', { ...base(), tipo: '' })
      .expect(400);
    const link = await req(analista)
      .post('/v1/acoes', { ...base(), link: 'https://golpe.exemplo.net/x' })
      .expect(400);
    expect(JSON.stringify(link.body)).toMatch(/domínio/);
    // A janela do kit vai até 22h, mas o teto é 20h.
    const tarde = await req(analista)
      .post('/v1/acoes', { ...base(), horaInicio: '21:00' })
      .expect(400);
    expect(JSON.stringify(tarde.body)).toMatch(/janela/i);
  });

  it('cria com CODACAO sequencial e mostra a janela já cortada em 08–20', async () => {
    const r = await req(analista).post('/v1/acoes', base()).expect(201);
    acaoId = r.body.id;
    codacao = r.body.codigo;
    expect(codacao).toMatch(/^A\d{4}$/);
    expect(r.body).toMatchObject({ dataDisparo: DATA_DISPARO, horaInicio: '09:00', modoLote: '1000_min' });
    expect(r.body.credor.janelaTexto).toBe('seg-sex 08:00-20:00');
    expect(r.body.bloqueiosExportacao.join(' ')).toMatch(/centro de custo/);
    expect(r.body.pendencias).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ onde: 'kolmeya', etapa: 'exportacao', mensagem: expect.stringMatching(/centro de custo/) }),
      ]),
    );
  });

  it('centro de custo fictício (semente) não libera; o conferido e ativo libera', async () => {
    const centros = (await req(owner).get('/v1/kolmeya/centros-custo').expect(200)).body;
    expect(
      centros.filter((c: { ficticio: boolean; ativo: boolean }) => c.ficticio && !c.ativo).length,
    ).toBeGreaterThan(0);
    expect(centros.find((c: { brandKitId: string }) => c.brandKitId === kitId)).toBeUndefined();
    await req(analista)
      .post('/v1/kolmeya/centros-custo', { brandKitId: kitId, centroId: 4321, nome: 'LOJA KOLMEYA ATRASO' })
      .expect(403);
    await req(owner)
      .post('/v1/kolmeya/centros-custo', {
        brandKitId: kitId,
        centroId: 4321,
        nome: 'LOJA KOLMEYA ATRASO',
        removerNaoPerturbe: true,
      })
      .expect(201);
    const dup = await req(owner)
      .post('/v1/kolmeya/centros-custo', { brandKitId: kitId, centroId: 4322, nome: 'OUTRO CENTRO' })
      .expect(409);
    expect(dup.body.erro.codigo).toBe('centro_ativo_existe');
    const acao = (await req(analista).get(`/v1/acoes/${acaoId}`).expect(200)).body;
    expect(acao.bloqueiosExportacao.join(' ')).not.toMatch(/centro de custo/);
  });
});

describe('arquivo Kolmeya (itens 22–24)', () => {
  let qualidade: QualidadeLote;

  it('snapshot, qualidade e exportação no worker', async () => {
    await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/snapshot`, { parametros: {} }));
    qualidade = (await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/qualidade`)))
      .resultado as QualidadeLote;
    expect(qualidade.leads).toBe(N);
    expect(qualidade.linhas).toBe(N);
    const job = await rodar(analista, await req(analista).post(`/v1/acoes/${acaoId}/exportacoes`));
    exportacaoId = (job.resultado as { exportacaoId: string }).exportacaoId;
    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    arquivos = exp.arquivos;
    // Uma variação = um arquivo.
    expect(arquivos.map((a) => a.variacao).sort()).toEqual(['A', 'B']);
    expect(arquivos.reduce((t, a) => t + a.linhas, 0)).toBe(N);
    // {CODACAO}_{CARTEIRA}_{FASE}_{CODMODELO}_{AAAAMMDD}_{SEQ}.txt, data de São Paulo.
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
      .format(new Date())
      .replace(/-/g, '');
    for (const a of arquivos)
      expect(a.nome).toMatch(
        new RegExp(`^${codacao}_LOJA-KOLMEYA_QUITACAO_${a.codModelo}_${hoje}_01\\.txt$`, 'i'),
      );
    expect(arquivos.find((a) => a.variacao === 'A')!.codModelo).toBe('LK-ATR-01');
  }, 300_000);

  it('bytes: UTF-8 sem BOM, CRLF, telefone com 13 dígitos, mensagem ≤ 160 GSM-7 sem ";" nem aspas, CPF só dígitos', async () => {
    for (const [i, a] of arquivos.entries()) {
      const { url } = (
        await req(analista).post(`/v1/exportacoes/${exportacaoId}/arquivos/${i}/link`).expect(200)
      ).body;
      const r = await baixar(url);
      expect(r.status).toBe(200);
      const b = r.body;
      expect(b.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
      const texto = b.toString('utf8');
      expect(texto.endsWith('\r\n')).toBe(true);
      expect(texto.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/); // nenhuma quebra solta
      const [cab, ...linhas] = texto.split('\r\n').filter(Boolean);
      expect(cab).toBe('Telefone;Msg;CPF/CNPJ');
      expect(linhas).toHaveLength(a.linhas);
      const tabela = linhas.map((l: string) => l.split(';'));
      linhasPorArquivo[i] = tabela;
      for (const campos of tabela) {
        expect(campos).toHaveLength(3);
        const [tel, msg, doc] = campos as [string, string, string];
        expect(tel).toMatch(/^55[1-9][1-9]9\d{8}$/);
        const sms = analisarSms(msg);
        if (sms.codificacao !== 'GSM-7' || sms.unidades > 160 || /["{}@]/.test(msg) || /[À-ſ]/.test(msg))
          throw new Error(`mensagem inválida: ${msg}`);
        expect(CPFS.has(doc)).toBe(true);
      }
    }
  });

  it('ficha de disparo (item 26): campos do "Novo envio", custo e .md sem dado de lead', async () => {
    const exp = (await req(analista).get(`/v1/exportacoes/${exportacaoId}`).expect(200)).body;
    const f = exp.ficha.dados;
    expect(f).toMatchObject({
      acao: { codigo: codacao, credor: 'Loja Kolmeya' },
      centroCusto: { id: 4321, nome: 'LOJA KOLMEYA ATRASO' },
      removerHistoricoNegativo: true,
      ignorarBlacklist: false,
      removerNaoPerturbe: true,
      removerDuplicados: 'Telefones',
      layout: { id: 7 },
      broker: { id: 47 },
      lote: { valor: '1000_min' },
      inicio: { data: DATA_DISPARO, hora: '09:00' },
      linhas: N,
      precoSms: 0.047,
      custoEstimado: Math.round(N * 0.047 * 100) / 100,
    });
    expect(f.textos.map((t: { codModelo: string }) => t.codModelo)).toEqual(['LK-ATR-01', 'LK-ATR-02']);
    for (const t of f.textos) expect(t.caracteres).toBeLessThanOrEqual(160);
    expect(f.checklist.length).toBeGreaterThan(0);
    const { url } = (
      await req(analista).post(`/v1/exportacoes/${exportacaoId}/arquivos/ficha/link`).expect(200)
    ).body;
    const md = (await baixar(url)).body.toString('utf8');
    expect(md).toContain('4321');
    expect(md).toContain(codacao);
    for (const c of [...CPFS].slice(0, 50)) expect(md).not.toContain(c);
  });

  it('link de download: uso único e só com sessão do mesmo usuário', async () => {
    const { url } = (await req(analista).post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(200))
      .body;
    expect([401, 403]).toContain((await baixar(url, null)).status);
    expect((await baixar(url, aprovador)).status).toBe(403);
    expect((await baixar(url)).status).toBe(200);
    expect((await baixar(url)).status).toBe(403);
  });
});

describe('retorno manual do Kolmeya (itens 5 e 28) e painel (item 29)', () => {
  const CABECALHO =
    'telefone;nome;cpf;mensagem;status;enviada_em;lote;job;centro_custo;operadora;api;broker;produto;codigo;produto;cod_barras';
  let retornoRespostas: string;

  it('sem CODACAO no nome nem na coluna job: 422 com a lista de ações para escolher', async () => {
    const csv = Buffer.from('telefone;status\r\n5521970000001;Entregue\r\n', 'utf8');
    const r = await enviarRetorno(analista, csv, 'relatorio.csv').expect(422);
    expect(r.body.erro.codigo).toBe('acao_nao_identificada');
    expect(r.body.erro.detalhes.acoes.map((a: { codigo: string }) => a.codigo)).toContain(codacao);
  });

  it('relatório "Disparos" em Latin-1: ação pelo job, status em português, CPF divergente e status desconhecido', async () => {
    const a = linhasPorArquivo[0]!;
    const b = linhasPorArquivo[1]!;
    const job = `${codacao}_LOJA-KOLMEYA_QUITACAO_LK-ATR-01_20261207_01`;
    const linha = (t: string[], status: string, doc = t[2]!) =>
      [
        t[0],
        'Nome Ficticio',
        doc,
        t[1],
        status,
        '07/12/2026 09:01',
        '1',
        job,
        'LOJA KOLMEYA ATRASO',
        'VIVO',
        'nao',
        'Kolmeya',
        'SMS',
        '1',
        'SMS',
        '',
      ].join(';');
    const corpo = [
      CABECALHO,
      ...a.slice(0, 40).map((t) => linha(t, 'Entregue')),
      ...a.slice(40, 50).map((t) => linha(t, 'Não entregue')),
      ...b.slice(0, 30).map((t) => linha(t, 'ENTREGUE')),
      ...b.slice(30, 35).map((t) => linha(t, 'Tentando enviar')),
      linha(b[35]!, 'Rejeitado no broker'),
      linha(b[36]!, 'Status Esquisito'),
      // Mesmo telefone, CPF de outra pessoa: não é desta ação.
      linha(b[37]!, 'Entregue', cpf(N + 5)),
    ].join('\r\n');
    const r = await enviarRetorno(analista, Buffer.from(corpo, 'latin1'), 'relatorio-disparos.csv');
    expect(r.body.acaoId).toBe(acaoId);
    expect(r.body.mapeamento).toMatchObject({
      colunaTelefone: 'telefone',
      colunaStatus: 'status',
      colunaCpf: 'cpf',
      colunaResposta: null,
      formato: 'kolmeya_disparos',
    });
    const res = (await rodar(analista, r)).resultado as Record<string, unknown>;
    expect(res).toMatchObject({
      formato: 'kolmeya_disparos',
      // 70 desta ação + 1 do CPF divergente (registrado fora do mailing, sem variação).
      porEvento: { entregue: 71, nao_entregue: 11, pendente: 5 },
      statusNaoReconhecidos: { 'Status Esquisito': 1 },
      cpfDivergente: 1,
      foraDoMailing: 1,
      blacklist: 0,
    });
  });

  it('respostas com SAIR: CODACAO no nome do arquivo, supressão e arquivo de blacklist telefone;cpf', async () => {
    const b = linhasPorArquivo[1]!;
    const corpo = [
      'telefone;cpf;status;resposta',
      ...b.slice(100, 106).map((t, i) => `${t[0]};${t[2]};entregue;${i % 2 ? 'SAIR' : 'pare'}`),
      `${b[106]![0]};${b[106]![2]};entregue;quero negociar`,
    ];
    const r = await enviarRetorno(
      analista,
      Buffer.from(corpo.join('\r\n'), 'utf8'),
      `${codacao}_respostas.csv`,
    );
    expect(r.body.acaoId).toBe(acaoId);
    retornoRespostas = r.body.retornoId;
    const res = (await rodar(analista, r)).resultado as Record<string, unknown>;
    expect(res).toMatchObject({ optOutsNovos: 6, blacklist: 6, porEvento: { opt_out: 6, resposta: 1 } });
    const sup = await ctx.admin.query(
      "SELECT count(*)::int AS n FROM suppression_list WHERE tenant_id = $1 AND motivo LIKE 'Opt-out no retorno%'",
      [owner.tenantId],
    );
    expect(sup.rows[0].n).toBe(6);

    const { url } = (await req(analista).post(`/v1/retornos/${retornoRespostas}/blacklist/link`).expect(200))
      .body;
    const arq = (await baixar(url)).body.toString('utf8');
    const [cab, ...linhas]: string[] = arq.split('\r\n').filter(Boolean);
    expect(cab).toBe('telefone;cpf');
    expect(linhas.sort()).toEqual(
      b
        .slice(100, 106)
        .map((t) => `${t[0]};${t[2]}`)
        .sort(),
    );
    expect((await baixar(url)).status).toBe(403);
    const aud = await ctx.admin.query(
      "SELECT count(*)::int AS n FROM audit_logs WHERE tenant_id = $1 AND acao = 'retorno.blacklist_baixada'",
      [owner.tenantId],
    );
    expect(aud.rows[0].n).toBe(1);
    // CPF completo nunca na trilha de auditoria.
    const trilha = await ctx.admin.query('SELECT metadados::text AS t FROM audit_logs WHERE tenant_id = $1', [
      owner.tenantId,
    ]);
    const tudo = trilha.rows.map((x) => x.t).join('\n');
    for (const t of b.slice(100, 106)) expect(tudo).not.toContain(t[2]);
  });

  it('painel por variação: enviados, entregues, falhas, respostas, taxa e custo real', async () => {
    const r = (await req(analista).get(`/v1/acoes/${acaoId}/resultados`).expect(200)).body;
    const A = r.porVariacao.find((v: { variacao: string }) => v.variacao === 'A');
    const B = r.porVariacao.find((v: { variacao: string }) => v.variacao === 'B');
    expect(A).toMatchObject({
      codModelo: 'LK-ATR-01',
      entregues: 40,
      falhas: 10,
      enviados: 50,
      taxaEntrega: 80,
    });
    // B: 30 entregues, 1 rejeitado, 5 tentando enviar. Na planilha de respostas o evento é a resposta (não o status).
    expect(B).toMatchObject({
      codModelo: 'LK-ATR-02',
      entregues: 30,
      falhas: 1,
      pendentes: 5,
      enviados: 36,
      optOuts: 6,
      respostas: 7,
    });
    expect(r.total.enviados).toBe(A.enviados + B.enviados);
    expect(r.foraDoMailing).toBe(1); // o CPF divergente não entra na conta da ação
    expect(r.total.custoReal).toBe(Math.round(r.total.enviados * 0.047 * 100) / 100);
    expect(r.total.exportadas).toBe(N);
  });

  it('isolamento: outro tenant não vê centros de custo, resultados nem pede link da blacklist', async () => {
    const outro = await novaEmpresa(ctx, 'Assessoria Intrusa Kolmeya');
    const centros = (await req(outro).get('/v1/kolmeya/centros-custo').expect(200)).body;
    expect(centros.find((c: { centroId: number }) => c.centroId === 4321)).toBeUndefined();
    await req(outro).get(`/v1/acoes/${acaoId}/resultados`).expect(404);
    await req(outro).post(`/v1/retornos/${retornoRespostas}/blacklist/link`).expect(404);
    await req(outro).post(`/v1/exportacoes/${exportacaoId}/arquivos/0/link`).expect(404);
    const r = await enviarRetorno(
      outro,
      Buffer.from(`telefone;status\r\n5521970000001;Entregue\r\n`),
      `${codacao}_x.csv`,
    );
    expect(r.status).toBe(422); // o CODACAO de outro tenant não existe aqui
  });
});
