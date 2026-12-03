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
} from '@nestjs/common';
import {
  AprovarFraseologia,
  EditarFraseologia,
  Fase,
  GerarFraseologia,
  NovaFraseologia,
  Objetivo,
  ReprovarFraseologia,
  StatusFraseologia,
  SugerirCodigo,
  TipoAcao,
  ValidarFraseologia,
} from '@crm/contracts';
import { z } from 'zod';
import { Ip, Requer, Sessao, ValidacaoZod, type SessaoAtual } from '../comum/http.js';
import { FraseologiaService } from './fraseologia.service.js';

const uuid = new ParseUUIDPipe();
const Filtros = z.object({
  brandKitId: z.uuid().optional(),
  tipo: TipoAcao.optional(),
  objetivo: Objetivo.optional(),
  status: StatusFraseologia.optional(),
  fase: Fase.optional(),
  busca: z.string().trim().max(80).optional(),
  /** 1 = última versão aprovada de cada código (escolha de texto na Ação). */
  vigentes: z
    .enum(['0', '1'])
    .optional()
    .transform((v) => v === '1'),
});

@Controller('v1/fraseologias')
export class FraseologiaController {
  constructor(@Inject(FraseologiaService) private readonly fraseologia: FraseologiaService) {}

  @Post('gerar')
  @Requer('criar_acao')
  @HttpCode(200)
  gerar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(GerarFraseologia)) d: z.output<typeof GerarFraseologia>,
    @Ip() ip: string | null,
  ) {
    return this.fraseologia.gerar(s, d, ip);
  }

  @Post('validar')
  @Requer('ver')
  @HttpCode(200)
  validar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(ValidarFraseologia)) d: z.output<typeof ValidarFraseologia>,
  ) {
    return this.fraseologia.validar(s, d);
  }

  @Get('codigo-sugerido')
  @Requer('criar_acao')
  codigo(@Sessao() s: SessaoAtual, @Query(new ValidacaoZod(SugerirCodigo)) q: z.output<typeof SugerirCodigo>) {
    return this.fraseologia.sugerirCodigo(s, q.etapa ?? q.objetivo!, q.brandKitId ?? null);
  }

  @Get()
  @Requer('ver')
  listar(@Sessao() s: SessaoAtual, @Query(new ValidacaoZod(Filtros)) f: z.output<typeof Filtros>) {
    return this.fraseologia.listar(s, f);
  }

  @Post()
  @Requer('criar_acao')
  @HttpCode(201)
  criar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(NovaFraseologia)) d: z.output<typeof NovaFraseologia>,
    @Ip() ip: string | null,
  ) {
    return this.fraseologia.criar(s, d, ip);
  }

  @Get(':id')
  @Requer('ver')
  obter(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string) {
    return this.fraseologia.obter(s, id);
  }

  @Put(':id')
  @Requer('criar_acao')
  editar(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(EditarFraseologia)) d: z.output<typeof EditarFraseologia>,
    @Ip() ip: string | null,
  ) {
    return this.fraseologia.editar(s, id, d.texto, ip);
  }

  @Post(':id/enviar')
  @Requer('criar_acao')
  @HttpCode(200)
  enviar(@Sessao() s: SessaoAtual, @Param('id', uuid) id: string, @Ip() ip: string | null) {
    return this.fraseologia.enviar(s, id, ip);
  }

  @Post(':id/aprovar')
  @Requer('aprovar')
  @HttpCode(200)
  aprovar(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(AprovarFraseologia)) d: z.output<typeof AprovarFraseologia>,
    @Ip() ip: string | null,
  ) {
    return this.fraseologia.aprovar(s, id, d.justificativa, ip);
  }

  @Post(':id/reprovar')
  @Requer('aprovar')
  @HttpCode(200)
  reprovar(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(ReprovarFraseologia)) d: z.output<typeof ReprovarFraseologia>,
    @Ip() ip: string | null,
  ) {
    return this.fraseologia.reprovar(s, id, d.comentario, ip);
  }
}
