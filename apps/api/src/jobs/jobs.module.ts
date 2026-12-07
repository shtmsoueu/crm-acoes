import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { DespachoBanco, type DespachoJobs } from './despacho.js';
import { JobsController } from './jobs.controller.js';
import { DESPACHO_JOBS, JobsService } from './jobs.service.js';

@Global()
@Module({
  controllers: [JobsController],
  providers: [
    JobsService,
    { provide: DESPACHO_JOBS, useValue: new DespachoBanco() },
  ],
  exports: [JobsService],
})
export class JobsModule implements OnApplicationShutdown {
  constructor(@Inject(DESPACHO_JOBS) private readonly despacho: DespachoJobs) {}
  async onApplicationShutdown(): Promise<void> {
    await this.despacho.fechar();
  }
}
