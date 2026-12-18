#!/usr/bin/env bash
# Dry run of the release path without a tag: renders the release notes (release-notes.sh) for a
# fake version and digests, then checks that the commands in them are well formed and that no
# secret value from the operator's environment ends up in them.
#
#   .github/scripts/check-release-notes.sh      prints the rendered notes, then PASS/FAIL lines
set -eu

cd "$(dirname "$0")/../.."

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

image=ghcr.io/example-owner/movie-library
digest=sha256:$(printf 'release' | sha256sum | cut -d ' ' -f 1)
previous_digest=sha256:$(printf 'previous' | sha256sum | cut -d ' ' -f 1)
# Secrets as they would be set in the shell of whoever renders the notes: none may be printed.
secrets=(dry-run-ai-key-must-not-leak dry-run-admin-password-must-not-leak)

# render FILE [VAR=value...]: the notes for the fake release, with the given extra environment.
render() {
  local file=$1
  shift
  env VERSION=v0.0.0-dry-run IMAGE="$image" DIGEST="$digest" GIT_SHA="$(git rev-parse HEAD)" \
    GITHUB_REPOSITORY=example-owner/movie-library AI_API_URL=http://ai.example.invalid:8080 \
    AI_API_KEY="${secrets[0]}" ADMIN_PASSWORD="${secrets[1]}" "$@" \
    .github/scripts/release-notes.sh >"$file"
}

# sh_blocks FILE: the content of the ```sh code blocks, each block in its own numbered file.
sh_blocks() {
  awk -v dir="$work_dir" '
    /^```sh$/ { n++; inside = 1; next }
    /^```$/ { inside = 0; next }
    inside { print > (dir "/block-" n ".sh") }' "$1"
}

# check_docker_run FILE LABEL EXPECTED_REF: the production flags of every `docker run` in FILE.
check_docker_run() {
  local file=$1 label=$2 ref=$3 command flag
  # Joins continuation lines, so each docker run is one line.
  command=$(sed -e ':a' -e '/\\$/N; s/\\\n//; ta' "$file" | grep '^docker run ' || true)
  if [ -z "$command" ]; then
    fail "$label: no docker run command"
    return
  fi
  for flag in '--restart unless-stopped' '--cpus 1' '--memory 512m' '--memory-swap 512m' \
    '--pids-limit 128' '--read-only' '--tmpfs /tmp:' '--cap-drop ALL' \
    '--security-opt no-new-privileges:true' '--user 10001:10001' '-p 4100:4100' \
    '-v movielib-data:/data' '-e AI_API_URL ' '-e AI_API_KEY ' '-e ADMIN_PASSWORD ' \
    '--log-opt max-size=10m' '--name movielib'; do
    case $command in
      *" $flag"*) ;;
      *) fail "$label: docker run lacks '$flag'" && return ;;
    esac
  done
  case $command in
    *" $ref") pass "$label: docker run has every production flag and ends with $ref" ;;
    *) fail "$label: docker run does not end with the digest-pinned image $ref" ;;
  esac
  case $command in
    *--privileged* | *--network\ host* | *docker.sock* | *ADMIN_PASSWORD_PUBLIC* | *TRUST_PROXY*)
      fail "$label: docker run has a flag the server forbids or that only CI may use"
      ;;
  esac
}

check_notes() {
  local notes=$1 label=$2 expected_blocks=$3 block count
  rm -f "$work_dir"/block-*.sh
  sh_blocks "$notes"
  count=$(find "$work_dir" -name 'block-*.sh' | wc -l)
  if [ "$count" -eq "$expected_blocks" ]; then
    pass "$label: $count shell blocks"
  else
    fail "$label: $count shell blocks, expected $expected_blocks"
  fi
  for block in "$work_dir"/block-*.sh; do
    [ -f "$block" ] || continue
    if bash -n "$block"; then
      pass "$label: $(basename "$block" .sh) parses (bash -n)"
    else
      fail "$label: $(basename "$block" .sh) is not valid shell"
    fi
  done

  check_docker_run "$work_dir/block-1.sh" "$label run" "$image@$digest"
  check_docker_run "$work_dir/block-2.sh" "$label upgrade" "$image@$digest"
  if grep -qxF "docker pull $image@$digest" "$work_dir/block-2.sh"; then
    pass "$label upgrade: pulls the new image by digest"
  else
    fail "$label upgrade: no 'docker pull $image@$digest'"
  fi
  if [ "$expected_blocks" -eq 3 ]; then
    check_docker_run "$work_dir/block-3.sh" "$label rollback" "$image@$previous_digest"
    if grep -qxF "docker pull $image@$previous_digest" "$work_dir/block-3.sh"; then
      pass "$label rollback: pulls the previous image by digest (the server prunes images)"
    else
      fail "$label rollback: no 'docker pull $image@$previous_digest'"
    fi
  fi

  # Any image reference not pinned by digest (a tag such as :latest) would defeat the rollback.
  if grep -Eo "${image}[^ \`]*" "$notes" | grep -vqE "^$image@sha256:[0-9a-f]{64}$"; then
    fail "$label: an image reference is not pinned by digest"
  else
    pass "$label: every image reference is pinned by digest"
  fi
  if [ "$(tail -n 1 "$notes")" = "<!-- image-digest: $digest -->" ]; then
    pass "$label: digest marker for the next release's rollback section"
  else
    fail "$label: the last line is not the image-digest marker"
  fi
  local secret
  for secret in "${secrets[@]}" ai.example.invalid; do
    if grep -qF "$secret" "$notes"; then
      fail "$label: a value from the environment is printed ($secret)"
      return
    fi
  done
  pass "$label: no secret or environment value is printed"
}

render "$work_dir/first.md"
check_notes "$work_dir/first.md" "first release" 2

render "$work_dir/next.md" PREVIOUS_TAG=v0.0.0-previous PREVIOUS_DIGEST="$previous_digest"
check_notes "$work_dir/next.md" "with a previous release" 3

if render "$work_dir/bad.md" DIGEST=latest 2>/dev/null; then
  fail "a malformed digest is accepted"
else
  pass "a malformed digest is refused"
fi

printf '\n--- Rendered notes (with a previous release) ---\n'
cat "$work_dir/next.md"
printf -- '---\n%d checks, %d failed\n' "$checks" "$failures"
[ "$failures" -eq 0 ]
