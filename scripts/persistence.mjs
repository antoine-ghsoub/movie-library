// Persistence check for the /data volume, in two halves run around a restart or a recreation:
//
//   node scripts/persistence.mjs write  STATE_FILE [BASE_URL]   create a film and a rating
//   node scripts/persistence.mjs verify STATE_FILE [BASE_URL]   check that both are still there
//
// `write` signs in as the demo editor and creates a film, then as the demo member and rates it,
// and records the film id, the score and the catalog total in STATE_FILE (JSON). `verify` waits
// for /ready, then checks the film and the member's rating, and that the catalog total is
// unchanged: a seed that ran again on an existing volume would add films. The demo passwords are
// read from GET /meta. For CI, against a throwaway container: the data written here stays.
import { readFileSync, writeFileSync } from 'node:fs';

const [command, stateFile, baseArg] = process.argv.slice(2);
const BASE_URL = (baseArg ?? process.env.BASE_URL ?? 'http://localhost:4100').replace(/\/$/, '');
const SCORE = 7;
const READY_TIMEOUT_MS = 60_000;

let failures = 0;
function check(ok, message) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${message}`);
  if (!ok) failures++;
}

async function api(method, path, { cookie, body } = {}) {
  const headers = { 'X-Requested-With': 'XMLHttpRequest' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(BASE_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: text ? JSON.parse(text) : null,
    setCookie: response.headers.get('set-cookie'),
  };
}

async function signIn(role) {
  const meta = await api('GET', '/api/v1/meta');
  const account = meta.json.demoAccounts.find((candidate) => candidate.role === role);
  if (!account) throw new Error(`GET /api/v1/meta lists no public ${role} account`);
  const login = await api('POST', '/api/v1/auth/login', {
    body: { email: account.email, password: account.password },
  });
  if (login.status !== 200) throw new Error(`${role} login returned ${login.status}`);
  return login.setCookie.split(';')[0];
}

async function signOut(cookie) {
  await api('POST', '/api/v1/auth/logout', { cookie });
}

async function catalogTotal() {
  const list = await api('GET', '/api/v1/movies?limit=1');
  return list.json.total;
}

async function write() {
  const editor = await signIn('editor');
  const director = (await api('GET', '/api/v1/movies?limit=1')).json.items[0].directors[0];
  const created = await api('POST', '/api/v1/movies', {
    cookie: editor,
    body: {
      title: 'Persistence check film',
      year: 2021,
      overview: 'Written before a container restart to check that /data survives it.',
      genreSlugs: ['drama'],
      directors: [{ id: director.id }],
      cast: [],
    },
  });
  await signOut(editor);
  check(created.status === 201, `editor created film ${created.json?.id} (${created.status})`);

  const member = await signIn('member');
  const rated = await api('PUT', `/api/v1/movies/${created.json.id}/rating`, {
    cookie: member,
    body: { score: SCORE },
  });
  await signOut(member);
  check(rated.status === 200, `member rated it ${SCORE} (${rated.status})`);

  const state = { movieId: created.json.id, score: SCORE, total: await catalogTotal() };
  writeFileSync(stateFile, JSON.stringify(state));
  console.log(`state: ${JSON.stringify(state)}`);
}

async function waitForReady() {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    const status = await fetch(BASE_URL + '/ready')
      .then((response) => response.status)
      .catch(() => 0);
    if (status === 200 || Date.now() > deadline) return status;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function verify() {
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  const ready = await waitForReady();
  check(ready === 200, `GET /ready ${ready}`);
  if (ready !== 200) return;

  const film = await api('GET', `/api/v1/movies/${state.movieId}`);
  check(
    film.status === 200 && film.json.title === 'Persistence check film',
    `film ${state.movieId} is still there (${film.status})`,
  );

  const member = await signIn('member');
  const mine = await api('GET', `/api/v1/movies/${state.movieId}`, { cookie: member });
  await signOut(member);
  check(
    mine.json?.myRating === state.score,
    `the member's rating is still ${state.score} (${mine.json?.myRating})`,
  );

  const total = await catalogTotal();
  check(
    total === state.total,
    `catalog total unchanged at ${state.total} (seed did not run again; now ${total})`,
  );
}

async function main() {
  if (!stateFile || (command !== 'write' && command !== 'verify')) {
    throw new Error('usage: node scripts/persistence.mjs write|verify STATE_FILE [BASE_URL]');
  }
  await (command === 'write' ? write() : verify());
  process.exitCode = failures > 0 ? 1 : 0;
}

main().catch((error) => {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
});
