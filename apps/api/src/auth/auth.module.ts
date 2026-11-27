import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditoriaController, UsuariosController } from '../usuarios/usuarios.controller.js';
import { AcessoGuard } from './acesso.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({
  controllers: [AuthController, UsuariosController, AuditoriaController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AcessoGuard }],
  exports: [AuthService],
})
export class AuthModule {}
