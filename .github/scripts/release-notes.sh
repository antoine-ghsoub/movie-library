#!/usr/bin/env bash
# Release notes template, rendered by the `release` job of ci.yml for every v* tag.
#
# Input (environment): VERSION, IMAGE (registry/name, no tag), DIGEST (sha256:...), GIT_SHA,
# and PREVIOUS_TAG / PREVIOUS_DIGEST for the rollback section (empty for the first release).
# Runs anywhere with bash, for example with sample values (check-release-notes.sh does this in CI):
#
#   VERSION=v1.2.3 IMAGE=ghcr.io/<owner>/movie-library DIGEST=sha256:<64 hex> GIT_SHA=<sha> \
#     PREVIOUS_TAG=v1.2.2 PREVIOUS_DIGEST=sha256:<64 hex> .github/scripts/release-notes.sh
#
# The last line is a machine-readable marker: the next release reads it to find this release's
# digest for its own rollback section. Keep it when editing the template.
set -eu

: "${VERSION:?}" "${IMAGE:?}" "${DIGEST:?}" "${GIT_SHA:?}"
PREVIOUS_TAG=${PREVIOUS_TAG:-}
PREVIOUS_DIGEST=${PREVIOUS_DIGEST:-}
REPOSITORY=${GITHUB_REPOSITORY:-<owner>/<repository>}
script_dir=$(dirname "$0")

# Every command below pins the image by digest, so a malformed one is refused.
for value in "$DIGEST" ${PREVIOUS_DIGEST:+"$PREVIOUS_DIGEST"}; do
  if ! printf '%s' "$value" | grep -Eqx 'sha256:[0-9a-f]{64}'; then
    echo "release-notes.sh: '$value' is not a sha256 image digest" >&2
    exit 1
  fi
done

# Rendered before the template: a command substitution that fails inside a here-document does
# not stop the script (set -e does not apply there); it would leave an empty code block instead.
run_command=$("$script_dir/../../scripts/run-command.sh" "${IMAGE}@${DIGEST}")
previous_run_command=""
if [ -n "$PREVIOUS_DIGEST" ]; then
  previous_run_command=$("$script_dir/../../scripts/run-command.sh" "${IMAGE}@${PREVIOUS_DIGEST}")
fi

cat <<EOF
Movie Library ${VERSION}: image \`${IMAGE}@${DIGEST}\` (linux/amd64), built from commit
${GIT_SHA}. CI pulled this digest anonymously and ran the container and smoke checks against it
before creating this release.

Its build provenance is signed; anyone can check it came from this repository's CI:
\`gh attestation verify oci://${IMAGE}@${DIGEST} --repo ${REPOSITORY}\`

## Run

Set \`AI_API_URL\`, \`AI_API_KEY\` and \`ADMIN_PASSWORD\` in the shell first: the command passes
them by name, so their values are never written in it.

\`\`\`sh
${run_command}
\`\`\`

The app listens on port 4100 (plain HTTP) and keeps its data in the \`movielib-data\` volume.
Check it with \`curl http://<server>:4100/health\`: \`gitSha\` must be \`${GIT_SHA}\`.

## Upgrade from an earlier version

With the same variables set in the shell:

\`\`\`sh
docker pull ${IMAGE}@${DIGEST}
docker stop movielib && docker rm movielib
${run_command}
\`\`\`

The \`movielib-data\` volume is reused as is. Database migrations run on start and only ever add
tables and columns.

## Roll back

EOF

if [ -n "$PREVIOUS_DIGEST" ]; then
  cat <<EOF
The previous release is ${PREVIOUS_TAG}, image \`${IMAGE}@${PREVIOUS_DIGEST}\`. It is never
deleted from the registry, so it can be pulled again even after the server pruned it. Because
migrations are additive, it runs on the data as this version left it:

\`\`\`sh
docker pull ${IMAGE}@${PREVIOUS_DIGEST}
docker stop movielib && docker rm movielib
${previous_run_command}
\`\`\`
EOF
elif [ -n "$PREVIOUS_TAG" ]; then
  echo "The previous release is ${PREVIOUS_TAG}, but its notes record no image digest: roll back"
  echo "with the commands in its own release notes."
else
  echo "This is the first release: there is no earlier image to roll back to."
fi

printf '\n<!-- image-digest: %s -->\n' "$DIGEST"
