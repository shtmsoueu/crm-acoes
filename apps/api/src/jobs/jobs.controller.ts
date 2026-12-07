import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { Requer, Sessao, type SessaoAtual } from '../comum/http.js';
import { JobsService } from './jobs.service.js';

@Controller('v1/jobs')
export class JobsController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  /** Progresso para a tela (a web consulta a cada segundo enquanto o job anda). */
  @Get(':id')
  @Requer('ver')
  obter(@Sessao() s: SessaoAtual, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.jobs.obter(s, id);
  }
}
