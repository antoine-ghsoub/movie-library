import type { AdminRuntime, AdminStats, AdminUser, AuditEntry } from '@/api';
import { testUsers } from '@/test/fixtures';

/**
 * Builders for the admin feature's tests. Kept with the feature (not in src/test) because only
 * these tests use them; nothing in the app imports this file, so it is never bundled.
 */

let nextId = 5000;
function freshId(): number {
  nextId += 1;
  return nextId;
}

export function makeAdminUser(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: freshId(),
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    role: 'member',
    isDemo: false,
    disabledAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: null,
    ...overrides,
  };
}

/** The signed-in admin of the tests (testUsers.admin) as the user list shows them. */
export const ownAdminRow = makeAdminUser({ ...testUsers.admin });

export function makeAuditEntry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: freshId(),
    createdAt: '2026-12-18T09:30:00.000Z',
    actor: { id: testUsers.admin.id, displayName: testUsers.admin.displayName },
    action: 'movie.update',
    entityType: 'movie',
    entityId: 42,
    diff: { title: { from: 'Alien', to: 'Aliens' } },
    requestId: '0b7c3c1e-6a43-4d47-9c39-2c6f1d1f8a52',
    ...overrides,
  };
}

export function makeStats(overrides: Partial<AdminStats> = {}): AdminStats {
  return {
    totals: {
      movies: 500,
      deletedMovies: 2,
      people: 3200,
      users: 48,
      ratings: 1500,
      reviews: 120,
      hiddenReviews: 3,
      watchlistItems: 230,
    },
    usersByRole: [
      { role: 'member', count: 44 },
      { role: 'editor', count: 3 },
      { role: 'admin', count: 1 },
    ],
    moviesPerGenre: [
      { slug: 'drama', name: 'Drama', count: 210 },
      { slug: 'science-fiction', name: 'Science Fiction', count: 57 },
    ],
    moviesPerDecade: [
      { decade: 1980, count: 64 },
      { decade: 1990, count: 0 },
      { decade: 2000, count: 84 },
    ],
    ratingsHistogram: Array.from({ length: 10 }, (_, index) => ({
      score: index + 1,
      count: index === 7 ? 310 : 10 * (index + 1),
    })),
    topRated: [{ id: 42, title: 'Blade Runner', year: 1982, ratingAvg: 8.7, ratingCount: 21 }],
    mostWatchlisted: [{ id: 7, title: 'Alien', year: 1979, count: 9 }],
    recentActivity: [],
    ...overrides,
  };
}

export function makeRuntime(overrides: Partial<AdminRuntime> = {}): AdminRuntime {
  return {
    version: '1.4.0',
    gitSha: '3f9c2ab71e04d5c6b8a9f0e1d2c3b4a5f6e7d8c9',
    uptimeSeconds: 7980,
    nodeVersion: 'v22.16.0',
    eventLoopDelay: { p50Ms: 10.2, p99Ms: 14.8 },
    memory: {
      rssBytes: 120 * 1024 * 1024,
      heapUsedBytes: 40 * 1024 * 1024,
      heapTotalBytes: 60 * 1024 * 1024,
      externalBytes: 5 * 1024 * 1024,
    },
    cgroup: {
      currentBytes: 150 * 1024 * 1024,
      peakBytes: 210 * 1024 * 1024,
      limitBytes: 512 * 1024 * 1024,
    },
    database: { fileBytes: 4_200_000, walBytes: 120_000 },
    ai: {
      mode: 'live',
      calls: 12,
      failures: 1,
      cacheHits: 4,
      queued: 0,
      fallbacks: 2,
      lastCallAt: '2026-01-01T12:00:00.000Z',
      lastDurationMs: 9800,
    },
    ...overrides,
  };
}
