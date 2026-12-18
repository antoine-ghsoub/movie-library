// Validation rules for single movie records and for the whole snapshot document.
// Used by the builder to drop unusable films and by `--check` to audit movies.json.

import { GENRES, MAX_GENRES_PER_FILM } from './genres.mjs';
import {
  MAX_CAST,
  MAX_DIRECTORS,
  MAX_OVERVIEW_LENGTH,
  MIN_FEATURE_MINUTES,
  MIN_OVERVIEW_LENGTH,
  STANDARD_THUMB_WIDTHS,
  compareQids,
} from './normalize.mjs';
import {
  MAX_ENGLISH_SHARE,
  MAX_FILMS_PER_DIRECTOR,
  MIN_COUNT,
  MIN_FILMS_PER_GENRE,
  MIN_YEAR,
  isEnglish,
} from './select.mjs';

export const RECORD_KEYS = [
  'id',
  'imdbId',
  'title',
  'year',
  'runtimeMinutes',
  'directors',
  'cast',
  'genres',
  'languages',
  'countries',
  'overview',
  'poster',
  'wikipediaUrl',
  'sitelinks',
];
export const POSTER_KEYS = ['url', 'width', 'height', 'license'];
export const META_KEYS = ['generatedAt', 'count', 'sources', 'genres'];
export const MIN_SITELINKS = 30;
/** Posters must be clearly portrait; wider images are usually banners or film stills. */
export const MIN_POSTER_ASPECT = 1.2;

