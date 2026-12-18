import { Injectable } from '@nestjs/common';
import { and, countDistinct, desc, eq, isNull, sql } from 'drizzle-orm';
import type { CreditRole } from '../../common/domain.js';
import { DatabaseService } from '../../db/database.service.js';
import { movieCredits, movies, people } from '../../db/schema.js';
import { namePatterns } from './name-search.js';

export interface PersonRecord {
  id: number;
  name: string;
}

export interface PersonCredit {
  movieId: number;
  role: CreditRole;
}

@Injectable()
export class PeopleRepository {
  constructor(private readonly database: DatabaseService) {}

  findById(id: number): PersonRecord | undefined {
    return this.database.db
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(eq(people.id, id))
      .get();
  }

  /**
   * People whose name contains the text, ignoring case (LIKE folds ASCII letters). Ordered by
   * how the name matches (start of the name, then start of a later word, then anywhere), then
   * by how many movies they are credited on, then by name. A substring LIKE cannot use an index:
   * this scans the people table, a few thousand short rows.
   */
  searchByName(text: string, limit: number): PersonRecord[] {
    const patterns = namePatterns(text);
    const matchTier = sql`CASE
      WHEN ${people.name} LIKE ${patterns.prefix} ESCAPE '\\' THEN 0
      WHEN ${people.name} LIKE ${patterns.wordPrefix} ESCAPE '\\' THEN 1
      ELSE 2 END`;
    const movieCount = sql`(
      SELECT COUNT(DISTINCT mc.movie_id) FROM movie_credits mc
      JOIN movies m ON m.id = mc.movie_id AND m.deleted_at IS NULL
      WHERE mc.person_id = ${people.id})`;
    return this.database.db
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(sql`${people.name} LIKE ${patterns.anywhere} ESCAPE '\\'`)
      .orderBy(matchTier, desc(movieCount), sql`${people.name} COLLATE NOCASE`, people.id)
      .limit(limit)
      .all();
  }

  /** The people credited on the most movies that are not deleted. */
  mostCredited(limit: number): PersonRecord[] {
    const movieCount = countDistinct(movieCredits.movieId);
    return this.database.db
      .select({ id: people.id, name: people.name })
      .from(movieCredits)
      .innerJoin(movies, and(eq(movies.id, movieCredits.movieId), isNull(movies.deletedAt)))
      .innerJoin(people, eq(people.id, movieCredits.personId))
      .groupBy(people.id)
      .orderBy(desc(movieCount), sql`${people.name} COLLATE NOCASE`, people.id)
      .limit(limit)
      .all();
  }

  /** The person's credits on movies that are not deleted, newest movie first. */
  creditsOf(personId: number): PersonCredit[] {
    return this.database.db
      .select({ movieId: movieCredits.movieId, role: movieCredits.role })
      .from(movieCredits)
      .innerJoin(movies, eq(movies.id, movieCredits.movieId))
      .where(and(eq(movieCredits.personId, personId), isNull(movies.deletedAt)))
      .orderBy(desc(movies.year), desc(movies.id))
      .all();
  }
}
