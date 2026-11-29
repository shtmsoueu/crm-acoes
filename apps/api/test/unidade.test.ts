// Testes de unidade (sem banco): conectores, cifra, senhas e configuração.
import { describe, expect, it, vi } from 'vitest';
import { redigir } from '../src/auditoria/auditoria.js';
import { lerConfig } from '../src/config.js';
import { decodificar, detectarDelimitador, lerArquivo, normalizarCabecalhos } from '../src/dados/conectores/arquivo.js';
import { enderecoInterno, resolverHostPermitido } from '../src/dados/conectores/comum.js';
import { ConectorPostgres } from '../src/dados/conectores/postgres.js';
import { classificarErroMssql, ConectorSqlServer } from '../src/dados/conectores/sqlserver.js';
import { Cifra } from '../src/seguranca/cifra.js';
import { avaliarSenha, ListaLocalSenhas, PwnedPasswords } from '../src/seguranca/senhas.js';

const TENANT_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const TENANT_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const cred = { host: '127.0.0.1', porta: 5432, banco: 'x', usuario: 'u', senha: 's', tls: false, verificarCertificado: true };

describe('SSRF: conexão direta não alcança rede interna', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.9', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])(
    '%s é interno',
    (ip) => {
      expect(enderecoInterno(ip)).toBe(true);
    },
  );

  it.each(['8.8.8.8', '200.160.2.3', '2001:4860:4860::8888'])('%s é público', (ip) => {
    expect(enderecoInterno(ip)).toBe(false);
  });

  it('localhost é bloqueado sem a liberação de desenvolvimento', async () => {
    await expect(resolverHostPermitido('localhost', false)).rejects.toMatchObject({ categoria: 'bloqueado' });
    await expect(resolverHostPermitido('localhost', true)).resolves.toBeTruthy();
  });

  it.each([
    ['PostgreSQL', () => new ConectorPostgres({ ...cred, host: '169.254.169.254' }, { permitirRedePrivada: false })],
    ['SQL Server', () => new ConectorSqlServer({ ...cred, host: '169.254.169.254' }, { permitirRedePrivada: false })],
  ])('%s: "Testar conexão" para metadados de nuvem responde bloqueado sem abrir socket', async (_n, criar) => {
    const r = await criar().testar();
    expect(r).toMatchObject({ ok: false, categoria: 'bloqueado' });
  });
});

describe('SQL Server: classificação de erros do driver', () => {
  it.each([
    [{ code: 'ELOGIN', message: "Login failed for user 'u'." }, 'credencial'],
    [{ code: 'ESOCKET', message: 'Failed to connect to x:1433 - connect ECONNREFUSED' }, 'rede'],
    [{ code: 'ESOCKET', message: 'self-signed certificate' }, 'tls'],
    [{ code: 'ETIMEOUT', message: 'Timeout: Request failed to complete in 120000ms' }, 'timeout'],
    [{ code: 'EREQUEST', number: 229, message: 'The SELECT permission was denied on the object' }, 'permissao'],
    [{ code: 'EREQUEST', number: 208, message: "Invalid object name 'dbo.x'." }, 'consulta'],
    [{ message: '???' }, 'desconhecido'],
  ])('%o → %s', (erro, categoria) => {
    expect(classificarErroMssql(erro).categoria).toBe(categoria);
  });

  it('mensagem de erro de consulta mascara CPF citado pelo driver', () => {
    const e = classificarErroMssql({ code: 'EREQUEST', number: 245, message: "Conversion failed when converting the varchar value '123.456.789-09' to data type int." });
    expect(e.message).toContain('***.456.789-**');
    expect(e.message).not.toContain('123.456.789-09');
  });
});

// Integração real com SQL Server: só roda com TEST_MSSQL_URL=mssql://usuario:senha@host:1433/banco
describe.skipIf(!process.env.TEST_MSSQL_URL)('SQL Server real (TEST_MSSQL_URL)', () => {
  it('testa a conexão e extrai respeitando o limite', async () => {
    const u = new URL(process.env.TEST_MSSQL_URL!);
    const c = new ConectorSqlServer(
      { host: u.hostname, porta: Number(u.port || 1433), banco: u.pathname.slice(1), usuario: decodeURIComponent(u.username), senha: decodeURIComponent(u.password), tls: true, verificarCertificado: false },
      { permitirRedePrivada: true },
    );
    const t = await c.testar();
    expect(t.ok, t.mensagem).toBe(true);
    const ext = await c.extrair(
      { ok: true, texto: 'SELECT TOP 50 name AS nome FROM sys.objects WHERE name <> @x', valores: [], nomeados: { x: 'zzz' }, tipos: { x: 'texto' }, colunas: ['nome'] },
      { limiteLinhas: 3, timeoutMs: 10_000 },
    );
    const linhas = [];
    for await (const l of ext.linhas) linhas.push(l);
    expect(linhas).toHaveLength(3);
    expect(ext.truncado()).toBe(true);
  });
});

