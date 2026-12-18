// Builds the movie seed snapshot (apps/api/seed/movies.json) from Wikidata and English Wikipedia.
//
//   node tools/build-seed/build.mjs                 build; network on the first run, cache afterwards
//   node tools/build-seed/build.mjs --check [file]  validate an existing snapshot offline, print statistics
//
// See README.md in this folder for sources, licences, etiquette and selection rules.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { GENRES } from './genres.mjs';
import { createClient } from './http.mjs';
import {
  buildCandidate,
  castIds,
  compareQids,
  exclusionReason,
  groupDetailRows,
  labelMap,
  pagesByItem,
  parsePool,
  toRecord,
} from './normalize.mjs';
import { MIN_YEAR, selectMovies } from './select.mjs';
import {
  ANIMATED_CLASSES,
  fetchClaims,
  fetchDetails,
  fetchLabels,
  fetchPool,
  fetchWikipediaPages,
} from './sources.mjs';
import { formatSummary, summarize } from './stats.mjs';
import { validateMovie, validateSnapshot } from './validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUTPUT = resolve(HERE, '../../apps/api/seed/movies.json');
const CACHE_DIR = join(HERE, '.cache');
/**
 * How many of the most-linked films get detailed lookups. The whole pool (about 4,500 films) is
 * needed: the top 1,500 held only about 105 films without English and 5 documentaries, too few
 * for the English-language cap and the per-genre floor.
 */
const SHORTLIST_SIZE = 5_000;
const SOURCES = ['Wikidata (CC0)', 'English Wikipedia (CC BY-SA 4.0)'];

const log = (message) => console.error(message);

function serializeSnapshot(snapshot) {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

/**
 * Turns shortlisted films into valid candidates and tallies why the others were dropped.
 * A dropped film is counted once per problem, so the tally can exceed the number dropped.
 */
function screenCandidates(shortlist, details, pages, maxYear) {
  const candidates = [];
  const reasons = new Map();
  const drop = (problems) =>
    problems.forEach((reason) => reasons.set(reason, (reasons.get(reason) ?? 0) + 1));

  for (const entry of shortlist) {
    const facts = details.get(entry.id);
    if (!facts) {
      drop(['no Wikidata details']);
      continue;
    }
    const excluded = exclusionReason(facts);
    if (excluded) {
      drop([excluded]);
      continue;
    }
    const page = pages.get(entry.id);
    if (!page) {
      drop([
        facts.enwikiTitle
          ? 'Wikipedia page missing, a disambiguation page or about another item'
          : 'no English Wikipedia article',
      ]);
      continue;
    }
    const candidate = buildCandidate(entry, facts, page);
    const problems = validateMovie(toRecord(candidate), { maxYear });
    if (problems.length) drop(problems);
    else candidates.push(candidate);
  }
  return { candidates, dropped: shortlist.length - candidates.length, reasons };
}

async function build(outputFile) {
  const startedAt = Date.now();
  const client = createClient({ cacheDir: CACHE_DIR, log });

  log('1/5 candidate pool (Wikidata SPARQL)');
  const pool = parsePool(await fetchPool(client), ANIMATED_CLASSES);
  const shortlist = pool.slice(0, SHORTLIST_SIZE);
  log(`  ${pool.length} films with 30+ sitelinks; looking up the top ${shortlist.length}`);

  log('2/5 film details (Wikidata SPARQL)');
  const details = groupDetailRows(
    await fetchDetails(
      client,
      shortlist.map((film) => film.id),
      log,
    ),
  );

  log('3/5 overviews and posters (English Wikipedia)');
  const titles = shortlist.map((film) => details.get(film.id)?.enwikiTitle).filter(Boolean);
  const pages = pagesByItem(await fetchWikipediaPages(client, titles, log));

  const maxYear = new Date().getUTCFullYear();
  const { candidates, dropped, reasons } = screenCandidates(shortlist, details, pages, maxYear);
  log(`  ${candidates.length} valid candidates, ${dropped} dropped; reasons:`);
  for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1]))
    log(`    ${String(count).padStart(4)}  ${reason}`);
  log(
    `    (${candidates.filter((film) => film.year < MIN_YEAR).length} valid candidates predate ${MIN_YEAR} and are not eligible)`,
  );

  log('4/5 selection');
  const selected = selectMovies(candidates);
  log(`  selected ${selected.length}`);

  log('5/5 cast and statement order (Wikidata API + SPARQL)');
  const claims = await fetchClaims(
    client,
    selected.map((film) => film.id),
    log,
  );
  const peopleIds = [...new Set(selected.flatMap((film) => castIds(claims.get(film.id))))].sort(
    compareQids,
  );
  const people = labelMap(await fetchLabels(client, peopleIds, log));
  const movies = selected
    .map((film) => toRecord(film, { claims: claims.get(film.id), people }))
    .sort((a, b) => compareQids(a.id, b.id));

  const snapshot = {
    meta: {
      generatedAt: new Date().toISOString().slice(0, 10),
      count: movies.length,
      sources: SOURCES,
      genres: GENRES,
    },
    movies,
  };
  writeFileSync(outputFile, serializeSnapshot(snapshot));

  const { cached, fetched, retried } = client.stats;
  log(`\nwrote ${movies.length} movies to ${outputFile}`);
  log(`requests: ${fetched} fetched, ${cached} from cache, ${retried} retries`);
  log(`cast labels: ${people.size} of ${peopleIds.length} people have an English or "mul" label`);
  report(snapshot);
  log(`done in ${((Date.now() - startedAt) / 1000).toFixed(0)} s`);
}

/** Prints statistics and problems; sets a failing exit code when the snapshot breaks a rule. */
function report(snapshot, extraProblems = []) {
  log(`\nsummary\n${formatSummary(summarize(snapshot.movies))}`);
  const problems = [...extraProblems, ...validateSnapshot(snapshot)];
  if (problems.length) {
    log(`\n${problems.length} problem(s):`);
    problems.forEach((problem) => log(`  - ${problem}`));
    process.exitCode = 1;
  } else {
    log('\nall checks passed');
  }
}

function check(file) {
  const text = readFileSync(file, 'utf8');
  const snapshot = JSON.parse(text);
  log(`checking ${file}`);
  const formatProblems =
    text === serializeSnapshot(snapshot)
      ? []
      : ['file is not canonical JSON (2-space indent, LF line endings, trailing newline)'];
  report(snapshot, formatProblems);
}

const { values, positionals } = parseArgs({
  options: { check: { type: 'boolean' } },
  allowPositionals: true,
});
const file = positionals[0] ? resolve(positionals[0]) : DEFAULT_OUTPUT;
if (values.check) check(file);
else await build(file);
