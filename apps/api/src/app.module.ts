import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AcoesModule } from './acoes/acoes.module.js';
import { AuthModule } from './auth/auth.module.js';
import { FiltroErros } from './comum/http.js';
import { InfraModule } from './comum/infra.module.js';
import { DadosModule } from './dados/dados.module.js';
import { FraseologiaModule } from './fraseologia/fraseologia.module.js';
import { MarcasModule } from './marcas/marcas.module.js';
import { BancoModule } from './db/banco.module.js';
import { HealthModule } from './health/health.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { OpenApiModule } from './openapi/openapi.module.js';

@Module({
  imports: [BancoModule, InfraModule, JobsModule, HealthModule, AuthModule, DadosModule, MarcasModule, FraseologiaModule, AcoesModule, OpenApiModule],
  providers: [{ provide: APP_FILTER, useClass: FiltroErros }],
})
export class AppModule {}
