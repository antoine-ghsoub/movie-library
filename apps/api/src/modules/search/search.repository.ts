import { Injectable } from '@nestjs/common';
import { and, asc, isNotNull, isNull, max, min, sql } from 'drizzle-orm';
import { DatabaseService } from '../../db/database.service.js';
import { movies, people } from '../../db/schema.js';
import type { PersonMatch } from './interpret/normalise-ai-output.js';

/** Read-only catalog facts that AI search needs. All Drizzle access of the module is here. */
@Injectable()
export class SearchRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Distinct original languages of the visible movies, A to Z. */
  languages(): string[] {
    return this.database.db
      .selectDistinct({ language: movies.language })
      .from(movies)
      .where(and(isNull(movies.deletedAt), isNotNull(movies.language)))
      .orderBy(asc(movies.language))
      .all()
      .flatMap((row) => (row.language === null ? [] : [row.language]));
  }

  /** Earliest and latest release year of the visible movies; null when there are none. */
  yearRange(): { min: number; max: number } | null {
    const row = this.database.db
      .select({ min: min(movies.year), max: max(movies.year) })
      .from(movies)
      .where(isNull(movies.deletedAt))
      .get();
    return row?.min != null && row.max != null ? { min: row.min, max: row.max } : null;
  }

  /**
   * People whose name equals `name` ignoring ASCII case (SQLite NOCASE, which the name index
   * uses), at most `limit` of them.
   */
  findPeopleByName(name: string, limit: number): PersonMatch[] {
    return this.database.db
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(sql`${people.name} = ${name} collate nocase`)
      .limit(limit)
      .all();
  }
}
