import { Global, Inject, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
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
export class BancoModule implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  /**
   * Regra 1: superusuário e BYPASSRLS ignoram até o FORCE ROW LEVEL SECURITY, sem erro nenhum.
   * Se o DATABASE_URL apontar para um papel assim, a API NÃO sobe. Banco fora do ar não impede
   * a subida (o /health mostra "fora"); só o papel errado impede.
   */
  async onApplicationBootstrap(): Promise<void> {
    let papel: { usuario: string; privilegiado: boolean } | undefined;
    try {
      const { rows } = await this.banco.consultaTecnica<{ usuario: string; privilegiado: boolean }>(
        'SELECT current_user AS usuario, rolsuper OR rolbypassrls AS privilegiado FROM pg_roles WHERE rolname = current_user',
      );
      papel = rows[0];
    } catch (erro) {
      console.warn(`[api] banco indisponível na subida: ${(erro as Error).message}`);
      return;
    }
    if (papel?.privilegiado) {
      throw new Error(
        `DATABASE_URL usa o papel "${papel.usuario}", que é superusuário ou tem BYPASSRLS e ignoraria o RLS. Use o papel crm_app (MIGRATION_DATABASE_URL é só para migrations).`,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.banco.fechar();
  }
}
