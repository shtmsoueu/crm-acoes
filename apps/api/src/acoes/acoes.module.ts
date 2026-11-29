import { Module } from '@nestjs/common';
import { DadosModule } from '../dados/dados.module.js';
import { AcoesController } from './acoes.controller.js';
import { AcoesService } from './acoes.service.js';
import { KolmeyaController, KolmeyaService } from './kolmeya.controller.js';

@Module({
  imports: [DadosModule],
  controllers: [AcoesController, KolmeyaController],
  providers: [AcoesService, KolmeyaService],
})
export class AcoesModule {}
