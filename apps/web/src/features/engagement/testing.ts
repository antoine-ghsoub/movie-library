// Test fixtures for the engagement, movie-detail and moderation features. Imported by tests only.
import type { ModerationReview, Review } from '@/api/types';

export function makeReview(overrides: Partial<Review> & Pick<Review, 'id'>): Review {
  return {
    author: { id: 500 + overrides.id, displayName: `Reviewer ${overrides.id}` },
    authorScore: null,
    body: 'A quiet, patient film.',
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
    isMine: false,
    status: 'visible',
    ...overrides,
  };
}

export function makeModerationReview(
  overrides: Partial<ModerationReview> & Pick<ModerationReview, 'id'>,
): ModerationReview {
  return { ...makeReview(overrides), movie: { id: 42, title: 'Blade Runner' }, ...overrides };
}

/** A promise the test settles by hand, to look at the page while a request is on its way. */
export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
