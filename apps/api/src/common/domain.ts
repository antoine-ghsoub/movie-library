// Fixed value sets shared by the database schema, the DTOs and the services. They live in this
// framework-free file so that DTOs never import the Drizzle schema.

/** User roles, lowest rank first. `@Roles('editor')` means "editor or higher". */
export const ROLES = ['member', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** How a person is credited on a movie. */
export const CREDIT_ROLES = ['director', 'cast'] as const;
export type CreditRole = (typeof CREDIT_ROLES)[number];

export const REVIEW_STATUSES = ['visible', 'hidden'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** Licence of a poster image on Wikimedia Commons. */
export const POSTER_LICENSES = ['free', 'non-free'] as const;
export type PosterLicense = (typeof POSTER_LICENSES)[number];

/**
 * The only hosts a poster URL may point at: the Wikimedia hosts that every seed poster comes from.
 * Browsers load posters straight from there, so another host (entered with the public editor
 * account) could log every visitor who opens a page. The CSP's img-src allows exactly these.
 */
export const POSTER_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'] as const;

/**
 * True for an https URL on one of POSTER_HOSTS, without a user name, password or port. The text
 * must also start with exactly `https://<host>/`, so that forms the URL parser would repair
 * (an explicit `:443`, upper case, backslashes, `https:host`) are refused rather than normalised.
 */
export function isAllowedPosterUrl(value: string): boolean {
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

/**
 * The fixed genre list (reference data). The migration `0002_genres` inserts exactly these rows,
 * with ids 1 to 18 in this order; the seed maps its source genres onto these slugs.
 */
export const GENRES = [
  { name: 'Action', slug: 'action' },
  { name: 'Adventure', slug: 'adventure' },
  { name: 'Animation', slug: 'animation' },
  { name: 'Comedy', slug: 'comedy' },
  { name: 'Crime', slug: 'crime' },
  { name: 'Documentary', slug: 'documentary' },
  { name: 'Drama', slug: 'drama' },
  { name: 'Family', slug: 'family' },
  { name: 'Fantasy', slug: 'fantasy' },
  { name: 'History', slug: 'history' },
  { name: 'Horror', slug: 'horror' },
  { name: 'Music', slug: 'music' },
  { name: 'Mystery', slug: 'mystery' },
  { name: 'Romance', slug: 'romance' },
  { name: 'Science Fiction', slug: 'science-fiction' },
  { name: 'Thriller', slug: 'thriller' },
  { name: 'War', slug: 'war' },
  { name: 'Western', slug: 'western' },
] as const;
export type GenreSlug = (typeof GENRES)[number]['slug'];
export const GENRE_SLUGS: readonly GenreSlug[] = GENRES.map((genre) => genre.slug);

/** Earliest year a movie may have (the first motion pictures). */
export const MIN_MOVIE_YEAR = 1888;

/** Latest year a movie may have: announced films up to five years ahead. */
export function maxMovieYear(now: Date = new Date()): number {
  return now.getUTCFullYear() + 5;
}

/** Key in the app_meta table recording which seed snapshot has been applied. */
export const SEED_VERSION_KEY = 'seed.version';
