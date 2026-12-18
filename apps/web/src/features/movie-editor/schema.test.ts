import { describe, expect, it } from 'vitest';
import { makeMovieDetail } from '@/test/fixtures';
import {
  EMPTY_MOVIE_FORM,
  isAllowedPosterUrl,
  maxMovieYear,
  movieFormSchema,
  movieToFields,
  movieToFormValues,
  POSTER_HOSTS,
  toCreateInput,
  toUpdateInput,
  type MovieFormValues,
} from './schema';

const valid: MovieFormValues = {
  ...EMPTY_MOVIE_FORM,
  title: 'Arrival',
  year: '2016',
  overview: 'A linguist works with the military to talk to aliens.',
  genreSlugs: ['science-fiction'],
  directors: [{ personId: 31, name: 'Denis Villeneuve' }],
};

const text = (length: number) => 'x'.repeat(length);
const credits = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ personId: index + 1, name: `Person ${index}` }));
const httpsUrl = (length: number) => {
  const start = 'https://upload.wikimedia.org/';
  return start + text(length - start.length);
};

/** The dotted paths that fail, or [] when the form is valid. */
function errorPaths(change: Partial<MovieFormValues>): string[] {
  const result = movieFormSchema.safeParse({ ...valid, ...change });
  if (result.success) return [];
  return [...new Set(result.error.issues.map((issue) => issue.path.join('.')))].sort();
}

describe('movieFormSchema limits (the same as CreateMovieDto)', () => {
  it('accepts the minimal valid film', () => {
    expect(errorPaths({})).toEqual([]);
  });

  it.each<[string, Partial<MovieFormValues>, string[]]>([
    ['empty title', { title: '' }, ['title']],
    ['blank title', { title: '   ' }, ['title']],
    ['title of 200 characters', { title: text(200) }, []],
    ['title of 201 characters', { title: text(201) }, ['title']],
    ['empty original title', { originalTitle: '' }, []],
    ['original title of 200 characters', { originalTitle: text(200) }, []],
    ['original title of 201 characters', { originalTitle: text(201) }, ['originalTitle']],
    ['empty year', { year: '' }, ['year']],
    ['year that is not a number', { year: '19x2' }, ['year']],
    ['decimal year', { year: '1982.5' }, ['year']],
    ['year 1887', { year: '1887' }, ['year']],
    ['year 1888', { year: '1888' }, []],
    ['latest allowed year', { year: String(maxMovieYear()) }, []],
    ['year after the latest allowed', { year: String(maxMovieYear() + 1) }, ['year']],
    ['empty runtime', { runtimeMinutes: '' }, []],
    ['runtime 0', { runtimeMinutes: '0' }, ['runtimeMinutes']],
    ['runtime 1', { runtimeMinutes: '1' }, []],
    ['runtime 1000', { runtimeMinutes: '1000' }, []],
    ['runtime 1001', { runtimeMinutes: '1001' }, ['runtimeMinutes']],
    ['decimal runtime', { runtimeMinutes: '90.5' }, ['runtimeMinutes']],
    ['negative runtime', { runtimeMinutes: '-5' }, ['runtimeMinutes']],
    ['empty summary', { overview: ' ' }, ['overview']],
    ['summary of 5000 characters', { overview: text(5000) }, []],
    ['summary of 5001 characters', { overview: text(5001) }, ['overview']],
    ['no genre', { genreSlugs: [] }, ['genreSlugs']],
    ['four genres', { genreSlugs: ['action', 'drama', 'war', 'horror'] }, []],
    [
      'five genres',
      { genreSlugs: ['action', 'drama', 'war', 'horror', 'thriller'] },
      ['genreSlugs'],
    ],
    ['the same genre twice', { genreSlugs: ['drama', 'drama'] }, ['genreSlugs']],
    ['no director', { directors: [] }, ['directors']],
    ['three directors', { directors: credits(3) }, []],
    ['four directors', { directors: credits(4) }, ['directors']],
    ['no cast', { cast: [] }, []],
    ['eight cast members', { cast: credits(8) }, []],
    ['nine cast members', { cast: credits(9) }, ['cast']],
    ['new person without a name', { cast: [{ personId: null, name: '  ' }] }, ['cast.0.name']],
    ['new name of 200 characters', { cast: [{ personId: null, name: text(200) }] }, []],
    [
      'new name of 201 characters',
      { cast: [{ personId: null, name: text(201) }] },
      ['cast.0.name'],
    ],
    ['person id 0', { directors: [{ personId: 0, name: 'Nobody' }] }, ['directors.0.personId']],
    ['empty language', { language: '' }, []],
    ['language of 40 characters', { language: text(40) }, []],
    ['language of 41 characters', { language: text(41) }, ['language']],
    ['country of 60 characters', { country: text(60) }, []],
    ['country of 61 characters', { country: text(61) }, ['country']],
    ['empty poster address', { posterUrl: '' }, []],
    ['https poster address', { posterUrl: 'https://upload.wikimedia.org/a.jpg' }, []],
    ['http poster address', { posterUrl: 'http://upload.wikimedia.org/a.jpg' }, ['posterUrl']],
    ['poster address without a scheme', { posterUrl: 'upload.wikimedia.org/a.jpg' }, ['posterUrl']],
    ['poster host without a domain', { posterUrl: 'https://localhost/a.jpg' }, ['posterUrl']],
    ['poster address with a space', { posterUrl: 'https://example.org/a b.jpg' }, ['posterUrl']],
    ['poster address of 2048 characters', { posterUrl: httpsUrl(2048) }, []],
    ['poster address of 2049 characters', { posterUrl: httpsUrl(2049) }, ['posterUrl']],
  ])('%s', (_label, change, paths) => {
    expect(errorPaths(change)).toEqual(paths);
  });

  it('says which years are allowed', () => {
    const result = movieFormSchema.safeParse({ ...valid, year: '1700' });
    expect(result.error?.issues[0]?.message).toBe(`Enter a year from 1888 to ${maxMovieYear()}.`);
  });
});

