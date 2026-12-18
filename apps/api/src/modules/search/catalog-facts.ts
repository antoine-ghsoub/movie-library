import { Injectable } from '@nestjs/common';
import type { CatalogContext } from './interpret/interpretation.js';
import { SearchRepository } from './search.repository.js';

/** Catalog facts change rarely (an editor adds a movie); reading them every call is not needed. */
const FACTS_TTL_MS = 5 * 60_000;
/** Longest value the `language` filter accepts. */
const MAX_LANGUAGE_LENGTH = 40;

interface CachedFacts {
  languages: string[];
  yearRange: CatalogContext['yearRange'];
  expiresAt: number;
}

/**
 * The catalog context of the prompt, the interpreters and the output check: its languages and
 * year range (read from the database at most every five minutes) and the current year.
 */
@Injectable()
export class CatalogFacts {
  private cached: CachedFacts | null = null;

  constructor(private readonly repository: SearchRepository) {}

  /** `now` in unix ms. */
  get(now: number): CatalogContext {
    if (!this.cached || this.cached.expiresAt <= now) {
      this.cached = {
        languages: this.repository
          .languages()
          .filter((language) => language.length <= MAX_LANGUAGE_LENGTH),
        yearRange: this.repository.yearRange(),
        expiresAt: now + FACTS_TTL_MS,
      };
    }
    return {
      currentYear: new Date(now).getUTCFullYear(),
      languages: this.cached.languages,
      yearRange: this.cached.yearRange,
    };
  }

  /** Makes the next `get` read the facts from the database again. */
  invalidate(): void {
    this.cached = null;
  }
}
