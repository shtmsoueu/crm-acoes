import { Body, Controller, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {} from 'multer';
import { AutorizacaoEntrada, BrandKitEntrada, CanalEntrada, OfertaEntrada, RegrasVerbais } from '@crm/contracts';
import { z } from 'zod';
import { ErroApi, HttpStatus, Ip, Requer, Sessao, ValidacaoZod, type SessaoAtual } from '../comum/http.js';
import { MarcasService, TAMANHO_MAXIMO_LOGO, VARIANTES_LOGO, type VarianteLogo } from './marcas.service.js';

const uuid = new ParseUUIDPipe();
const Variante = z.object({ variante: z.enum(VARIANTES_LOGO) });

function variante(v: string): VarianteLogo {
  const r = Variante.safeParse({ variante: v });
  if (!r.success) throw new ErroApi(HttpStatus.BAD_REQUEST, 'variante_invalida', `Variante de logo: ${VARIANTES_LOGO.join(', ')}.`);
  return r.data.variante;
}

@Controller('v1/marcas')
export class MarcasController {
  constructor(@Inject(MarcasService) private readonly marcas: MarcasService) {}

  @Get()
  @Requer('ver')
  listar(@Sessao() s: SessaoAtual, @Query('arquivados') arquivados?: string) {
    return this.marcas.listar(s, arquivados === '1');
  }

  @Post()
  @Requer('marcas')
  @HttpCode(201)
  criar(@Sessao() s: SessaoAtual, @Body(new ValidacaoZod(BrandKitEntrada)) d: z.output<typeof BrandKitEntrada>, @Ip() ip: string | null) {
    return this.marcas.criar(s, d, ip);
  }

  @Get(':id')
  @Requer('ver')
  obter(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.marcas.obter(s, id);
  }

  @Put(':id')
  @Requer('marcas')
  atualizar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(BrandKitEntrada)) d: z.output<typeof BrandKitEntrada>, @Ip() ip: string | null) {
    return this.marcas.atualizar(s, id, d, ip);
  }

  @Post(':id/arquivar')
  @Requer('marcas')
  @HttpCode(204)
  async arquivar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    await this.marcas.arquivar(s, id, ip);
  }

  @Get(':id/exportacao')
  @Requer('ver')
  exportacao(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.marcas.exportacao(s, id);
  }

  // ---- Autorização (doc 03 §2) ----

  @Post(':id/autorizacoes')
  @Requer('marcas')
  @HttpCode(201)
  autorizar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(AutorizacaoEntrada)) a: z.output<typeof AutorizacaoEntrada>, @Ip() ip: string | null) {
    return this.marcas.adicionarAutorizacao(s, id, a, ip);
  }

  @Post(':id/autorizacoes/:aut/revogar')
  @Requer('marcas')
  @HttpCode(200)
  revogar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('aut', uuid) aut: string, @Ip() ip: string | null) {
    return this.marcas.revogarAutorizacao(s, id, aut, ip);
  }

  // ---- Regras verbais (DF-04), ofertas e canais (DF-03) ----

  @Put(':id/regras-verbais')
  @Requer('marcas')
  regras(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(RegrasVerbais)) d: z.output<typeof RegrasVerbais>, @Ip() ip: string | null) {
    return this.marcas.substituirRegras(s, id, d.itens, ip);
  }

  @Post(':id/ofertas')
  @Requer('marcas')
  @HttpCode(201)
  oferta(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(OfertaEntrada)) o: z.output<typeof OfertaEntrada>, @Ip() ip: string | null) {
    return this.marcas.adicionarOferta(s, id, o, ip);
  }

  @Post(':id/ofertas/:oferta/encerrar')
  @Requer('marcas')
  @HttpCode(200)
  encerrarOferta(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('oferta', uuid) oferta: string, @Ip() ip: string | null) {
    return this.marcas.encerrarOferta(s, id, oferta, ip);
  }

  @Post(':id/canais')
  @Requer('marcas')
  @HttpCode(201)
  canal(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Body(new ValidacaoZod(CanalEntrada)) x: z.output<typeof CanalEntrada>, @Ip() ip: string | null) {
    return this.marcas.adicionarCanal(s, id, x, ip);
  }

  @Post(':id/canais/:canal/encerrar')
  @Requer('marcas')
  @HttpCode(200)
  encerrarCanal(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('canal', uuid) canal: string, @Ip() ip: string | null) {
    return this.marcas.encerrarCanal(s, id, canal, ip);
  }

  @Post(':id/canais/:canal/conferir')
  @Requer('marcas')
  @HttpCode(200)
  conferirCanal(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('canal', uuid) canal: string, @Ip() ip: string | null) {
    return this.marcas.conferirCanal(s, id, canal, ip);
  }

  // ---- Logo (DT-06, DC-03) ----

  @Post(':id/logos/:variante')
  @Requer('marcas')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('arquivo', { limits: { fileSize: TAMANHO_MAXIMO_LOGO, files: 1 } }))
  enviarLogo(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('variante') v: string, @UploadedFile() arquivo: Express.Multer.File | undefined, @Ip() ip: string | null) {
    if (!arquivo) throw new ErroApi(HttpStatus.BAD_REQUEST, 'arquivo_ausente', 'Envie o arquivo do logo (PNG).');
    return this.marcas.enviarLogo(s, id, variante(v), arquivo.buffer, ip);
  }

  @Get(':id/logos/:variante')
  @Requer('ver')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Security-Policy', "default-src 'none'")
  async lerLogo(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Param('variante') v: string) {
    return new StreamableFile(await this.marcas.lerLogo(s, id, variante(v)), { type: 'image/png' });
  }
}
