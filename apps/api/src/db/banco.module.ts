import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Banco } from './banco.js';

export const BANCO = Symbol('BANCO');

@Global()
@Module({
  providers: [
    {
      provide: BANCO,
      useFactory: () => {
        const url = process.env.DATABASE_URL;
        if (!url) throw new Error('DATABASE_URL não definida (papel crm_app, sujeito a RLS).');
        return new Banco(url);
      },
    },
  ],
  exports: [BANCO],
})
export class BancoModule implements OnApplicationShutdown {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  async onApplicationShutdown(): Promise<void> {
    await this.banco.fechar();
  }
}
