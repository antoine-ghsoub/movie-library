import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  castIds,
  exclusionReason,
  groupDetailRows,
  makeOverview,
  parsePool,
  pickImdbId,
  pickPoster,
  pickRuntime,
  pickTitle,
  pickYear,
  toRecord,
  truncateAtSentence,
  wikipediaUrl,
} from './normalize.mjs';

const entity = (id) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${id}` });
const literal = (value) => ({ type: 'literal', value: String(value) });

describe('parsePool', () => {
  test('merges classes per film, flags animated films and ranks by sitelinks then QID', () => {
    const rows = [
      { film: entity('Q20'), links: literal(40), cls: entity('Q11424') },
      { film: entity('Q20'), links: literal(40), cls: entity('Q202866') },
      { film: entity('Q3'), links: literal(40), cls: entity('Q11424') },
      { film: entity('Q9'), links: literal(90), cls: entity('Q11424') },
    ];
    assert.deepEqual(parsePool(rows, ['Q202866']), [
      { id: 'Q9', sitelinks: 90, animated: false },
      { id: 'Q3', sitelinks: 40, animated: false },
      { id: 'Q20', sitelinks: 40, animated: true },
    ]);
  });
});

describe('groupDetailRows', () => {
  test('collects each property, using the "mul" label when there is no English one', () => {
    const film = entity('Q1');
    const rows = [
      { film, prop: literal('title'), val: literal('Le Film'), extra: literal('mul') },
      { film, prop: literal('enwiki'), val: entity('Q0'), extra: literal('Le Film (1960 film)') },
      { film, prop: literal('date'), val: literal('1960-05-01T00:00:00Z'), extra: literal(11) },
      { film, prop: literal('duration'), val: literal(95), extra: entity('Q7727') },
      { film, prop: literal('director'), val: entity('Q5'), valLabel: literal('Jane Doe') },
      { film, prop: literal('genre'), val: entity('Q6'), extra: literal('drama film') },
      { film, prop: literal('country'), val: { type: 'bnode', value: 't123' } },
    ];
    const facts = groupDetailRows(rows).get('Q1');
    assert.deepEqual(facts.titles, { mul: 'Le Film' });
    assert.equal(facts.enwikiTitle, 'Le Film (1960 film)');
    assert.deepEqual(facts.durations, [{ amount: 95, unit: 'Q7727' }]);
    assert.deepEqual([...facts.director], [['Q5', 'Jane Doe']]);
    assert.deepEqual([...facts.genre], [['Q6', 'drama film']]);
    assert.equal(facts.country.size, 0, 'unknown values (blank nodes) are skipped');
  });
});

describe('field pickers', () => {
  test('pickTitle prefers English over "mul"', () => {
    assert.equal(pickTitle({ en: 'Spirited Away', mul: 'Sen to Chihiro' }), 'Spirited Away');
    assert.equal(pickTitle({ mul: 'Amélie' }), 'Amélie');
    assert.equal(pickTitle({}), null);
  });

  test('pickYear takes the earliest year and ignores dates less precise than a year', () => {
    const dates = [
      { time: '1998-01-23T00:00:00Z', precision: 11 },
      { time: '1997-11-01T00:00:00Z', precision: 10 },
      { time: '1990-01-01T00:00:00Z', precision: 8 }, // decade precision
    ];
    assert.equal(pickYear(dates), 1997);
    assert.equal(pickYear([]), null);
  });

  test('pickRuntime takes the lowest value in minutes and converts hours', () => {
    assert.equal(
      pickRuntime([
        { amount: 194, unit: 'Q7727' },
        { amount: 187, unit: 'Q7727' },
      ]),
      187,
    );
    assert.equal(pickRuntime([{ amount: 2, unit: 'Q25235' }]), 120);
    assert.equal(pickRuntime([{ amount: 3, unit: 'Q11573' }]), null, 'unknown units are ignored');
    assert.equal(pickRuntime([]), null);
  });

  test('pickImdbId picks the lowest well-formed title id', () => {
    assert.equal(pickImdbId(['tt0120338', 'tt0034583', 'nm0000116']), 'tt0034583');
    assert.equal(pickImdbId([]), null);
  });
});

describe('exclusionReason', () => {
  const facts = (overrides) => ({
    class: new Map([['Q11424', 'film']]),
    genre: new Map(),
    country: new Map(),
    durations: [],
    ...overrides,
  });

  test('accepts an ordinary feature film', () => {
    assert.equal(exclusionReason(facts({ durations: [{ amount: 100, unit: 'Q7727' }] })), null);
  });

  test('rejects short films, serials and adult films', () => {
    assert.match(exclusionReason(facts({ class: new Map([['Q24862', 'short film']]) })), /feature/);
    assert.match(
      exclusionReason(facts({ class: new Map([['Q1259759', 'film serial']]) })),
      /feature/,
    );
    assert.match(exclusionReason(facts({ durations: [{ amount: 20, unit: 'Q7727' }] })), /runtime/);
    assert.equal(
      exclusionReason(facts({ genre: new Map([['Q185529', 'pornographic film']]) })),
      'adult content',
    );
  });

  test('does not mistake "serial killer film" for a film serial', () => {
    assert.equal(exclusionReason(facts({ genre: new Map([['Q1', 'serial killer film']]) })), null);
  });

  test('keeps mainstream films that Wikidata tags as erotic', () => {
    const genre = new Map([
      ['Q1', 'erotic film'],
      ['Q2', 'erotic thriller'],
      ['Q3', 'sexploitation film'],
    ]);
    assert.equal(exclusionReason(facts({ genre })), null);
    assert.equal(
      exclusionReason(facts({ genre: new Map([['Q4', 'softcore pornography']]) })),
      'adult content',
    );
  });

  test('drops Nazi-state propaganda but keeps other propaganda films', () => {
    const genre = new Map([['Q1', 'propaganda film']]);
    assert.equal(
      exclusionReason(facts({ genre, country: new Map([['Q7318', 'Nazi Germany']]) })),
      'Nazi propaganda',
    );
    assert.equal(
      exclusionReason(facts({ genre, country: new Map([['Q15180', 'Soviet Union']]) })),
      null,
    );
  });
});

describe('overview', () => {
  test('uses the first paragraph only', () => {
    assert.equal(makeOverview('\nFirst paragraph.\nSecond paragraph.'), 'First paragraph.');
  });

  test('removes the empty brackets left behind by pronunciation templates', () => {
    assert.equal(makeOverview('Ben-Hur () is a 1959 film.'), 'Ben-Hur is a 1959 film.');
    assert.equal(makeOverview('Amélie ( ; French: x) is a film.'), 'Amélie (French: x) is a film.');
    assert.equal(
      makeOverview("Sholay (Hindustani: [ˈɕoːleː] , transl. 'Embers')"),
      "Sholay (Hindustani: [ˈɕoːleː], transl. 'Embers')",
    );
  });

  test('truncateAtSentence cuts after the last full sentence that fits', () => {
    const text = 'One two three. Four five six. Seven eight nine.';
    assert.equal(truncateAtSentence(text, 32, 5), 'One two three. Four five six.');
    assert.equal(truncateAtSentence(text, 100, 5), text);
  });

  test('truncateAtSentence does not cut after abbreviations', () => {
    const text = 'It was shot in the U.S. by the studio. Then it was released.';
    assert.equal(truncateAtSentence(text, 45, 5), 'It was shot in the U.S. by the studio.');
  });

  test('truncateAtSentence falls back to a word boundary when sentences are too long', () => {
    assert.equal(truncateAtSentence('aaa bbb ccc ddd', 10, 5), 'aaa bbb…');
  });
});

describe('pickPoster', () => {
  test('uses the original of a non-free poster, without the tracking query string', () => {
    const page = {
      original: {
        source:
          'https://upload.wikimedia.org/wikipedia/en/1/18/Titanic.png?utm_source=en.wikipedia.org',
        width: 259,
        height: 386,
      },
    };
    assert.deepEqual(pickPoster(page), {
      url: 'https://upload.wikimedia.org/wikipedia/en/1/18/Titanic.png',
      width: 259,
      height: 386,
      license: 'non-free',
    });
  });

  test('links a large free poster through a 500 px thumbnail', () => {
    const page = {
      original: {
        source: 'https://upload.wikimedia.org/wikipedia/commons/8/85/P.jpg?utm=x',
        width: 3541,
        height: 5000,
      },
      thumbnail: {
        source: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/85/P.jpg/354px-P.jpg?utm=x',
        width: 354,
      },
    };
    assert.deepEqual(pickPoster(page), {
      url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/85/P.jpg/500px-P.jpg',
      width: 500,
      height: 706,
      license: 'free',
    });
  });

  test('returns null when the page has no image', () => {
    assert.equal(pickPoster({}), null);
  });
});

describe('wikipediaUrl', () => {
  test('encodes like MediaWiki', () => {
    assert.equal(
      wikipediaUrl('Titanic (1997 film)'),
      'https://en.wikipedia.org/wiki/Titanic_(1997_film)',
    );
    assert.equal(wikipediaUrl('Amélie'), 'https://en.wikipedia.org/wiki/Am%C3%A9lie');
    assert.equal(wikipediaUrl('Face/Off'), 'https://en.wikipedia.org/wiki/Face/Off');
    assert.equal(wikipediaUrl('What?'), 'https://en.wikipedia.org/wiki/What%3F');
  });
});

describe('claims', () => {
  const statement = (id, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { id } } } });

  test('castIds keeps billing order, skips deprecated statements and caps the list', () => {
    const claims = {
      P161: [statement('Q1'), statement('Q2', 'deprecated'), statement('Q3'), statement('Q1')],
    };
    assert.deepEqual(castIds(claims), ['Q1', 'Q3']);
    assert.deepEqual(
      castIds({ P161: Array.from({ length: 12 }, (_, i) => statement(`Q${i + 1}`)) }).length,
      8,
    );
  });

  test('castIds falls back to voice actors', () => {
    assert.deepEqual(castIds({ P161: [], P725: [statement('Q7')] }), ['Q7']);
    assert.deepEqual(castIds(null), []);
  });

  test('toRecord orders directors and languages by statement order and caps directors at three', () => {
    const candidate = {
      id: 'Q1',
      imdbId: null,
      title: 'T',
      year: 2000,
      runtimeMinutes: null,
      directors: ['Q10', 'Q11', 'Q12', 'Q13'].map((id) => ({ id, name: id })),
      genres: ['Drama'],
      languages: [
        { id: 'Q1860', name: 'English' },
        { id: 'Q150', name: 'French' },
        { id: 'Q7976', name: 'English' },
      ],
      countries: [],
      overview: 'o',
      poster: null,
      wikipediaUrl: 'w',
      sitelinks: 30,
    };
    const claims = {
      P57: [statement('Q13'), statement('Q12'), statement('Q11'), statement('Q10')],
      P364: [statement('Q150'), statement('Q1860')],
      P161: [statement('Q99'), statement('Q98')],
    };
    const record = toRecord(candidate, { claims, people: new Map([['Q98', 'Known Actor']]) });
    assert.deepEqual(
      record.directors.map((d) => d.id),
      ['Q13', 'Q12', 'Q11'],
    );
    assert.deepEqual(record.languages, ['French', 'English']);
    assert.deepEqual(
      record.cast,
      [{ id: 'Q98', name: 'Known Actor' }],
      'people without a label are left out',
    );
    assert.deepEqual(Object.keys(record).slice(0, 3), ['id', 'imdbId', 'title']);
  });
});
