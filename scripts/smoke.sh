#!/usr/bin/env bash
# Smoke test of a running Movie Library over HTTP, from the outside, as a browser would see it.
#
#   scripts/smoke.sh [BASE_URL]                       default: http://localhost:4100
#   EXPECTED_SHA=<git sha> scripts/smoke.sh URL       also require /health to report that commit
#
# Read-only on purpose (GET requests and logins only), so it is safe against the live server.
# Prints one PASS or FAIL line per check and exits non-zero if any check failed.
# Needs bash, curl and node (node parses JSON, so jq is not required). Works in CI and Git Bash.
set -eu

BASE_URL=${1:-${BASE_URL:-http://localhost:4100}}
BASE_URL=${BASE_URL%/}
EXPECTED_SHA=${EXPECTED_SHA:-}

checks=0
failures=0
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT

pass() {
  checks=$((checks + 1))
  printf 'PASS  %s\n' "$1"
}

fail() {
  checks=$((checks + 1))
  failures=$((failures + 1))
  printf 'FAIL  %s\n' "$1"
}

# request METHOD PATH [curl options...]
# Sets STATUS (000 when the server could not be reached) and BODY.
request() {
  local method=$1 path=$2
  shift 2
  STATUS=$(curl --silent --show-error --max-time 10 --output "$work_dir/body" \
    --write-out '%{http_code}' --request "$method" "$@" "$BASE_URL$path") || STATUS=000
  BODY=$(cat "$work_dir/body" 2>/dev/null || true)
}

# json_get PATH: prints the value at a dotted path (for example `status` or `items.length`)
# of the JSON document in BODY, or nothing if BODY is not JSON or the path does not exist.
json_get() {
  printf '%s' "$BODY" | node -e '
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => {
      try {
        const value = process.argv[1].split(".").reduce((node, key) => node?.[key], JSON.parse(text));
        if (value !== undefined && value !== null) process.stdout.write(String(value));
      } catch {}
    });' "$1"
}

# --- Checks available today ---------------------------------------------------------------

check_health() {
  request GET /health
  if [ "$STATUS" != 200 ]; then
    fail "GET /health returned $STATUS, expected 200"
    return
  fi
  local status git_sha version
  status=$(json_get status)
  git_sha=$(json_get gitSha)
  version=$(json_get version)
  if [ "$status" != ok ]; then
    fail "GET /health status is '$status', expected 'ok'"
  elif [ -n "$EXPECTED_SHA" ] && [ "$git_sha" != "$EXPECTED_SHA" ]; then
    fail "GET /health gitSha is '$git_sha', expected '$EXPECTED_SHA'"
  else
    pass "GET /health ok (version $version, gitSha $git_sha)"
  fi
}

check_ready() {
  request GET /ready
  if [ "$STATUS" = 200 ]; then
    pass "GET /ready 200"
  else
    fail "GET /ready returned $STATUS, expected 200"
  fi
}

check_docs() {
  request GET /docs
  if [ "$STATUS" = 200 ]; then
    pass "GET /docs 200 (API documentation)"
  else
    fail "GET /docs returned $STATUS, expected 200"
  fi
}

# --- Checks that arrive with later features (TODO: QA agent) --------------------------------
# Each one is a function like the ones above; add its name to the list at the bottom.
#
# TODO check_spa: GET / returns 200 with content-type text/html and the SPA root element;
#   GET /movies/1 (a client-side route) returns the same index.html (history fallback);
#   GET /api/v1/does-not-exist returns 404 problem+json, not index.html.
#
# TODO check_catalog: GET /api/v1/movies returns 200 and `total` >= 200 (json_get total);
#   `items.length` is 24 (one page).
#
# TODO check_search: GET /api/v1/movies?q=<a title known to be in seed/movies.json> returns
#   that title among the first items.
#
# TODO check_login_<role>: for member and editor (public demo passwords) and admin (only when
#   ADMIN_PASSWORD is set in this script's environment), POST /api/v1/auth/login with
#   `-H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json'` and a cookie
#   jar (`--cookie-jar "$work_dir/<role>.jar"`), then GET /api/v1/auth/me with
#   `--cookie "$work_dir/<role>.jar"` reports that role.
#
# TODO check_forbidden: signed in as member, an editor-only route (for example
#   POST /api/v1/movies) returns 403; anonymous, it returns 401. Use a request that would be
#   rejected before any write, so the smoke test stays read-only.

# --- Run ------------------------------------------------------------------------------------

printf 'Smoke test against %s\n' "$BASE_URL"
check_health
check_ready
check_docs

printf '%d checks, %d failed\n' "$checks" "$failures"
[ "$failures" -eq 0 ]
