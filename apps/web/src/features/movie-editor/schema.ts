import { z } from 'zod';
import {
  GENRE_SLUGS,
  type CreateMovieInput,
  type GenreSlug,
  type MovieDetail,
  type UpdateMovieInput,
} from '@/api/types';

/**
 * The movie form's rules. Every limit repeats the API's request validation (CreateMovieDto and
 * CreditInputDto in apps/api/src/modules/movies/dto/movie-input.dto.ts), so the form refuses
 * what the server would refuse and the editor sees the reason before sending. The server stays
 * the authority: anything it still rejects comes back as field errors (see mapServerErrors).
 */
export const MOVIE_LIMITS = {
  /** title and originalTitle: `@Length(1, 200)`. */
  titleMax: 200,
  /** year: `@IsReleaseYear()`, which uses MIN_MOVIE_YEAR from common/domain.ts. */
  yearMin: 1888,
  /** runtimeMinutes: `@Min(1) @Max(1000)`. */
  runtimeMin: 1,
  runtimeMax: 1000,
  /** overview: `@Length(1, 5000)`. */
  overviewMax: 5000,
  /** posterUrl: `@IsUrl({ protocols: ['https'] }) @IsPosterUrl() @MaxLength(2048)`. */
  posterUrlMax: 2048,
  /** language: `@Length(1, 40)`. */
  languageMax: 40,
  /** country: `@Length(1, 60)`. */
  countryMax: 60,
  /** genreSlugs: `@ArrayMinSize(1) @ArrayMaxSize(4) @ArrayUnique()`. */
  genresMin: 1,
  genresMax: 4,
  /** directors: `@ArrayMinSize(1) @ArrayMaxSize(3)`. */
  directorsMin: 1,
  directorsMax: 3,
  /** cast: `@ArrayMaxSize(8)`, may be empty. */
  castMax: 8,
  /** CreditInputDto.name: `@Length(1, 200)`. */
  personNameMax: 200,
} as const;

/**
 * The latest release year the API accepts: five years after the current year (maxMovieYear in
 * apps/api/src/common/domain.ts). Read at validation time, like the server does.
 */
export function maxMovieYear(now: Date = new Date()): number {
  return now.getUTCFullYear() + 5;
}

/** Order of the genres everywhere in the form, so equal choices always compare equal. */
const GENRE_ORDER = new Map<GenreSlug, number>(GENRE_SLUGS.map((slug, index) => [slug, index]));

export function sortGenres(slugs: readonly GenreSlug[]): GenreSlug[] {
  return [...slugs].sort((a, b) => (GENRE_ORDER.get(a) ?? 0) - (GENRE_ORDER.get(b) ?? 0));
}

/**
 * The only hosts a poster may come from: POSTER_HOSTS in apps/api/src/common/domain.ts. The
 * server's Content-Security-Policy allows images from these hosts only, too.
 */
export const POSTER_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'] as const;

/**
 * A poster address the API's `@IsPosterUrl()` will accept (isAllowedPosterUrl in
 * apps/api/src/common/domain.ts): https on one of POSTER_HOSTS, without a user name, password
 * or port, and written exactly as `https://<host>/…`, so forms the URL parser would repair
 * (upper case, `:443`, backslashes) are refused as the server refuses them. Spaces are refused
 * like `@IsUrl()` does. The server stays the authority; its answer then shows on the field.
 */
export function isAllowedPosterUrl(value: string): boolean {
  if (/\s/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.port === '' &&
    (POSTER_HOSTS as readonly string[]).includes(url.hostname) &&
    value.startsWith(`https://${url.hostname}/`)
  );
}

/** Required text: trimmed (the API trims too), then 1 to `max` characters. */
function requiredText(emptyMessage: string, tooLongMessage: string, max: number) {
  return z.string().trim().min(1, emptyMessage).max(max, tooLongMessage);
}

