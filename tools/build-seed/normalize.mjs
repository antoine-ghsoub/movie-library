// Pure functions that turn raw Wikidata / Wikipedia payloads into movie records.
// Nothing in this module touches the network or the file system.

import { mapGenres } from './genres.mjs';

export const MAX_DIRECTORS = 3;
export const MAX_CAST = 8;
export const MIN_OVERVIEW_LENGTH = 150;
export const MAX_OVERVIEW_LENGTH = 900;
export const MIN_FEATURE_MINUTES = 40; // the usual (AMPAS / BFI) feature-film threshold
/** Thumbnail widths Wikimedia serves to hotlinkers; any other width returns HTTP 400. */
export const STANDARD_THUMB_WIDTHS = [250, 330, 500];
const POSTER_THUMB_WIDTH = 500;

const MINUTES_PER_UNIT = { Q7727: 1, Q25235: 60, Q11574: 1 / 60 }; // minute, hour, second
const YEAR_PRECISION = 9; // Wikidata time precision: 9 = year, 10 = month, 11 = day

/** Classes and genres that mean "not a feature film" or "adult content". */
const NON_FEATURE_PATTERN =
  /\bshort film\b|\bfilm serial\b|\bfilm series\b|television series|miniseries|music video/;
// Only explicit pornography. Wikidata's "erotic film" and "sexploitation film" labels also tag
// mainstream releases such as Deadpool, Blue Velvet, Eyes Wide Shut and Magic Mike.
const ADULT_PATTERN = /pornograph|hardcore|softcore|pink film|adult film/;
// Propaganda made for the Nazi state (Triumph of the Will, The Eternal Jew, ...) is left out of
// the demo catalogue. Other propaganda films, such as Battleship Potemkin, stay in.
const NAZI_STATE = /^(Nazi Germany|German Reich)$/;

// Obvious variants only; historical states (Soviet Union, West Germany, ...) are kept as they are.
const COUNTRY_ALIASES = {
  'United States of America': 'United States',
  "People's Republic of China": 'China',
  'Republic of Ireland': 'Ireland',
  'Kingdom of the Netherlands': 'Netherlands',
  'Kingdom of Denmark': 'Denmark',
};
const LANGUAGE_ALIASES = {
  'American English': 'English',
  'British English': 'English',
  'Australian English': 'English',
  'Standard Chinese': 'Mandarin',
  'Mandarin Chinese': 'Mandarin',
  Putonghua: 'Mandarin',
  'Arabic script': 'Arabic',
  'Yue Chinese': 'Cantonese',
  'Brazilian Portuguese': 'Portuguese',
  'Modern Greek': 'Greek',
};

// ---------------------------------------------------------------------------
// Identifiers and ranking

const ENTITY_URI = /^http:\/\/www\.wikidata\.org\/entity\/(Q\d+)$/;

/** "http://www.wikidata.org/entity/Q42" -> "Q42"; null for blank nodes and other values. */
export function entityId(uri) {
  return ENTITY_URI.exec(uri ?? '')?.[1] ?? null;
}

export function qidNumber(id) {
  return Number(id.slice(1));
}

export function compareQids(a, b) {
  return qidNumber(a) - qidNumber(b);
}

/** Most-linked first; numeric QID breaks ties so the order never depends on the server. */
export function compareByRank(a, b) {
  return b.sitelinks - a.sitelinks || compareQids(a.id, b.id);
}

// ---------------------------------------------------------------------------
// Step 1: candidate pool

/**
 * One entry per film (a film can be an instance of several pooled classes).
 * @param {object[]} bindings  rows of { film, links, cls }
 * @param {string[]} animatedClasses
 * @returns {{ id: string, sitelinks: number, animated: boolean }[]} best-ranked first
 */
export function parsePool(bindings, animatedClasses) {
  const films = new Map();
  for (const row of bindings) {
    const id = entityId(row.film.value);
    const film = films.get(id) ?? { id, sitelinks: Number(row.links.value), animated: false };
    film.animated ||= animatedClasses.includes(entityId(row.cls.value));
    films.set(id, film);
  }
  return [...films.values()].sort(compareByRank);
}

// ---------------------------------------------------------------------------
// Step 2: film details

