#!/usr/bin/env bash
# Prints the production `docker run` command for an image, pinned by digest:
#
#   scripts/run-command.sh ghcr.io/<owner>/movie-library@sha256:<digest>
#
# This is the single definition of how the server runs the container. CI uses it for the publish
# summary and the release notes; compose.yaml mirrors the same settings for local runs.
# The secrets are passed by name only (-e NAME): Docker copies each value from the operator's
# shell, so no value appears in this command, the shell history or the image.
set -eu

IMAGE_REF=${1:?usage: scripts/run-command.sh <image>@sha256:<digest>}

cat <<EOF
docker run -d --name movielib \\
  --restart unless-stopped --init \\
  --cpus 1 --memory 512m --memory-swap 512m --pids-limit 128 \\
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m \\
  --cap-drop ALL --security-opt no-new-privileges:true \\
  --user 10001:10001 \\
  -p 4100:4100 \\
  -v movielib-data:/data \\
  -e AI_API_URL -e AI_API_KEY -e ADMIN_PASSWORD \\
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \\
  --stop-timeout 15 \\
  ${IMAGE_REF}
EOF