describe('isAllowedPosterUrl (the same rule as the API’s @IsPosterUrl)', () => {
  it.each([
    'https://upload.wikimedia.org/wikipedia/en/d/df/Arrival%2C_Movie_Poster.jpg',
    'https://thumb.wikimedia.org/a.jpg',
    'https://upload.wikimedia.org/a.jpg?width=300',
  ])('accepts %s', (url) => {
    expect(isAllowedPosterUrl(url)).toBe(true);
  });

  it.each([
    ['another host', 'https://example.org/a.jpg'],
    ['a look-alike host', 'https://upload.wikimedia.org.example.com/a.jpg'],
    ['a sub-domain of an allowed host', 'https://x.upload.wikimedia.org/a.jpg'],
    ['the parent domain', 'https://wikimedia.org/a.jpg'],
    ['http', 'http://upload.wikimedia.org/a.jpg'],
    ['a port', 'https://upload.wikimedia.org:8443/a.jpg'],
    ['an explicit default port', 'https://upload.wikimedia.org:443/a.jpg'],
    ['a user name', 'https://someone@upload.wikimedia.org/a.jpg'],
    ['a user name and password', 'https://someone:secret@upload.wikimedia.org/a.jpg'],
    ['an upper-case host', 'https://UPLOAD.wikimedia.org/a.jpg'],
    ['backslashes', 'https:\\\\upload.wikimedia.org\\a.jpg'],
    ['no slashes after the scheme', 'https:upload.wikimedia.org/a.jpg'],
    ['no path', 'https://upload.wikimedia.org'],
    ['a space', 'https://upload.wikimedia.org/a b.jpg'],
    ['no scheme', 'upload.wikimedia.org/a.jpg'],
  ])('refuses %s', (_label, url) => {
    expect(isAllowedPosterUrl(url)).toBe(false);
  });

  it('names both allowed hosts in the form’s message', () => {
    const result = movieFormSchema.safeParse({ ...valid, posterUrl: 'https://example.org/a.jpg' });
    const message = result.error?.issues[0]?.message;
    for (const host of POSTER_HOSTS) expect(message).toContain(host);
  });
});

describe('movieFormSchema output', () => {
  it('trims text, turns empty optional fields into null and numbers into numbers', () => {
    const fields = movieFormSchema.parse({
      ...valid,
      title: '  Arrival ',
      year: ' 2016 ',
      runtimeMinutes: '116',
      originalTitle: '   ',
      language: ' English ',
    });

    expect(fields).toMatchObject({
      title: 'Arrival',
      year: 2016,
      runtimeMinutes: 116,
      originalTitle: null,
      language: 'English',
      country: null,
      posterUrl: null,
    });
  });

  it('sends existing people by id and new people by trimmed name', () => {
    const fields = movieFormSchema.parse({
      ...valid,
      cast: [
        { personId: 32, name: 'Amy Adams' },
        { personId: null, name: '  Jeremy Renner ' },
      ],
    });

    expect(fields.cast).toEqual([{ id: 32 }, { name: 'Jeremy Renner' }]);
  });

  it('puts genres in the API order', () => {
    const fields = movieFormSchema.parse({ ...valid, genreSlugs: ['war', 'action', 'drama'] });
    expect(fields.genreSlugs).toEqual(['action', 'drama', 'war']);
  });
});

describe('request bodies', () => {
  it('leaves empty optional fields out of a new film', () => {
    const body = toCreateInput(movieFormSchema.parse({ ...valid, runtimeMinutes: '116' }));

    expect(body).toEqual({
      title: 'Arrival',
      year: 2016,
      runtimeMinutes: 116,
      overview: 'A linguist works with the military to talk to aliens.',
      genreSlugs: ['science-fiction'],
      directors: [{ id: 31 }],
      cast: [],
    });
  });

  const movie = makeMovieDetail({
    id: 42,
    title: 'Blade Runner',
    originalTitle: null,
    genres: [
      { slug: 'science-fiction', name: 'Science Fiction' },
      { slug: 'drama', name: 'Drama' },
    ],
    directors: [{ id: 35, name: 'Ridley Scott' }],
    cast: [
      { id: 36, name: 'Harrison Ford' },
      { id: 37, name: 'Rutger Hauer' },
    ],
  });

  it('sends nothing when the loaded film is submitted unchanged', () => {
    const fields = movieFormSchema.parse(movieToFormValues(movie));
    expect(toUpdateInput(movieToFields(movie), fields)).toEqual({});
  });

  it('sends only the changed fields, null to clear one and whole lists', () => {
    const values = movieToFormValues(movie);
    const fields = movieFormSchema.parse({
      ...values,
      title: 'Blade Runner: The Final Cut',
      language: '',
      cast: [values.cast[1], values.cast[0]],
    });

    expect(toUpdateInput(movieToFields(movie), fields)).toEqual({
      title: 'Blade Runner: The Final Cut',
      language: null,
      cast: [{ id: 37 }, { id: 36 }],
    });
  });
});
