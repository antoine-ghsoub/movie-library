import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNotNull, isNull, max, min, sql } from 'drizzle-orm';
import type { GenreSlug } from '../../common/domain.js';
import { DatabaseService } from '../../db/database.service.js';
import { genres, movieGenres, movies } from '../../db/schema.js';

export interface GenreCount {
  name: string;
  slug: GenreSlug;
  count: number;
}

export interface LanguageCount {
  value: string;
  count: number;
}

export interface CatalogRanges {
  yearMin: number | null;
  yearMax: number | null;
  runtimeMin: number | null;
  runtimeMax: number | null;
}

/** Aggregates over the movies that are not deleted: one GROUP BY or MIN/MAX query each. */
@Injectable()
export class CatalogRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Every genre, by name, with its number of movies (0 included: hence the LEFT JOINs). */
  genreCounts(): GenreCount[] {
    const rows = this.database.db
      .select({ name: genres.name, slug: genres.slug, count: count(movies.id) })
      .from(genres)
      .leftJoin(movieGenres, eq(movieGenres.genreId, genres.id))
      .leftJoin(movies, and(eq(movies.id, movieGenres.movieId), isNull(movies.deletedAt)))
      .groupBy(genres.id)
      .orderBy(genres.name)
      .all();
    return rows.map((row) => ({ ...row, slug: row.slug as GenreSlug }));
  }

  /**
   * Languages, most common first. The language filter ignores case, so the counts do too:
   * "English" and "english" are one entry, shown with the first spelling in binary order
   * (capitalised before lower case).
   */
  languageCounts(): LanguageCount[] {
    const total = count();
    return this.database.db
      .select({ value: min(movies.language).mapWith(String), count: total })
      .from(movies)
      .where(and(isNull(movies.deletedAt), isNotNull(movies.language)))
      .groupBy(sql`${movies.language} COLLATE NOCASE`)
      .orderBy(desc(total), sql`${movies.language} COLLATE NOCASE`)
      .all();
  }

  /** Year and runtime ranges; MIN and MAX skip unknown (NULL) runtimes. */
  ranges(): CatalogRanges {
    const row = this.database.db
      .select({
        yearMin: min(movies.year),
        yearMax: max(movies.year),
        runtimeMin: min(movies.runtimeMinutes),
        runtimeMax: max(movies.runtimeMinutes),
      })
      .from(movies)
      .where(isNull(movies.deletedAt))
      .get();
    return row ?? { yearMin: null, yearMax: null, runtimeMin: null, runtimeMax: null };
  }
}
