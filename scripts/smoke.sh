#!/usr/bin/env bash
# Smoke test of a running Movie Library over HTTP, from the outside, as a browser would see it.
#
#   scripts/smoke.sh [BASE_URL]                       default: http://localhost:4100
#   EXPECTED_SHA=<git sha> scripts/smoke.sh URL       also require /health to report that commit
#   ADMIN_PASSWORD=<password> scripts/smoke.sh URL    also sign in as the admin (skipped otherwise)
#   SMOKE_QUIET=true scripts/smoke.sh URL             never print the address, nor curl's errors
#                                                     (they name the host): for public CI logs
#
# Safe against the live server: about 30 requests, at most one login per account (the login
# limit is 5 a minute per address and account), and the only write is a film that the demo
# editor creates and deletes again. The member and editor passwords are read from GET /meta,
# which publishes them; the admin password only ever comes from the environment.
# Prints one PASS or FAIL line per check and exits non-zero if any check failed.
# Needs bash, curl and node (node parses JSON, so jq is not required). Works in CI and Git Bash.
set -eu

BASE_URL=${1:-${BASE_URL:-http://localhost:4100}}
BASE_URL=${BASE_URL%/}
EXPECTED_SHA=${EXPECTED_SHA:-}
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@demo.local}
SMOKE_QUIET=${SMOKE_QUIET:-false}

# curl's error messages ("Failed to connect to <host> port ...") are left out in quiet mode; a
# request that fails still shows up as status 000 in its check.
curl_errors=(--show-error)
if [ "$SMOKE_QUIET" = true ]; then curl_errors=(); fi

checks=0
failures=0
work_dir=$(mktemp -d)

pass() {
  checks=$((checks + 1))
  printf 'PASS  %s\n' "$1"
}

fail() {
  checks=$((checks + 1))
  failures=$((failures + 1))
  printf 'FAIL  %s\n' "$1"
}

skip() {
  printf 'SKIP  %s\n' "$1"
}

# request METHOD PATH [curl options...]
# Sets STATUS (000 when the server could not be reached), BODY and HEADERS (response headers,
# lower-cased names). State-changing requests carry the CSRF header the API requires.
request() {
  local method=$1 path=$2
  shift 2
  STATUS=$(curl --silent "${curl_errors[@]}" --max-time 10 --output "$work_dir/body" \
    --dump-header "$work_dir/headers" --write-out '%{http_code}' --request "$method" \
    -H 'X-Requested-With: XMLHttpRequest' "$@" "$BASE_URL$path") || STATUS=000
  # NUL bytes removed: a compressed body is checked by its headers only.
  BODY=$(tr -d '\000' 2>/dev/null <"$work_dir/body" || true)
  HEADERS=$(tr -d '\r' 2>/dev/null <"$work_dir/headers" | tr '[:upper:]' '[:lower:]' || true)
}

# header NAME: the value of a response header of the last request (NAME in lower case).
header() {
  printf '%s\n' "$HEADERS" | sed -n "s/^$1: *//p" | tail -n 1
}

# json EXPRESSION: evaluates a JavaScript expression over the JSON document in BODY, bound to
# `d` (for example `d.total` or `d.items.length`), and prints the result; prints nothing if BODY
# is not JSON or the expression fails. Values reach node on stdin and argv, never through the
# shell, so quotes in the data cannot break anything.
json() {
  printf '%s' "$BODY" | node -e '
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => {
      try {
        const value = new Function("d", "return (" + process.argv[1] + ");")(JSON.parse(text));
        if (value !== undefined && value !== null) process.stdout.write(String(value));
      } catch {}
    });' "$1"
}

# login_body EMAIL PASSWORD: the JSON body of POST /auth/login, escaped by node.
login_body() {
  EMAIL=$1 PASSWORD=$2 node -e \
    'process.stdout.write(JSON.stringify({ email: process.env.EMAIL, password: process.env.PASSWORD }))'
}

# Sessions opened by this run, signed out again on exit so nothing is left behind.
jars=""
cleanup() {
  local jar
  for jar in $jars; do
    curl --silent --max-time 10 --output /dev/null --request POST --cookie "$jar" \
      -H 'X-Requested-With: XMLHttpRequest' "$BASE_URL/api/v1/auth/logout" || true
  done
  rm -rf "$work_dir"
}
trap cleanup EXIT

