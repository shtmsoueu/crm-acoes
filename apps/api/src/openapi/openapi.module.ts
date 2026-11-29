// OpenAPI 3.1 gerado a partir dos MESMOS esquemas zod que validam as requisições (sem duplicar contrato).
import {
  AprovarFraseologia,
  AutorizacaoEntrada,
  BrandKitEntrada,
  CanalEntrada,
  EditarFraseologia,
  GerarFraseologia,
  NovaFraseologia,
  OfertaEntrada,
  RegrasVerbais,
  ReprovarFraseologia,
  ValidarFraseologia,
  AlterarSenha,
  AlterarUsuario,
  CadastroEmpresa,
  ConexaoBdEntrada,
  ConexaoPublica,
  ConfirmarEmail,
  CriarSegmento,
  CriarUsuario,
  ExecutarSegmento,
  Login,
  NovaVersaoSegmento,
  RedefinirSenha,
  RespostaLogin,
  ResultadoPreview,
  ResultadoTesteConexao,
  ResultadoValidacaoSql,
  SolicitarRecuperacao,
  UsuarioPublico,
  ValidarSql,
  type Permissao,
} from '@crm/contracts';
import { Controller, Get, Module } from '@nestjs/common';
import { z } from 'zod';
import { Publico } from '../comum/http.js';
import { AtualizarConexao, BancosOrigem, NomeArquivo, NovaSupressao } from '../dados/dados.controller.js';

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Rota {
  metodo: Metodo;
  caminho: string;
  resumo: string;
  tag: string;
  permissao: Permissao | 'publico' | 'sessao';
  corpo?: z.ZodType;
  multipart?: boolean;
  resposta?: z.ZodType;
  status?: number;
}

