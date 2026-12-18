import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CsrfGuard } from './common/auth/csrf.guard.js';
import { RolesGuard } from './common/auth/roles.guard.js';
import { SessionGuard } from './common/auth/session.guard.js';
import { CommonModule } from './common/common.module.js';
import { AppThrottlerGuard } from './common/security/app-throttler.guard.js';
import { ConfigModule } from './config/config.module.js';
import { DbModule } from './db/db.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { GenresModule } from './modules/genres/genres.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MetaModule } from './modules/meta/meta.module.js';
import { MoviesModule } from './modules/movies/movies.module.js';
import { PeopleModule } from './modules/people/people.module.js';
import { RatingsModule } from './modules/ratings/ratings.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { WatchlistModule } from './modules/watchlist/watchlist.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { SeedModule } from './seed/seed.module.js';

@Module({
  imports: [
    // Infrastructure (global): configuration, logging, database, shared services.
    ConfigModule,
    PlatformModule,
    DbModule,
    CommonModule,
    SeedModule,
    // Features.
    HealthModule,
    MetaModule,
    AuthModule,
    UsersModule,
    MoviesModule,
    PeopleModule,
    GenresModule,
    CatalogModule,
    WatchlistModule,
    RatingsModule,
    ReviewsModule,
    SearchModule,
    AuditModule,
    AdminModule,
  ],
  providers: [
    // Global guards run in this order on every request:
    // 1. rate limit, 2. resolve the session (401 unless @Public), 3. CSRF on unsafe methods,
    // 4. minimum role from @Roles (403).
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
