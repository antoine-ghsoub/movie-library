import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { GENRES, POSTER_LICENSES } from '../common/domain.js';
import { fromPackageRoot } from '../config/package-root.js';

/** The movie snapshot built by tools/build-seed, at the API package root. */
export const BUNDLED_SNAPSHOT_PATH = fromPackageRoot('seed', 'movies.json');

const GENRE_NAMES = new Set<string>(GENRES.map((genre) => genre.name));
const wikidataId = z.string().regex(/^Q\d+$/);

const personSchema = z.object({
  id: wikidataId,
  name: z.string().min(1).max(200),
});

// Mirrors the record format of tools/build-seed (see its README). Unknown keys are ignored.
const movieSchema = z.object({
  id: wikidataId,
  imdbId: z.string().nullable(),
  title: z.string().min(1).max(200),
  year: z.number().int(),
  runtimeMinutes: z.number().int().positive().nullable(),
  directors: z.array(personSchema),
  cast: z.array(personSchema),
  genres: z.array(z.string().refine((name) => GENRE_NAMES.has(name), 'unknown genre')).min(1),
  languages: z.array(z.string().min(1)),
  countries: z.array(z.string().min(1)),
  overview: z.string().min(1),
  poster: z
    .object({
      url: z.url(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      license: z.enum(POSTER_LICENSES),
    })
    .nullable(),
  wikipediaUrl: z.url().nullable(),
  sitelinks: z.number().int().min(0),
});

const snapshotSchema = z
  .object({
    meta: z.object({ generatedAt: z.string().min(1), count: z.number().int() }),
    movies: z.array(movieSchema),
  })
  .refine((snapshot) => snapshot.meta.count === snapshot.movies.length, {
    message: 'meta.count does not match the number of movies',
  });

export type SnapshotPerson = z.infer<typeof personSchema>;
export type SnapshotMovie = z.infer<typeof movieSchema>;

export interface SeedSnapshot {
  /** Identifies the snapshot's content; stored in app_meta once the snapshot has been applied. */
  version: string;
  movies: SnapshotMovie[];
}

/** Supplies the snapshot to seed from. Injected, so tests can seed from a small fixture. */
export type SeedSnapshotLoader = () => SeedSnapshot;

export const SEED_SNAPSHOT_LOADER = Symbol('SEED_SNAPSHOT_LOADER');

/**
 * Parses and validates the snapshot file. The version combines the build date and count (readable
 * in the database) with a hash of the file, so any rebuild that changes a byte is a new version.
 */
export function parseSeedSnapshot(raw: string): SeedSnapshot {
  const { meta, movies } = snapshotSchema.parse(JSON.parse(raw));
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 12);
  return { version: `${meta.generatedAt}:${meta.count}:${hash}`, movies };
}

export const loadBundledSnapshot: SeedSnapshotLoader = () =>
  parseSeedSnapshot(readFileSync(BUNDLED_SNAPSHOT_PATH, 'utf8'));
