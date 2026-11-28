import { DOCUMENTOS_LEGAIS, MENSAGENS_AUTH } from '@crm/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { minutosBloqueio } from '../src/auth/auth.service.js';
import { cabecalhoCookie, cnpjFicticio, cookies, criarApp, CSRF, emailUnico, ipFicticio, novaEmpresa, SENHA, tokenDoEmail, type Contexto } from './ajuda.js';

let ctx: Contexto;
beforeAll(async () => {
  ctx = await criarApp();
});
afterAll(async () => {
  await ctx?.fechar();
});

const cadastro = (email: string, cnpj = cnpjFicticio(), senha = SENHA) => ({
  empresa: { razaoSocial: 'Cobrancas Ficticias Ltda', nomeFantasia: 'Cobra Ficticia', cnpj },
  responsavel: { nome: 'Rui Responsavel Ficticio', email, senha },
  aceites: { termos_uso: true, politica_privacidade: true, dpa: true },
});

const acoesAuditadas = async (tenantId: string) =>
  (await ctx.admin.query<{ acao: string }>('SELECT acao FROM audit_logs WHERE tenant_id = $1 ORDER BY id', [tenantId])).rows.map((r) => r.acao);

describe('cadastro da empresa (doc 01 §2.1)', () => {
  it('CNPJ com dígito errado é recusado antes de tocar o banco', async () => {
    const valido = cnpjFicticio();
    const errado = valido.slice(0, 13) + String((Number(valido[13]) + 1) % 10);
    const r = await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(emailUnico('x'), errado)).expect(400);
    expect(r.body.erro.detalhes).toContainEqual(expect.objectContaining({ campo: 'empresa.cnpj' }));
  });

  it('exige os três aceites', async () => {
    const corpo = { ...cadastro(emailUnico('x')), aceites: { termos_uso: true, politica_privacidade: true, dpa: false } };
    await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(corpo).expect(400);
  });

  it.each([
    ['curta', 'Curta1!'],
    ['vazada (lista local)', 'senha123456'],
  ])('senha %s é recusada', async (_c, senha) => {
    const r = await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(emailUnico('x'), cnpjFicticio(), senha)).expect(400);
    expect(r.body.erro.codigo).toMatch(/validacao|senha_/);
  });

  it('cria tenant + Owner pendente, registra aceites com versão/data/IP, audita e manda confirmação', async () => {
    const email = emailUnico('novo');
    await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', '203.0.113.7').send(cadastro(email)).expect(201);
    const u = (await ctx.admin.query('SELECT id, tenant_id, papel, status, senha_hash, email_confirmado_em FROM users WHERE email = $1', [email])).rows[0];
    expect(u).toMatchObject({ papel: 'owner', status: 'pendente', email_confirmado_em: null });
    expect(u.senha_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const aceites = (await ctx.admin.query('SELECT documento, versao, host(ip) AS ip, aceito_em FROM legal_acceptances WHERE user_id = $1 ORDER BY documento', [u.id])).rows;
    expect(aceites.map((a) => [a.documento, a.versao, a.ip])).toEqual([
      ['dpa', DOCUMENTOS_LEGAIS.dpa, '203.0.113.7'],
      ['politica_privacidade', DOCUMENTOS_LEGAIS.politica_privacidade, '203.0.113.7'],
      ['termos_uso', DOCUMENTOS_LEGAIS.termos_uso, '203.0.113.7'],
    ]);
    expect(aceites.every((a) => a.aceito_em instanceof Date)).toBe(true);
    expect(await acoesAuditadas(u.tenant_id)).toContain('empresa.cadastrada');
    expect(tokenDoEmail(ctx.caixa, email)).toBeTruthy();
  });

  it('CNPJ e e-mail repetidos dão 409 com mensagem clara', async () => {
    const email = emailUnico('dup');
    const cnpj = cnpjFicticio();
    await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(email, cnpj)).expect(201);
    expect((await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(emailUnico('outro'), cnpj)).expect(409)).body.erro.codigo).toBe('cnpj_em_uso');
    expect((await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(email)).expect(409)).body.erro.codigo).toBe('email_em_uso');
  });
});