# --- The SPA and its static files -------------------------------------------------------------

check_spa() {
  request GET / -H 'Accept: text/html' -H 'Accept-Encoding: br, gzip'
  if [ "$STATUS" != 200 ] || ! header content-type | grep -q '^text/html'; then
    fail "GET / returned $STATUS ($(header content-type)), expected 200 text/html"
    return
  fi
  # index.html keeps its name across releases, so it must be revalidated on every use.
  if [ "$(header cache-control)" = no-cache ] && [ -n "$(header content-encoding)" ]; then
    pass "GET / index.html, Cache-Control no-cache, precompressed ($(header content-encoding))"
  else
    fail "GET / headers: Cache-Control '$(header cache-control)', Content-Encoding '$(header content-encoding)'; expected no-cache and br or gzip"
  fi

  # The body is compressed; fetch it again uncompressed to find a hashed asset in it.
  request GET / -H 'Accept: text/html'
  local asset
  asset=$(printf '%s' "$BODY" | grep -o '/assets/[A-Za-z0-9_.-]*\.js' | head -n 1 || true)
  if [ -z "$asset" ]; then
    fail "index.html references no hashed /assets/*.js file"
    return
  fi
  request GET "$asset" -H 'Accept-Encoding: br, gzip'
  if [ "$STATUS" = 200 ] && [ "$(header cache-control)" = 'public, max-age=31536000, immutable' ] &&
    [ -n "$(header content-encoding)" ]; then
    pass "GET $asset immutable for a year, precompressed ($(header content-encoding))"
  else
    fail "GET $asset returned $STATUS, Cache-Control '$(header cache-control)', Content-Encoding '$(header content-encoding)'"
  fi

  # A client-side route gets index.html (history fallback); an unknown API path does not.
  request GET /movies/1 -H 'Accept: text/html'
  if [ "$STATUS" = 200 ] && header content-type | grep -q '^text/html'; then
    pass "GET /movies/1 (client-side route) serves index.html"
  else
    fail "GET /movies/1 returned $STATUS ($(header content-type)), expected index.html"
  fi
  request GET /api/v1/does-not-exist -H 'Accept: text/html'
  if [ "$STATUS" = 404 ] && header content-type | grep -q '^application/problem+json'; then
    pass "GET /api/v1/does-not-exist is a problem+json 404, not index.html"
  else
    fail "GET /api/v1/does-not-exist returned $STATUS ($(header content-type)), expected problem+json 404"
  fi
}

# --- Probes and documentation ----------------------------------------------------------------

check_health() {
  request GET /health
  if [ "$STATUS" != 200 ]; then
    fail "GET /health returned $STATUS, expected 200"
    return
  fi
  local status git_sha version
  status=$(json d.status)
  git_sha=$(json d.gitSha)
  version=$(json d.version)
  if [ "$status" != ok ]; then
    fail "GET /health status is '$status', expected 'ok'"
  elif [ -z "$version" ] || [ -z "$git_sha" ]; then
    fail "GET /health reports no version or gitSha"
  elif [ -n "$EXPECTED_SHA" ] && [ "$git_sha" != "$EXPECTED_SHA" ]; then
    fail "GET /health gitSha is '$git_sha', expected '$EXPECTED_SHA'"
  else
    pass "GET /health ok (version $version, gitSha $git_sha)"
  fi
}

