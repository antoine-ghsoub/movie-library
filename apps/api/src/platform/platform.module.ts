import { Module } from '@nestjs/common';
import { LoggingModule } from './logging.module.js';
import { NotFoundFallback } from './not-found.js';

/**
 * The platform layer's Nest providers: logging and the final 404. The rest of the platform
 * (security headers, static site, body parsers, server timeouts) is plain Express setup,
 * applied by configureApp().
 */
@Module({
  imports: [LoggingModule],
  providers: [NotFoundFallback],
})
export class PlatformModule {}