/** Optional text: trimmed, at most `max` characters, and null when left empty. */
function optionalText(tooLongMessage: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, tooLongMessage)
    .transform((value) => value || null);
}

const yearSchema = z
  .string()
  .trim()
  .min(1, 'Enter the release year.')
  .regex(/^\d+$/, 'Enter the year as a number, for example 1982.')
  .transform(Number)
  .refine((year) => year >= MOVIE_LIMITS.yearMin && year <= maxMovieYear(), {
    error: () => `Enter a year from ${MOVIE_LIMITS.yearMin} to ${maxMovieYear()}.`,
  });

const runtimeSchema = z
  .string()
  .trim()
  .regex(/^\d*$/, 'Enter the runtime in whole minutes, for example 117.')
  .transform((value) => (value === '' ? null : Number(value)))
  .refine(
    (minutes) =>
      minutes === null ||
      (minutes >= MOVIE_LIMITS.runtimeMin && minutes <= MOVIE_LIMITS.runtimeMax),
    `Enter a runtime from ${MOVIE_LIMITS.runtimeMin} to ${MOVIE_LIMITS.runtimeMax} minutes.`,
  );

const posterUrlSchema = z
  .string()
  .trim()
  .max(
    MOVIE_LIMITS.posterUrlMax,
    `The address must be ${MOVIE_LIMITS.posterUrlMax} characters or fewer.`,
  )
  .refine(
    (value) => value === '' || isAllowedPosterUrl(value),
    `Enter an https:// address on ${POSTER_HOSTS.join(' or ')}, for example https://upload.wikimedia.org/poster.jpg.`,
  )
  .transform((value) => value || null);

/**
 * One director or cast member in the form: an existing person (`personId`, with their name for
 * display) or a new name the API will match or create. It becomes the API's CreditInput:
 * `{ id }` or `{ name }`, never both.
 */
const creditSchema = z
  .object({
    personId: z.number().int().min(1).nullable(),
    name: z.string(),
  })
  .superRefine((credit, context) => {
    if (credit.personId !== null) return;
    const name = credit.name.trim();
    if (name.length === 0) {
      context.addIssue({ code: 'custom', path: ['name'], message: 'Enter the person’s name.' });
    } else if (name.length > MOVIE_LIMITS.personNameMax) {
      context.addIssue({
        code: 'custom',
        path: ['name'],
        message: `The name must be ${MOVIE_LIMITS.personNameMax} characters or fewer.`,
      });
    }
  })
  .transform((credit) =>
    credit.personId !== null ? { id: credit.personId } : { name: credit.name.trim() },
  );

export const movieFormSchema = z.object({
  title: requiredText(
    'Enter the title.',
    `The title must be ${MOVIE_LIMITS.titleMax} characters or fewer.`,
    MOVIE_LIMITS.titleMax,
  ),
  originalTitle: optionalText(
    `The original title must be ${MOVIE_LIMITS.titleMax} characters or fewer.`,
    MOVIE_LIMITS.titleMax,
  ),
  year: yearSchema,
  runtimeMinutes: runtimeSchema,
  overview: requiredText(
    'Enter a short summary of the film.',
    `The summary must be ${MOVIE_LIMITS.overviewMax.toLocaleString('en')} characters or fewer.`,
    MOVIE_LIMITS.overviewMax,
  ),
  genreSlugs: z
    .array(z.enum(GENRE_SLUGS))
    .min(MOVIE_LIMITS.genresMin, 'Choose at least one genre.')
    .max(MOVIE_LIMITS.genresMax, `Choose at most ${MOVIE_LIMITS.genresMax} genres.`)
    .refine((slugs) => new Set(slugs).size === slugs.length, 'Choose each genre only once.')
    .transform(sortGenres),
  directors: z
    .array(creditSchema)
    .min(MOVIE_LIMITS.directorsMin, 'Add at least one director.')
    .max(MOVIE_LIMITS.directorsMax, `Add at most ${MOVIE_LIMITS.directorsMax} directors.`),
  cast: z
    .array(creditSchema)
    .max(MOVIE_LIMITS.castMax, `Add at most ${MOVIE_LIMITS.castMax} cast members.`),
  language: optionalText(
    `The language must be ${MOVIE_LIMITS.languageMax} characters or fewer.`,
    MOVIE_LIMITS.languageMax,
  ),
  country: optionalText(
    `The country must be ${MOVIE_LIMITS.countryMax} characters or fewer.`,
    MOVIE_LIMITS.countryMax,
  ),
  posterUrl: posterUrlSchema,
});

