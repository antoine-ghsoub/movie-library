import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { MovieFiltersDto, MovieListQueryDto } from '../../movies/dto/movie-filters.dto.js';
import { planMovieList } from '../../movies/movie-list-plan.js';
import { normaliseAiOutput, type NormaliseContext } from './normalise-ai-output.js';
import { EMPTY_AI_OUTPUT, type AiOutput } from './prompt.js';

const PEOPLE = [
  { id: 7, name: 'Denis Villeneuve' },
  { id: 8, name: 'Michael Mann' },
  { id: 9, name: 'Chris Evans' },
  { id: 10, name: 'Chris Evans' },
];

const context: NormaliseContext = {
  currentYear: 2026,
  languages: ['English', 'French'],
  findPerson: (name) => {
    const matches = PEOPLE.filter((person) => person.name.toLowerCase() === name.toLowerCase());
    return matches.length === 1 ? matches[0]! : null;
  },
};

const answer = (values: Partial<Record<keyof AiOutput, unknown>>) => ({
  ...EMPTY_AI_OUTPUT,
  explanation: 'Understood.',
  ...values,
});
const filtersOf = (values: Partial<Record<keyof AiOutput, unknown>>) =>
  normaliseAiOutput(answer(values), context)?.filters;

describe('normaliseAiOutput', () => {
  it('turns a well-formed answer into filters', () => {
    const result = normaliseAiOutput(
      answer({
        keywords: 'dune',
        genres: ['science-fiction', 'adventure'],
        people: ['Denis Villeneuve'],
        yearFrom: 2020,
        yearTo: 2024,
        runtimeMin: 120,
        runtimeMax: 180,
        minRating: 7.5,
        language: 'English',
        sort: '-rating',
        explanation: 'Sci-fi adventures by Denis Villeneuve from 2020 to 2024.',
      }),
      context,
    );

    expect(result).toEqual({
      filters: {
        q: 'dune',
        genre: ['science-fiction', 'adventure'],
        yearFrom: 2020,
        yearTo: 2024,
        runtimeMin: 120,
        runtimeMax: 180,
        minRating: 7.5,
        language: 'English',
        person: 7,
        sort: '-rating',
      },
      explanation: 'Sci-fi adventures by Denis Villeneuve from 2020 to 2024.',
    });
  });

  it('returns empty filters for an answer that understood nothing', () => {
    expect(filtersOf({})).toEqual({});
  });

  describe('envelope', () => {
    it.each([
      ['a string', 'sci-fi please'],
      ['a number', 42],
      ['null', null],
      ['an array', [{ genres: ['drama'] }]],
      ['an object without any expected property', { answer: 'drama' }],
    ])('rejects %s', (_label, structured) => {
      expect(normaliseAiOutput(structured, context)).toBeNull();
    });

    it('accepts an object with only some properties, the others unset', () => {
      expect(normaliseAiOutput({ genres: ['drama'] }, context)).toEqual({
        filters: { genre: ['drama'] },
        explanation: 'Drama films',
      });
    });

    it('ignores extra properties', () => {
      expect(filtersOf({ person: 1, q: 'x', sql: 'DROP TABLE movies' } as never)).toEqual({});
    });
  });

  describe('genres', () => {
    it('drops unknown genres and duplicates, accepts names, keeps at most 4', () => {
      expect(
        filtersOf({
          genres: ['drama', 'cyberpunk', 'Drama', 'Science Fiction', 'war', 'horror', 'comedy', 7],
        })?.genre,
      ).toEqual(['drama', 'science-fiction', 'war', 'horror']);
    });

    it('treats a wrong type as no genres', () => {
      expect(filtersOf({ genres: 'drama' })).toEqual({});
    });
  });

  describe('years', () => {
    it.each([
      [
        { yearFrom: 1990, yearTo: 1999 },
        { yearFrom: 1990, yearTo: 1999 },
      ],
      [
        { yearFrom: 1999, yearTo: 1990 },
        { yearFrom: 1990, yearTo: 1999 },
      ],
      [
        { yearFrom: 1500, yearTo: 3000 },
        { yearFrom: 1888, yearTo: 2031 },
      ],
      [{ yearFrom: 1994.6 }, { yearFrom: 1995 }],
      [
        { yearFrom: -1e308, yearTo: 1e308 },
        { yearFrom: 1888, yearTo: 2031 },
      ],
      [{ yearFrom: '1990', yearTo: true }, {}],
      [{ yearFrom: Number.NaN, yearTo: Number.POSITIVE_INFINITY }, {}],
    ])('%j -> %j', (values, expected) => {
      expect(filtersOf(values)).toEqual(expected);
    });
  });

  describe('runtime', () => {
    it.each([
      [{ runtimeMax: 120 }, { runtimeMax: 120 }],
      [
        { runtimeMin: 180, runtimeMax: 90 },
        { runtimeMin: 90, runtimeMax: 180 },
      ],
      [
        { runtimeMin: 0, runtimeMax: 99999 },
        { runtimeMin: 1, runtimeMax: 1000 },
      ],
      [{ runtimeMin: -5 }, { runtimeMin: 1 }],
      [{ runtimeMax: 89.5 }, { runtimeMax: 90 }],
      [{ runtimeMin: '90' }, {}],
    ])('%j -> %j', (values, expected) => {
      expect(filtersOf(values)).toEqual(expected);
    });
  });

  describe('rating', () => {
    it.each([
      [7, 7],
      [7.25, 7.3],
      [0.4, 1],
      [11, 10],
      [1e9, 10],
      [0, undefined],
      [-3, undefined],
      ['8', undefined],
    ])('%j -> %j', (minRating, expected) => {
      expect(filtersOf({ minRating })?.minRating).toBe(expected);
    });
  });

  describe('language', () => {
    it('keeps a catalog language, in the catalog spelling', () => {
      expect(filtersOf({ language: ' french ' })).toEqual({ language: 'French' });
    });

    it.each([['Klingon'], [''], [42], [{ name: 'English' }]])('drops %j', (language) => {
      expect(filtersOf({ language })).toEqual({});
    });
  });

  describe('people', () => {
    it('uses the first name that matches exactly one person; other names become keywords', () => {
      // Chris Evans is ambiguous (two people), Michael Mann matches one, Denis Villeneuve would
      // too but the filter takes one person.
      expect(
        filtersOf({
          keywords: 'heist',
          people: ['Chris Evans', 'michael mann', 'Denis Villeneuve'],
        }),
      ).toEqual({ q: 'heist Chris Evans Denis Villeneuve', person: 8 });
      expect(filtersOf({ people: ['Nobody Known'] })).toEqual({ q: 'Nobody Known' });
    });

    it('ignores non-strings, blanks, very long names and duplicates', () => {
      expect(filtersOf({ people: [12, '  ', 'x'.repeat(101), 'Nobody', 'NOBODY', null] })).toEqual({
        q: 'Nobody',
      });
    });

    it('keeps at most three names', () => {
      expect(filtersOf({ people: ['A', 'B', 'C', 'D'] })).toEqual({ q: 'A B C' });
    });
  });

  describe('keywords and sort', () => {
    it('collapses whitespace and removes control characters', () => {
      expect(filtersOf({ keywords: '  blade\n\trunner\u0000 ' })).toEqual({ q: 'blade runner' });
    });

    it('cuts keywords to the length of q', () => {
      const q = filtersOf({ keywords: 'word '.repeat(100) })?.q;
      expect(q?.length).toBeLessThanOrEqual(200);
      expect(q?.endsWith('word')).toBe(true);
    });

    it.each([
      [{ sort: '-year' }, { sort: '-year' }],
      [{ sort: 'random' }, {}],
      [{ sort: 'relevance' }, {}],
      [
        { sort: 'relevance', keywords: 'space' },
        { sort: 'relevance', q: 'space' },
      ],
      [{ sort: 7 }, {}],
    ])('sort %j -> %j', (values, expected) => {
      expect(filtersOf(values)).toEqual(expected);
    });

    it.each(['!!!', '  *** ', '"()"'])(
      'drops keywords %j with nothing searchable, and the relevance sort with them',
      (keywords) => {
        const filters = filtersOf({ keywords, sort: 'relevance', genres: ['drama'] });

        expect(filters).toEqual({ genre: ['drama'] });
        const dto = plainToInstance(MovieListQueryDto, filters);
        expect(validateSync(dto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
        expect(planMovieList(dto)).toMatchObject({ sort: 'popular', filters: { match: null } });
      },
    );
  });

  describe('explanation', () => {
    it('makes it one plain line of at most 200 characters', () => {
      const explanation = normaliseAiOutput(
        answer({ explanation: `Line one\nline two ${'very '.repeat(60)}long` }),
        context,
      )?.explanation;

      expect(explanation).toMatch(/^Line one line two very/);
      expect(explanation?.length).toBeLessThanOrEqual(200);
      expect(explanation?.endsWith('…')).toBe(true);
    });

    it('describes the filters when the model gave no explanation', () => {
      expect(
        normaliseAiOutput(
          answer({ genres: ['war'], people: ['Denis Villeneuve'], explanation: ' ' }),
          context,
        )?.explanation,
      ).toBe('War films with Denis Villeneuve');
    });
  });

  it('always produces filters that GET /movies accepts, whatever the model sent', () => {
    const hostile: unknown[] = [
      answer({
        keywords: 'x'.repeat(10_000),
        genres: Array.from({ length: 100 }, () => 'drama'),
        people: Array.from({ length: 100 }, (_, i) => `Person ${i}`),
        yearFrom: 9e15,
        yearTo: -9e15,
        runtimeMin: 1e300,
        runtimeMax: -1e300,
        minRating: 1e300,
        language: 'E'.repeat(1000),
        sort: 'relevance',
        explanation: '<script>alert(1)</script>'.repeat(50),
      }),
      { keywords: ['array'], genres: { drama: true }, yearFrom: {}, language: [] },
      { __proto__: { genres: ['drama'] }, constructor: 'x', explanation: 'ok' },
    ];
    for (const structured of hostile) {
      const result = normaliseAiOutput(structured, context);
      expect(result).not.toBeNull();
      expect(validateSync(plainToInstance(MovieFiltersDto, result!.filters))).toEqual([]);
      expect(result!.explanation.length).toBeLessThanOrEqual(200);
    }
  });
});