const A = 'Autenticação';
const ROTAS: Rota[] = [
  { metodo: 'post', caminho: '/v1/auth/cadastro', resumo: 'Cadastra a empresa (CNPJ validado) e o Owner', tag: A, permissao: 'publico', corpo: CadastroEmpresa, status: 201 },
  { metodo: 'post', caminho: '/v1/auth/confirmar-email', resumo: 'Confirma o e-mail pelo token do link', tag: A, permissao: 'publico', corpo: ConfirmarEmail },
  { metodo: 'post', caminho: '/v1/auth/login', resumo: 'Entra com e-mail e senha; grava cookies de sessão', tag: A, permissao: 'publico', corpo: Login, resposta: RespostaLogin },
  { metodo: 'post', caminho: '/v1/auth/renovar', resumo: 'Troca o refresh token (rotativo, detecta reuso)', tag: A, permissao: 'publico' },
  { metodo: 'post', caminho: '/v1/auth/sair', resumo: 'Encerra a sessão atual', tag: A, permissao: 'publico', status: 204 },
  { metodo: 'post', caminho: '/v1/auth/recuperar-senha', resumo: 'Envia link de redefinição (mesma resposta exista ou não o e-mail)', tag: A, permissao: 'publico', corpo: SolicitarRecuperacao, status: 202 },
  { metodo: 'post', caminho: '/v1/auth/redefinir-senha', resumo: 'Define nova senha com token de uso único (30 min)', tag: A, permissao: 'publico', corpo: RedefinirSenha },
  { metodo: 'get', caminho: '/v1/auth/eu', resumo: 'Usuário da sessão e suas permissões', tag: A, permissao: 'sessao' },
  { metodo: 'post', caminho: '/v1/auth/alterar-senha', resumo: 'Altera a senha (encerra as outras sessões)', tag: A, permissao: 'sessao', corpo: AlterarSenha },
  { metodo: 'get', caminho: '/v1/usuarios', resumo: 'Lista usuários do tenant', tag: 'Usuários', permissao: 'usuarios', resposta: z.array(UsuarioPublico) },
  { metodo: 'post', caminho: '/v1/usuarios', resumo: 'Cria usuário (recebe link para definir senha)', tag: 'Usuários', permissao: 'usuarios', corpo: CriarUsuario, resposta: UsuarioPublico, status: 201 },
  { metodo: 'patch', caminho: '/v1/usuarios/{id}', resumo: 'Altera papel, nome ou status', tag: 'Usuários', permissao: 'usuarios', corpo: AlterarUsuario, resposta: UsuarioPublico },
  { metodo: 'get', caminho: '/v1/auditoria', resumo: 'Trilha de auditoria do tenant', tag: 'Usuários', permissao: 'usuarios' },
  { metodo: 'get', caminho: '/v1/conexoes', resumo: 'Lista conexões (credenciais nunca retornam)', tag: 'Dados', permissao: 'ver', resposta: z.array(ConexaoPublica) },
  { metodo: 'post', caminho: '/v1/conexoes', resumo: 'Cria conexão PostgreSQL/SQL Server somente leitura', tag: 'Dados', permissao: 'conexoes_bd', corpo: ConexaoBdEntrada, resposta: ConexaoPublica, status: 201 },
  { metodo: 'put', caminho: '/v1/conexoes/{id}', resumo: 'Edita conexão (senha em branco mantém a atual)', tag: 'Dados', permissao: 'conexoes_bd', corpo: AtualizarConexao, resposta: ConexaoPublica },
  { metodo: 'post', caminho: '/v1/conexoes/arquivo', resumo: 'Envia CSV/XLSX (até 50 MB; campo "arquivo")', tag: 'Dados', permissao: 'conexoes_bd', corpo: NomeArquivo, multipart: true, resposta: ConexaoPublica, status: 201 },
  { metodo: 'post', caminho: '/v1/conexoes/{id}/testar', resumo: 'Testa a conexão e classifica o erro', tag: 'Dados', permissao: 'conexoes_bd', resposta: ResultadoTesteConexao },
  { metodo: 'delete', caminho: '/v1/conexoes/{id}', resumo: 'Desativa a conexão e destrói as credenciais', tag: 'Dados', permissao: 'conexoes_bd', status: 204 },
  { metodo: 'post', caminho: '/v1/sql/validar', resumo: 'Valida SQL por parser (só SELECT/WITH) e lista parâmetros', tag: 'Segmentos', permissao: 'criar_acao', corpo: ValidarSql, resposta: ResultadoValidacaoSql },
  { metodo: 'get', caminho: '/v1/segmentos', resumo: 'Lista segmentos', tag: 'Segmentos', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/segmentos', resumo: 'Cria segmento (versão 1)', tag: 'Segmentos', permissao: 'criar_acao', corpo: CriarSegmento, status: 201 },
  { metodo: 'get', caminho: '/v1/segmentos/{id}', resumo: 'Segmento com histórico de versões', tag: 'Segmentos', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/segmentos/{id}/versoes', resumo: 'Nova versão imutável', tag: 'Segmentos', permissao: 'criar_acao', corpo: NovaVersaoSegmento, status: 201 },
  { metodo: 'post', caminho: '/v1/segmentos/{id}/previa', resumo: 'Contagem, funil e 20 linhas mascaradas', tag: 'Segmentos', permissao: 'criar_acao', corpo: ExecutarSegmento, resposta: ResultadoPreview },
  { metodo: 'post', caminho: '/v1/segmentos/{id}/snapshots', resumo: 'Congela o resultado (snapshot imutável)', tag: 'Segmentos', permissao: 'criar_acao', corpo: ExecutarSegmento, status: 201 },
  { metodo: 'get', caminho: '/v1/segmentos/{id}/snapshots', resumo: 'Snapshots do segmento', tag: 'Segmentos', permissao: 'ver' },
  { metodo: 'get', caminho: '/v1/snapshots/{id}', resumo: 'Snapshot com amostra mascarada', tag: 'Segmentos', permissao: 'ver' },
  { metodo: 'get', caminho: '/v1/bancos-origem', resumo: 'Mapeamento de banco de origem (DF-08)', tag: 'Dados', permissao: 'ver' },
  { metodo: 'put', caminho: '/v1/bancos-origem', resumo: 'Substitui o mapeamento de banco de origem', tag: 'Dados', permissao: 'conexoes_bd', corpo: BancosOrigem },
  { metodo: 'get', caminho: '/v1/supressoes', resumo: 'Lista de supressão (só tipo e motivo; o valor fica apenas como hash)', tag: 'Dados', permissao: 'conexoes_bd' },
  { metodo: 'post', caminho: '/v1/supressoes', resumo: 'Adiciona à lista de supressão', tag: 'Dados', permissao: 'conexoes_bd', corpo: NovaSupressao, status: 201 },
  { metodo: 'delete', caminho: '/v1/supressoes/{id}', resumo: 'Remove da lista de supressão', tag: 'Dados', permissao: 'conexoes_bd', status: 204 },
  { metodo: 'get', caminho: '/v1/marcas', resumo: 'Lista Brand Kits com situação da autorização (pré-carrega os iniciais)', tag: 'Marcas', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/marcas', resumo: 'Cria Brand Kit (Tenant ou Credor)', tag: 'Marcas', permissao: 'marcas', corpo: BrandKitEntrada, status: 201 },
  { metodo: 'get', caminho: '/v1/marcas/{id}', resumo: 'Brand Kit com autorizações, regras verbais, ofertas, canais e logos', tag: 'Marcas', permissao: 'ver' },
  { metodo: 'put', caminho: '/v1/marcas/{id}', resumo: 'Edita Brand Kit', tag: 'Marcas', permissao: 'marcas', corpo: BrandKitEntrada },
  { metodo: 'post', caminho: '/v1/marcas/{id}/arquivar', resumo: 'Arquiva Brand Kit', tag: 'Marcas', permissao: 'marcas', status: 204 },
  { metodo: 'get', caminho: '/v1/marcas/{id}/exportacao', resumo: 'Regra de bloqueio de exportação (autorização vigente)', tag: 'Marcas', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/marcas/{id}/autorizacoes', resumo: 'Registra autorização de uso da marca (contrato e vigência)', tag: 'Marcas', permissao: 'marcas', corpo: AutorizacaoEntrada, status: 201 },
  { metodo: 'post', caminho: '/v1/marcas/{id}/autorizacoes/{aut}/revogar', resumo: 'Revoga autorização', tag: 'Marcas', permissao: 'marcas' },
  { metodo: 'put', caminho: '/v1/marcas/{id}/regras-verbais', resumo: 'Substitui as regras verbais usar/evitar (DF-04)', tag: 'Marcas', permissao: 'marcas', corpo: RegrasVerbais },
  { metodo: 'post', caminho: '/v1/marcas/{id}/ofertas', resumo: 'Cria oferta com fonte e validade (DF-03)', tag: 'Marcas', permissao: 'marcas', corpo: OfertaEntrada, status: 201 },
  { metodo: 'post', caminho: '/v1/marcas/{id}/ofertas/{oferta}/encerrar', resumo: 'Encerra oferta', tag: 'Marcas', permissao: 'marcas' },
  { metodo: 'post', caminho: '/v1/marcas/{id}/canais', resumo: 'Cria canal oficial com fonte e validade', tag: 'Marcas', permissao: 'marcas', corpo: CanalEntrada, status: 201 },
  { metodo: 'post', caminho: '/v1/marcas/{id}/canais/{canal}/encerrar', resumo: 'Encerra canal oficial', tag: 'Marcas', permissao: 'marcas' },
  { metodo: 'post', caminho: '/v1/marcas/{id}/canais/{canal}/conferir', resumo: 'Marca como conferido no site oficial um canal que veio da ficha de marca', tag: 'Marcas', permissao: 'marcas' },
  { metodo: 'post', caminho: '/v1/marcas/{id}/logos/{variante}', resumo: 'Envia logo PNG (até 1 MB; campo "arquivo"), versionado', tag: 'Marcas', permissao: 'marcas', multipart: true, status: 201 },
  { metodo: 'get', caminho: '/v1/marcas/{id}/logos/{variante}', resumo: 'Logo atual (403 sem autorização vigente: DC-03)', tag: 'Marcas', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/fraseologias/gerar', resumo: 'Gera variações de SMS (LLM só com placeholders) já validadas por código', tag: 'Fraseologia', permissao: 'criar_acao', corpo: GerarFraseologia },
  { metodo: 'post', caminho: '/v1/fraseologias/validar', resumo: 'Valida um texto no pior caso, com as regras do Brand Kit', tag: 'Fraseologia', permissao: 'ver', corpo: ValidarFraseologia },
  { metodo: 'get', caminho: '/v1/fraseologias/codigo-sugerido', resumo: 'Próximo código livre da fase (DF-02)', tag: 'Fraseologia', permissao: 'criar_acao' },
  { metodo: 'get', caminho: '/v1/fraseologias', resumo: 'Biblioteca: última versão de cada código, com filtros', tag: 'Fraseologia', permissao: 'ver' },
  { metodo: 'post', caminho: '/v1/fraseologias', resumo: 'Salva rascunho com código obrigatório', tag: 'Fraseologia', permissao: 'criar_acao', corpo: NovaFraseologia, status: 201 },
  { metodo: 'get', caminho: '/v1/fraseologias/{id}', resumo: 'Fraseologia com histórico de versões', tag: 'Fraseologia', permissao: 'ver' },
  { metodo: 'put', caminho: '/v1/fraseologias/{id}', resumo: 'Edita (aprovada vira nova versão)', tag: 'Fraseologia', permissao: 'criar_acao', corpo: EditarFraseologia },
  { metodo: 'post', caminho: '/v1/fraseologias/{id}/enviar', resumo: 'Envia para revisão', tag: 'Fraseologia', permissao: 'criar_acao' },
  { metodo: 'post', caminho: '/v1/fraseologias/{id}/aprovar', resumo: 'Aprova (alerta do validador exige justificativa)', tag: 'Fraseologia', permissao: 'aprovar', corpo: AprovarFraseologia },
  { metodo: 'post', caminho: '/v1/fraseologias/{id}/reprovar', resumo: 'Reprova com comentário', tag: 'Fraseologia', permissao: 'aprovar', corpo: ReprovarFraseologia },
  { metodo: 'get', caminho: '/health', resumo: 'Saúde da API e do banco', tag: 'Infra', permissao: 'publico' },
];

const esquema = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
const ERRO = { $ref: '#/components/responses/Erro' };

export function gerarOpenApi() {
  const paths: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const r of ROTAS) {
    const publico = r.permissao === 'publico';
    const parametros: unknown[] = [];
    if (r.caminho.includes('{id}')) parametros.push({ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
    if (r.metodo !== 'get') parametros.push({ name: 'X-CRM-Requisicao', in: 'header', required: true, schema: { const: '1' }, description: 'Proteção CSRF' });
    const op: Record<string, unknown> = {
      summary: r.resumo,
      tags: [r.tag],
      security: publico ? [] : [{ cookie: [] }, { bearer: [] }],
      responses: {
        [String(r.status ?? 200)]: { description: 'Sucesso', ...(r.resposta ? { content: { 'application/json': { schema: esquema(r.resposta) } } } : {}) },
        '400': ERRO,
        ...(publico ? {} : { '401': ERRO, '403': ERRO }),
      },
    };
    if (!publico && r.permissao !== 'sessao') op['x-permissao'] = r.permissao;
    if (parametros.length) op.parameters = parametros;
    if (r.corpo) {
      const s = esquema(r.corpo);
      op.requestBody = {
        required: true,
        content: r.multipart
          ? { 'multipart/form-data': { schema: { ...s, properties: { ...(s.properties as object), arquivo: { type: 'string', format: 'binary' } } } } }
          : { 'application/json': { schema: s } },
      };
    }
    (paths[r.caminho] ??= {})[r.metodo] = op;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'CRM de Ações — API',
      version: '0.1.0 (Fase 1a)',
      description: 'Todas as rotas respeitam o tenant da sessão (RLS). Erros: { erro: { codigo, mensagem, detalhes } }.',
    },
    paths,
    components: {
      securitySchemes: {
        cookie: { type: 'apiKey', in: 'cookie', name: 'crm_acesso' },
        bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      responses: {
        Erro: {
          description: 'Erro',
          content: {
            'application/json': {
              schema: { type: 'object', properties: { erro: { type: 'object', properties: { codigo: { type: 'string' }, mensagem: { type: 'string' }, detalhes: {} } } } },
            },
          },
        },
      },
    },
  };
}

@Controller()
class OpenApiController {
  private readonly doc = gerarOpenApi();

  @Get('openapi.json')
  @Publico()
  obter() {
    return this.doc;
  }
}

@Module({ controllers: [OpenApiController] })
export class OpenApiModule {}
