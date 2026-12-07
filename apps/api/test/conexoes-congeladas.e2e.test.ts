// Plano SMS, etapa S0 (docs/14): conexão direta com banco e SQL avançado ficam desligados por padrão.
// O público chega por arquivo, que continua funcionando. Dados 100% fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp, CSRF, novaEmpresa, type Conta, type Contexto } from './ajuda.js';

let ctx: Contexto;
let dono: Conta;
const original = process.env.CONEXOES_DIRETAS;

beforeAll(async () => {
  process.env.CONEXOES_DIRETAS = '0';
  ctx = await criarApp();
  dono = await novaEmpresa(ctx, 'Assessoria Congelada Ficticia');
});
afterAll(async () => {
  await ctx?.fechar();
  process.env.CONEXOES_DIRETAS = original;
});

const post = (rota: string, corpo: object) =>
  ctx.http().post(rota).set(CSRF).set('Cookie', dono.cookie).send(corpo);

describe('conexões diretas congeladas (CONEXOES_DIRETAS desligado)', () => {
  it('criar conexão com banco responde 403 com mensagem que aponta o arquivo', async () => {
    const r = await post('/v1/conexoes', {
      nome: 'Banco Ficticio',
      tipo: 'postgresql',
      host: 'banco.exemplo.invalid',
      porta: 5432,
      banco: 'carteira',
      usuario: 'leitor',
      senha: 'senha-ficticia',
      tls: false,
    }).expect(403);
    expect(r.body.erro.codigo).toBe('conexao_direta_desligada');
    expect(r.body.erro.mensagem).toMatch(/arquivo/);
  });

  it('validar SQL avançado responde 403', async () => {
    await post('/v1/sql/validar', { sql: 'SELECT a FROM t', dialeto: 'postgresql' }).expect(403);
  });

  it('enviar o público por arquivo continua funcionando', async () => {
    const csv = 'cpf;nome;telefone;dias_atraso\n52998224725;Maria Ficticia;11987654321;10\n';
    await ctx
      .http()
      .post('/v1/conexoes/arquivo')
      .set(CSRF)
      .set('Cookie', dono.cookie)
      .field('nome', 'Carteira Ficticia')
      .attach('arquivo', Buffer.from(csv, 'utf8'), 'carteira.csv')
      .expect(201);
  });
});
