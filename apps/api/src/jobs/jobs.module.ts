import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { CONFIG } from '../comum/infra.module.js';
import type { Config } from '../config.js';
import { DespachoBanco, DespachoBullMq, type DespachoJobs } from './despacho.js';
import { JobsController } from './jobs.controller.js';
import { DESPACHO_JOBS, JobsService } from './jobs.service.js';

@Global()
@Module({
  controllers: [JobsController],
  providers: [
    JobsService,
    {
      provide: DESPACHO_JOBS,
      inject: [CONFIG],
      useFactory: async (c: Config): Promise<DespachoJobs> =>
        c.REDIS_URL ? DespachoBullMq.criar(c.REDIS_URL) : new DespachoBanco(),
    },
  ],
  exports: [JobsService],
})
export class JobsModule implements OnApplicationShutdown {
  constructor(@Inject(DESPACHO_JOBS) private readonly despacho: DespachoJobs) {}
  async onApplicationShutdown(): Promise<void> {
    await this.despacho.fechar();
  }
}