const ENTITY_PROPERTIES = ['class', 'director', 'genre', 'language', 'country'];

function emptyFacts() {
  return {
    titles: {}, // language code ("en" | "mul") -> label
    enwikiTitle: null,
    imdbIds: [],
    dates: [], // { time: "1997-12-19T00:00:00Z", precision: 11 }
    durations: [], // { amount: 194, unit: "Q7727" }
    // QID -> English label (or null when the item has none); Maps keep the values unique
    class: new Map(),
    director: new Map(),
    genre: new Map(),
    language: new Map(),
    country: new Map(),
  };
}

/**
 * Groups the rows of the details query by film.
 * For entity-valued rows the label is `valLabel` (English), falling back to `extra` (the "mul" label).
 * @returns {Map<string, ReturnType<typeof emptyFacts>>}
 */
export function groupDetailRows(bindings) {
  const films = new Map();
  for (const row of bindings) {
    const id = entityId(row.film.value);
    if (!films.has(id)) films.set(id, emptyFacts());
    const facts = films.get(id);
    const prop = row.prop.value;
    const value = row.val?.value;
    const extra = row.extra?.value;

    if (prop === 'title') facts.titles[extra] = value;
    else if (prop === 'enwiki') facts.enwikiTitle = extra;
    else if (prop === 'imdb') facts.imdbIds.push(value);
    else if (prop === 'date') facts.dates.push({ time: value, precision: Number(extra) });
    else if (prop === 'duration')
      facts.durations.push({ amount: Number(value), unit: entityId(extra) });
    else if (ENTITY_PROPERTIES.includes(prop)) {
      const valueId = entityId(value);
      if (valueId) facts[prop].set(valueId, row.valLabel?.value ?? extra ?? null);
    }
  }
  return films;
}

/** English label first, then the language-neutral "mul" label. */
export function pickTitle(titles) {
  return titles.en ?? titles.mul ?? null;
}

/** Earliest publication year among dates precise to at least a year. */
export function pickYear(dates) {
  const years = dates
    .filter((date) => date.precision >= YEAR_PRECISION)
    .map((date) => Number(/^([+-]?\d+)-/.exec(date.time)?.[1]))
    .filter(Number.isInteger);
  return years.length ? Math.min(...years) : null;
}

/** Lowest duration in whole minutes (theatrical cuts are usually the shortest); null when unknown. */
export function pickRuntime(durations) {
  const minutes = durations
    .filter((duration) => duration.unit in MINUTES_PER_UNIT)
    .map((duration) => Math.round(duration.amount * MINUTES_PER_UNIT[duration.unit]))
    .filter((value) => value > 0);
  return minutes.length ? Math.min(...minutes) : null;
}

/** Lowest valid "tt" identifier, so the choice is stable when an item lists several. */
export function pickImdbId(ids) {
  const valid = ids.filter((id) => /^tt\d+$/.test(id));
  valid.sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  return valid[0] ?? null;
}

export function normalizeCountry(name) {
  return COUNTRY_ALIASES[name] ?? name;
}

export function normalizeLanguage(name) {
  return LANGUAGE_ALIASES[name] ?? name;
}

/** Entity map -> [{ id, name }] in QID order, dropping items that have no usable label. */
export function labelledEntities(entities, normalizeName = (name) => name) {
  return [...entities]
    .filter(([, name]) => name)
    .map(([id, name]) => ({ id, name: normalizeName(name) }))
    .sort((a, b) => compareQids(a.id, b.id));
}

/** @returns {string | null} why the item is not a feature film we want, or null when it is fine */
export function exclusionReason(facts) {
  const labels = [...facts.class.values(), ...facts.genre.values()]
    .filter(Boolean)
    .map((label) => label.toLowerCase());
  if (labels.some((label) => ADULT_PATTERN.test(label))) return 'adult content';
  if (
    labels.includes('propaganda film') &&
    [...facts.country.values()].some((name) => NAZI_STATE.test(name))
  ) {
    return 'Nazi propaganda';
  }
  if (labels.some((label) => NON_FEATURE_PATTERN.test(label)))
    return 'not a feature film (short, serial or TV)';
  const runtime = pickRuntime(facts.durations);
  if (runtime !== null && runtime < MIN_FEATURE_MINUTES)
    return `runtime under ${MIN_FEATURE_MINUTES} minutes`;
  return null;
}

