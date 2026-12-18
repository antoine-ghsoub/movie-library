import { MIN_MOVIE_YEAR, type GenreSlug } from '../../../common/domain.js';
import {
  MAX_FILTER_RUNTIME,
  MAX_FILTER_YEAR,
  MIN_FILTER_RUNTIME,
  type MovieFiltersDto,
  type MovieSort,
} from '../../movies/dto/movie-filters.dto.js';
import { describeFilters } from './describe-filters.js';
import {
  clampInteger,
  MAX_GENRES,
  MAX_KEYWORDS_LENGTH,
  truncate,
  withoutUndefined,
  type CatalogContext,
  type Interpretation,
} from './interpretation.js';

/*
 * Rule-based interpretation of a search sentence: the brain of FakeAiClient and the fallback
 * whenever the AI cannot answer. Pure and total: it never throws and needs no network.
 *
 * Each rule is a regular expression over the normalised sentence. A recognised phrase is cut out
 * of the text and recorded in a draft; when a field is already set, a later phrase is only cut
 * out (the first rule to set a field wins). Rule groups run in this order, so that a specific
 * phrase is read before a part of it can be mistaken for something else:
 *
 *   runtime ("under two hours") -> rating ("rated above 8") -> years ("90s", "before 2000")
 *   -> sort ("newest") -> genres ("sci-fi", "rom-com") -> language ("french")
 *
 * What is left, minus filler and stop words, becomes the full-text keywords `q`.
 */

export type RuleContext = Pick<CatalogContext, 'currentYear' | 'languages'>;

interface Draft {
  genres: GenreSlug[];
  yearFrom?: number;
  yearTo?: number;
  runtimeMin?: number;
  runtimeMax?: number;
  minRating?: number;
  language?: string;
  sort?: MovieSort;
}

/** Captured groups of a match, in order (undefined for a group that did not take part). */
type Groups = (string | undefined)[];

interface Rule {
  pattern: RegExp;
  /** Records the match in the draft; false leaves the text in place (not understood after all). */
  apply(groups: Groups, draft: Draft, context: RuleContext): boolean;
}

// Word boundaries that also work next to non-ASCII letters (\b only knows [A-Za-z0-9_]).
const START = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';

function phrase(body: string): RegExp {
  return new RegExp(`${START}(?:${body})${END}`, 'gu');
}

// ---------------------------------------------------------------------------------------------
// Numbers and durations

