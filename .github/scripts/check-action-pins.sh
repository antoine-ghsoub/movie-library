#!/usr/bin/env bash
# Fails if a workflow or composite action uses a third-party action that is not pinned to a full
# commit SHA. A tag such as @v7 can be moved by whoever controls the action's repository; a
# 40-character commit SHA cannot. Dependabot (github-actions ecosystem) keeps the pins current
# and updates the `# vX.Y.Z` comment next to each one.
#
#   .github/scripts/check-action-pins.sh          checks .github/workflows and .github/actions
set -eu

cd "$(dirname "$0")/../.."

# Every `uses:` value, except local actions (./...) and Docker images (docker://...).
unpinned=$(grep -rnE '^[[:space:]-]*uses:' .github/workflows .github/actions |
  grep -vE 'uses:[[:space:]]*["'\'']?(\./|docker://)' |
  grep -vE 'uses:[[:space:]]*["'\'']?[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}["'\'']?([[:space:]]+#.*)?$' ||
  true)

if [ -n "$unpinned" ]; then
  printf 'FAIL  actions not pinned to a full commit SHA (uses: owner/repo@<40 hex> # vX.Y.Z):\n%s\n' "$unpinned"
  exit 1
fi
printf 'PASS  every third-party action is pinned to a commit SHA\n'