const POSTER_URL = /^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/(en|commons)\/[^?#\s]+$/;

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';
const sameKeys = (object, keys) => JSON.stringify(Object.keys(object)) === JSON.stringify(keys);
const isPerson = (value) =>
  /^Q\d+$/.test(value?.id) && isNonEmptyString(value?.name) && sameKeys(value, ['id', 'name']);
const isUnique = (values) => new Set(values).size === values.length;

function posterProblems(poster) {
  if (!poster) return ['no poster'];
  const problems = [];
  if (!sameKeys(poster, POSTER_KEYS)) problems.push('poster keys out of order');
  if (!POSTER_URL.test(poster.url ?? '')) problems.push('poster URL is not a Wikimedia upload URL');
  if (!isPositiveInteger(poster.width) || !isPositiveInteger(poster.height))
    problems.push('poster size missing');
  else if (poster.height < poster.width * MIN_POSTER_ASPECT)
    problems.push('poster is not portrait (banner or still)');
  const isCommons = poster.url?.includes('/wikipedia/commons/');
  if (poster.license !== (isCommons ? 'free' : 'non-free'))
    problems.push('poster license does not match its host');
  if (poster.url?.includes('/thumb/') && !STANDARD_THUMB_WIDTHS.includes(poster.width)) {
    problems.push('poster thumbnail width is not a standard step');
  }
  return problems;
}

/**
 * @param {object} movie  an output record
 * @param {{ maxYear?: number }} [options]
 * @returns {string[]} problems; empty when the record is valid
 */
export function validateMovie(movie, { maxYear = new Date().getUTCFullYear() } = {}) {
  const problems = [];
  const fail = (condition, problem) => {
    if (condition) problems.push(problem);
  };

  fail(!sameKeys(movie, RECORD_KEYS), 'record keys out of order');
  fail(!/^Q\d+$/.test(movie.id), 'bad id');
  fail(movie.imdbId !== null && !/^tt\d+$/.test(movie.imdbId), 'bad IMDb id');
  fail(!isNonEmptyString(movie.title), 'no title');
  fail(!Number.isInteger(movie.year) || movie.year < 1888 || movie.year > maxYear, 'no valid year');
  fail(
    movie.runtimeMinutes !== null &&
      !(Number.isInteger(movie.runtimeMinutes) && movie.runtimeMinutes >= MIN_FEATURE_MINUTES),
    'bad runtime',
  );

  const directors = movie.directors ?? [];
  fail(directors.length === 0, 'no director');
  fail(directors.length > MAX_DIRECTORS || !directors.every(isPerson), 'bad directors');
  const cast = movie.cast ?? [];
  fail(
    cast.length > MAX_CAST || !cast.every(isPerson) || !isUnique(cast.map((person) => person.id)),
    'bad cast',
  );

  const genres = movie.genres ?? [];
  fail(genres.length === 0, 'no mapped genre');
  fail(
    genres.length > MAX_GENRES_PER_FILM ||
      !genres.every((genre) => GENRES.includes(genre)) ||
      !isUnique(genres) ||
      genres.join('|') !== [...genres].sort().join('|'),
    'bad genres',
  );

  for (const key of ['languages', 'countries']) {
    const values = movie[key];
    fail(
      !Array.isArray(values) || !values.every(isNonEmptyString) || !isUnique(values),
      `bad ${key}`,
    );
  }

  const overview = movie.overview ?? '';
  fail(overview.length < MIN_OVERVIEW_LENGTH, 'overview too short');
  fail(overview.length > MAX_OVERVIEW_LENGTH, 'overview too long');

  problems.push(...posterProblems(movie.poster));
  fail(
    !/^https:\/\/en\.wikipedia\.org\/wiki\/\S+$/.test(movie.wikipediaUrl ?? ''),
    'no Wikipedia URL',
  );
  fail(!Number.isInteger(movie.sitelinks) || movie.sitelinks < MIN_SITELINKS, 'bad sitelinks');
  return problems;
}

export function countBy(items, keysOf) {
  const counts = new Map();
  for (const item of items)
    for (const key of keysOf(item)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/**
 * Checks the rules that apply to the snapshot as a whole.
 * @param {{ meta: object, movies: object[] }} snapshot
 * @returns {string[]} problems; empty when the snapshot is valid
 */
export function validateSnapshot(snapshot) {
  const problems = [];
  const { meta, movies } = snapshot;

  if (!sameKeys(snapshot, ['meta', 'movies'])) problems.push('top-level keys must be meta, movies');
  if (!sameKeys(meta, META_KEYS)) problems.push(`meta keys must be ${META_KEYS.join(', ')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.generatedAt))
    problems.push('meta.generatedAt must be YYYY-MM-DD');
  if (meta.count !== movies.length)
    problems.push(`meta.count is ${meta.count} but there are ${movies.length} movies`);
  if (JSON.stringify(meta.genres) !== JSON.stringify(GENRES))
    problems.push('meta.genres differs from the genre list');
  if (movies.length < MIN_COUNT)
    problems.push(`only ${movies.length} movies (minimum ${MIN_COUNT})`);

  const maxYear = Number(meta.generatedAt.slice(0, 4));
  for (const movie of movies) {
    for (const problem of validateMovie(movie, { maxYear }))
      problems.push(`${movie.id} ${movie.title}: ${problem}`);
    if (movie.year < MIN_YEAR)
      problems.push(`${movie.id} ${movie.title}: released before ${MIN_YEAR}`);
  }

  const ids = movies.map((movie) => movie.id);
  if (!isUnique(ids)) problems.push('duplicate ids');
  if (ids.join() !== [...ids].sort(compareQids).join())
    problems.push('movies are not sorted by numeric QID');

  const englishShare = movies.filter(isEnglish).length / movies.length;
  if (englishShare > MAX_ENGLISH_SHARE) {
    problems.push(
      `English-language share ${(englishShare * 100).toFixed(1)}% is above ${MAX_ENGLISH_SHARE * 100}%`,
    );
  }
  for (const [director, count] of countBy(movies, (movie) =>
    movie.directors.map((d) => `${d.id} ${d.name}`),
  )) {
    if (count > MAX_FILMS_PER_DIRECTOR)
      problems.push(`${director} directs ${count} films (max ${MAX_FILMS_PER_DIRECTOR})`);
  }
  const perGenre = countBy(movies, (movie) => movie.genres);
  for (const genre of GENRES) {
    const count = perGenre.get(genre) ?? 0;
    if (count < MIN_FILMS_PER_GENRE)
      problems.push(`genre ${genre} has ${count} films (min ${MIN_FILMS_PER_GENRE})`);
  }
  return problems;
}