describe('arquivos CSV/XLSX', () => {
  it('UTF-8 válido é lido como UTF-8 (com e sem BOM); bytes Windows-1252 caem no fallback', () => {
    expect(decodificar(Buffer.from(String.fromCharCode(0xfeff) + 'Nome;João', 'utf8'))).toEqual({ texto: 'Nome;João', codificacao: 'utf-8' });
    expect(decodificar(Buffer.from('Nome;João', 'latin1'))).toEqual({ texto: 'Nome;João', codificacao: 'windows-1252' });
  });

  it.each([
    ['a;b;c\n1;2;3', ';'],
    ['a,b,c\n1,2,3', ','],
    ['a\tb\tc', '\t'],
    ['"x;y",b,c\n', ','],
    ['a|b|c', '|'],
    ['so_uma_coluna', ';'],
  ])('delimitador de %j → %j', (texto, d) => {
    expect(detectarDelimitador(texto)).toBe(d);
  });

  it('cabeçalhos vazios e repetidos ficam únicos', () => {
    expect(normalizarCabecalhos([' Nome ', '', 'nome', 'CPF', null])).toEqual(['Nome', 'coluna_2', 'nome_2', 'CPF', 'coluna_5']);
  });

  it('erro de parse do CSV não ecoa o conteúdo da linha', async () => {
    const csv = Buffer.from('a;b\n"123.456.789-09;x\n', 'utf8');
    try {
      await lerArquivo(csv, 'x.csv');
    } catch (e) {
      expect((e as Error).message).not.toContain('123.456.789-09');
    }
  });
});

describe('cifra e hash de documentos', () => {
  const cifra = new Cifra(Buffer.alloc(32, 1), Buffer.alloc(32, 2));

  it('ida e volta; IV aleatório (mesmo texto, cifras diferentes)', () => {
    const a = cifra.cifrar(TENANT_A, 'segredo-ficticio');
    const b = cifra.cifrar(TENANT_A, 'segredo-ficticio');
    expect(a.equals(b)).toBe(false);
    expect(cifra.decifrar(TENANT_A, a).toString()).toBe('segredo-ficticio');
  });

  it('cifra de um tenant não abre em outro (AAD)', () => {
    const a = cifra.cifrar(TENANT_A, 'segredo-ficticio');
    expect(() => cifra.decifrar(TENANT_B, a)).toThrow();
  });

  it('adulteração é detectada (GCM)', () => {
    const a = cifra.cifrar(TENANT_A, 'segredo-ficticio');
    a[a.length - 1]! ^= 1;
    expect(() => cifra.decifrar(TENANT_A, a)).toThrow();
  });

  it('HMAC do CPF depende do tenant e da chave (não correlaciona entre clientes)', () => {
    const h1 = cifra.hashDocumento(TENANT_A, 'documento', '12345678909');
    const h2 = cifra.hashDocumento(TENANT_B, 'documento', '12345678909');
    const h3 = new Cifra(Buffer.alloc(32, 1), Buffer.alloc(32, 3)).hashDocumento(TENANT_A, 'documento', '12345678909');
    expect(h1.equals(h2)).toBe(false);
    expect(h1.equals(h3)).toBe(false);
  });
});

describe('senhas', () => {
  it('Pwned Passwords: envia só os 5 primeiros caracteres do SHA-1 (k-anonymity)', async () => {
    // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    const buscar = vi.fn(async () => new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:9999\r\n0000000000000000000000000000000000A:0\r\n'));
    const v = new PwnedPasswords(buscar as unknown as typeof fetch);
    expect(await v.vazada('password')).toBe(true);
    const chamadas = buscar.mock.calls as unknown as [string, RequestInit][];
    expect(chamadas[0]![0]).toBe('https://api.pwnedpasswords.com/range/5BAA6');
    // nem o restante do hash nem a senha saem da máquina
    expect(JSON.stringify(chamadas[0])).not.toContain('1E4C9B93F3F0682250B6CF8331B7EE68FD8');
    expect(JSON.stringify(chamadas[0]).replace('pwnedpasswords', '')).not.toContain('password');
  });

  it('Pwned Passwords indisponível: falha aberta (não trava o cadastro)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const v = new PwnedPasswords((async () => {
      throw new Error('rede fora');
    }) as unknown as typeof fetch);
    expect(await v.vazada('qualquer-senha-ficticia')).toBe(false);
    vi.restoreAllMocks();
  });

  it('política: mínimo 10, não igual ao e-mail, não comum', async () => {
    const lista = new ListaLocalSenhas();
    expect(await avaliarSenha('curta', 'a@b.exemplo', lista)).toBe('curta');
    expect(await avaliarSenha('ana.teste@x.exemplo', 'ana.teste@x.exemplo', lista)).toBe('igual_email');
    expect(await avaliarSenha('qwertyuiop', 'a@b.exemplo', lista)).toBe('vazada');
    expect(await avaliarSenha('Cavalo-Bateria-Grampo-42', 'a@b.exemplo', lista)).toBeNull();
  });
});

