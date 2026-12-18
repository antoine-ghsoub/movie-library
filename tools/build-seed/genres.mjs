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
  ['Action', /(?<!live-)\baction\b|superhero|martial arts|kung fu|wuxia|samurai|swashbuckler|heroic bloodshed|girls with guns/],
  ['Adventure', /adventure|swashbuckler|sword-and-sandal|pirate|survival film|road movie|superhero|jungle/],
  ['Animation', /^(?!live-action).*\b(anime|animated|animation|stop-motion|claymation)\b/],
  ['Comedy', /comed|parod|satir|spoof|slapstick|farce|mockumentary/],
  ['Crime', /crime|gangster|mafia|heist|caper|police|detective|film noir|neo-noir|yakuza|heroic bloodshed|prison film|vigilante/],
  ['Documentary', /(?<!pseudo-)documentary|concert film/],
  ['Drama', /\bdrama\b|melodrama|\btragedy\b|coming-of-age|courtroom|trial film/],
  // "family drama" is about families, not for families, so only these labels count.
  ['Family', /\bfamily film\b|children'?s film|\bkids\b/],
  ['Fantasy', /fantasy|fairy tale|fairy-tale|sword and sorcery|mytholog|isekai|^supernatural film$/],
  ['History', /(?<!alternate )histor|biograph|biopic|period (drama|film|piece)|costume drama|sword-and-sandal|jidaigeki|docudrama/],
  ['Horror', /horror|slasher|zombie|vampire|werewolf|splatter|monster film|ghost film|giallo|found footage/],
  ['Music', /music|concert film|dance film/],
  ['Mystery', /mystery|detective|whodunit/],
  ['Romance', /\bromance\b|\bromantic\b|love story/],
  [
    'Science Fiction',
    /science fiction|sci-fi|cyberpunk|steampunk|biopunk|dystopi|post-apocalyptic|space opera|space western|time[- ]travel|alien invasion|kaiju|tech-noir|science fantasy|mecha/,
  ],
  ['Thriller', /thriller|suspense|film noir|neo-noir|\bspy\b|espionage|conspiracy|giallo/],
  // "military science fiction" (Starship Troopers) is science fiction, not a war film.
  ['War', /\bwar\b|military(?! science)|partisan film/],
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
    .sort((a, b) => weights.get(b) - weights.get(a) || SPECIFICITY.indexOf(a) - SPECIFICITY.indexOf(b))
    .slice(0, MAX_GENRES_PER_FILM)
    .sort();
}
