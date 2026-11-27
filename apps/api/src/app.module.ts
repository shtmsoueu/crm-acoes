import { Module } from '@nestjs/common';
import { BancoModule } from './db/banco.module.js';
import { HealthModule } from './health/health.module.js';

@Module({ imports: [BancoModule, HealthModule] })
export class AppModule {}
