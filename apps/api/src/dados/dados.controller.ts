import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {} from 'multer';
import { ConexaoBdEntrada, CriarSegmento, ExecutarSegmento, NovaVersaoSegmento, ValidarSql, type ResultadoValidacaoSql } from '@crm/contracts';
import { validarSql } from '@crm/sql-guard';
import { z } from 'zod';
import { ErroApi, HttpStatus, Ip, Requer, Sessao, ValidacaoZod, type SessaoAtual } from '../comum/http.js';
import { TAMANHO_MAXIMO_ARQUIVO } from './conectores/arquivo.js';
import { JobsService } from '../jobs/jobs.service.js';
import { DadosService } from './dados.service.js';

export const AtualizarConexao = ConexaoBdEntrada.extend({ senha: z.string().max(512).optional() });
export const NomeArquivo = z.object({ nome: z.string().trim().min(2).max(80) });
export const BancosOrigem = z.object({
  itens: z
    .array(z.object({ codigo: z.string().trim().min(1).max(40), nome: z.string().trim().min(1).max(80), exibirNome: z.boolean() }))
    .max(500),
});
export const NovaSupressao = z.object({ tipo: z.enum(['documento', 'telefone', 'email']), valor: z.string().trim().min(3).max(254), motivo: z.string().trim().min(2).max(120) });
const uuid = new ParseUUIDPipe();

@Controller('v1')
export class DadosController {
  constructor(
    @Inject(DadosService) private readonly dados: DadosService,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  // ---- Conexões ----------------------------------------------------------

  @Get('conexoes')
  @Requer('ver')
  listarConexoes(@Sessao() s: SessaoAtual) {
    return this.dados.listarConexoes(s);
  }

  @Post('conexoes')
  @Requer('conexoes_bd')
  @HttpCode(201)
  criarConexao(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(ConexaoBdEntrada)) d: ConexaoBdEntrada, @Ip() ip: string | null) {
    return this.dados.criarConexao(s, d, ip);
  }

  @Put('conexoes/:id')
  @Requer('conexoes_bd')
  atualizarConexao(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(AtualizarConexao)) d: z.infer<typeof AtualizarConexao>, @Ip() ip: string | null) {
    return this.dados.atualizarConexao(s, id, d, ip);
  }

  @Post('conexoes/arquivo')
  @Requer('conexoes_bd')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('arquivo', { limits: { fileSize: TAMANHO_MAXIMO_ARQUIVO, files: 1 } }))
  enviarArquivo(
    @Sessao() s: SessaoAtual,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @Body(new ValidacaoZod(NomeArquivo)) { nome }: z.infer<typeof NomeArquivo>,
    @Ip() ip: string | null,
  ) {
    if (!arquivo) throw new ErroApi(HttpStatus.BAD_REQUEST, 'arquivo_ausente', 'Envie um arquivo CSV ou XLSX.');
    return this.dados.enviarArquivo(s, nome, arquivo, ip);
  }

  @Post('conexoes/:id/testar')
  @Requer('conexoes_bd')
  @HttpCode(200)
  testar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    return this.dados.testarConexao(s, id, ip);
  }

  @Delete('conexoes/:id')
  @Requer('conexoes_bd')
  @HttpCode(204)
  async remover(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    await this.dados.removerConexao(s, id, ip);
  }

  // ---- SQL ---------------------------------------------------------------

  @Post('sql/validar')
  @Requer('criar_acao')
  @HttpCode(200)
  validar(@Body(new ValidacaoZod(ValidarSql)) d: z.infer<typeof ValidarSql>): ResultadoValidacaoSql {
    return validarSql(d.sql, d.dialeto);
  }

  // ---- Segmentos ---------------------------------------------------------

  @Get('segmentos')
  @Requer('ver')
  listarSegmentos(@Sessao() s: SessaoAtual) {
    return this.dados.listarSegmentos(s);
  }

  @Post('segmentos')
  @Requer('criar_acao')
  @HttpCode(201)
  criarSegmento(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(CriarSegmento)) d: z.infer<typeof CriarSegmento>, @Ip() ip: string | null) {
    return this.dados.criarSegmento(s, d, ip);
  }

  @Get('segmentos/:id')
  @Requer('ver')
  obterSegmento(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.dados.obterSegmento(s, id);
  }

  @Post('segmentos/:id/versoes')
  @Requer('criar_acao')
  @HttpCode(201)
  novaVersao(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(NovaVersaoSegmento)) d: z.infer<typeof NovaVersaoSegmento>, @Ip() ip: string | null) {
    return this.dados.novaVersao(s, id, d, ip);
  }

  @Post('segmentos/:id/previa')
  @Requer('criar_acao')
  @HttpCode(200)
  previa(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(ExecutarSegmento)) d: z.infer<typeof ExecutarSegmento>, @Ip() ip: string | null) {
    return this.dados.previa(s, id, d, ip);
  }

  /** O snapshot roda no worker: devolve o job (202) e a tela acompanha o progresso em GET /v1/jobs/:id. */
  @Post('segmentos/:id/snapshots')
  @Requer('criar_acao')
  @HttpCode(202)
  snapshot(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(ExecutarSegmento)) d: z.infer<typeof ExecutarSegmento>, @Ip() ip: string | null) {
    return this.jobs.enfileirar(s, 'snapshot', { segmentoId: id, parametros: d.parametros, versao: d.versao }, { segmentoId: id }, (c) =>
      this.dados.validarPedidoSnapshot(c, s, id, d.versao, null, ip),
    );
  }

  @Get('segmentos/:id/snapshots')
  @Requer('ver')
  listarSnapshots(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.dados.listarSnapshots(s, id);
  }

  @Get('snapshots/:id')
  @Requer('ver')
  obterSnapshot(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.dados.obterSnapshot(s, id);
  }

  // ---- Banco de origem (DF-08) e supressões ------------------------------

  @Get('bancos-origem')
  @Requer('ver')
  listarBancos(@Sessao() s: SessaoAtual) {
    return this.dados.listarBancosOrigem(s);
  }

  @Put('bancos-origem')
  @Requer('conexoes_bd')
  substituirBancos(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(BancosOrigem)) d: z.infer<typeof BancosOrigem>, @Ip() ip: string | null) {
    return this.dados.substituirBancosOrigem(s, d.itens, ip);
  }

  @Get('supressoes')
  @Requer('conexoes_bd')
  listarSupressoes(@Sessao() s: SessaoAtual) {
    return this.dados.listarSupressoes(s);
  }

  @Post('supressoes')
  @Requer('conexoes_bd')
  @HttpCode(201)
  adicionarSupressao(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(NovaSupressao)) d: z.infer<typeof NovaSupressao>, @Ip() ip: string | null) {
    return this.dados.adicionarSupressao(s, d, ip);
  }

  @Delete('supressoes/:id')
  @Requer('conexoes_bd')
  @HttpCode(204)
  async removerSupressao(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    await this.dados.removerSupressao(s, id, ip);
  }
}
