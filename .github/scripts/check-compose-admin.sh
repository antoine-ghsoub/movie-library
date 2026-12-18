#!/usr/bin/env bash
# Renders compose.yaml with `docker compose config` (no Docker engine needed) and checks when the
# admin password is published through GET /api/v1/meta (ADMIN_PASSWORD_PUBLIC):
#   nothing set                       -> local demo password, public (true)
#   ADMIN_PASSWORD set                -> the operator's password, not public (false)
#   both set explicitly               -> the explicit values
set -eu

cd "$(dirname "$0")/../.."

checks=0
failures=0

# rendered NAME [VAR=value...]: the value compose gives the variable NAME, for that environment.
rendered() {
  local name=$1
  shift
  env -u ADMIN_PASSWORD -u ADMIN_PASSWORD_PUBLIC "$@" \
    docker compose config --format json |
    NAME=$name node -e '
      let text = "";
      process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => {
        const value = JSON.parse(text).services.movielib.environment?.[process.env.NAME];
        process.stdout.write(value === undefined || value === null ? "<unset>" : String(value));
      });'
}

# expect LABEL NAME EXPECTED [VAR=value...]
expect() {
  local label=$1 name=$2 expected=$3 actual
  shift 3
  actual=$(rendered "$name" "$@")
  checks=$((checks + 1))
  if [ "$actual" = "$expected" ]; then
    printf 'PASS  %s: %s=%s\n' "$label" "$name" "$expected"
  else
    failures=$((failures + 1))
    printf "FAIL  %s: %s is '%s', expected '%s'\n" "$label" "$name" "$actual" "$expected"
  fi
}

own=ci-own-password-1
expect "nothing set" ADMIN_PASSWORD local-demo-admin-1
expect "nothing set" ADMIN_PASSWORD_PUBLIC true
expect "own ADMIN_PASSWORD" ADMIN_PASSWORD "$own" ADMIN_PASSWORD=$own
expect "own ADMIN_PASSWORD" ADMIN_PASSWORD_PUBLIC false ADMIN_PASSWORD=$own
expect "both set explicitly" ADMIN_PASSWORD_PUBLIC true ADMIN_PASSWORD=$own ADMIN_PASSWORD_PUBLIC=true
expect "explicit false without a password" ADMIN_PASSWORD_PUBLIC false ADMIN_PASSWORD_PUBLIC=false

printf '%d checks, %d failed\n' "$checks" "$failures"
[ "$failures" -eq 0 ]
