import type { Meta, MovieDetail, MovieSummary, Page, Role, User } from '@/api/types';

/** One signed-in user per role: `renderWithProviders(ui, { user: testUsers.editor })`. */
export const testUsers = {
  member: {
    id: 101,
    email: 'member@demo.local',
    displayName: 'Mina Member',
    role: 'member',
    isDemo: true,
  },
  editor: {
    id: 102,
    email: 'editor@demo.local',
    displayName: 'Eddie Editor',
    role: 'editor',
    isDemo: true,
  },
  admin: {
    id: 103,
    email: 'admin@demo.local',
    displayName: 'Ada Admin',
    role: 'admin',
    isDemo: false,
  },
} as const satisfies Record<Role, User>;

/**
 * GET /meta in tests: everything switched on. Override per test with
 * `renderWithProviders(ui, { meta: { aiEnabled: false } })`.
 */
export const testMeta: Meta = {
  aiEnabled: true,
  registrationEnabled: true,
  posters: 'remote',
  version: '1.4.0',
  gitSha: '3f9c2ab71e04d5c6b8a9f0e1d2c3b4a5f6e7d8c9',
  demoAccounts: [
    { role: 'member', email: 'member@demo.local', password: 'test-member-password' },
    { role: 'editor', email: 'editor@demo.local', password: 'test-editor-password' },
  ],
};

let nextId = 1;
/** Fresh ids for factories, so lists never repeat a React key. */
function freshId(): number {
  nextId += 1;
  return 1000 + nextId;
}

/** A catalog list item. */
export function makeMovieSummary(overrides: Partial<MovieSummary> = {}): MovieSummary {
  return {
    id: freshId(),
    title: 'Blade Runner',
    year: 1982,
    posterUrl: 'https://upload.wikimedia.org/wikipedia/en/9/9f/Blade_Runner_%281982_poster%29.png',
    genres: [{ slug: 'science-fiction', name: 'Science Fiction' }],
    directors: [{ id: 31, name: 'Ridley Scott' }],
    ratingAvg: 8.1,
    ratingCount: 12,
    runtimeMinutes: 117,
    inWatchlist: null,
    ...overrides,
  };
}

/** A movie detail; shares its defaults with makeMovieSummary. */
export function makeMovieDetail(overrides: Partial<MovieDetail> = {}): MovieDetail {
  return {
    ...makeMovieSummary(),
    cast: [{ id: 32, name: 'Harrison Ford' }],
    country: 'United States',
    language: 'English',
    originalTitle: null,
    overview: 'In 2019 Los Angeles, a blade runner hunts four replicants.',
    imdbId: 'tt0083658',
    wikipediaUrl: 'https://en.wikipedia.org/wiki/Blade_Runner',
    posterLicense: 'non-free',
    myRating: null,
    reviewCount: 0,
    deletedAt: null,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

/** A list page: `makePage([a, b])`, or `makePage(items, { nextCursor: 'c2', total: 50 })`. */
export function makePage<T>(items: T[], rest: Partial<Omit<Page<T>, 'items'>> = {}): Page<T> {
  return { items, nextCursor: null, total: items.length, ...rest };
}
