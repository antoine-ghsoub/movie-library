// The movie DTOs carry the most validation rules of the contract; these tests run them through
// the real global ValidationPipe.
import type { ArgumentMetadata, Type } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { maxMovieYear } from '../../../common/domain.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { createValidationPipe } from '../../../common/http/validation.js';
import { loadBundledSnapshot } from '../../../seed/seed-snapshot.js';
import { MovieListQueryDto } from './movie-filters.dto.js';
import { CreateMovieDto, UpdateMovieDto } from './movie-input.dto.js';

const pipe = createValidationPipe();

function validate<T>(metatype: Type<T>, value: unknown, type: ArgumentMetadata['type'] = 'body') {
  return pipe.transform(value, { type, metatype }) as Promise<T>;
}

/**
 * The distinct paths of the field errors, sorted, or [] when validation passes. (A field that
 * fails several constraints has one error entry per constraint.)
 */
async function errorPaths<T>(metatype: Type<T>, value: unknown): Promise<string[]> {
  try {
    await validate(metatype, value);
    return [];
  } catch (error) {
    if (error instanceof ProblemException) {
      return [...new Set((error.errors ?? []).map((fieldError) => fieldError.path))].sort();
    }
    throw error;
  }
}

const validMovie = {
  title: 'Arrival',
  year: 2016,
  overview: 'A linguist works with the military to talk to aliens.',
  genreSlugs: ['science-fiction', 'drama'],
  directors: [{ name: 'Denis Villeneuve' }],
  cast: [{ id: 3 }, { name: 'Jeremy Renner' }],
};

describe('MovieListQueryDto', () => {
  it('converts query strings and applies the default limit', async () => {
    const query = await validate(
      MovieListQueryDto,
      { genre: 'drama', yearFrom: '1990', minRating: '7.5', person: '31' },
      'query',
    );

    expect(query).toBeInstanceOf(MovieListQueryDto);
    expect({ ...query }).toEqual({
      genre: ['drama'],
      yearFrom: 1990,
      minRating: 7.5,
      person: 31,
      limit: 24,
    });
  });

  it('keeps repeated genres as an array', async () => {
    const query = await validate(MovieListQueryDto, { genre: ['drama', 'war'] }, 'query');

    expect(query.genre).toEqual(['drama', 'war']);
  });

  it.each([
    [{ limit: '61' }, ['limit']],
    [{ limit: 'ten' }, ['limit']],
    [{ yearFrom: '1887' }, ['yearFrom']],
    [{ minRating: '11' }, ['minRating']],
    [{ sort: 'random' }, ['sort']],
    [{ genre: ['drama', 'cooking'] }, ['genre']],
    [{ q: 'x'.repeat(201) }, ['q']],
    [{ unknown: '1' }, ['unknown']],
  ])('rejects %o', async (query, paths) => {
    expect(await errorPaths(MovieListQueryDto, query)).toEqual(paths);
  });
});

describe('CreateMovieDto', () => {
  it('accepts a complete movie and trims text', async () => {
    const movie = await validate(CreateMovieDto, { ...validMovie, title: '  Arrival  ' });

    expect(movie.title).toBe('Arrival');
  });

  it('accepts null for the optional fields', async () => {
    const paths = await errorPaths(CreateMovieDto, {
      ...validMovie,
      originalTitle: null,
      runtimeMinutes: null,
      posterUrl: null,
      language: null,
      country: null,
    });

    expect(paths).toEqual([]);
  });

  it.each([
    ['year before 1888', { year: 1887 }, ['year']],
    ['year too far ahead', { year: maxMovieYear() + 1 }, ['year']],
    ['year as a string', { year: '2016' }, ['year']],
    ['blank title', { title: '   ' }, ['title']],
    ['http poster', { posterUrl: 'http://example.com/p.jpg' }, ['posterUrl']],
    ['no genre', { genreSlugs: [] }, ['genreSlugs']],
    ['five genres', { genreSlugs: ['action', 'drama', 'war', 'crime', 'horror'] }, ['genreSlugs']],
    ['duplicate genre', { genreSlugs: ['drama', 'drama'] }, ['genreSlugs']],
    ['no director', { directors: [] }, ['directors']],
    [
      'nine cast members',
      { cast: Array.from({ length: 9 }, (_, id) => ({ id: id + 1 })) },
      ['cast'],
    ],
    ['zero runtime', { runtimeMinutes: 0 }, ['runtimeMinutes']],
  ])('rejects %s', async (_label, change, paths) => {
    expect(await errorPaths(CreateMovieDto, { ...validMovie, ...change })).toEqual(paths);
  });

  it('accepts the latest allowed year', async () => {
    expect(await errorPaths(CreateMovieDto, { ...validMovie, year: maxMovieYear() })).toEqual([]);
  });

  describe('credits', () => {
    it('require an id or a name', async () => {
      expect(await errorPaths(CreateMovieDto, { ...validMovie, directors: [{}] })).toEqual([
        'directors.0.id',
        'directors.0.name',
      ]);
    });

    it('refuse an id and a name together', async () => {
      const paths = await errorPaths(CreateMovieDto, {
        ...validMovie,
        cast: [{ id: 3, name: 'Amy Adams' }],
      });

      expect(paths).toEqual(['cast.0.id']);
    });

    it('validate each field', async () => {
      const paths = await errorPaths(CreateMovieDto, {
        ...validMovie,
        directors: [{ id: 0 }, { name: '' }, { id: 1, extra: true }],
      });

      expect(paths).toEqual(['directors.0.id', 'directors.1.name', 'directors.2.extra']);
    });
  });
});

