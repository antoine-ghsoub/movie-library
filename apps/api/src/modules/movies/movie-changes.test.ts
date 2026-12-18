import { describe, expect, it } from 'vitest';
import { diffFields } from '../../common/audit/diff-fields.js';
import { CreateMovieDto, UpdateMovieDto } from './dto/movie-input.dto.js';
import {
  applyUpdate,
  changedColumns,
  creationDiff,
  newMovieColumns,
  snapshotOf,
  type MovieSnapshot,
} from './movie-changes.js';

const villeneuve = { id: 1, name: 'Denis Villeneuve' };
const adams = { id: 2, name: 'Amy Adams' };
const renner = { id: 3, name: 'Jeremy Renner' };

const stored: MovieSnapshot = {
  title: 'Arrival',
  originalTitle: 'Story of Your Life',
  year: 2016,
  runtimeMinutes: 116,
  overview: 'A linguist works with the military.',
  posterUrl: 'https://upload.wikimedia.org/arrival.jpg',
  language: 'English',
  country: 'United States',
  genres: ['drama', 'science-fiction'],
  directors: [villeneuve],
  cast: [adams, renner],
};

const patch = (fields: Partial<UpdateMovieDto>) => Object.assign(new UpdateMovieDto(), fields);

describe('snapshotOf', () => {
  it('keeps the editable columns only and sorts the genres', () => {
    const row = { ...stored, id: 9, popularity: 12, peopleText: 'x' };

    const snapshot = snapshotOf(row, ['science-fiction', 'drama'], [villeneuve], [adams, renner]);

    expect(snapshot).toEqual(stored);
  });
});

describe('newMovieColumns', () => {
  it('stores left-out optional fields as null', () => {
    const input = Object.assign(new CreateMovieDto(), {
      title: 'Arrival',
      year: 2016,
      overview: 'A linguist.',
    });

    expect(newMovieColumns(input)).toEqual({
      title: 'Arrival',
      originalTitle: null,
      year: 2016,
      runtimeMinutes: null,
      overview: 'A linguist.',
      posterUrl: null,
      language: null,
      country: null,
    });
  });
});

describe('applyUpdate', () => {
  it('changes only the fields that were sent', () => {
    expect(applyUpdate(stored, patch({ title: 'Arrival (2016)' }), {})).toEqual({
      ...stored,
      title: 'Arrival (2016)',
    });
  });

  it('clears optional fields sent as null', () => {
    const after = applyUpdate(stored, patch({ originalTitle: null, runtimeMinutes: null }), {});

    expect(after).toMatchObject({ originalTitle: null, runtimeMinutes: null, language: 'English' });
  });

  it('replaces the lists that were sent, whole', () => {
    const after = applyUpdate(stored, patch({ genreSlugs: ['war', 'drama'] }), { cast: [renner] });

    expect(after).toMatchObject({
      genres: ['drama', 'war'],
      directors: [villeneuve],
      cast: [renner],
    });
  });

  it('gives an empty diff when the sent values equal the stored ones', () => {
    const after = applyUpdate(
      stored,
      patch({ title: 'Arrival', genreSlugs: ['science-fiction', 'drama'] }),
      { directors: [{ ...villeneuve }] },
    );

    expect(diffFields(stored, after)).toEqual({});
  });

  it('sees a namesake as a different person', () => {
    const namesake = { id: 99, name: 'Amy Adams' };

    const after = applyUpdate(stored, patch({}), { cast: [namesake, renner] });

    expect(diffFields(stored, after)).toEqual({
      cast: { from: [adams, renner], to: [namesake, renner] },
    });
  });
});

describe('changedColumns', () => {
  it('lists the changed columns with their new values, and no list', () => {
    const after = { ...stored, year: 2017, language: null, cast: [adams] };

    expect(changedColumns(diffFields(stored, after), after)).toEqual({
      year: 2017,
      language: null,
    });
  });
});

describe('creationDiff', () => {
  it('records every value that was set, from null or from an empty list', () => {
    const created: MovieSnapshot = {
      ...stored,
      originalTitle: null,
      runtimeMinutes: null,
      posterUrl: null,
      country: null,
      cast: [],
    };

    expect(creationDiff(created)).toEqual({
      title: { from: null, to: 'Arrival' },
      year: { from: null, to: 2016 },
      overview: { from: null, to: 'A linguist works with the military.' },
      language: { from: null, to: 'English' },
      genres: { from: [], to: ['drama', 'science-fiction'] },
      directors: { from: [], to: [villeneuve] },
    });
  });
});
