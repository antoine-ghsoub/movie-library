// Maps free-form Wikidata genre labels onto the app's fixed genre list.
//
// Wikidata uses hundreds of genre items ("drama film", "neo-noir", "romantic comedy",
// "time-travel film", ...). Each rule below says which app genre a label belongs to;
// one label can match several rules ("romantic comedy" -> Comedy + Romance), and a
// label that matches none ("buddy film", "flashback film", "independent film") is
// discarded. Labels are matched in lower case.

export const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Thriller',
  'War',
  'Western',
];

export const MAX_GENRES_PER_FILM = 4;

const GENRE_RULES = [
  // "live-action/animated film" contains the word "action" but is not an action film.
  [
    'Action',
    /(?<!live[- ])\baction\b|superhero|martial arts|kung fu|wuxia|samurai|ninja|swashbuckler|heroic bloodshed|girls with guns|chase film/,
  ],
  [
    'Adventure',
    /adventure|swashbuckler|sword-and-sandal|pirate|treasure|survival film|robinsonade|road movie|superhero|jungle/,
  ],
  ['Animation', /^(?!live[- ]action).*\b(anime|animated|animation|stop-motion|claymation)\b/],
  ['Comedy', /comed|parod|satir|spoof|slapstick|farce|mockumentary/],
  [
    'Crime',
    /crime|gangster|mafia|heist|caper|police|\bcop\b|detective|film noir|neo-noir|yakuza|heroic bloodshed|prison film|vigilante|hood film/,
  ],
  ['Documentary', /(?<!pseudo-)documentary|concert film/],
  // Biopics are filed under Drama: the list has no Biography genre and most biopics are not history films.
  [
    'Drama',
    /\bdrama\b|melodrama|docudrama|\btragedy\b|coming-of-age|courtroom|trial film|biograph|biopic/,
  ],
  // "family drama" is about families, not for families, so only these labels count.
  ['Family', /\bfamily film\b|children'?s film|\bkids\b/],
  [
    'Fantasy',
    /fantasy|fairy tale|fairy-tale|sword and sorcery|mytholog|isekai|magic realis|^supernatural film$/,
  ],
  [
    'History',
    /(?<!alternate )histor|period (drama|film|piece)|costume drama|sword-and-sandal|medieval|antiquity|jidaigeki|docudrama/,
  ],
  // Subject labels such as "ghost film", "vampire film" or "zombie film" are not mapped: they tag
  // Coco, Twilight and Pirates of the Caribbean, while real horror films also carry "horror film".
  ['Horror', /horror|slasher|splatter|\bgore\b|satanic|giallo|found footage/],
  ['Music', /music|concert film|dance film/],
  ['Mystery', /mystery|detective|whodunit/],
  // "planetary romance" (John Carter) is a science fiction subgenre.
  ['Romance', /(?<!planetary )\bromance\b|\bromantic\b|love story/],
  [
    'Science Fiction',
    /science fiction|sci-fi|cyberpunk|steampunk|biopunk|dystopi|apocalyptic|space opera|space western|planetary romance|time[- ]travel|alien invasion|kaiju|tech[- ]noir|science fantasy|mecha/,
  ],
  ['Thriller', /thriller|suspense|film noir|neo-noir|\bspy\b|espionage|conspiracy|giallo/],
  // "military science fiction" (Starship Troopers) is science fiction, not a war film.
  ['War', /\bwar\b|military(?! science)|submarine|partisan film/],
  ['Western', /western|ostern/],
];

/**
 * Tie-break when a film has more than MAX_GENRES_PER_FILM genres: the more
 * specific a genre, the more it tells a viewer, so broad genres are dropped first.
 */
const SPECIFICITY = [
  'Documentary',
  'Animation',
  'Western',
  'War',
  'Horror',
  'Music',
  'Science Fiction',
  'Fantasy',
  'Family',
  'Mystery',
  'Crime',
  'History',
  'Romance',
  'Thriller',
  'Adventure',
  'Comedy',
  'Action',
  'Drama',
];

/** @returns {string[]} app genres matched by one Wikidata label (possibly none) */
export function mapGenreLabel(label) {
  const text = label.toLowerCase();
  return GENRE_RULES.filter(([, pattern]) => pattern.test(text)).map(([genre]) => genre);
}

/**
 * Maps all of a film's Wikidata genre labels to at most MAX_GENRES_PER_FILM app genres.
 * A genre's weight is the number of labels that map to it (an animated-film class counts
 * as one more Animation label); the heaviest genres win, ties go to the more specific one.
 * @param {string[]} labels
 * @param {{ animated?: boolean }} [options]
 * @returns {string[]} sorted alphabetically
 */
export function mapGenres(labels, { animated = false } = {}) {
  const weights = new Map();
  const vote = (genre) => weights.set(genre, (weights.get(genre) ?? 0) + 1);
  for (const label of labels) mapGenreLabel(label).forEach(vote);
  if (animated) vote('Animation');

  return [...weights.keys()]
    .sort(
      (a, b) => weights.get(b) - weights.get(a) || SPECIFICITY.indexOf(a) - SPECIFICITY.indexOf(b),
    )
    .slice(0, MAX_GENRES_PER_FILM)
    .sort();
}
