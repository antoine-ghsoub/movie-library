import { Injectable } from '@nestjs/common';
import type { GenreSlug } from '../../common/domain.js';
import { DatabaseService } from '../../db/database.service.js';
import { genres } from '../../db/schema.js';

export interface GenreRecord {
  id: number;
  name: string;
  slug: GenreSlug;
}

@Injectable()
export class GenresRepository {
  constructor(private readonly database: DatabaseService) {}

  /** The fixed genre list (migration 0002), by name. */
  listByName(): GenreRecord[] {
    const rows = this.database.db.select().from(genres).orderBy(genres.name).all();
    // The genres table holds exactly the GENRES constant, so every slug is a GenreSlug.
    return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug as GenreSlug }));
  }
}
