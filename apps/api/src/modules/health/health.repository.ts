import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { SEED_VERSION_KEY } from '../../common/domain.js';
import { DatabaseService } from '../../db/database.service.js';
import { appMeta } from '../../db/schema.js';

/** The two queries behind GET /ready. Both throw when the database cannot be opened or read. */
@Injectable()
export class HealthRepository {
  constructor(private readonly database: DatabaseService) {}

  ping(): void {
    this.database.db.get(sql`SELECT 1`);
  }

  /** True once the seeder has recorded the snapshot it applied. */
  hasSeedVersion(): boolean {
    const row = this.database.db
      .select({ key: appMeta.key })
      .from(appMeta)
      .where(eq(appMeta.key, SEED_VERSION_KEY))
      .get();
    return row !== undefined;
  }
}
