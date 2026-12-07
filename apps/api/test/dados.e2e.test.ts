// Doc 02 de ponta a ponta contra um "banco do cliente" fictício no mesmo PostgreSQL de teste.
import { calcularDvCpf, type Funil } from '@crm/contracts';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { ConectorPostgres } from '../src/dados/conectores/postgres.js';
import { Cifra } from '../src/seguranca/cifra.js';
import {
  acaoParaSnapshot,
  criarApp,
  CSRF,
  esperarJob,
  novaEmpresa,
  type Conta,
  type Contexto,
} from './ajuda.js';

// Objetos de CLUSTER (banco e papel valem para o servidor todo): prefixo crm_teste_ e removidos no afterAll.
const BANCO_CLIENTE = 'crm_teste_carteira_ficticia';
const LEITOR = { usuario: 'crm_teste_leitor_carteira', senha: 'leitor-senha-ficticia' };
/** Superusuário do servidor de teste, tirado do urlAdmin (nunca senha fixa: no PG real ela é a sua). */
const superusuario = () => {
  const u = new URL(inject('urlAdmin'));
  return { usuario: decodeURIComponent(u.username), senha: decodeURIComponent(u.password) };
};
const porta = () => Number(servidor.port || 5432);
const N = 300;

const cpf = (n: number) => {
  const base = String(200_000_000 + n);
  return base + calcularDvCpf(base);
};
const TODOS_CPFS = Array.from({ length: N + 1 }, (_, i) => cpf(i));

let ctx: Contexto;
let conta: Conta;
let servidor: URL;
let conexaoId: string;
let segmentoId: string;

