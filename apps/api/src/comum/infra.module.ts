import { Global, Module } from '@nestjs/common';
import { lerConfig, type Config } from '../config.js';
import { Cifra } from '../seguranca/cifra.js';
import { ListaLocalSenhas, PwnedPasswords, VerificadorComposto } from '../seguranca/senhas.js';
import { ArmazenamentoLocal } from '../dados/armazenamento.js';
import { EnviadorEmailArquivo, FranquiaSemLimite, LimitadorMemoria, LimitesStarter } from './infra.js';

export const CONFIG = Symbol('CONFIG');
export const CIFRA = Symbol('CIFRA');
export const LIMITADOR = Symbol('LIMITADOR');
export const EMAIL = Symbol('EMAIL');
export const SENHA_VAZADA = Symbol('SENHA_VAZADA');
export const LIMITES_PLANO = Symbol('LIMITES_PLANO');
export const FRANQUIA = Symbol('FRANQUIA');
export const ARMAZENAMENTO = Symbol('ARMAZENAMENTO');

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => lerConfig() },
    { provide: CIFRA, inject: [CONFIG], useFactory: (c: Config) => new Cifra(c.chaveCifra, c.chaveHash) },
    { provide: LIMITADOR, useFactory: () => new LimitadorMemoria() },
    { provide: EMAIL, inject: [CONFIG], useFactory: (c: Config) => new EnviadorEmailArquivo(c.EMAIL_CAIXA_DIR) },
    {
      provide: SENHA_VAZADA,
      inject: [CONFIG],
      useFactory: (c: Config) =>
        new VerificadorComposto(c.SENHA_VAZADA_HIBP ? [new ListaLocalSenhas(), new PwnedPasswords()] : [new ListaLocalSenhas()]),
    },
    { provide: LIMITES_PLANO, inject: [CONFIG], useFactory: (c: Config) => new LimitesStarter(c.LIMITE_LINHAS_PADRAO) },
    { provide: FRANQUIA, useFactory: () => new FranquiaSemLimite() },
    { provide: ARMAZENAMENTO, inject: [CONFIG, CIFRA], useFactory: (c: Config, cifra: Cifra) => new ArmazenamentoLocal(c.STORAGE_DIR, cifra) },
  ],
  exports: [CONFIG, CIFRA, LIMITADOR, EMAIL, SENHA_VAZADA, LIMITES_PLANO, FRANQUIA, ARMAZENAMENTO],
})
export class InfraModule {}
