import { Global, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { AuditService } from './audit/audit.service.js';
import {
  createPasswordSlots,
  PASSWORD_HASH_OPTIONS,
  PASSWORD_HASH_SLOTS,
  PasswordService,
  PRODUCTION_HASH_OPTIONS,
} from './auth/password.service.js';
import { SessionCookie } from './auth/session-cookie.js';
import { SessionService } from './auth/session.service.js';
import { throttlerOptions } from './security/throttle.js';

/**
 * Shared services, available everywhere without importing this module.
 * The global guards that use them are registered in AppModule, where their order is visible.
 */
@Global()
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => throttlerOptions(config),
    }),
  ],
  providers: [
    SessionService,
    SessionCookie,
    PasswordService,
    { provide: PASSWORD_HASH_OPTIONS, useValue: PRODUCTION_HASH_OPTIONS },
    { provide: PASSWORD_HASH_SLOTS, useFactory: createPasswordSlots },
    AuditService,
  ],
  exports: [SessionService, SessionCookie, PasswordService, AuditService],
})
export class CommonModule {}