check_ready() {
  request GET /ready
  if [ "$STATUS" = 200 ] && [ "$(json d.status)" = ready ] && [ "$(json d.seeded)" = true ]; then
    pass "GET /ready 200, ready and seeded (ai: $(json d.ai))"
  else
    fail "GET /ready returned $STATUS, status '$(json d.status)', seeded '$(json d.seeded)'; expected 200, ready, true"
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

# Plain HTTP: browsers would refuse a Secure cookie and must not be pinned to HTTPS (HSTS).
check_security_headers() {
  request GET /api/v1/meta
  local name expected value
  for name in content-security-policy x-content-type-options x-frame-options referrer-policy; do
    case $name in
      content-security-policy) expected="default-src 'self'" ;;
      x-content-type-options) expected=nosniff ;;
      x-frame-options) expected=deny ;;
      referrer-policy) expected=no-referrer ;;
    esac
    value=$(header "$name")
    case $value in
      *"$expected"*) pass "header $name: $expected" ;;
      *) fail "header $name is '$value', expected it to contain \"$expected\"" ;;
    esac
  done
  if [ -z "$(header strict-transport-security)" ]; then
    pass "no Strict-Transport-Security header on plain HTTP"
  else
    fail "Strict-Transport-Security is set on plain HTTP: $(header strict-transport-security)"
  fi
}

# --- Catalog -----------------------------------------------------------------------------------

check_catalog() {
  request GET /api/v1/movies
  local total count
  total=$(json d.total)
  count=$(json d.items.length)
  if [ "$STATUS" = 200 ] && [ "${total:-0}" -ge 200 ] && [ "$count" = 24 ]; then
    pass "GET /api/v1/movies: $total films, first page of $count"
  else
    fail "GET /api/v1/movies returned $STATUS, total '$total', page of '$count'; expected at least 200 and 24"
  fi
}

check_search() {
  local query title
  for query in 'matrix:The Matrix' 'godfather:The Godfather'; do
    title=${query#*:}
    request GET "/api/v1/movies?q=${query%%:*}&limit=5"
    if [ "$STATUS" = 200 ] && [ "$(json "d.items.some((m) => m.title === '$title')")" = true ]; then
      pass "search '${query%%:*}' finds '$title'"
    else
      fail "search '${query%%:*}' returned $STATUS without '$title': $(json 'd.items.map((m) => m.title).join(", ")')"
    fi
  done
}

check_filters() {
  request GET '/api/v1/movies?genre=drama&yearFrom=1990&yearTo=1999&minRating=6&limit=50'
  local matching
  matching=$(json 'd.items.length > 0 && d.items.every((m) =>
    m.year >= 1990 && m.year <= 1999 && m.ratingAvg >= 6 && m.genres.some((g) => g.slug === "drama"))')
  if [ "$STATUS" = 200 ] && [ "$matching" = true ]; then
    pass "filter drama, 1990-1999, rating 6+: $(json d.total) films, all matching"
  else
    fail "filter drama, 1990-1999, rating 6+ returned $STATUS with films outside the filter (or none)"
  fi
}

check_invalid_query() {
  request GET '/api/v1/movies?yearFrom=not-a-year'
  if [ "$STATUS" = 400 ] && header content-type | grep -q '^application/problem+json' &&
    [ "$(json d.status)" = 400 ] && [ "$(json 'd.errors[0].path')" = yearFrom ]; then
    pass "invalid query is a problem+json 400 naming the field"
  else
    fail "GET /api/v1/movies?yearFrom=not-a-year returned $STATUS ($(header content-type)), expected problem+json 400"
  fi
}

# --- Accounts and access control ---------------------------------------------------------------

# login ROLE EMAIL PASSWORD: signs in with a cookie jar of its own ($work_dir/ROLE.jar) and
# checks the session cookie's attributes and GET /auth/me.
login() {
  local role=$1 email=$2 password=$3 jar="$work_dir/$1.jar" attributes
  request POST /api/v1/auth/login --cookie-jar "$jar" -H 'Content-Type: application/json' \
    --data "$(login_body "$email" "$password")"
  if [ "$STATUS" != 200 ]; then
    fail "login as $role ($email) returned $STATUS, expected 200"
    return 1
  fi
  jars="$jars $jar"
  # The attributes only (after the first `;`), so the cookie's random value cannot match.
  attributes=$(header set-cookie)
  attributes=${attributes#*;}
  case $attributes in
    *secure*) fail "login as $role: session cookie has the Secure attribute on plain HTTP" ;;
    *httponly*) pass "login as $role: HttpOnly session cookie without Secure" ;;
    *) fail "login as $role: session cookie is not HttpOnly ($attributes)" ;;
  esac
  request GET /api/v1/auth/me --cookie "$jar"
  if [ "$STATUS" = 200 ] && [ "$(json d.user.role)" = "$role" ]; then
    pass "GET /api/v1/auth/me as $role reports role $role"
  else
    fail "GET /api/v1/auth/me as $role returned $STATUS, role '$(json d.user.role)'"
    return 1
  fi
}

