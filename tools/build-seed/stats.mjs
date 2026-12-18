// Summary statistics for a list of output records, as printed by the build and by --check.

import { GENRES } from './genres.mjs';
import { decadeOf, isEnglish } from './select.mjs';
import { countBy } from './validate.mjs';

const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : 'n/a');

/** @param {object[]} movies output records */
export function summarize(movies) {
  const total = movies.length;
  const perDirector = [...countBy(movies, (movie) => movie.directors.map((d) => d.name))].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const maxPerDirector = perDirector[0]?.[1] ?? 0;
  const perDecade = [...countBy(movies, (movie) => [decadeOf(movie.year)])].sort(
    (a, b) => a[0] - b[0],
  );
  const perGenre = countBy(movies, (movie) => movie.genres);
  const perLanguage = [...countBy(movies, (movie) => movie.languages.slice(0, 1))].sort(
    (a, b) => b[1] - a[1],
  );
  const licenses = countBy(movies, (movie) => [movie.poster.license]);
  const castSizes = movies.map((movie) => movie.cast.length);

  return {
    count: total,
    perDecade: perDecade.map(([decade, count]) => `${decade}s ${count}`),
    perGenre: GENRES.map((genre) => `${genre} ${perGenre.get(genre) ?? 0}`),
    englishShare: percent(movies.filter(isEnglish).length, total),
    topFirstLanguages: perLanguage.slice(0, 10).map(([language, count]) => `${language} ${count}`),
    maxFilmsPerDirector: `${maxPerDirector} (${perDirector
      .filter(([, count]) => count === maxPerDirector)
      .map(([name]) => name)
      .join(', ')})`,
    posterLicenses: `free ${licenses.get('free') ?? 0}, non-free ${licenses.get('non-free') ?? 0}`,
    withRuntime: percent(movies.filter((movie) => movie.runtimeMinutes !== null).length, total),
    withImdbId: percent(movies.filter((movie) => movie.imdbId !== null).length, total),
    withFivePlusCast: percent(castSizes.filter((size) => size >= 5).length, total),
    withNoCast: movies.filter((movie) => movie.cast.length === 0).length,
    overviewLength: `min ${Math.min(...movies.map((m) => m.overview.length))}, max ${Math.max(
      ...movies.map((m) => m.overview.length),
    )}`,
  };
}

export function formatSummary(summary) {
  return Object.entries(summary)
    .map(
      ([key, value]) => `  ${key.padEnd(20)} ${Array.isArray(value) ? value.join(' | ') : value}`,
    )
    .join('\n');
}