// ---------------------------------------------------------------------------
// Step 4: Wikipedia overview and poster

/**
 * First non-empty paragraph of a plain-text extract, tidied. Plain-text extracts drop the
 * pronunciation templates but keep their brackets, which leaves "Ben-Hur () is a 1959 ...".
 */
export function firstParagraph(extract) {
  const paragraph = (extract ?? '').split('\n').find((line) => line.trim() !== '') ?? '';
  return paragraph
    .replace(/\s+/g, ' ')
    .replace(/\s*\(\s*[,;]?\s*\)/g, '') // "Ben-Hur () is" -> "Ben-Hur is"
    .replace(/\(\s*[,;]\s*/g, '(') // "( ; French: ...)" -> "(French: ...)"
    .replace(/\s+([,;])/g, '$1') // "[ˈɕoːleː] , transl." -> "[ˈɕoːleː], transl."
    .trim();
}

const ABBREVIATION =
  /^(?:[A-Z]\.)+$|^(?:Mr|Mrs|Ms|Dr|Jr|Sr|St|Mt|Lt|Col|Gen|Sgt|No|vs|lit|Inc|Co|Ltd)\.$/;

/**
 * Shortens text to at most `max` characters, cutting after the last full sentence.
 * Falls back to a word boundary plus an ellipsis when no sentence end leaves enough text.
 */
export function truncateAtSentence(text, max = MAX_OVERVIEW_LENGTH, min = MIN_OVERVIEW_LENGTH) {
  if (text.length <= max) return text;
  let cut = -1;
  // A sentence ends with . ! or ? (optionally followed by a closing quote or bracket) and then a space.
  for (const match of text.slice(0, max + 1).matchAll(/[.!?]["'”’)\]]?(?=\s)/g)) {
    const end = match.index + match[0].length;
    const lastWord = /\S+$/.exec(text.slice(0, match.index + 1))[0];
    if (end <= max && !ABBREVIATION.test(lastWord)) cut = end;
  }
  if (cut >= min) return text.slice(0, cut);
  const lastSpace = text.lastIndexOf(' ', max - 1);
  return `${text.slice(0, lastSpace).replace(/[\s,;:]+$/, '')}…`;
}

export function makeOverview(extract) {
  return truncateAtSentence(firstParagraph(extract));
}

function stripQuery(url) {
  return url.split('?')[0];
}

/**
 * Poster from the page image. Non-free posters (hosted on English Wikipedia) are small by
 * policy, so the original is used. Free posters live on Commons and can be huge: those wider
 * than POSTER_THUMB_WIDTH are linked through a thumbnail at a standard width instead.
 * @returns {{ url: string, width: number, height: number, license: 'free' | 'non-free' } | null}
 */
export function pickPoster(page) {
  const { original, thumbnail } = page;
  if (!original?.source || !original.width || !original.height) return null;
  const license = original.source.includes('/wikipedia/commons/') ? 'free' : 'non-free';

  if (license === 'non-free' || original.width <= POSTER_THUMB_WIDTH) {
    return {
      url: stripQuery(original.source),
      width: original.width,
      height: original.height,
      license,
    };
  }
  if (!thumbnail?.source?.includes('/thumb/')) return null;
  // Thumbnail file names start with "<width>px-"; pin that width to a standard step.
  const url = stripQuery(thumbnail.source).replace(
    /\/\d+px-([^/]+)$/,
    `/${POSTER_THUMB_WIDTH}px-$1`,
  );
  const height = Math.round((original.height * POSTER_THUMB_WIDTH) / original.width);
  return { url, width: POSTER_THUMB_WIDTH, height, license };
}

/** Canonical article URL, encoded the way MediaWiki encodes it (keeps : / , ( ) readable). */
export function wikipediaUrl(title) {
  const path = encodeURIComponent(title.replaceAll(' ', '_')).replace(
    /%(3A|2F|2C|3B|40|24)/g,
    (escape) => decodeURIComponent(escape),
  );
  return `https://en.wikipedia.org/wiki/${path}`;
}

/** Index of Wikipedia pages by the Wikidata item they belong to; disambiguation pages are left out. */
export function pagesByItem(pages) {
  const byItem = new Map();
  for (const page of pages) {
    const item = page.pageprops?.wikibase_item;
    if (item && !('disambiguation' in page.pageprops)) byItem.set(item, page);
  }
  return byItem;
}

// ---------------------------------------------------------------------------
// Steps 2 + 4 combined: one candidate per film

/**
 * Internal candidate shape: like the output record, but with every director (the
 * per-director cap counts them all) and id+name pairs for languages and countries so
 * they can later be put in Wikidata statement order.
 */
export function buildCandidate(entry, facts, page) {
  return {
    id: entry.id,
    sitelinks: entry.sitelinks,
    imdbId: pickImdbId(facts.imdbIds),
    title: pickTitle(facts.titles),
    year: pickYear(facts.dates),
    runtimeMinutes: pickRuntime(facts.durations),
    directors: labelledEntities(facts.director),
    genres: mapGenres([...facts.genre.values(), ...facts.class.values()].filter(Boolean), {
      animated: entry.animated,
    }),
    languages: labelledEntities(facts.language, normalizeLanguage),
    countries: labelledEntities(facts.country, normalizeCountry),
    overview: page ? makeOverview(page.extract) : null,
    poster: page ? pickPoster(page) : null,
    wikipediaUrl: page ? wikipediaUrl(page.title) : null,
  };
}

// ---------------------------------------------------------------------------
// Step 3: statement order and cast from wbgetentities claims

/** Item ids of a property's statements in Wikidata order, skipping deprecated and valueless ones. */
export function statementIds(claims, property) {
  return (claims?.[property] ?? [])
    .filter((statement) => statement.rank !== 'deprecated')
    .map((statement) => statement.mainsnak?.datavalue?.value?.id)
    .filter(Boolean);
}

/** Billing-order cast ids: cast members (P161), or voice actors (P725) when there are none. */
export function castIds(claims, limit = MAX_CAST) {
  const cast = statementIds(claims, 'P161');
  const ids = cast.length ? cast : statementIds(claims, 'P725');
  return [...new Set(ids)].slice(0, limit);
}

/** Sorts [{ id }] by the position of each id in `orderedIds`; unknown ids keep their order at the end. */
export function orderBy(items, orderedIds) {
  const position = (item) => {
    const index = orderedIds.indexOf(item.id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...items].sort((a, b) => position(a) - position(b));
}

function uniqueNames(items) {
  return [...new Set(items.map((item) => item.name))];
}

/**
 * Output record with a fixed key order. Without `claims` (before step 3) directors,
 * languages and countries stay in QID order and the cast is empty.
 * @param {ReturnType<typeof buildCandidate>} candidate
 * @param {{ claims?: object, people?: Map<string, string> }} [extras]  people: QID -> name
 */
export function toRecord(candidate, { claims = null, people = new Map() } = {}) {
  const cast = castIds(claims)
    .filter((id) => people.has(id))
    .map((id) => ({ id, name: people.get(id) }));
  return {
    id: candidate.id,
    imdbId: candidate.imdbId,
    title: candidate.title,
    year: candidate.year,
    runtimeMinutes: candidate.runtimeMinutes,
    directors: orderBy(candidate.directors, statementIds(claims, 'P57')).slice(0, MAX_DIRECTORS),
    cast,
    genres: candidate.genres,
    languages: uniqueNames(orderBy(candidate.languages, statementIds(claims, 'P364'))),
    countries: uniqueNames(orderBy(candidate.countries, statementIds(claims, 'P495'))),
    overview: candidate.overview,
    poster: candidate.poster,
    wikipediaUrl: candidate.wikipediaUrl,
    sitelinks: candidate.sitelinks,
  };
}

/** SPARQL label rows -> Map QID -> label, preferring English over "mul". */
export function labelMap(bindings) {
  const labels = new Map();
  for (const row of bindings) {
    const id = entityId(row.p.value);
    if (row.lang.value === 'en' || !labels.has(id)) labels.set(id, row.l.value);
  }
  return labels;
}