describe('posterUrl', () => {
  const HOSTS_MESSAGE =
    'posterUrl must be an https URL on one of these hosts: upload.wikimedia.org, ' +
    'thumb.wikimedia.org (without a user name, password or port)';

  /** The messages of the posterUrl errors, or [] when the value passes. */
  async function posterMessages(posterUrl: unknown): Promise<string[]> {
    try {
      await validate(UpdateMovieDto, { posterUrl });
      return [];
    } catch (error) {
      if (error instanceof ProblemException) {
        return (error.errors ?? [])
          .filter((fieldError) => fieldError.path === 'posterUrl')
          .map((fieldError) => fieldError.message);
      }
      throw error;
    }
  }

  it('accepts every poster URL of the seed snapshot', async () => {
    const urls = loadBundledSnapshot().movies.flatMap((movie) =>
      movie.poster ? [movie.poster.url] : [],
    );
    expect(urls.length).toBeGreaterThan(400);

    const refused: string[] = [];
    for (const url of urls) {
      if ((await posterMessages(url)).length > 0) {
        refused.push(url);
      }
    }
    expect(refused).toEqual([]);
  });

  it.each([
    ['another host', 'https://images.example.com/poster.jpg'],
    ['plain http', 'http://upload.wikimedia.org/wikipedia/en/a/a1/Poster.jpg'],
    ['the host as a user name', 'https://upload.wikimedia.org@evil.example/x.png'],
    ['a user name and password', 'https://user:secret@upload.wikimedia.org/x.png'],
    ['a port', 'https://upload.wikimedia.org:8443/x.png'],
    ['the default port written out', 'https://upload.wikimedia.org:443/x.png'],
    ['a look-alike subdomain', 'https://upload.wikimedia.org.evil.example/x.png'],
    ['a look-alike host', 'https://upload-wikimedia.org/x.png'],
    ['another Wikimedia host', 'https://commons.wikimedia.org/x.png'],
    ['backslashes the URL parser would repair', 'https:\\\\upload.wikimedia.org\\x.png'],
    ['an upper-case host', 'https://UPLOAD.WIKIMEDIA.ORG/x.png'],
  ])('rejects %s, naming the allowed hosts', async (_label, posterUrl) => {
    expect(await posterMessages(posterUrl)).toContain(HOSTS_MESSAGE);
  });
});

describe('UpdateMovieDto', () => {
  it('accepts an empty patch and any subset of fields', async () => {
    expect(await errorPaths(UpdateMovieDto, {})).toEqual([]);
    expect(await errorPaths(UpdateMovieDto, { title: 'New', genreSlugs: ['war'] })).toEqual([]);
  });

  it('clears nullable fields with null but refuses null for required ones', async () => {
    expect(await errorPaths(UpdateMovieDto, { originalTitle: null, posterUrl: null })).toEqual([]);
    expect(await errorPaths(UpdateMovieDto, { title: null, year: null })).toEqual([
      'title',
      'year',
    ]);
  });

  it('keeps the create rules', async () => {
    expect(await errorPaths(UpdateMovieDto, { year: 1700, directors: [] })).toEqual([
      'directors',
      'year',
    ]);
  });
});
