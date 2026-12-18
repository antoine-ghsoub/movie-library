import { Module } from '@nestjs/common';
import { loadBundledSnapshot, SEED_SNAPSHOT_LOADER } from './seed-snapshot.js';
import { SeedRepository } from './seed.repository.js';
import { SeedService } from './seed.service.js';

/** Seeds the database at start-up; exports SeedService for the readiness probe and the admin reset. */
@Module({
  providers: [
    SeedService,
    SeedRepository,
    // A function, not the parsed file: nothing is read until a seed actually runs.
    { provide: SEED_SNAPSHOT_LOADER, useValue: loadBundledSnapshot },
  ],
  exports: [SeedService],
})
export class SeedModule {}