describe('confirmação de e-mail obrigatória antes do primeiro login', () => {
  it('login antes de confirmar → 403; link confirma uma única vez; depois entra', async () => {
    const email = emailUnico('conf');
    await ctx.http().post('/v1/auth/cadastro').set(CSRF).set('X-Forwarded-For', ipFicticio()).send(cadastro(email)).expect(201);
    const r = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email, senha: SENHA }).expect(403);
    expect(r.body.erro).toMatchObject({ codigo: 'email_nao_confirmado', mensagem: MENSAGENS_AUTH.emailNaoConfirmado });
    const token = tokenDoEmail(ctx.caixa, email); // reenviado no login
    await ctx.http().post('/v1/auth/confirmar-email').set(CSRF).send({ token }).expect(200);
    await ctx.http().post('/v1/auth/confirmar-email').set(CSRF).send({ token }).expect(400);
    await ctx.http().post('/v1/auth/login').set(CSRF).send({ email, senha: SENHA }).expect(200);
  });
});

describe('login e sessão (doc 01 §2.2)', () => {
  it('cookies HttpOnly + Secure + SameSite=Strict; /eu devolve o Owner; login auditado', async () => {
    const conta = await novaEmpresa(ctx);
    const login = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: SENHA }).expect(200);
    const c = cookies(login);
    const acesso = c.find((x) => x.startsWith('crm_acesso='))!;
    const renovar = c.find((x) => x.startsWith('crm_renovar='))!;
    for (const k of [acesso, renovar]) {
      expect(k).toMatch(/HttpOnly/i);
      expect(k).toMatch(/Secure/i);
      expect(k).toMatch(/SameSite=Strict/i);
    }
    expect(renovar).toMatch(/Path=\/v1\/auth/);
    const eu = await ctx.http().get('/v1/auth/eu').set('Cookie', cabecalhoCookie(login)).expect(200);
    expect(eu.body.usuario).toMatchObject({ email: conta.email, papel: 'owner' });
    expect(eu.body.permissoes).toContain('faturamento');
    expect(await acoesAuditadas(conta.tenantId)).toContain('auth.login');
    expect(JSON.stringify(login.body)).not.toMatch(/senha|hash/i);
  });

  it('sem sessão → 401; token adulterado → 401', async () => {
    await ctx.http().get('/v1/auth/eu').expect(401);
    await ctx.http().get('/v1/auth/eu').set('Cookie', 'crm_acesso=eyJhbGciOiJIUzI1NiJ9.e30.x').expect(401);
  });

  it('senha errada e e-mail inexistente dão a MESMA resposta', async () => {
    const conta = await novaEmpresa(ctx);
    const a = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: 'errada-errada-1' }).expect(401);
    const b = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: emailUnico('fantasma'), senha: 'errada-errada-1' }).expect(401);
    expect(a.body).toEqual(b.body);
    expect(a.body.erro.mensagem).toBe(MENSAGENS_AUTH.credenciaisInvalidas);
    expect(await acoesAuditadas(conta.tenantId)).toContain('auth.login_falhou');
  });

  it('bloqueio progressivo: 5 falhas seguidas → 429 mesmo com a senha certa; contador no banco', async () => {
    const conta = await novaEmpresa(ctx);
    for (let i = 0; i < 5; i++) await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: `errada-${i}-xxxx` }).expect(401);
    const r = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: SENHA }).expect(429);
    expect(r.body.erro.mensagem).toBe(MENSAGENS_AUTH.muitasTentativas);
    const u = (await ctx.admin.query('SELECT tentativas_falhas, bloqueado_ate FROM users WHERE email = $1', [conta.email])).rows[0];
    expect(u.tentativas_falhas).toBe(5);
    expect(u.bloqueado_ate.getTime()).toBeGreaterThan(Date.now());
  });

  it('e-mail inexistente também passa a dar 429 depois de 5 falhas (não revela a conta)', async () => {
    const email = emailUnico('fantasma');
    for (let i = 0; i < 5; i++) await ctx.http().post('/v1/auth/login').set(CSRF).send({ email, senha: 'qualquer-coisa' }).expect(401);
    await ctx.http().post('/v1/auth/login').set(CSRF).send({ email, senha: 'qualquer-coisa' }).expect(429);
  });

  it('escala do bloqueio: 1, 2, 4… minutos, teto de 60', () => {
    expect([4, 5, 6, 7, 11, 20].map(minutosBloqueio)).toEqual([0, 1, 2, 4, 60, 60]);
  });

  it('rate limit por IP no login', async () => {
    let ultimo = 0;
    for (let i = 0; i < 31; i++) {
      ultimo = (await ctx.http().post('/v1/auth/login').set(CSRF).set('X-Forwarded-For', '198.51.100.99').send({ email: emailUnico(`ip${i}`), senha: 'x' })).status;
    }
    expect(ultimo).toBe(429);
  });

  it('CSRF: POST sem o cabeçalho X-CRM-Requisicao é recusado', async () => {
    const r = await ctx.http().post('/v1/auth/login').send({ email: 'a@b.exemplo', senha: 'x' }).expect(403);
    expect(r.body.erro.codigo).toBe('csrf');
  });
});

