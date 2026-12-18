// Network steps: each function builds one kind of request, sends it through the
// polite cached client (http.mjs) and returns the raw JSON payloads, untouched.
// All interpretation of the payloads lives in normalize.mjs.

const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php';
const SPARQL_JSON = 'application/sparql-results+json';

const DETAILS_BATCH_SIZE = 50;
const CLAIMS_BATCH_SIZE = 25; // wbgetentities payloads are large (about 0.3 MB per film)
const LABELS_BATCH_SIZE = 200;
const WIKIPEDIA_BATCH_SIZE = 20; // the extracts module returns at most 20 intros per call

/** Animated-film classes; films that are instances of these get the "Animation" genre. */
export const ANIMATED_CLASSES = ['Q202866', 'Q20650540'];

/** Step 1: every film, animated film or anime film with at least 30 Wikipedia/Wikimedia sitelinks. */
export const POOL_QUERY = `SELECT ?film ?links ?cls WHERE {
  VALUES ?cls { wd:Q11424 wd:Q202866 wd:Q29168811 wd:Q20650540 }
  ?film wdt:P31 ?cls ;
        wikibase:sitelinks ?links .
  FILTER(?links >= 30)
}`;

/** Step 2: one row per (film, property, value); see normalize.groupDetailRows for the row shapes. */
export function detailsQuery(ids) {
  return `SELECT ?film ?prop ?val ?valLabel ?extra WHERE {
  VALUES ?film { ${ids.map((id) => `wd:${id}`).join(' ')} }
  {
    ?film rdfs:label ?val . BIND(LANG(?val) AS ?extra) FILTER(?extra IN ("en","mul")) BIND("title" AS ?prop)
  } UNION {
    ?val schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?extra . BIND("enwiki" AS ?prop)
  } UNION {
    ?film wdt:P345 ?val . BIND("imdb" AS ?prop)
  } UNION {
    ?film p:P577/psv:P577 [ wikibase:timeValue ?val ; wikibase:timePrecision ?extra ] . BIND("date" AS ?prop)
  } UNION {
    ?film p:P2047/psv:P2047 [ wikibase:quantityAmount ?val ; wikibase:quantityUnit ?extra ] . BIND("duration" AS ?prop)
  } UNION {
    VALUES (?p ?prop) { (wdt:P31 "class") (wdt:P57 "director") (wdt:P136 "genre") (wdt:P364 "language") (wdt:P495 "country") }
    ?film ?p ?val .
    OPTIONAL { ?val rdfs:label ?valLabel . FILTER(LANG(?valLabel) = "en") }
    OPTIONAL { ?val rdfs:label ?extra . FILTER(LANG(?extra) = "mul") }
  }
}`;
}

/** Step 3b: English (or language-neutral "mul") labels for people. */
export function labelsQuery(ids) {
  return `SELECT ?p ?l (LANG(?l) AS ?lang) WHERE { VALUES ?p { ${ids.map((id) => `wd:${id}`).join(' ')} } ?p rdfs:label ?l . FILTER(LANG(?l) IN ("en","mul")) }`;
}

function sparql(client, name, query) {
  return client.getJson(name, SPARQL_ENDPOINT, { form: { query }, accept: SPARQL_JSON });
}

export function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

async function inBatches(items, size, label, log, fetchBatch) {
  const batches = chunk(items, size);
  const results = [];
  for (const [index, batch] of batches.entries()) {
    log(`  ${label} ${index + 1}/${batches.length}`);
    results.push(await fetchBatch(batch));
  }
  return results;
}

/** @returns {Promise<object[]>} SPARQL result bindings of the candidate-pool query */
export async function fetchPool(client) {
  const json = await sparql(client, 'wdqs-pool', POOL_QUERY);
  return json.results.bindings;
}

/** @returns {Promise<object[]>} concatenated SPARQL bindings of the details query */
export async function fetchDetails(client, ids, log) {
  const pages = await inBatches(ids, DETAILS_BATCH_SIZE, 'details', log, (batch) =>
    sparql(client, 'wdqs-details', detailsQuery(batch)),
  );
  return pages.flatMap((json) => json.results.bindings);
}

/** @returns {Promise<Map<string, object>>} film QID -> Wikidata `claims` object */
export async function fetchClaims(client, ids, log) {
  const pages = await inBatches(ids, CLAIMS_BATCH_SIZE, 'claims', log, (batch) => {
    const params = new URLSearchParams({
      action: 'wbgetentities',
      format: 'json',
      props: 'claims',
      maxlag: '5',
      ids: batch.join('|'),
    });
    return client.getJson('wd-claims', `${WIKIDATA_API}?${params}`);
  });
  const claims = new Map();
  for (const json of pages) {
    for (const [id, entity] of Object.entries(json.entities)) {
      if (entity.claims) claims.set(id, entity.claims);
    }
  }
  return claims;
}

/** @returns {Promise<object[]>} concatenated SPARQL bindings of the labels query */
export async function fetchLabels(client, ids, log) {
  const pages = await inBatches(ids, LABELS_BATCH_SIZE, 'labels', log, (batch) =>
    sparql(client, 'wdqs-labels', labelsQuery(batch)),
  );
  return pages.flatMap((json) => json.results.bindings);
}

/** @returns {Promise<object[]>} Wikipedia page objects (formatversion=2) for the given article titles */
export async function fetchWikipediaPages(client, titles, log) {
  const responses = await inBatches(titles, WIKIPEDIA_BATCH_SIZE, 'wikipedia', log, (batch) => {
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      redirects: '1',
      maxlag: '5',
      prop: 'extracts|pageimages|pageprops',
      exintro: '1',
      explaintext: '1',
      exlimit: String(WIKIPEDIA_BATCH_SIZE),
      piprop: 'thumbnail|name|original',
      pithumbsize: '500',
      pilimit: String(WIKIPEDIA_BATCH_SIZE),
      pilicense: 'any',
      ppprop: 'disambiguation|wikibase_item',
      titles: batch.join('|'),
    });
    return client.getJson('enwiki-pages', `${WIKIPEDIA_API}?${params}`);
  });
  for (const json of responses) {
    // Batches are sized to the module limits, so a continuation would mean a limit changed upstream.
    if (json.continue)
      log(
        `  warning: Wikipedia response was truncated (continue=${JSON.stringify(json.continue)})`,
      );
  }
  return responses.flatMap((json) => json.query?.pages ?? []);
}