check_logins() {
  request GET /api/v1/meta
  local meta=$BODY role email password
  for role in member editor; do
    BODY=$meta
    email=$(json "d.demoAccounts.find((a) => a.role === '$role')?.email")
    password=$(json "d.demoAccounts.find((a) => a.role === '$role')?.password")
    if [ -z "$email" ] || [ -z "$password" ]; then
      fail "GET /api/v1/meta lists no public $role demo account"
      continue
    fi
    login "$role" "$email" "$password" || true
  done
  if [ -n "${ADMIN_PASSWORD:-}" ]; then
    if login admin "$ADMIN_EMAIL" "$ADMIN_PASSWORD"; then
      request GET /api/v1/admin/stats --cookie "$work_dir/admin.jar"
      if [ "$STATUS" = 200 ]; then pass "admin can open GET /api/v1/admin/stats"; else fail "GET /api/v1/admin/stats as admin returned $STATUS"; fi
    fi
  else
    skip "admin login (ADMIN_PASSWORD is not set)"
  fi
}

check_access_control() {
  request GET /api/v1/admin/stats
  if [ "$STATUS" = 401 ]; then pass "anonymous on an admin route: 401"; else fail "anonymous GET /api/v1/admin/stats returned $STATUS, expected 401"; fi
  if [ ! -f "$work_dir/member.jar" ]; then
    fail "member route check skipped: the member login failed"
    return
  fi
  request GET /api/v1/admin/stats --cookie "$work_dir/member.jar"
  if [ "$STATUS" = 403 ]; then pass "member on an admin route: 403"; else fail "member GET /api/v1/admin/stats returned $STATUS, expected 403"; fi
}

# The editor creates a film and deletes it again. The delete is the API's soft delete: the film
# disappears from the catalog and from every non-admin view (an admin can still restore it).
# The film credits an existing director, so no new person record is left behind either.
check_editor_crud() {
  local jar="$work_dir/editor.jar" director_id body id
  if [ ! -f "$jar" ]; then
    fail "editor create and delete skipped: the editor login failed"
    return
  fi
  request GET '/api/v1/movies?limit=1'
  director_id=$(json 'd.items[0].directors[0].id')
  body=$(DIRECTOR_ID=$director_id node -e 'process.stdout.write(JSON.stringify({
    title: "Smoke test film (deleted again by scripts/smoke.sh)",
    year: 2020,
    overview: "Created and deleted by the automated smoke test.",
    genreSlugs: ["drama"],
    directors: [{ id: Number(process.env.DIRECTOR_ID) }],
    cast: [],
  }))')
  request POST /api/v1/movies --cookie "$jar" -H 'Content-Type: application/json' --data "$body"
  id=$(json d.id)
  if [ "$STATUS" != 201 ] || [ -z "$id" ]; then
    fail "editor POST /api/v1/movies returned $STATUS, expected 201"
    return
  fi
  pass "editor created film $id"
  request DELETE "/api/v1/movies/$id" --cookie "$jar"
  if [ "$STATUS" != 204 ]; then
    fail "editor DELETE /api/v1/movies/$id returned $STATUS, expected 204 (the test film is left behind)"
    return
  fi
  request GET "/api/v1/movies/$id"
  if [ "$STATUS" = 404 ]; then pass "editor deleted film $id (now 404)"; else fail "deleted film $id still answers $STATUS"; fi
}

# --- Run ---------------------------------------------------------------------------------------

if [ "$SMOKE_QUIET" = true ]; then
  printf 'Smoke test (quiet: the address is not shown)\n'
else
  printf 'Smoke test against %s\n' "$BASE_URL"
fi
check_health
check_ready
check_spa
check_docs
check_security_headers
check_catalog
check_search
check_filters
check_invalid_query
check_logins
check_access_control
check_editor_crud

printf '%d checks, %d failed\n' "$checks" "$failures"
[ "$failures" -eq 0 ]