/** Monta o banco do cliente: tabela, view autorizada e login só com SELECT na view. */
async function prepararBancoCliente() {
  servidor = new URL(inject('urlAdmin'));
  const raiz = new pg.Client({
    connectionString: Object.assign(new URL(servidor), { pathname: '/postgres' }).toString(),
  });
  await raiz.connect();
  await raiz.query(`DROP DATABASE IF EXISTS ${BANCO_CLIENTE} WITH (FORCE)`);
  await raiz.query(
    `CREATE DATABASE ${BANCO_CLIENTE} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`,
  );
  await raiz.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${LEITOR.usuario}') THEN
        CREATE ROLE ${LEITOR.usuario} LOGIN PASSWORD '${LEITOR.senha}';
      END IF; END $$`);
  await raiz.end();

  const cli = new pg.Client({
    connectionString: Object.assign(new URL(servidor), { pathname: `/${BANCO_CLIENTE}` }).toString(),
  });
  await cli.connect();
  await cli.query(`
    CREATE TABLE carteira (
      contrato text, documento text, nome text, celular text, email text, credor text,
      dias_atraso int, saldo numeric(12,2), banco text, opt_out boolean, acordo char(1)
    );
    CREATE TABLE segredo (x int);
    CREATE VIEW vw_carteira AS SELECT * FROM carteira;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${BANCO_CLIENTE} TO ${LEITOR.usuario};
    GRANT USAGE ON SCHEMA public TO ${LEITOR.usuario};
    GRANT SELECT ON vw_carteira TO ${LEITOR.usuario};
  `);
  // 300 linhas fictícias (ímpares = Credor Alfa): final 3 → CPF inválido; múltiplo de 15 → opt-out;
  // resto 7 de 20 → sem celular; múltiplo de 25 → CPF duplicado de outra linha ímpar.
  const valores: unknown[] = [];
  const linhas: string[] = [];
  for (let i = 1; i <= N; i++) {
    const doc = i % 25 === 0 ? cpf(i - 4) : i % 10 === 3 ? '123.456.789-00' : cpf(i);
    const p = valores.length;
    linhas.push(`(${Array.from({ length: 11 }, (_, k) => `$${p + k + 1}`).join(',')})`);
    valores.push(
      `CT-${i}`,
      doc,
      ['Ana Ficticia', 'Bruno Exemplo', 'Clara Teste'][i % 3],
      i % 20 === 7 ? '' : `(11) 9${String(8000 + (i % 1000)).padStart(4, '0')}-${String(i).padStart(4, '0')}`,
      `cliente${i}@carteira.exemplo`,
      i % 2 ? 'Credor Alfa Ficticio' : 'Credor Beta Ficticio',
      i,
      100 + i,
      i % 3 ? '001' : 'DESENROLA',
      i % 15 === 0,
      'N',
    );
  }
  await cli.query(`INSERT INTO carteira VALUES ${linhas.join(',')}`, valores);
  await cli.end();
}

const corpoConexao = (extra: Record<string, unknown> = {}) => ({
  nome: 'Carteira ficticia',
  tipo: 'postgresql',
  host: servidor.hostname,
  porta: porta(),
  banco: BANCO_CLIENTE,
  usuario: LEITOR.usuario,
  senha: LEITOR.senha,
  tls: false,
  ...extra,
});

const SQL = `SELECT contrato, documento, nome, celular, email, credor, dias_atraso, saldo, banco, opt_out
               FROM vw_carteira WHERE credor = :credor AND dias_atraso >= :atraso_min`;
const definicao = (sql = SQL) => ({
  sql,
  parametros: [
    { nome: 'credor', tipo: 'texto', obrigatorio: true, padrao: null },
    { nome: 'atraso_min', tipo: 'inteiro', obrigatorio: false, padrao: 0 },
  ],
  mapeamento: {
    campos: {
      id_externo: 'contrato',
      cpf_cnpj: 'documento',
      nome_completo: 'nome',
      credor: 'credor',
      dias_atraso: 'dias_atraso',
      valor_divida: 'saldo',
      banco_origem: 'banco',
    },
    telefones: ['celular'],
    emails: ['email'],
    flags: { opt_out: 'opt_out' },
  },
  filtros: { exigirCelular: true },
});

function conferirFunil(f: Funil) {
  for (const e of f.etapas)
    expect(e.entrada - Object.values(e.descartes).reduce((a, b) => a + b, 0), e.etapa).toBe(e.saida);
  for (let i = 1; i < f.etapas.length; i++) expect(f.etapas[i]!.entrada).toBe(f.etapas[i - 1]!.saida);
  expect(f.saida).toBe(f.etapas.at(-1)!.saida);
}

const semCpfCompleto = (texto: string) => {
  for (const c of TODOS_CPFS) expect(texto.includes(c), `CPF ${c.slice(0, 3)}… vazou`).toBe(false);
};

const post = (url: string, corpo: unknown, c = conta) =>
  ctx
    .http()
    .post(url)
    .set(CSRF)
    .set('Cookie', c.cookie)
    .send(corpo as object);
const get = (url: string, c = conta) => ctx.http().get(url).set('Cookie', c.cookie);

beforeAll(async () => {
  await prepararBancoCliente();
  ctx = await criarApp();
  conta = await novaEmpresa(ctx, 'Assessoria Dados Ficticia');
});
afterAll(async () => {
  vi.restoreAllMocks();
  await ctx?.fechar();
  // Limpa o que é de cluster (no PG real, sobreviveria ao banco de teste): primeiro o banco, depois o papel.
  if (!servidor) return;
  const raiz = new pg.Client({
    connectionString: Object.assign(new URL(servidor), { pathname: '/postgres' }).toString(),
  });
  await raiz.connect();
  try {
    await raiz.query(`DROP DATABASE IF EXISTS ${BANCO_CLIENTE} WITH (FORCE)`);
    await raiz.query(`DROP ROLE IF EXISTS ${LEITOR.usuario}`);
  } finally {
    await raiz.end();
  }
});

describe('conexão direta PostgreSQL (modo A)', () => {
  it('cria a conexão; credenciais nunca voltam e ficam cifradas no banco', async () => {
    const r = await post('/v1/conexoes', corpoConexao()).expect(201);
    conexaoId = r.body.id;
    expect(r.body).toMatchObject({
      tipo: 'postgresql',
      status: 'nao_testada',
      descricao: `${servidor.hostname}:${porta()}/${BANCO_CLIENTE}`,
    });
    expect(JSON.stringify(r.body)).not.toMatch(/senha|credenciais|leitor-senha/);
    const lista = await get('/v1/conexoes').expect(200);
    expect(JSON.stringify(lista.body)).not.toMatch(/leitor-senha|credenciais/);
    const bruto = (
      await ctx.admin.query('SELECT credenciais_cifradas FROM data_sources WHERE id = $1', [conexaoId])
    ).rows[0].credenciais_cifradas as Buffer;
    expect(bruto.includes(Buffer.from(LEITOR.senha))).toBe(false);
    expect(bruto.includes(Buffer.from(LEITOR.usuario))).toBe(false);
  });

  it('"Testar conexão" ok com usuário de leitura', async () => {
    const r = await post(`/v1/conexoes/${conexaoId}/testar`, {}).expect(200);
    expect(r.body).toMatchObject({ ok: true });
  });

  it.each([
    ['credencial', { senha: 'senha-errada-ficticia' }],
    ['credencial', { banco: 'banco_que_nao_existe' }],
    ['rede', { porta: 1 }],
    ['permissao', 'SUPERUSUARIO' as const],
  ])('erro claro de %s', async (categoria, caso) => {
    // O superusuário é resolvido aqui dentro para a senha nunca aparecer no nome/saída do teste.
    const extra = caso === 'SUPERUSUARIO' ? superusuario() : caso;
    const c = await post('/v1/conexoes', corpoConexao({ ...extra, nome: `Teste ${categoria}` })).expect(201);
    const r = await post(`/v1/conexoes/${c.body.id}/testar`, {}).expect(200);
    expect(r.body).toMatchObject({ ok: false, categoria });
    expect(r.body.mensagem).not.toMatch(/senha-errada|postgres:postgres/);
  });

  it('editar sem senha mantém a senha atual', async () => {
    const { senha: _s, ...semSenha } = corpoConexao({ nome: 'Carteira ficticia (editada)' });
    await ctx
      .http()
      .put(`/v1/conexoes/${conexaoId}`)
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .send(semSenha)
      .expect(200);
    expect((await post(`/v1/conexoes/${conexaoId}/testar`, {}).expect(200)).body.ok).toBe(true);
  });
});

describe('SQL: rejeitado antes de chegar ao banco', () => {
  it('validador responde DML/DDL e SELECT * como inválidos', async () => {
    for (const sql of [
      'DELETE FROM vw_carteira',
      'DROP TABLE carteira',
      'SELECT * FROM vw_carteira',
      'SELECT contrato FROM vw_carteira; DELETE FROM carteira',
    ]) {
      const r = await post('/v1/sql/validar', { sql, dialeto: 'postgresql' }).expect(200);
      expect(r.body.ok, sql).toBe(false);
    }
  });

  it('segmento com DML é recusado e o conector nunca é chamado', async () => {
    const espiao = vi.spyOn(ConectorPostgres.prototype, 'extrair');
    const r = await post('/v1/segmentos', {
      nome: 'Malicioso',
      conexaoId,
      definicao: definicao('UPDATE carteira SET nome = :credor'),
    }).expect(400);
    expect(r.body.erro.codigo).toBe('sql_invalido');
    expect(espiao).not.toHaveBeenCalled();
    espiao.mockRestore();
  });

  it('parâmetro usado e não declarado é apontado', async () => {
    const d = definicao(`${SQL} AND banco = :banco`);
    const r = await post('/v1/segmentos', { nome: 'Sem declarar', conexaoId, definicao: d }).expect(400);
    expect(JSON.stringify(r.body.erro.detalhes)).toContain(':banco');
  });

  it('mapeamento para coluna inexistente na consulta é apontado', async () => {
    const d = definicao();
    d.mapeamento.telefones = ['telefone_que_nao_existe'];
    await post('/v1/segmentos', { nome: 'Mapa ruim', conexaoId, definicao: d }).expect(400);
  });
});

describe('segmentos versionados, prévia e snapshot', () => {
  it('cria o segmento na versão 1 e audita', async () => {
    const r = await post('/v1/segmentos', {
      nome: 'Alfa com celular',
      conexaoId,
      definicao: definicao(),
    }).expect(201);
    segmentoId = r.body.id;
    expect(r.body.versaoAtual).toBe(1);
    expect(r.body.versoes).toHaveLength(1);
    const log = await ctx.admin.query('SELECT acao FROM audit_logs WHERE entidade_id = $1 ORDER BY id', [
      segmentoId,
    ]);
    expect(log.rows.map((x) => x.acao)).toEqual(['segmento.criado', 'segmento.versao_criada']);
  });

  it('prévia: contagem + amostra de 20 mascarada + funil que bate', async () => {
    const r = await post(`/v1/segmentos/${segmentoId}/previa`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(200);
    const { total, amostra, funil, truncado } = r.body;
    expect(truncado).toBe(false);
    expect(funil.entrada).toBe(N / 2); // ímpares = Credor Alfa
    conferirFunil(funil);
    expect(total).toBe(funil.saida);
    expect(total).toBeGreaterThan(0);
    expect(amostra.length).toBe(Math.min(20, total));
    for (const l of amostra) {
      expect(l.cpf_cnpj).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
      expect(l.telefones[0].e164).toMatch(/^\+55 11 9\*{4}-\d{4}$/);
      expect(l.emails[0]).toMatch(/^c\*\*\*@carteira\.exemplo$/);
    }
    semCpfCompleto(JSON.stringify(r.body));
    const descartes = Object.assign({}, ...funil.etapas.map((e: { descartes: object }) => e.descartes));
    expect(descartes).toMatchObject({
      cpf_cnpj_invalido: 30,
      opt_out: expect.any(Number),
      sem_celular: 15,
      duplicado_cpf_cnpj: expect.any(Number),
    });
  });

  it('banco de origem DESENROLA sai sem nome; mapeado sai com nome (DF-08/DC-03)', async () => {
    await ctx
      .http()
      .put('/v1/bancos-origem')
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .send({ itens: [{ codigo: '001', nome: 'Banco Ficticio Alfa', exibirNome: true }] })
      .expect(200);
    const r = await post(`/v1/segmentos/${segmentoId}/previa`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(200);
    const porCodigo = Object.fromEntries(
      r.body.amostra.map((l: { banco_origem: string; banco_origem_nome: string | null }) => [
        l.banco_origem,
        l.banco_origem_nome,
      ]),
    );
    expect(porCodigo['001']).toBe('Banco Ficticio Alfa');
    expect(porCodigo.DESENROLA).toBeNull();
  });

  it('parâmetro obrigatório ausente → 400 e nada é executado', async () => {
    const espiao = vi.spyOn(ConectorPostgres.prototype, 'extrair');
    const r = await post(`/v1/segmentos/${segmentoId}/previa`, { parametros: {} }).expect(400);
    expect(r.body.erro.codigo).toBe('parametros_invalidos');
    expect(espiao).not.toHaveBeenCalled();
    espiao.mockRestore();
  });

  it('nova versão vira v2; a v1 continua executável; versões são imutáveis', async () => {
    const d = definicao();
    d.filtros = { exigirCelular: true, diasAtrasoMin: 100 } as typeof d.filtros;
    const r = await post(`/v1/segmentos/${segmentoId}/versoes`, {
      definicao: d,
      comentario: 'Só acima de 100 dias',
    }).expect(201);
    expect(r.body.versaoAtual).toBe(2);
    expect(r.body.versoes.map((v: { numero: number }) => v.numero)).toEqual([2, 1]);
    const v2 = await post(`/v1/segmentos/${segmentoId}/previa`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(200);
    const v1 = await post(`/v1/segmentos/${segmentoId}/previa`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
      versao: 1,
    }).expect(200);
    expect(v2.body.versao).toBe(2);
    expect(v1.body.versao).toBe(1);
    expect(v2.body.total).toBeLessThan(v1.body.total);
    await expect(
      ctx.admin.query('UPDATE segment_versions SET comentario = $1 WHERE segment_id = $2', ['x', segmentoId]),
    ).rejects.toThrow(/imutável/);
  });

  it('snapshot só pela ação (item 19): a rota do segmento não existe mais', async () => {
    await post(`/v1/segmentos/${segmentoId}/snapshots`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(404);
  });

  it('snapshot congela o resultado: CPF só como HMAC + cifrado, nunca em claro', async () => {
    const acaoId = await acaoParaSnapshot(ctx, conta, segmentoId);
    const pedido = await post(`/v1/acoes/${acaoId}/snapshot`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(202);
    expect(pedido.body).toMatchObject({
      tipo: 'snapshot',
      status: expect.stringMatching(/pendente|executando|concluido/),
    });
    const job = await esperarJob(ctx, conta.cookie, pedido.body.id);
    expect(job).toMatchObject({ status: 'concluido', progresso: 100, erro: null });
    const r = { body: job.resultado as { id: string; versao: number; total: number; funil: Funil } };
    const snapId = r.body.id;
    expect(r.body.versao).toBe(2);
    conferirFunil(r.body.funil);
    const { rows } = await ctx.admin.query(
      'SELECT cpf_cnpj_hash, cpf_cnpj_cifrado, lead, lead::text AS texto FROM snapshot_leads WHERE snapshot_id = $1 ORDER BY ordem',
      [snapId],
    );
    expect(rows).toHaveLength(r.body.total);
    for (const l of rows) {
      expect(l.lead).not.toHaveProperty('cpf_cnpj');
      semCpfCompleto(l.texto);
    }
    const cifra = new Cifra(Buffer.alloc(32, 7), Buffer.alloc(32, 9));
    const decifrado = cifra.decifrar(conta.tenantId, rows[0].cpf_cnpj_cifrado).toString();
    expect(TODOS_CPFS).toContain(decifrado);
    expect(
      Buffer.compare(rows[0].cpf_cnpj_hash, cifra.hashDocumento(conta.tenantId, 'documento', decifrado)),
    ).toBe(0);
    await expect(
      ctx.admin.query('DELETE FROM snapshot_leads WHERE snapshot_id = $1', [snapId]),
    ).rejects.toThrow(/imutável/);
    await expect(
      ctx.admin.query('UPDATE segment_snapshots SET total = 0 WHERE id = $1', [snapId]),
    ).rejects.toThrow(/imutável/);

    const lido = await get(`/v1/snapshots/${snapId}`).expect(200);
    expect(lido.body).toMatchObject({ id: snapId, versao: 2, total: r.body.total });
    expect(lido.body.amostra[0].cpf_cnpj).toMatch(/^\*\*\*\./);
    semCpfCompleto(JSON.stringify(lido.body));
    const lista = await get(`/v1/segmentos/${segmentoId}/snapshots`).expect(200);
    expect(lista.body[0]).toMatchObject({ id: snapId, versao: 2 });
  });

  it('lista de supressão por CPF tira o lead e aparece no funil', async () => {
    const antes = (
      await post(`/v1/segmentos/${segmentoId}/previa`, {
        parametros: { credor: 'Credor Alfa Ficticio' },
      }).expect(200)
    ).body;
    // CPF do primeiro lead válido de dias ≥ 100 e ímpar: linha 101
    await post('/v1/supressoes', {
      tipo: 'documento',
      valor: cpf(101),
      motivo: 'Pedido do titular (ficticio)',
    }).expect(201);
    const depois = (
      await post(`/v1/segmentos/${segmentoId}/previa`, {
        parametros: { credor: 'Credor Alfa Ficticio' },
      }).expect(200)
    ).body;
    expect(depois.total).toBe(antes.total - 1);
    expect(
      depois.funil.etapas.find((e: { etapa: string }) => e.etapa === 'suprimir').descartes.lista_supressao,
    ).toBe(1);
    const lista = await get('/v1/supressoes').expect(200);
    semCpfCompleto(JSON.stringify(lista.body));
  });
});

describe('limites, timeout e defesa em profundidade', () => {
  it('limite de linhas do plano: extrai só até o limite e marca truncado', async () => {
    const ctx2 = await criarApp({ limites: { linhasPorConsulta: 5 } });
    try {
      const c2 = await novaEmpresa(ctx2, 'Assessoria Limite Ficticia');
      const cx = await ctx2
        .http()
        .post('/v1/conexoes')
        .set(CSRF)
        .set('Cookie', c2.cookie)
        .send(corpoConexao())
        .expect(201);
      const sg = await ctx2
        .http()
        .post('/v1/segmentos')
        .set(CSRF)
        .set('Cookie', c2.cookie)
        .send({ nome: 'Limitado', conexaoId: cx.body.id, definicao: definicao() })
        .expect(201);
      const r = await ctx2
        .http()
        .post(`/v1/segmentos/${sg.body.id}/previa`)
        .set(CSRF)
        .set('Cookie', c2.cookie)
        .send({ parametros: { credor: 'Credor Alfa Ficticio' } })
        .expect(200);
      expect(r.body).toMatchObject({ truncado: true, limiteLinhas: 5 });
      expect(r.body.funil.entrada).toBe(5);
    } finally {
      await ctx2.fechar();
    }
  });

  it('timeout no banco cancela a consulta e responde categoria timeout', async () => {
    const ctx3 = await criarApp({ limites: { timeoutConsultaMs: 300 } });
    try {
      const c3 = await novaEmpresa(ctx3, 'Assessoria Timeout Ficticia');
      const cx = await ctx3
        .http()
        .post('/v1/conexoes')
        .set(CSRF)
        .set('Cookie', c3.cookie)
        .send(corpoConexao())
        .expect(201);
      const lenta = `SELECT count(*)::text AS contrato, '1' AS documento, 'x' AS nome, 'y' AS credor FROM generate_series(1, 300000000) g WHERE :credor <> ''`;
      const d = {
        ...definicao(lenta),
        mapeamento: {
          campos: { id_externo: 'contrato', cpf_cnpj: 'documento', nome_completo: 'nome', credor: 'credor' },
        },
        filtros: {},
      };
      const sg = await ctx3
        .http()
        .post('/v1/segmentos')
        .set(CSRF)
        .set('Cookie', c3.cookie)
        .send({ nome: 'Lento', conexaoId: cx.body.id, definicao: d })
        .expect(201);
      const inicio = Date.now();
      const r = await ctx3
        .http()
        .post(`/v1/segmentos/${sg.body.id}/previa`)
        .set(CSRF)
        .set('Cookie', c3.cookie)
        .send({ parametros: { credor: 'x' } });
      expect(r.status).toBe(502);
      expect(r.body.erro.codigo).toBe('conexao_timeout');
      expect(Date.now() - inicio).toBeLessThan(10_000);
    } finally {
      await ctx3.fechar();
    }
  });

  it('padrão do plano: timeout de 120 s', async () => {
    const { LimitesStarter } = await import('../src/comum/infra.js');
    expect((await new LimitesStarter(100_000).obter()).timeoutConsultaMs).toBe(120_000);
  });

  it('mesmo se o validador fosse burlado, a transação READ ONLY barra escrita (com superusuário)', async () => {
    const conector = new ConectorPostgres(
      {
        host: servidor.hostname,
        porta: porta(),
        banco: BANCO_CLIENTE,
        ...superusuario(),
        tls: false,
        verificarCertificado: true,
      },
      { permitirRedePrivada: true },
    );
    const consulta = {
      ok: true as const,
      texto: 'INSERT INTO segredo (x) VALUES (1) RETURNING x',
      valores: [],
      nomeados: {},
      tipos: {},
      colunas: ['x'],
    };
    const ext = await conector.extrair(consulta, { limiteLinhas: 10, timeoutMs: 5000 });
    await expect(async () => {
      for await (const _ of ext.linhas) void _;
    }).rejects.toMatchObject({ categoria: 'permissao' });
  });
});

describe('upload de arquivo (modo C)', () => {
  it('CSV do Excel brasileiro: Windows-1252, ";" e vírgula decimal', async () => {
    const linhas = [
      'CONTRATO;CPF;NOME;CELULAR;CREDOR;SALDO',
      ...Array.from(
        { length: 12 },
        (_, i) =>
          `F-${i};${cpf(i + 1)};João Fictício ${i};(21) 98${String(i).padStart(3, '0')}-1234;Credor Gama Ficticio;1.234,5${i % 10}`,
      ),
    ];
    const csv = Buffer.from(linhas.join('\r\n'), 'latin1'); // latin1 ⊂ windows-1252 para estes caracteres
    const up = await ctx
      .http()
      .post('/v1/conexoes/arquivo')
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .field('nome', 'Carteira Gama (CSV)')
      .attach('arquivo', csv, 'carteira.csv')
      .expect(201);
    expect(up.body).toMatchObject({
      tipo: 'arquivo',
      linhas: 12,
      colunas: ['CONTRATO', 'CPF', 'NOME', 'CELULAR', 'CREDOR', 'SALDO'],
    });
    const meta = (await ctx.admin.query('SELECT arquivo_meta FROM data_sources WHERE id = $1', [up.body.id]))
      .rows[0].arquivo_meta;
    expect(meta).toMatchObject({ codificacao: 'windows-1252', delimitador: ';', formato: 'csv' });
    const sg = await post('/v1/segmentos', {
      nome: 'Gama',
      conexaoId: up.body.id,
      definicao: {
        sql: null,
        mapeamento: {
          campos: {
            id_externo: 'CONTRATO',
            cpf_cnpj: 'CPF',
            nome_completo: 'NOME',
            credor: 'CREDOR',
            valor_divida: 'SALDO',
          },
          telefones: ['CELULAR'],
        },
      },
    }).expect(201);
    const r = await post(`/v1/segmentos/${sg.body.id}/previa`, {}).expect(200);
    expect(r.body.total).toBe(12);
    expect(r.body.amostra[0]).toMatchObject({ primeiro_nome: 'Joao', valor_divida: 1234.5 });
    expect(r.body.amostra[0].nome_completo).toBe('João F. 0.');
    // arquivo cifrado em repouso
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const pasta = join(process.env.STORAGE_DIR!, conta.tenantId);
    for (const f of readdirSync(pasta))
      expect(readFileSync(join(pasta, f)).includes(Buffer.from(cpf(1)))).toBe(false);
  });

  it('XLSX com CPF numérico (zero à esquerda perdido pelo Excel)', async () => {
    const base = '012345678';
    const cpfZero = base + calcularDvCpf(base);
    const livro = new ExcelJS.Workbook();
    const p = livro.addWorksheet('Carteira');
    p.addRow(['Contrato', 'Documento', 'Nome', 'Credor']);
    p.addRow(['X-1', Number(cpfZero), 'Dra. Marta Ficticia', 'Credor Delta Ficticio']);
    const buf = Buffer.from(await livro.xlsx.writeBuffer());
    const up = await ctx
      .http()
      .post('/v1/conexoes/arquivo')
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .field('nome', 'Delta (XLSX)')
      .attach('arquivo', buf, 'delta.xlsx')
      .expect(201);
    const sg = await post('/v1/segmentos', {
      nome: 'Delta',
      conexaoId: up.body.id,
      definicao: {
        sql: null,
        mapeamento: {
          campos: { id_externo: 'Contrato', cpf_cnpj: 'Documento', nome_completo: 'Nome', credor: 'Credor' },
        },
      },
    }).expect(201);
    const r = await post(`/v1/segmentos/${sg.body.id}/previa`, {}).expect(200);
    expect(r.body.total).toBe(1);
    expect(r.body.amostra[0]).toMatchObject({
      primeiro_nome: 'Marta',
      cpf_cnpj: `***.${cpfZero.slice(3, 6)}.${cpfZero.slice(6, 9)}-**`,
    });
  });

  it('.xls antigo é recusado com mensagem clara', async () => {
    const r = await ctx
      .http()
      .post('/v1/conexoes/arquivo')
      .set(CSRF)
      .set('Cookie', conta.cookie)
      .field('nome', 'Velho')
      .attach('arquivo', Buffer.from('d0cf11e0a1b11ae1', 'hex'), 'velho.xls')
      .expect(422);
    expect(r.body.erro.mensagem).toMatch(/xls/);
  });
});

describe('isolamento entre tenants na API de dados', () => {
  it('outro tenant não enxerga, testa, executa nem versiona os dados do primeiro', async () => {
    const intruso = await novaEmpresa(ctx, 'Assessoria Intrusa Ficticia');
    expect((await get('/v1/conexoes', intruso).expect(200)).body).toEqual([]);
    expect((await get('/v1/segmentos', intruso).expect(200)).body).toEqual([]);
    await get(`/v1/segmentos/${segmentoId}`, intruso).expect(404);
    await post(`/v1/conexoes/${conexaoId}/testar`, {}, intruso).expect(404);
    await post(
      `/v1/segmentos/${segmentoId}/previa`,
      { parametros: { credor: 'Credor Alfa Ficticio' } },
      intruso,
    ).expect(404);
    await post(`/v1/segmentos/${segmentoId}/versoes`, { definicao: definicao() }, intruso).expect(404);
    await post('/v1/segmentos', { nome: 'Roubo', conexaoId, definicao: definicao() }, intruso).expect(404);
  });
});

describe('CPF nunca completo em log (regra 9)', () => {
  it('nenhuma saída de console nem trilha de auditoria contém CPF completo', async () => {
    const capturado: string[] = [];
    const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi
        .spyOn(console, m)
        .mockImplementation((...a: unknown[]) => void capturado.push(a.map(String).join(' '))),
    );
    await post(`/v1/segmentos/${segmentoId}/previa`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(200);
    const acaoId = await acaoParaSnapshot(ctx, conta, segmentoId);
    const pedido = await post(`/v1/acoes/${acaoId}/snapshot`, {
      parametros: { credor: 'Credor Alfa Ficticio' },
    }).expect(202);
    expect((await esperarJob(ctx, conta.cookie, pedido.body.id)).status).toBe('concluido');
    await post('/v1/sql/validar', { sql: `SELEC '${cpf(5)}' FRM t`, dialeto: 'postgresql' }).expect(200);
    espioes.forEach((e) => e.mockRestore());
    semCpfCompleto(capturado.join('\n'));
    const auditoria = await ctx.admin.query(
      'SELECT metadados::text AS t FROM audit_logs WHERE tenant_id = $1',
      [conta.tenantId],
    );
    semCpfCompleto(auditoria.rows.map((r) => r.t).join('\n'));
  });
});
