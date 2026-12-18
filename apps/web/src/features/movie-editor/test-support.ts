// Test-only helpers for the movie-editor feature (imported by its *.test.tsx files only).
import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import type { CatalogFacets, Genre, PersonRef } from '@/api/types';
import { mockApi } from '@/test/msw';

export const testGenres: Genre[] = [
  { id: 1, slug: 'action', name: 'Action' },
  { id: 7, slug: 'drama', name: 'Drama' },
  { id: 11, slug: 'horror', name: 'Horror' },
  { id: 15, slug: 'science-fiction', name: 'Science Fiction' },
  { id: 16, slug: 'thriller', name: 'Thriller' },
  { id: 17, slug: 'war', name: 'War' },
];

export const testPeople: PersonRef[] = [
  { id: 31, name: 'Denis Villeneuve' },
  { id: 32, name: 'Amy Adams' },
  { id: 33, name: 'Jeremy Renner' },
  { id: 34, name: 'Forest Whitaker' },
  { id: 35, name: 'Ridley Scott' },
];

const testFacets: CatalogFacets = {
  genres: testGenres.map(({ slug, name }) => ({ slug, name, count: 3 })),
  languages: [
    { value: 'English', count: 300 },
    { value: 'French', count: 40 },
  ],
  runtime: { min: 70, max: 220 },
  years: { min: 1920, max: 2025 },
};

/** A person matches when any word of their name starts with the search text, as in the API. */
function matches(person: PersonRef, q: string): boolean {
  const prefix = q.toLowerCase();
  return person.name
    .toLowerCase()
    .split(/\s+/)
    .some((word) => word.startsWith(prefix));
}

/** GET /genres, /catalog/facets and /people as the movie form needs them. */
export function movieFormHandlers() {
  return [
    mockApi.get('/api/v1/genres', () => ({ items: testGenres })),
    mockApi.get('/api/v1/catalog/facets', () => testFacets),
    mockApi.get('/api/v1/people', ({ query }) => ({
      items: testPeople.filter((person) => matches(person, query.get('q') ?? '')),
    })),
  ];
}

/** Opens a credit list's picker, searches for `search` and picks the option named `option`. */
export async function pickPerson(
  user: UserEvent,
  { list, search, option }: { list: 'director' | 'cast member'; search: string; option: string },
) {
  await user.click(screen.getByRole('button', { name: `Add a ${list}` }));
  const searchBox = await screen.findByRole('combobox', { name: `Search for a ${list} by name` });
  await user.type(searchBox, search);
  await user.click(await screen.findByRole('option', { name: option }));
}

/** Puts `text` into a field in one step (typing long text key by key makes tests slow). */
export async function enter(user: UserEvent, field: HTMLElement, text: string) {
  await user.click(field);
  await user.paste(text);
}

/** Fills every required field with valid values (title, year, summary, a genre, a director). */
export async function fillRequiredFields(user: UserEvent) {
  await enter(user, screen.getByRole('textbox', { name: 'Title' }), 'Arrival');
  await enter(user, screen.getByRole('textbox', { name: 'Release year' }), '2016');
  await enter(
    user,
    screen.getByRole('textbox', { name: 'Summary' }),
    'A linguist works with the military to talk to aliens.',
  );
  await user.click(await screen.findByRole('checkbox', { name: 'Science Fiction' }));
  await pickPerson(user, { list: 'director', search: 'vill', option: 'Denis Villeneuve' });
}

/** What the form's polite live region (LiveRegion) last announced. */
export function liveRegionText(): string {
  const region = document.querySelector('[role="status"][aria-live="polite"]');
  return (region?.textContent ?? '').replace(/\u00a0$/, '');
}

/** The names in a credit list, in order. */
export function creditNames(legend: 'Directors' | 'Cast'): string[] {
  const group = screen.getByRole('group', { name: legend });
  const list = within(group).queryByRole('list');
  if (!list) return [];
  return within(list)
    .getAllByRole('listitem')
    .map((item) =>
      within(item)
        .getByRole('button', { name: /^Remove / })
        .getAttribute('aria-label'),
    )
    .map((label) => (label ?? '').replace(/^Remove /, ''));
}
