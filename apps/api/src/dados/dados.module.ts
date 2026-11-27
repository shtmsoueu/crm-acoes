import { Module } from '@nestjs/common';
import { DadosController } from './dados.controller.js';
import { DadosService } from './dados.service.js';

@Module({ controllers: [DadosController], providers: [DadosService] })
export class DadosModule {}