describe('refresh token rotativo', () => {
  it('renovar troca o par; reusar o refresh antigo derruba a família inteira', async () => {
    const conta = await novaEmpresa(ctx);
    const login = await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: SENHA }).expect(200);
    const antigo = cabecalhoCookie(login);
    const r1 = await ctx.http().post('/v1/auth/renovar').set(CSRF).set('Cookie', antigo).expect(200);
    const novo = cabecalhoCookie(r1);
    expect(novo).not.toBe(antigo);
    await ctx.http().get('/v1/auth/eu').set('Cookie', novo).expect(200);

    // Ataque: alguém reusa o refresh antigo.
    await ctx.http().post('/v1/auth/renovar').set(CSRF).set('Cookie', antigo).expect(401);
    await ctx.http().get('/v1/auth/eu').set('Cookie', novo).expect(401);
    await ctx.http().post('/v1/auth/renovar').set(CSRF).set('Cookie', novo).expect(401);
    expect(await acoesAuditadas(conta.tenantId)).toContain('auth.sessao_reuso');
  });

  it('sair revoga a sessão: o access token deixa de valer na hora', async () => {
    const conta = await novaEmpresa(ctx);
    await ctx.http().post('/v1/auth/sair').set(CSRF).set('Cookie', conta.cookie).expect(204);
    await ctx.http().get('/v1/auth/eu').set('Cookie', conta.cookie).expect(401);
    expect(await acoesAuditadas(conta.tenantId)).toContain('auth.logout');
  });
});

