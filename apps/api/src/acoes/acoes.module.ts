import { Module } from '@nestjs/common';
import { DadosModule } from '../dados/dados.module.js';
import { AcoesController } from './acoes.controller.js';
import { AcoesService } from './acoes.service.js';

@Module({ imports: [DadosModule], controllers: [AcoesController], providers: [AcoesService] })
export class AcoesModule {}