const NUMBER_WORDS: Record<string, number> = {
  'couple of': 2,
  few: 5,
  an: 1,
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};
const DIGITS = '\\d+(?:\\.\\d+)?';
// Longest words first, so that "an" is tried before "a".
const WORDS = Object.keys(NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const NUMBER = `${DIGITS}|${WORDS}`;

function parseNumber(text: string | undefined): number | null {
  if (text === undefined) {
    return null;
  }
  const value = /^\d/.test(text) ? Number(text) : NUMBER_WORDS[text];
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/**
 * "two hours", "90 min", "1.5h", "2 hours 30 minutes", "an hour and a half". The one-letter
 * units h and m only count right after digits, so that "I am" is not one minute. With
 * `capture`, the numbers are captured in the order parseDuration reads them.
 */
function durationPattern(capture: boolean): string {
  const group = (body: string) => (capture ? `(${body})` : `(?:${body})`);
  const notLetter = '(?![\\p{L}])';
  const hours = '(?:hours?|hrs?)';
  const minutes = '(?:minutes?|mins?)';
  const extraMinutes = `(?:\\s*(?:and\\s+)?${group('\\d+')}\\s*(?:${minutes}|m)${notLetter})?`;
  return [
    '(?:an?|one)\\s+hour\\s+and\\s+a\\s+half',
    `${group(NUMBER)}\\s+and\\s+a\\s+half\\s+${hours}${notLetter}`,
    `${group(DIGITS)}\\s*(?:${hours}|h)${notLetter}${extraMinutes}`,
    `${group(WORDS)}\\s+${hours}${notLetter}${extraMinutes}`,
    `${group(DIGITS)}\\s*(?:${minutes}|m)${notLetter}`,
    `${group(WORDS)}\\s+${minutes}${notLetter}`,
  ].join('|');
}

const DURATION = durationPattern(false);
const DURATION_PARTS = new RegExp(`^(?:${durationPattern(true)})$`, 'u');

/** Minutes in a DURATION match, or null when out of the range of the runtime filters. */
function parseDuration(text: string | undefined): number | null {
  const parts = text === undefined ? null : DURATION_PARTS.exec(text);
  if (!parts) {
    return null;
  }
  const [, halfHours, digitHours, extra1, wordHours, extra2, digitMinutes, wordMinutes] = parts;
  let total: number | null = 90; // "an hour and a half"
  if (halfHours !== undefined) {
    const hours = parseNumber(halfHours);
    total = hours === null ? null : hours * 60 + 30;
  } else if (digitHours !== undefined || wordHours !== undefined) {
    const hours = parseNumber(digitHours ?? wordHours);
    total = hours === null ? null : hours * 60 + Number(extra1 ?? extra2 ?? 0);
  } else if (digitMinutes !== undefined || wordMinutes !== undefined) {
    total = parseNumber(digitMinutes ?? wordMinutes);
  }
  return total !== null && total >= MIN_FILTER_RUNTIME && total <= MAX_FILTER_RUNTIME
    ? Math.round(total)
    : null;
}

// ---------------------------------------------------------------------------------------------
// Years and decades

const YEAR = '(?:18|19|20)\\d{2}';
const DECADE =
  "(?:(early|mid|late)[\\s-]*)?((?:18|19|20)\\d0'?s|'?\\d0'?s" +
  '|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|noughties|aughts)';
const DECADE_WORDS: Record<string, number> = {
  twenties: 1920,
  thirties: 1930,
  forties: 1940,
  fifties: 1950,
  sixties: 1960,
  seventies: 1970,
  eighties: 1980,
  nineties: 1990,
  noughties: 2000,
  aughts: 2000,
};
/** Years of a decade covered by "early", "mid" and "late" (offsets from its first year). */
const DECADE_PARTS: Record<string, readonly [number, number]> = {
  early: [0, 3],
  mid: [4, 6],
  late: [7, 9],
};

function parseYear(text: string | undefined, context: RuleContext): number | null {
  const year = Number(text);
  return Number.isInteger(year) && year >= MIN_MOVIE_YEAR && year <= context.currentYear + 5
    ? year
    : null;
}

/** First year of a decade: "1990s" and "90s" are 1990; "00s" and "10s" are 2000 and 2010. */
function decadeStart(core: string): number {
  const word = DECADE_WORDS[core];
  if (word !== undefined) {
    return word;
  }
  const digits = core.replace(/\D/g, '');
  const value = Number(digits);
  if (digits.length === 4) {
    return value;
  }
  // Two digits: "20s" to "90s" are the 1920s to the 1990s (this decade is written "2020s").
  return value <= 10 ? 2000 + value : 1900 + value;
}

/** Years covered by a decade, narrowed by "early", "mid" or "late". */
function parseDecade(
  modifier: string | undefined,
  core: string | undefined,
  context: RuleContext,
): { from: number; to: number } | null {
  if (core === undefined) {
    return null;
  }
  const start = decadeStart(core);
  if (start + 9 < MIN_MOVIE_YEAR || start > context.currentYear + 5) {
    return null;
  }
  const [first, last] = (modifier && DECADE_PARTS[modifier]) || [0, 9];
  return { from: Math.max(start + first, MIN_MOVIE_YEAR), to: start + last };
}

// ---------------------------------------------------------------------------------------------
// Draft setters (the first rule to set a field wins)

interface Bounds {
  min: number;
  max: number;
}

/** What GET /movies accepts for yearFrom and yearTo, and for runtimeMin and runtimeMax. */
const YEAR_BOUNDS: Bounds = { min: MIN_MOVIE_YEAR, max: MAX_FILTER_YEAR };
const RUNTIME_BOUNDS: Bounds = { min: MIN_FILTER_RUNTIME, max: MAX_FILTER_RUNTIME };

/**
 * The range `from..to` (either end may be open) clamped to `bounds`, or null when no value of it
 * is inside them: "before 1888" ends before the first film, "the early 1880s" (1888 to 1883 once
 * clamped) is inverted.
 */
function clampRange(
  from: number | undefined,
  to: number | undefined,
  bounds: Bounds,
): [number | undefined, number | undefined] | null {
  const low = from ?? bounds.min;
  const high = to ?? bounds.max;
  if (low > high || high < bounds.min || low > bounds.max) {
    return null;
  }
  const clamp = (value: number | undefined) => clampInteger(value ?? null, bounds.min, bounds.max);
  return [clamp(from), clamp(to)];
}

/**
 * A rule with an empty range still consumes its phrase, so that a later rule cannot misread a
 * part of it ("1888" alone would be read as that year), but sets no filter.
 */
function setYears(draft: Draft, from: number | undefined, to: number | undefined): true {
  const range = clampRange(from, to, YEAR_BOUNDS);
  if (range) {
    draft.yearFrom ??= range[0];
    draft.yearTo ??= range[1];
  }
  return true;
}

function setRuntime(draft: Draft, min: number | undefined, max: number | undefined): true {
  const range = clampRange(min, max, RUNTIME_BOUNDS);
  if (range) {
    draft.runtimeMin ??= range[0];
    draft.runtimeMax ??= range[1];
  }
  return true;
}

function setRating(draft: Draft, value: number | null): boolean {
  if (value === null || value <= 0 || value > 10) {
    return false;
  }
  draft.minRating ??= Math.round(value * 10) / 10;
  return true;
}

function setSort(sort: MovieSort): Rule['apply'] {
  return (_groups, draft) => {
    draft.sort ??= sort;
    return true;
  };
}

// ---------------------------------------------------------------------------------------------
// Rules

/** The low end of a range may omit its unit ("between 90 and 120 minutes"): use the other's. */
function rangeStart(low: string | undefined, high: string): number | null {
  const withUnit = parseDuration(low);
  if (withUnit !== null) {
    return withUnit;
  }
  const value = parseNumber(low);
  const inHours = /(?:hours?|hrs?|\dh)(?![\p{L}])/u.test(high);
  return value === null ? null : Math.round(inHours ? value * 60 : value);
}

const RUNTIME_RULES: Rule[] = [
  {
    // "between 90 and 120 minutes", "between one and two hours", "from 90 minutes to 2 hours",
    // "90-120 min"
    pattern: phrase(
      `(?:between|from)\\s+(${DURATION}|${NUMBER})\\s*(?:and|to|-)\\s*(${DURATION})` +
        `|(${DURATION}|${DIGITS})\\s*(?:to|-)\\s*(${DURATION})`,
    ),
    apply: ([low1, high1, low2, high2], draft) => {
      const high = (high1 ?? high2)!;
      const [first, second] = [rangeStart(low1 ?? low2, high), parseDuration(high)];
      if (first === null || second === null || first < 1) {
        return false;
      }
      return setRuntime(draft, Math.min(first, second), Math.max(first, second));
    },
  },
  {
    // "under two hours", "less than 100 minutes", "at most 2h", "90 minutes or less"
    pattern: phrase(
      '(?:under|less\\s+than|shorter\\s+than|at\\s+most|no\\s+(?:longer|more)\\s+than' +
        '|not\\s+(?:longer|more)\\s+than|up\\s+to|within|below|max(?:imum)?(?:\\s+of)?|<=?)' +
        `\\s*(${DURATION})(?:\\s+long)?` +
        `|(${DURATION})\\s+(?:or\\s+(?:less|shorter|under)|max(?:imum)?)`,
    ),
    apply: ([prefixed, suffixed], draft) => {
      const minutes = parseDuration(prefixed ?? suffixed);
      return minutes !== null && setRuntime(draft, undefined, minutes);
    },
  },
  {
    // "over 3 hours", "longer than 150 minutes", "at least 2 hours", "2 hours or more", "3h+"
    pattern: phrase(
      '(?:over|more\\s+than|longer\\s+than|at\\s+least|above|min(?:imum)?(?:\\s+of)?|>=?)' +
        `\\s*(${DURATION})(?:\\s+long)?` +
        `|(${DURATION})\\s*(?:\\+|or\\s+(?:more|longer|over)|and\\s+(?:more|longer|up)|plus)`,
    ),
    apply: ([prefixed, suffixed], draft) => {
      const minutes = parseDuration(prefixed ?? suffixed);
      return minutes !== null && setRuntime(draft, minutes, undefined);
    },
  },
  {
    // "about 90 minutes", "around two hours", or a bare "two hours": 15 minutes either way
    pattern: phrase(`(?:(?:around|about|approximately|roughly|~)\\s*)?(${DURATION})(?:\\s+long)?`),
    apply: ([duration], draft) => {
      const minutes = parseDuration(duration);
      return minutes !== null && setRuntime(draft, Math.max(minutes - 15, 1), minutes + 15);
    },
  },
  {
    pattern: phrase('(?:short|quick)(?=\\s+(?:movies?|films?|flicks?|ones?|watch))'),
    apply: (_groups, draft) => setRuntime(draft, undefined, 90),
  },
  {
    pattern: phrase('(?:long|lengthy)(?=\\s+(?:movies?|films?|flicks?|ones?))'),
    apply: (_groups, draft) => setRuntime(draft, 150, undefined),
  },
];

const SCORE = '(\\d+(?:\\.\\d+)?)';
const OUT_OF_TEN = '(?:\\/\\s*10|out\\s+of\\s+10)';
const MORE_THAN = '(?:above|over|at\\s+least|more\\s+than|higher\\s+than|better\\s+than)';

const RATING_RULES: Rule[] = [
  {
    // "rated above 8", "rating over 7.5", "rated 8+", "a score of 7 or more", "rated at least 7"
    pattern: phrase(
      `(?:rated|rating|scored?|scoring)\\s*(?:of\\s+)?(?:${MORE_THAN}|>=?)?\\s*${SCORE}` +
        `\\s*(?:\\+|${OUT_OF_TEN}|or\\s+(?:more|higher|better|above))?`,
    ),
    apply: ([score], draft) => setRating(draft, parseNumber(score)),
  },
  {
    // "above 8/10", "at least 7 out of 10"
    pattern: phrase(`${MORE_THAN}\\s+${SCORE}\\s*${OUT_OF_TEN}`),
    apply: ([score], draft) => setRating(draft, parseNumber(score)),
  },
  {
    // "8+ rating", "7/10 rated"
    pattern: phrase(`${SCORE}\\s*(?:\\+|${OUT_OF_TEN})?\\s*(?:rating|rated|score)`),
    apply: ([score], draft) => setRating(draft, parseNumber(score)),
  },
  {
    pattern: phrase('top[\\s-]+(?:rated|scored)'),
    apply: (_groups, draft) => setRating(draft, 8),
  },
  {
    pattern: phrase(
      '(?:highly|well|critically)[\\s-]+(?:rated|reviewed|acclaimed|regarded)|acclaimed' +
        '|(?:good|great)\\s+reviews|award[\\s-]+winning',
    ),
    apply: (_groups, draft) => setRating(draft, 7),
  },
];

const YEAR_RULES: Rule[] = [
  {
    // "between the 80s and 90s", "late 70s to early 80s"
    pattern: phrase(
      `(?:(?:between|from)\\s+)?(?:the\\s+)?${DECADE}` +
        `\\s*(?:-|to|and|or|through|thru|until|till)\\s*(?:the\\s+)?${DECADE}`,
    ),
    apply: ([modifier1, core1, modifier2, core2], draft, context) => {
      const first = parseDecade(modifier1, core1, context);
      const second = parseDecade(modifier2, core2, context);
      if (!first || !second) {
        return false;
      }
      return setYears(draft, Math.min(first.from, second.from), Math.max(first.to, second.to));
    },
  },
  {
    // "between 1980 and 1989", "from 1980 to 1989", "1995-99"
    pattern: phrase(
      `(?:(?:between|from)\\s+)?(${YEAR})\\s*(?:-|to|and|until|till|through|thru)\\s*(${YEAR})` +
        `|(${YEAR})-(\\d{2})`,
    ),
    apply: ([first, second, short, shortEnd], draft, context) => {
      let from = parseYear(first, context);
      let to = parseYear(second, context);
      if (short !== undefined) {
        // Same century as the first year: 1995-99 is 1999, 1995-05 is 2005.
        from = parseYear(short, context);
        const end = Math.floor(Number(short) / 100) * 100 + Number(shortEnd);
        to = parseYear(String(end < Number(short) ? end + 100 : end), context);
      }
      if (from === null || to === null) {
        return false;
      }
      return setYears(draft, Math.min(from, to), Math.max(from, to));
    },
  },
  {
    // "last 10 years", "the past few years": up to and including the current year
    pattern: phrase(
      '(?:(?:in|from|over|during|within)\\s+)?(?:the\\s+)?(?:last|past|previous)' +
        `\\s+(${NUMBER})\\s+years?`,
    ),
    apply: ([count], draft, context) => {
      const years = parseNumber(count);
      if (years === null || !Number.isInteger(years) || years < 1 || years > 150) {
        return false;
      }
      return setYears(draft, context.currentYear - years + 1, context.currentYear);
    },
  },
  {
    pattern: phrase('(?:(?:in|from|over|during)\\s+)?(?:the\\s+)?(?:last|past)\\s+decade'),
    apply: (_groups, draft, context) =>
      setYears(draft, context.currentYear - 9, context.currentYear),
  },
  {
    pattern: phrase('(?:(?:from|in)\\s+)?this\\s+year'),
    apply: (_groups, draft, context) => setYears(draft, context.currentYear, context.currentYear),
  },
  {
    pattern: phrase('(?:(?:from|in)\\s+)?last\\s+year'),
    apply: (_groups, draft, context) =>
      setYears(draft, context.currentYear - 1, context.currentYear - 1),
  },
  {
    // "from 1994 onwards", "1994 or later", "2000+", "since 1994"
    pattern: phrase(
      `(?:(?:since|from|starting\\s+(?:in|from))\\s+)?(${YEAR})\\s*` +
        '(?:on(?:wards?)?|forward|and\\s+(?:later|after|newer|up)|or\\s+(?:later|after|newer)|\\+)' +
        `|(?:since|starting\\s+(?:in|from))\\s+(${YEAR})`,
    ),
    apply: ([suffixed, prefixed], draft, context) => {
      const year = parseYear(suffixed ?? prefixed, context);
      return year !== null && setYears(draft, year, undefined);
    },
  },
  {
    // "after 1994", "post-2000", "newer than 2010": the year itself excluded
    pattern: phrase(`(?:after|post|newer\\s+than|later\\s+than)[\\s-]*(${YEAR})`),
    apply: ([text], draft, context) => {
      const year = parseYear(text, context);
      return year !== null && setYears(draft, year + 1, undefined);
    },
  },
  {
    // "before 2000", "pre-1960", "older than 1980": the year itself excluded
    pattern: phrase(`(?:before|pre|older\\s+than|earlier\\s+than|prior\\s+to)[\\s-]*(${YEAR})`),
    apply: ([text], draft, context) => {
      const year = parseYear(text, context);
      return year !== null && setYears(draft, undefined, year - 1);
    },
  },
  {
    // "until 1999", "up to 1999", "1999 or earlier"
    pattern: phrase(
      `(?:until|till|up\\s+to|through|thru|by)\\s+(${YEAR})` +
        `|(${YEAR})\\s+(?:or|and)\\s+(?:earlier|before|older)`,
    ),
    apply: ([prefixed, suffixed], draft, context) => {
      const year = parseYear(prefixed ?? suffixed, context);
      return year !== null && setYears(draft, undefined, year);
    },
  },
  {
    pattern: phrase(`since\\s+(?:the\\s+)?${DECADE}`),
    apply: ([modifier, core], draft, context) => {
      const decade = parseDecade(modifier, core, context);
      return decade !== null && setYears(draft, decade.from, undefined);
    },
  },
  {
    pattern: phrase(`(?:after|post)[\\s-]*(?:the\\s+)?${DECADE}`),
    apply: ([modifier, core], draft, context) => {
      const decade = parseDecade(modifier, core, context);
      return decade !== null && setYears(draft, decade.to + 1, undefined);
    },
  },
  {
    pattern: phrase(`(?:before|pre)[\\s-]*(?:the\\s+)?${DECADE}`),
    apply: ([modifier, core], draft, context) => {
      const decade = parseDecade(modifier, core, context);
      return decade !== null && setYears(draft, undefined, decade.from - 1);
    },
  },
  {
    // "90s", "the 1980s", "early 2000s", "from the nineties"
    pattern: phrase(`(?:(?:from|of|in|during)\\s+)?(?:the\\s+)?${DECADE}`),
    apply: ([modifier, core], draft, context) => {
      const decade = parseDecade(modifier, core, context);
      return decade !== null && setYears(draft, decade.from, decade.to);
    },
  },
  {
    // "from 1994", "in 1994", or a bare "1994": that year only
    pattern: phrase(
      `(?:(?:in|from|of|during|released\\s+in|made\\s+in)\\s+)?(?:the\\s+year\\s+)?(${YEAR})`,
    ),
    apply: ([text], draft, context) => {
      const year = parseYear(text, context);
      return year !== null && setYears(draft, year, year);
    },
  },
];

const SORT_RULES: Rule[] = [
  {
    pattern: phrase(
      'recently\\s+added|newly\\s+added|latest\\s+additions?|new\\s+(?:arrivals|additions)',
    ),
    apply: setSort('-created'),
  },
  {
    pattern: phrase(
      '(?:newest|latest|most\\s+recent|recent(?:ly\\s+released)?|new\\s+releases?)(?:\\s+first)?',
    ),
    apply: setSort('-year'),
  },
  {
    pattern: phrase('(?:oldest|earliest)(?:\\s+first)?|chronological(?:ly)?'),
    apply: setSort('year'),
  },
  {
    pattern: phrase(
      '(?:best|highest)[\\s-]+rated(?:\\s+first)?|(?:sorted\\s+|ordered\\s+)?by\\s+rating' +
        '|best|greatest|finest',
    ),
    apply: setSort('-rating'),
  },
  {
    pattern: phrase('most\\s+popular|popular|famous|well[\\s-]+known|blockbusters?|classics?'),
    apply: setSort('popular'),
  },
  {
    pattern: phrase(
      'alphabetical(?:ly)?|a\\s*(?:-|to)\\s*z|(?:sorted\\s+|ordered\\s+)?by\\s+(?:title|name)',
    ),
    apply: setSort('title'),
  },
];

/** Genre names and common synonyms. Phrases that mean two genres come first. */
const GENRE_SYNONYMS: ReadonlyArray<readonly [string, readonly GenreSlug[]]> = [
  ['rom[\\s-]?coms?|romantic[\\s-]+comed(?:y|ies)', ['romance', 'comedy']],
  ['dramed(?:y|ies)', ['drama', 'comedy']],
  ['period\\s+dramas?', ['history', 'drama']],
  ['sci[\\s-]?fi|science[\\s-]+fiction|space[\\s-]+operas?', ['science-fiction']],
  ['(?:film[\\s-]+)?noirs?|gangsters?|heists?|mafia|mobsters?|crimes?', ['crime']],
  ['documentar(?:y|ies)|docu[\\s-]?series|docudramas?|docs?', ['documentary']],
  ['animated|animations?|cartoons?|anime', ['animation']],
  ['westerns?|cowboys?', ['western']],
  ['war|wartime', ['war']],
  [
    '(?:family|kids?|child)[\\s-]+friendly|for\\s+(?:the\\s+)?(?:kids|children)|kids|children|family',
    ['family'],
  ],
  ['comed(?:y|ies)|comedic|funny|hilarious|humou?rous', ['comedy']],
  ['action[\\s-]+packed|actions?', ['action']],
  ['adventures?', ['adventure']],
  ['dramas?|dramatic', ['drama']],
  ['fantas(?:y|ies)|fantastical', ['fantasy']],
  ['histor(?:y|ical|ic)|period\\s+pieces?|biopics?|biographical', ['history']],
  ['horrors?|scary|slashers?|spooky|zombies?', ['horror']],
  ['musicals?|music', ['music']],
  ['myster(?:y|ies)|whodunn?its?|detectives?', ['mystery']],
  ['romances?|romantic|love\\s+stor(?:y|ies)', ['romance']],
  ['thrillers?|suspense(?:ful)?|thrilling', ['thriller']],
];

const GENRE_RULES: Rule[] = [
  {
    // "no horror", "nothing too scary": an exclusion cannot be expressed as a filter, so the
    // phrase is dropped rather than read as "horror".
    pattern: phrase(
      '(?:not|no|non|without|except|excluding|nothing)[\\s-]+(?:too\\s+|very\\s+|any\\s+)?' +
        `(?:${GENRE_SYNONYMS.map(([pattern]) => pattern).join('|')})`,
    ),
    apply: () => true,
  },
  ...GENRE_SYNONYMS.map(([pattern, slugs]): Rule => ({
    pattern: phrase(pattern),
    apply: (_groups, draft) => {
      for (const slug of slugs) {
        if (!draft.genres.includes(slug) && draft.genres.length < MAX_GENRES) {
          draft.genres.push(slug);
        }
      }
      return true;
    },
  })),
];

/** "in French", "french-language", "Japanese". Longer names first ("Yucatec Maya" before "Maya"). */
function languageRules(languages: readonly string[]): Rule[] {
  return [...languages]
    .sort((a, b) => b.length - a.length)
    .map((language) => {
      const name = language
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\u2018\u2019\u02bc]/g, "'")
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');
      return {
        pattern: phrase(
          `(?:(?:in|spoken\\s+in)\\s+)?(?:the\\s+)?${name}` +
            '(?:[\\s-]+(?:language|speaking|spoken|dubbed|subtitled|subtitles))?',
        ),
        apply: (_groups: Groups, draft: Draft) => {
          draft.language ??= language;
          return true;
        },
      };
    });
}

