import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {} from 'multer';
import { AcaoEntrada, ExecutarSegmento, PerfilExportacaoEntrada } from '@crm/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ErroApi,
  HttpStatus,
  Ip,
  Publico,
  Requer,
  Sessao,
  ValidacaoZod,
  type SessaoAtual,
} from '../comum/http.js';
import { TAMANHO_MAXIMO_ARQUIVO } from '../dados/conectores/arquivo.js';
import { AcoesService } from './acoes.service.js';

const uuid = new ParseUUIDPipe();
const MapeamentoForm = z.object({
  colunaTelefone: z.string().trim().max(128).optional(),
  colunaStatus: z.string().trim().max(128).optional(),
  colunaResposta: z.string().trim().max(128).optional(),
});

@Controller('v1')
export class AcoesController {
  constructor(@Inject(AcoesService) private readonly acoes: AcoesService) {}

  // ---- Ação ---------------------------------------------------------------

  @Get('acoes')
  @Requer('ver')
  listar(@Sessao() s: SessaoAtual, @Query('arquivadas') arquivadas?: string) {
    return this.acoes.listar(s, arquivadas === '1');
  }

  @Post('acoes')
  @Requer('criar_acao')
  @HttpCode(201)
  criar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(AcaoEntrada)) d: z.output<typeof AcaoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.acoes.criar(s, d, ip);
  }

  @Get('acoes/:id')
  @Requer('ver')
  obter(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.acoes.obter(s, id);
  }

  @Put('acoes/:id')
  @Requer('criar_acao')
  atualizar(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(AcaoEntrada)) d: z.output<typeof AcaoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.acoes.atualizar(s, id, d, ip);
  }

  @Post('acoes/:id/arquivar')
  @Requer('criar_acao')
  @HttpCode(204)
  async arquivar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    await this.acoes.arquivar(s, id, ip);
  }

  // ---- Jobs (worker): devolvem o job para a tela acompanhar --------------

  @Post('acoes/:id/snapshot')
  @Requer('criar_acao')
  @HttpCode(202)
  snapshot(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(ExecutarSegmento)) d: z.output<typeof ExecutarSegmento>,
    @Ip() ip: string | null,
  ) {
    return this.acoes.pedirSnapshot(s, id, d, ip);
  }

  @Post('acoes/:id/qualidade')
  @Requer('criar_acao')
  @HttpCode(202)
  qualidade(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.acoes.pedirQualidade(s, id);
  }

  @Post('acoes/:id/exportacoes')
  @Requer('exportar')
  @HttpCode(202)
  exportar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    return this.acoes.pedirExportacao(s, id, ip);
  }

  @Post('acoes/:id/retornos')
  @Requer('criar_acao')
  @HttpCode(202)
  @UseInterceptors(FileInterceptor('arquivo', { limits: { fileSize: TAMANHO_MAXIMO_ARQUIVO, files: 1 } }))
  retorno(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @Body(new ValidacaoZod(MapeamentoForm)) m: z.infer<typeof MapeamentoForm>,
    @Ip() ip: string | null,
  ) {
    if (!arquivo)
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'arquivo_ausente',
        'Envie o arquivo de retorno (CSV ou XLSX).',
      );
    return this.acoes.enviarRetorno(s, id, arquivo, m, ip);
  }

  // ---- Exportação: manifesto e links ------------------------------------

  @Get('exportacoes/:id')
  @Requer('ver')
  exportacao(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.acoes.obterExportacao(s, id);
  }

  @Post('exportacoes/:id/links')
  @Requer('exportar')
  @HttpCode(200)
  links(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    return this.acoes.gerarLinks(s, id, ip);
  }

  /** URL assinada: sem sessão, validada por HMAC e expiração. */
  @Publico()
  @Get('arquivos/:tenant/:id/:arquivo')
  async baixar(
    @Param('tenant', uuid) tenant: string,
    @Param('id', uuid) id: string,
    @Param('arquivo') arquivo: string,
    @Query('expira') expira: string,
    @Query('assinatura') assinatura: string,
    @Ip() ip: string | null,
    @Res() res: Response,
  ) {
    const a = await this.acoes.baixar(tenant, id, arquivo, Number(expira), String(assinatura ?? ''), ip);
    res.setHeader('Content-Type', `text/csv; charset=${a.codificacao}`);
    res.setHeader('Content-Disposition', `attachment; filename="${a.nome.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.conteudo);
  }

  // ---- Perfis de exportação ---------------------------------------------

  @Get('perfis-exportacao')
  @Requer('ver')
  perfis(@Sessao() s: SessaoAtual) {
    return this.acoes.listarPerfis(s);
  }

  @Post('perfis-exportacao')
  @Requer('exportar')
  @HttpCode(201)
  criarPerfil(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(PerfilExportacaoEntrada)) p: z.output<typeof PerfilExportacaoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.acoes.criarPerfil(s, p, ip);
  }

  @Put('perfis-exportacao/:id')
  @Requer('exportar')
  atualizarPerfil(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(PerfilExportacaoEntrada)) p: z.output<typeof PerfilExportacaoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.acoes.atualizarPerfil(s, id, p, ip);
  }

  @Post('perfis-exportacao/:id/arquivar')
  @Requer('exportar')
  @HttpCode(204)
  async arquivarPerfil(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    await this.acoes.arquivarPerfil(s, id, ip);
  }
}
