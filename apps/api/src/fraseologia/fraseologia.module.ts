import { Logger, Module } from '@nestjs/common';
import { LlmFake, type LlmProvider } from '@crm/fraseologia';
import { CONFIG } from '../comum/infra.module.js';
import type { Config } from '../config.js';
import { MarcasModule } from '../marcas/marcas.module.js';
import { FraseologiaController } from './fraseologia.controller.js';
import { FraseologiaService, LLM } from './fraseologia.service.js';
import { LlmAnthropic } from './llm-anthropic.js';

@Module({
  imports: [MarcasModule],
  controllers: [FraseologiaController],
  providers: [
    FraseologiaService,
    {
      provide: LLM,
      inject: [CONFIG],
      useFactory: (c: Config): LlmProvider => {
        if (c.LLM_PROVEDOR === 'anthropic') return new LlmAnthropic(c.LLM_MODELO);
        if (c.producao) new Logger('Fraseologia').warn('LLM_PROVEDOR=fake em produção: os textos vêm de modelos fixos, não de IA.');
        return new LlmFake();
      },
    },
  ],
})
export class FraseologiaModule {}