describe('configuração', () => {
  const base = { JWT_SEGREDO: 'x'.repeat(40), CRM_CHAVE_CIFRA: Buffer.alloc(32, 1).toString('base64'), CRM_CHAVE_HASH: Buffer.alloc(32, 2).toString('base64') };

  it('sem chaves a API não sobe', () => {
    expect(() => lerConfig({})).toThrow(/JWT_SEGREDO|CRM_CHAVE/);
  });

  it('placeholder do .env.example copiado sem trocar é recusado (mesmo com 32+ caracteres)', () => {
    expect(() => lerConfig({ ...base, JWT_SEGREDO: '<gere-um-valor-aleatorio-com-32+-caracteres>' })).toThrow(/placeholder/);
    expect(() => lerConfig({ ...base, CRM_CHAVE_HASH: '<gere-32-bytes-em-base64>' })).toThrow(/placeholder/);
  });

  it('chave curta é recusada', () => {
    expect(() => lerConfig({ ...base, CRM_CHAVE_CIFRA: Buffer.alloc(16).toString('base64') })).toThrow(/32 bytes/);
  });

  it('em produção: chaves de exemplo e cookie inseguro são recusados', () => {
    expect(() => lerConfig({ ...base, NODE_ENV: 'production', CRM_CHAVE_CIFRA: 'ZGV2LXNvbWVudGUtbmFvLXVzZS1lbS1wcm9kdWNhby0xMjM=' })).toThrow(/exemplo/);
    expect(() => lerConfig({ ...base, NODE_ENV: 'production', COOKIE_INSEGURO: '1' })).toThrow(/COOKIE_INSEGURO/);
  });
});

describe('OpenAPI', () => {
  it('gera o documento a partir dos esquemas zod e cobre as rotas da fase', async () => {
    const { gerarOpenApi } = await import('../src/openapi/openapi.module.js');
    const doc = gerarOpenApi();
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).length).toBeGreaterThanOrEqual(25);
    const corpo = (doc.paths['/v1/auth/cadastro']!.post!.requestBody as { content: Record<string, { schema: { properties: object } }> }).content['application/json']!;
    expect(Object.keys(corpo.schema.properties)).toEqual(['empresa', 'responsavel', 'aceites']);
    expect(JSON.stringify(doc)).not.toMatch(/credenciais_cifradas|senha_hash/);
  });
});

describe('redação de log', () => {
  it('mascara CPF e CNPJ soltos em texto', () => {
    expect(redigir('cliente 123.456.789-09 e 12345678909; empresa 11.222.333/0001-81')).toBe('cliente ***.456.789-** e ***.456.789-**; empresa **.222.333/0001-**');
  });
});

describe('canais das sementes (item 10): só o que está nas fichas de marca', () => {
  it('cada canal é válido, tem como fonte um PDF existente em referencias/brandbooks e só credor com ficha tem canal', async () => {
    const { existsSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const { CanalEntrada } = await import('@crm/contracts');
    const { CANAIS_SEMENTE, sementesCredor } = await import('../src/marcas/sementes.js');
    const pasta = fileURLToPath(new URL('../../../referencias/brandbooks/', import.meta.url));
    const chaves = sementesCredor().map((s) => s.semente.slice('credor:'.length));
    expect(Object.keys(CANAIS_SEMENTE).every((k) => chaves.includes(k))).toBe(true);
    expect(CANAIS_SEMENTE.twcapital).toBeUndefined();
    for (const canais of Object.values(CANAIS_SEMENTE)) {
      for (const c of canais) {
        expect(CanalEntrada.safeParse({ ...c, validoDe: '2026-11-29' }).success).toBe(true);
        for (const arquivo of c.fonte.split(', ')) {
          expect(arquivo).toMatch(/\.pdf$/);
          // A pasta referencias/ pode não estar no checkout do CI; quando está, o arquivo precisa existir.
          if (existsSync(pasta)) expect(existsSync(`${pasta}${arquivo}`)).toBe(true);
        }
      }
    }
  });
});
