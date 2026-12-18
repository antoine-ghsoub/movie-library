# Seed builder

A one-off script that builds `apps/api/seed/movies.json`, the snapshot of about 500 well-known
films the API loads into its database. The app reads only that JSON file. It never calls
Wikidata or Wikipedia at runtime.

Plain Node 22 ES modules with built-in `fetch`. There are no npm dependencies and no `package.json`.

## Usage

```sh
node tools/build-seed/build.mjs                 # build the snapshot
node tools/build-seed/build.mjs --check         # validate apps/api/seed/movies.json offline, print statistics
node tools/build-seed/build.mjs --check other.json
node --test "tools/build-seed/*.test.mjs"       # unit tests for the pure functions
```

On Node 22, `node --test` takes file globs. Passing it the bare folder (`node --test tools/build-seed/`)
fails with "Cannot find module".

A build from an empty cache makes about 350 requests: 1 pool query, 90 detail queries, about
225 Wikipedia calls, 20 claim calls and 15 label queries. It takes roughly 45 to 60 minutes,
mostly because of the pauses described under [Network etiquette](#network-etiquette). Every raw
response is stored, gzipped, in `tools/build-seed/.cache/` (git-ignored, about 18 MB), with file
names keyed by a hash of the request. A rerun with the same inputs therefore runs offline in
about 2 seconds and writes a byte-identical file on the same day. An interrupted run picks up
where it stopped. To take a fresh snapshot of the live data, delete the `.cache` folder first.

`--check` exits with status 1 if any rule below is broken, so it can run in CI.

## What it does

1. **Candidate pool** (Wikidata SPARQL). Every item that is an instance of _film_, _animated film_,
   _animated feature film_ or _anime film_ and has at least 30 sitelinks. The number of sitelinks
   (Wikipedia language editions and other Wikimedia sites covering the film) is the popularity
   measure. The films are ranked in code by sitelinks (descending) and then by numeric QID, so
   the order never depends on the server.
2. **Details** (SPARQL, 50 films per query) for the whole pool, which is about 4,460 films. The
   top 1,500 alone held only about 105 films without English and 5 documentaries, too few for
   the quotas. This step fetches the English or language-neutral (`mul`) title, the English
   Wikipedia article title, the IMDb id, release dates, durations, classes, directors, genres,
   original languages and countries of origin.
3. **Overview and poster** (English Wikipedia Action API, 20 articles per call). The overview is
   the first paragraph of the article intro. The poster is the article's page image. Pages are
   joined back to films on their Wikidata item, so redirects to another film's article and
   disambiguation pages are dropped.
4. **Screening and selection** (pure code, no network). Invalid or unwanted films are dropped and
   500 are picked under the diversity quotas below.
5. **Cast and statement order** (Wikidata `wbgetentities`, 25 films per call, then SPARQL labels
   200 people per query). This runs only for the selected films. Cast comes from _cast member_
   (P161), or from _voice actor_ (P725) when P161 is empty. It is kept in billing order with
   deprecated statements skipped. The same claims put directors, languages and countries into
   Wikidata's statement order, which SPARQL does not preserve.

## Code layout

| File            | Role                                                                          |
| --------------- | ----------------------------------------------------------------------------- |
| `build.mjs`     | Command line entry point: runs the steps in order, writes the file, `--check` |
| `http.mjs`      | Polite cached JSON client (throttling, retries, cache)                        |
| `sources.mjs`   | Queries and request parameters for each step; returns raw payloads            |
| `normalize.mjs` | Pure: raw payloads to candidates and output records                           |
| `genres.mjs`    | Pure: Wikidata genre labels to the app's 18 genres                            |
| `validate.mjs`  | Pure: per-record and whole-snapshot rules                                     |
| `select.mjs`    | Pure: diversity selection and its quotas                                      |
| `stats.mjs`     | Pure: summary statistics printed by the build and `--check`                   |
| `*.test.mjs`    | `node:test` unit tests for the pure modules                                   |

## Normalisation

- **Title**: the English label, falling back to the `mul` label. About 40% of films have no
  `en` label.
- **Year**: the earliest publication date (P577) that is precise to at least a year.
- **Runtime**: the lowest duration (P2047) in minutes, or `null`. Minutes, hours and seconds are
  converted.
- **IMDb id**: the lowest well-formed `tt` id, or `null`.
- **Directors**: in Wikidata statement order, at most 3. **Cast**: in billing order, at most 8.
  People with no English or `mul` label are left out.
- **Genres**: every P136 genre label, plus the P31 class labels (Wikidata sometimes records
  "documentary film" or "animated feature film" as a class), is mapped onto the fixed list by
  the regex table in `genres.mjs`. Instances of the animated-film classes always get
  _Animation_. Labels that match nothing, such as "buddy film", "flashback film" or
  "independent film", are discarded. Biopics go to _Drama_, because the list has no Biography
  genre and most biopics are not history films. Subject labels such as "ghost film", "vampire
  film" and "zombie film" are not mapped to _Horror_: they also tag Coco, Twilight and Pirates
  of the Caribbean, and real horror films also carry "horror film". If more than 4 genres
  remain, the ones backed by the most labels are kept, and ties go to the more specific genre
  (Drama is dropped first). The output is sorted alphabetically.
- **Languages / countries**: English labels in statement order, with obvious variants merged.
  For example, "United States of America" becomes "United States" and "American English"
  becomes "English".
- **Overview**: the first paragraph of the intro, with the empty brackets that stripped
  pronunciation templates leave behind removed ("Ben-Hur () is" becomes "Ben-Hur is"). If it is
  longer than 900 characters, it is cut after the last full sentence that fits.
- **Poster**: non-free posters are hosted on English Wikipedia (`/wikipedia/en/`) and are small
  by policy (around 220 to 300 px wide). The original file is linked. Free posters are hosted
  on Commons (`/wikipedia/commons/`). Commons originals up to 500 px wide are linked directly.
  Larger ones are linked through a 500 px thumbnail, because Wikimedia only serves the standard
  thumbnail widths (250, 330, 500, ...) to hotlinkers and answers any other width with HTTP 400.
  The tracking query string is removed. The API now returns thumbnails on
  `thumb.wikimedia.org` and originals on `upload.wikimedia.org`, so posters use both hosts.

## Validation (a film is dropped if any rule fails)

- It must have a title, a year, at least one director and at least one mapped genre.
- It must have a poster that is clearly portrait (height at least 1.2 × width), which rules out
  banners and film stills.
- It must have an overview of at least 150 characters.
- It must be a feature film. Short films, film serials, film series, TV series, music videos
  and anything with a runtime under 40 minutes are dropped.
- Pornographic titles are dropped. Only explicit labels count ("pornographic film", "softcore
  pornography", ...). Wikidata's "erotic film" and "sexploitation film" labels also tag
  mainstream releases such as Deadpool, Blue Velvet, Eyes Wide Shut and Magic Mike.
- Propaganda made for the Nazi state is dropped (Triumph of the Will, Olympia, The Eternal Jew,
  Jud Süß). This is an editorial choice for a demo catalogue. Other propaganda films, such as
  Battleship Potemkin, stay in.

`--check` applies these rules to every record. It also checks the record key order, that
Commons thumbnail widths are standard, that each poster's licence matches its host, that `meta`
is consistent, that records are sorted by numeric QID with unique ids, that the file is
canonical JSON (2-space indent, LF, trailing newline), and the selection rules below.

## Selection

Quotas are constants at the top of `select.mjs`:

| Rule                   | Value                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Target / hard minimum  | 500 / 400 films                                                                                                          |
| Films per decade       | 1920s 12, 1930s 20, 1940s 25, 1950s 33, 1960s 40, 1970s 50, 1980s 60, 1990s 70, 2000s 75, 2010s 75, 2020s 40             |
| Earliest year          | 1920                                                                                                                     |
| English-language films | at most 70% overall and within each decade's quota (a film counts as English if English is among its original languages) |
| Films per director     | at most 6 (every credited director counts)                                                                               |
| Films per genre        | at least 10 for each of the 18 genres                                                                                    |

Selection makes three passes over the valid candidates in rank order. Each pass respects the
director cap and the overall English-language cap:

1. **Genre floors.** Starting with the genre that has the fewest candidates, the best films of
   each genre are added until it has 10.
2. **Fill.** A film is added while its decade still has quota left. English films may fill at
   most 70% of each decade's quota. Without that limit, the best-linked recent Hollywood films
   used up the English allowance, and the 1930s got only 15 of their 20 slots.
3. **Top up.** If some decades lacked enough valid films, the best remaining films from any
   decade are added until the target is reached.

Passes 1 and 2 also respect the decade quotas.

The snapshot of 2026-12-18 hit every decade quota exactly. Its English-language share is 69.6%.
Thirteen directors reached the cap of 6, and Documentary sits exactly at its floor of 10.

## Sources and licences

- **Wikidata** supplies all facts: titles, years, runtimes, people, genres, languages,
  countries, IMDb ids and sitelink counts. Wikidata is released under
  [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
- **English Wikipedia** supplies the overview text, which is licensed
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Overviews may be truncated
  and have empty brackets removed. Both are modifications of the original text. Every record keeps `wikipediaUrl` so the app can credit
  and link the source article. Anything that shows an overview should show that attribution.
- **Poster images** are hotlinked by URL only. They are never downloaded or redistributed, and
  they remain the property of their copyright holders. `poster.license` records whether the
  file is free (Commons) or non-free (fair-use upload on English Wikipedia). Wikimedia allows
  hotlinking but does not guarantee that the URLs are stable.

## Network etiquette

- Every request sends `User-Agent: movie-library-seed-builder/1.0 (demo project; one-off snapshot)`
  and nothing personal.
- Requests are strictly sequential. The builder waits at least 2 s between Wikidata calls and at
  least 6 s between Wikipedia calls. Under 4 s, Wikipedia answered "You are making too many
  requests", and at 4 s about 1 call in 10 still got HTTP 429. The 6 s gap has not been
  measured, because the cache already covers that step. After a slow request it also waits at
  least as long as that request took,
  so a 20 s SPARQL query is followed by a 20 s pause. Back-to-back detail queries with only 2 s
  gaps used up the query service's per-minute processing budget and got HTTP 429 with
  `Retry-After: 120`. API calls send `maxlag=5`.
- A failed request is retried up to 5 attempts in total, waiting 5, 15, 30 and then 60 s, or
  longer when the server sends `Retry-After`. Retries happen on HTTP 429, on 5xx, on network
  errors, on `maxlag`, and on a 200 response whose body is not valid JSON. The SPARQL service
  has returned truncated JSON with status 200.
- Image files are never requested.
- Raw responses are cached so that a rerun does not hit the services again.