// ---------------------------------------------------------------------------------------------
// Keywords

/** Requests and filler that carry no search meaning. */
const FILLER = phrase(
  'show\\s+me|find\\s+me|give\\s+me|looking\\s+for|i\\s+want(?:\\s+to\\s+(?:see|watch))?' +
    "|i'd\\s+like|i\\s+would\\s+like|can\\s+you|could\\s+you|to\\s+watch|sort(?:ed)?\\s+by" +
    '|order(?:ed)?\\s+by|directed\\s+by|made\\s+by',
);

const STOP_WORDS = new Set(
  (
    'a about above actor actors actress after all also an and any anything are around as at be ' +
    'been before between but by can cinema could director directors do does featuring film ' +
    "films find first flick flicks for from get give good great has have i i'm in into is it " +
    'its just kind like made me minimum maximum more most movie movies my need nice of on ones ' +
    'only or over please really recommend released set show so some something starring stuff ' +
    'suggest than that the these this those to type under until us very want was watch we were ' +
    'what which who with you ' +
    // Audience words left over once a genre is taken out ("for the whole family").
    'whole entire everyone everybody'
  ).split(' '),
);

/** A word, with inner apostrophes and hyphens kept ("spider-man", "ocean's"). */
const WORD = /[\p{L}\p{N}\p{M}]+(?:['-][\p{L}\p{N}\p{M}]+)*/gu;

function keywordsOf(text: string): string | undefined {
  const words = (text.replace(FILLER, ' ').match(WORD) ?? []).filter(
    (word) => !STOP_WORDS.has(word),
  );
  const keywords = truncate([...new Set(words)].join(' '), MAX_KEYWORDS_LENGTH);
  return keywords === '' ? undefined : keywords;
}

// ---------------------------------------------------------------------------------------------

/** Lower case, NFKC, plain apostrophes and dashes, no hashtags, single spaces. */
function normaliseText(query: string): string {
  return (
    query
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      // Hashtags are not searchable words (they also carry FakeAiClient's test tokens).
      .replace(/#\S*/g, ' ')
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function applyRules(text: string, rules: Rule[], draft: Draft, context: RuleContext): string {
  let rest = text;
  for (const rule of rules) {
    rest = rest.replace(rule.pattern, (match: string, ...args: unknown[]) => {
      // replace() passes the captured groups, then the offset and the whole string.
      const groups = args.slice(0, -2) as Groups;
      return rule.apply(groups, draft, context) ? ' ' : match;
    });
  }
  return rest;
}

/** Swaps a reversed range ("after 2000 before 1990"); a reversed filter would match nothing. */
function ordered(
  low: number | undefined,
  high: number | undefined,
): [number | undefined, number | undefined] {
  return low !== undefined && high !== undefined && low > high ? [high, low] : [low, high];
}

/**
 * Reads a search sentence as catalog filters:
 *
 *   interpretRules('90s sci-fi under two hours', { currentYear: 2026, languages: [] })
 *   -> { filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
 *        explanation: 'Science Fiction films from 1990 to 1999 under 120 minutes' }
 */
export function interpretRules(query: string, context: RuleContext): Interpretation {
  const draft: Draft = { genres: [] };
  let rest = normaliseText(query);
  rest = applyRules(rest, RUNTIME_RULES, draft, context);
  rest = applyRules(rest, RATING_RULES, draft, context);
  rest = applyRules(rest, YEAR_RULES, draft, context);
  rest = applyRules(rest, SORT_RULES, draft, context);
  rest = applyRules(rest, GENRE_RULES, draft, context);
  rest = applyRules(rest, languageRules(context.languages), draft, context);

  const [yearFrom, yearTo] = ordered(draft.yearFrom, draft.yearTo);
  const [runtimeMin, runtimeMax] = ordered(draft.runtimeMin, draft.runtimeMax);
  const filters = withoutUndefined<MovieFiltersDto>({
    q: keywordsOf(rest),
    genre: draft.genres.length > 0 ? draft.genres : undefined,
    yearFrom,
    yearTo,
    runtimeMin,
    runtimeMax,
    minRating: draft.minRating,
    language: draft.language,
    sort: draft.sort,
  });
  return { filters, explanation: describeFilters(filters) };
}
