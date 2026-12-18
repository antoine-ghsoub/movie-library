#!/usr/bin/env bash
# Release notes template, rendered by the `release` job of ci.yml for every v* tag.
#
# Input (environment): VERSION, IMAGE (registry/name, no tag), DIGEST (sha256:...), GIT_SHA,
# and PREVIOUS_TAG / PREVIOUS_DIGEST for the rollback section (empty for the first release).
#
# The last line is a machine-readable marker: the next release reads it to find this release's
# digest for its own rollback section. Keep it when editing the template.
set -eu

: "${VERSION:?}" "${IMAGE:?}" "${DIGEST:?}" "${GIT_SHA:?}"
PREVIOUS_TAG=${PREVIOUS_TAG:-}
PREVIOUS_DIGEST=${PREVIOUS_DIGEST:-}
REPOSITORY=${GITHUB_REPOSITORY:-<owner>/<repository>}
script_dir=$(dirname "$0")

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
$("$script_dir/../../scripts/run-command.sh" "${IMAGE}@${DIGEST}")
\`\`\`

The app listens on port 4100 (plain HTTP) and keeps its data in the \`movielib-data\` volume.
Check it with \`curl http://<server>:4100/health\`: \`gitSha\` must be \`${GIT_SHA}\`.

## Upgrade from an earlier version

\`\`\`sh
docker pull ${IMAGE}@${DIGEST}
docker stop movielib && docker rm movielib
# then the run command above; the data volume is reused as is
\`\`\`

## Roll back

EOF

if [ -n "$PREVIOUS_DIGEST" ]; then
  cat <<EOF
The previous release is ${PREVIOUS_TAG}, image \`${IMAGE}@${PREVIOUS_DIGEST}\`. It is never
deleted from the registry, so it can be pulled again even after the server pruned it:

\`\`\`sh
docker pull ${IMAGE}@${PREVIOUS_DIGEST}
docker stop movielib && docker rm movielib
$("$script_dir/../../scripts/run-command.sh" "${IMAGE}@${PREVIOUS_DIGEST}")
\`\`\`
EOF
else
  echo "This is the first release: there is no earlier image to roll back to."
fi

printf '\n<!-- image-digest: %s -->\n' "$DIGEST"