/** What the form holds while it is being edited: text as typed, numbers as strings. */
export type MovieFormValues = z.input<typeof movieFormSchema>;
export type CreditFormValue = MovieFormValues['directors'][number];
/** A valid form, in the API's shape: optional fields left empty are null. */
export type MovieFields = z.output<typeof movieFormSchema>;
export type CreditListName = 'directors' | 'cast';

// Every field of a valid form must be sendable as-is in a PATCH body.
type AssertAssignable<T extends UpdateMovieInput> = T;
export type MovieFieldsFitTheApi = AssertAssignable<MovieFields>;

export const EMPTY_MOVIE_FORM: MovieFormValues = {
  title: '',
  originalTitle: '',
  year: '',
  runtimeMinutes: '',
  overview: '',
  genreSlugs: [],
  directors: [],
  cast: [],
  language: '',
  country: '',
  posterUrl: '',
};

/** A film from the API as form values, to start editing it. */
export function movieToFormValues(movie: MovieDetail): MovieFormValues {
  return {
    title: movie.title,
    originalTitle: movie.originalTitle ?? '',
    year: String(movie.year),
    runtimeMinutes: movie.runtimeMinutes === null ? '' : String(movie.runtimeMinutes),
    overview: movie.overview,
    genreSlugs: sortGenres(movie.genres.map((genre) => genre.slug)),
    directors: movie.directors.map((person) => ({ personId: person.id, name: person.name })),
    cast: movie.cast.map((person) => ({ personId: person.id, name: person.name })),
    language: movie.language ?? '',
    country: movie.country ?? '',
    posterUrl: movie.posterUrl ?? '',
  };
}

/** A film from the API in the shape the form produces, to tell which fields an edit changed. */
export function movieToFields(movie: MovieDetail): MovieFields {
  return {
    title: movie.title,
    originalTitle: movie.originalTitle,
    year: movie.year,
    runtimeMinutes: movie.runtimeMinutes,
    overview: movie.overview,
    genreSlugs: sortGenres(movie.genres.map((genre) => genre.slug)),
    directors: movie.directors.map((person) => ({ id: person.id })),
    cast: movie.cast.map((person) => ({ id: person.id })),
    language: movie.language,
    country: movie.country,
    posterUrl: movie.posterUrl,
  };
}

/** Body of POST /movies: optional fields left empty are left out (the API also accepts null). */
export function toCreateInput(fields: MovieFields): CreateMovieInput {
  const { originalTitle, runtimeMinutes, language, country, posterUrl, ...required } = fields;
  return {
    ...required,
    ...(originalTitle !== null && { originalTitle }),
    ...(runtimeMinutes !== null && { runtimeMinutes }),
    ...(language !== null && { language }),
    ...(country !== null && { country }),
    ...(posterUrl !== null && { posterUrl }),
  };
}

/**
 * Body of PATCH /movies/{id}: only the fields that differ from the film as it was loaded. The
 * API treats an absent field as unchanged, null as "clear it", and an array as the whole new
 * list (so a changed credit list is sent in full, in its new order).
 */
export function toUpdateInput(before: MovieFields, after: MovieFields): UpdateMovieInput {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof MovieFields)[]) {
    // Values are strings, numbers, null or arrays of those and plain objects built the same
    // way on both sides, so comparing their JSON is a deep comparison.
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = after[key];
  }
  return patch as UpdateMovieInput;
}
