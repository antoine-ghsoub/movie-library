// Picks a diverse set of films from the valid candidates. Pure and deterministic:
// the same candidates always give the same selection.

import { GENRES } from './genres.mjs';
import { compareByRank } from './normalize.mjs';

// ---------------------------------------------------------------------------
// Selection quotas

export const TARGET_COUNT = 500;
export const MIN_COUNT = 400;
export const MIN_YEAR = 1920;

/** Films per decade (keyed by first year). Sums to TARGET_COUNT; leans towards 1970 onward. */
export const DECADE_QUOTAS = {
  1920: 12,
  1930: 20,
  1940: 25,
  1950: 33,
  1960: 40,
  1970: 50,
  1980: 60,
  1990: 70,
  2000: 75,
  2010: 75,
  2020: 40,
};

/** At most this share of the selection may list English among its original languages. */
export const MAX_ENGLISH_SHARE = 0.7;
export const MAX_FILMS_PER_DIRECTOR = 6;
export const MIN_FILMS_PER_GENRE = 10;

// ---------------------------------------------------------------------------

export function decadeOf(year) {
  return Math.floor(year / 10) * 10;
}

export function isEnglish(film) {
  return film.languages.some((language) => (language.name ?? language) === 'English');
}

/**
 * Three passes over the candidates, each in rank order (most sitelinks first):
 *  1. genre floors: for each genre, rarest first, add its best films until it has `minPerGenre`;
 *  2. fill: add films while their decade still has quota left;
 *  3. top up: if decades ran short of good films, ignore decade quotas to reach `target`.
 * Every pass respects the per-director cap and the English-language cap.
 *
 * @template {{ id: string, sitelinks: number, year: number, genres: string[],
 *   languages: ({ name: string } | string)[], directors: { id: string }[] }} Film
 * @param {Film[]} candidates  valid candidates
 * @returns {Film[]} the selection, in rank order
 */
export function selectMovies(
  candidates,
  {
    target = TARGET_COUNT,
    decadeQuotas = DECADE_QUOTAS,
    maxEnglishShare = MAX_ENGLISH_SHARE,
    maxPerDirector = MAX_FILMS_PER_DIRECTOR,
    minPerGenre = MIN_FILMS_PER_GENRE,
    minYear = MIN_YEAR,
  } = {},
) {
  const ranked = candidates.filter((film) => film.year >= minYear).sort(compareByRank);
  const maxEnglish = Math.floor(target * maxEnglishShare);

  const selected = new Set();
  const perDecade = new Map();
  const perDirector = new Map();
  const perGenre = new Map();
  let english = 0;

  const increment = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

  function fits(film, { ignoreDecadeQuota = false } = {}) {
    if (selected.has(film) || selected.size >= target) return false;
    if (isEnglish(film) && english >= maxEnglish) return false;
    if (film.directors.some((director) => (perDirector.get(director.id) ?? 0) >= maxPerDirector)) return false;
    const decade = decadeOf(film.year);
    return ignoreDecadeQuota || (perDecade.get(decade) ?? 0) < (decadeQuotas[decade] ?? 0);
  }

  function add(film) {
    selected.add(film);
    increment(perDecade, decadeOf(film.year));
    film.directors.forEach((director) => increment(perDirector, director.id));
    film.genres.forEach((genre) => increment(perGenre, genre));
    if (isEnglish(film)) english += 1;
  }

  // Pass 1: genre floors, starting with the genre that has the fewest candidates.
  const available = (genre) => ranked.filter((film) => film.genres.includes(genre)).length;
  const genresRarestFirst = [...GENRES].sort((a, b) => available(a) - available(b) || a.localeCompare(b));
  for (const genre of genresRarestFirst) {
    for (const film of ranked) {
      if ((perGenre.get(genre) ?? 0) >= minPerGenre) break;
      if (film.genres.includes(genre) && fits(film)) add(film);
    }
  }

  // Pass 2: fill each decade by rank.
  for (const film of ranked) if (fits(film)) add(film);

  // Pass 3: spend quota that some decades could not use on the best remaining films.
  for (const film of ranked) if (fits(film, { ignoreDecadeQuota: true })) add(film);

  return ranked.filter((film) => selected.has(film));
}