describe('recuperação de senha (não revela se o e-mail existe)', () => {
  it('resposta idêntica para e-mail existente e inexistente; só o existente recebe link', async () => {
    const conta = await novaEmpresa(ctx);
    const inexistente = emailUnico('ninguem');
    const a = await ctx.http().post('/v1/auth/recuperar-senha').set(CSRF).send({ email: conta.email }).expect(202);
    const b = await ctx.http().post('/v1/auth/recuperar-senha').set(CSRF).send({ email: inexistente }).expect(202);
    expect(a.body).toEqual(b.body);
    expect(a.body.mensagem).toBe(MENSAGENS_AUTH.recuperacaoEnviada);
    await ctx.auth.aguardarTarefas();
    expect(ctx.caixa.caixa.some((m) => m.para === inexistente)).toBe(false);
    expect(tokenDoEmail(ctx.caixa, conta.email)).toBeTruthy();
  });

  it('token de uso único, 30 min, troca a senha, derruba sessões e audita', async () => {
    const conta = await novaEmpresa(ctx);
    await ctx.http().post('/v1/auth/recuperar-senha').set(CSRF).send({ email: conta.email }).expect(202);
    await ctx.auth.aguardarTarefas();
    const token = tokenDoEmail(ctx.caixa, conta.email);
    const exp = (await ctx.admin.query("SELECT extract(epoch FROM expira_em - criado_em)::float AS validade FROM auth_tokens WHERE tipo = 'redefinir_senha' AND usado_em IS NULL AND user_id = $1", [conta.usuarioId])).rows[0];
    expect(exp.validade).toBeGreaterThan(29 * 60);
    // expira_em vem do relógio do Node e criado_em do now() da transação: tolera frações de segundo.
    expect(exp.validade).toBeLessThanOrEqual(30 * 60 + 1);
    const nova = 'Outra-Senha-Ficticia-99';
    await ctx.http().post('/v1/auth/redefinir-senha').set(CSRF).send({ token, novaSenha: nova }).expect(200);
    await ctx.http().post('/v1/auth/redefinir-senha').set(CSRF).send({ token, novaSenha: 'Mais-Uma-Senha-Ficticia' }).expect(400);
    await ctx.http().get('/v1/auth/eu').set('Cookie', conta.cookie).expect(401);
    await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: SENHA }).expect(401);
    await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: nova }).expect(200);
    expect(await acoesAuditadas(conta.tenantId)).toEqual(expect.arrayContaining(['auth.recuperacao_solicitada', 'auth.senha_redefinida']));
  });

  it('token expirado é recusado', async () => {
    const conta = await novaEmpresa(ctx);
    await ctx.http().post('/v1/auth/recuperar-senha').set(CSRF).send({ email: conta.email }).expect(202);
    await ctx.auth.aguardarTarefas();
    const token = tokenDoEmail(ctx.caixa, conta.email);
    await ctx.admin.query("UPDATE auth_tokens SET expira_em = now() - interval '1 minute' WHERE user_id = $1 AND tipo = 'redefinir_senha'", [conta.usuarioId]);
    const r = await ctx.http().post('/v1/auth/redefinir-senha').set(CSRF).send({ token, novaSenha: 'Outra-Senha-Ficticia-99' }).expect(400);
    expect(r.body.erro.mensagem).toBe(MENSAGENS_AUTH.tokenInvalido);
  });

  it('senha nova fraca não consome o token', async () => {
    const conta = await novaEmpresa(ctx);
    await ctx.http().post('/v1/auth/recuperar-senha').set(CSRF).send({ email: conta.email }).expect(202);
    await ctx.auth.aguardarTarefas();
    const token = tokenDoEmail(ctx.caixa, conta.email);
    await ctx.http().post('/v1/auth/redefinir-senha').set(CSRF).send({ token, novaSenha: '1234567890' }).expect(400);
    await ctx.http().post('/v1/auth/redefinir-senha').set(CSRF).send({ token, novaSenha: 'Outra-Senha-Ficticia-99' }).expect(200);
  });
});

describe('alteração de senha logado', () => {
  it('exige a senha atual; encerra as outras sessões e mantém a atual; audita', async () => {
    const conta = await novaEmpresa(ctx);
    const outra = cabecalhoCookie(await ctx.http().post('/v1/auth/login').set(CSRF).send({ email: conta.email, senha: SENHA }).expect(200));
    await ctx.http().post('/v1/auth/alterar-senha').set(CSRF).set('Cookie', conta.cookie).send({ senhaAtual: 'nao-e-essa-1', novaSenha: 'Nova-Senha-Ficticia-77' }).expect(400);
    await ctx.http().post('/v1/auth/alterar-senha').set(CSRF).set('Cookie', conta.cookie).send({ senhaAtual: SENHA, novaSenha: 'Nova-Senha-Ficticia-77' }).expect(200);
    await ctx.http().get('/v1/auth/eu').set('Cookie', conta.cookie).expect(200);
    await ctx.http().get('/v1/auth/eu').set('Cookie', outra).expect(401);
    expect(await acoesAuditadas(conta.tenantId)).toContain('auth.senha_alterada');
  });
});
