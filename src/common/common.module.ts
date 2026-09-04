import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PassportModule } from '@nestjs/passport';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { DoctorStatusGuard } from './guards/doctor-status.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { LoggingInterceptor } from './interceptors/logging.interceptor';
import { JwtStrategy } from './strategies/jwt.strategy';

/**
 * Module transverse — expose guards, filters, decorators, contexte.
 * Marqué @Global pour éviter de l'importer partout.
 */
@Global()
@Module({
  imports: [PassportModule.register({ defaultStrategy: 'jwt' })],
  providers: [
    JwtStrategy,
    // Guards globaux — appliqués à toutes les routes
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: DoctorStatusGuard },
    // Filter global d'erreurs
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    // Logging
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
  exports: [PassportModule],
})
export class CommonModule {}
