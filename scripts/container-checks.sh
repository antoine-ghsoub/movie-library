#!/usr/bin/env bash
# Assertions about a running Movie Library container: image, user, filesystem, limits, start
# time and memory, i.e. the target server's rules that an HTTP smoke test cannot see.
#
#   scripts/container-checks.sh [CONTAINER [CHECK...]]          default: movielib, all checks
#   scripts/container-checks.sh movielib memory restarts         only some checks (e.g. after a load test)
#
# Checks: cold_start healthy platform image_size user read_only writable limits restarts memory
#         disk (not in the default list: run it after a load test, when the logs have grown)
# Run it right after `docker compose up -d`: cold_start measures from the container's start to
# the first 200 from /ready, so it is only meaningful on a fresh start.
#
# Environment (all optional):
#   BASE_URL           where the container is published         default http://localhost:4100
#   MAX_IMAGE_MB       image size budget, in MB as `docker images` shows it (10^6 bytes)   450
#   MAX_COLD_START_S   cold start budget in seconds                                          30
#   MAX_MEM_MB         peak memory budget in MiB (the unit of `--memory 512m`)              400
#   MAX_DISK_MB        image + data volume + container logs, in MB (10^6 bytes)             2000
#   METRICS_FILE       if set, measured values are appended to it as key=value lines (CI)
set -eu

# Git Bash rewrites arguments that look like POSIX paths (/app becomes C:/Program Files/Git/app)
# before passing them to docker.exe. The paths below are paths inside the container.
export MSYS_NO_PATHCONV=1

CONTAINER=${1:-movielib}
if [ "$#" -gt 0 ]; then shift; fi
CHECKS=${*:-cold_start healthy platform image_size user read_only writable limits restarts memory}
BASE_URL=${BASE_URL:-http://localhost:4100}
MAX_IMAGE_MB=${MAX_IMAGE_MB:-450}
MAX_COLD_START_S=${MAX_COLD_START_S:-30}
MAX_MEM_MB=${MAX_MEM_MB:-400}
MAX_DISK_MB=${MAX_DISK_MB:-2000}
METRICS_FILE=${METRICS_FILE:-}

checks=0
failures=0

pass() {
  checks=$((checks + 1))
  printf 'PASS  %s\n' "$1"
}

fail() {
  checks=$((checks + 1))
  failures=$((failures + 1))
  printf 'FAIL  %s\n' "$1"
}

metric() {
  if [ -n "$METRICS_FILE" ]; then printf '%s=%s\n' "$1" "$2" >>"$METRICS_FILE"; fi
}

inspect() { docker inspect --format "$1" "$CONTAINER"; }

now_ms() { echo $(($(date +%s%N) / 1000000)); }

# expect LABEL ACTUAL EXPECTED
expect() {
  if [ "$2" = "$3" ]; then pass "$1: $2"; else fail "$1: got '$2', expected '$3'"; fi
}

# --- Checks ----------------------------------------------------------------------------------

check_cold_start() {
  # Docker records when the container's process started (UTC, nanoseconds). Poll /ready from
  # here until it answers 200, give up at the budget, or stop early if the container exits.
  local started_ms deadline_ms ready_ms elapsed_ms
  started_ms=$(($(date -d "$(inspect '{{.State.StartedAt}}')" +%s%N) / 1000000))
  deadline_ms=$((started_ms + MAX_COLD_START_S * 1000))
  until curl --silent --fail --max-time 2 --output /dev/null "$BASE_URL/ready"; do
    if [ "$(inspect '{{.State.Running}}')" != true ]; then
      fail "cold start: container stopped before /ready answered 200 (see docker logs $CONTAINER)"
      return
    fi
    if [ "$(now_ms)" -gt "$deadline_ms" ]; then
      fail "cold start: /ready did not answer 200 within ${MAX_COLD_START_S} s"
      return
    fi
    sleep 0.2
  done
  ready_ms=$(now_ms)
  elapsed_ms=$((ready_ms - started_ms))
  local seconds
  seconds=$(printf '%d.%01d' $((elapsed_ms / 1000)) $((elapsed_ms % 1000 / 100)))
  metric cold_start_s "$seconds"
  if [ "$elapsed_ms" -le $((MAX_COLD_START_S * 1000)) ]; then
    pass "cold start: ${seconds} s from container start to the first 200 from /ready (budget ${MAX_COLD_START_S} s)"
  else
    fail "cold start: ${seconds} s, over the ${MAX_COLD_START_S} s budget"
  fi
}

check_healthy() {
  # The image's own HEALTHCHECK (node healthcheck.mjs) must pass under the production limits.
  # During the start period it probes every 2 s, so this normally takes a few seconds.
  local status="" waited=0
  while [ "$waited" -lt 60 ]; do
    status=$(inspect '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}')
    case $status in healthy | unhealthy | none) break ;; esac
    sleep 1
    waited=$((waited + 1))
  done
  expect "Docker health status" "$status" healthy
}

check_platform() {
  expect "image platform" "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$(inspect '{{.Image}}')")" linux/amd64
}

check_image_size() {
  local bytes mb
  bytes=$(docker image inspect --format '{{.Size}}' "$(inspect '{{.Image}}')")
  mb=$((bytes / 1000000))
  metric image_mb "$mb"
  if [ "$mb" -le "$MAX_IMAGE_MB" ]; then
    pass "image size: ${mb} MB (budget ${MAX_IMAGE_MB} MB)"
  else
    fail "image size: ${mb} MB, over the ${MAX_IMAGE_MB} MB budget"
  fi
}

check_user() {
  # Both the image default and the process actually running must be the unprivileged 10001.
  expect "image USER" "$(docker image inspect --format '{{.Config.User}}' "$(inspect '{{.Image}}')")" 10001:10001
  expect "process uid:gid" "$(docker exec "$CONTAINER" id -u):$(docker exec "$CONTAINER" id -g)" 10001:10001
}

check_read_only() {
  expect "root filesystem read-only" "$(inspect '{{.HostConfig.ReadonlyRootfs}}')" true
  # /app is also owned by root, so require the read-only error, not just any refusal.
  local output
  if output=$(docker exec "$CONTAINER" touch /app/.write-probe 2>&1); then
    fail "writing to /app succeeded; the root filesystem must be read-only"
  elif printf '%s' "$output" | grep -q 'Read-only file system'; then
    pass "writing to /app is refused (read-only file system)"
  else
    fail "writing to /app failed for another reason: $output"
  fi
}

check_writable() {
  local dir
  for dir in /data /tmp; do
    if docker exec "$CONTAINER" sh -c "touch $dir/.write-probe && rm $dir/.write-probe"; then
      pass "$dir is writable"
    else
      fail "$dir is not writable by the app user"
    fi
  done
}

check_limits() {
  # What Docker actually applied, so a change to compose.yaml that drops a limit fails CI.
  expect "CPU limit (NanoCpus)" "$(inspect '{{.HostConfig.NanoCpus}}')" 1000000000
  expect "memory limit (bytes)" "$(inspect '{{.HostConfig.Memory}}')" 536870912
  expect "memory+swap limit (bytes, i.e. no swap)" "$(inspect '{{.HostConfig.MemorySwap}}')" 536870912
  expect "pids limit" "$(inspect '{{.HostConfig.PidsLimit}}')" 128
  expect "capabilities dropped" "$(inspect '{{json .HostConfig.CapDrop}}')" '["ALL"]'
  expect "security options" "$(inspect '{{json .HostConfig.SecurityOpt}}')" '["no-new-privileges:true"]'
  expect "init process" "$(inspect '{{.HostConfig.Init}}')" true
  expect "/tmp tmpfs" "$(inspect '{{index .HostConfig.Tmpfs "/tmp"}}')" rw,noexec,nosuid,nodev,size=32m
  expect "log rotation" "$(inspect '{{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config "max-size"}} {{index .HostConfig.LogConfig.Config "max-file"}}')" 'json-file 10m 3'
  expect "/data mount" "$(inspect '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Type}}{{end}}{{end}}')" volume
}

check_restarts() {
  expect "container state" "$(inspect '{{.State.Status}}')" running
  expect "restart count" "$(inspect '{{.RestartCount}}')" 0
  expect "OOM killed" "$(inspect '{{.State.OOMKilled}}')" false
}

check_memory() {
  # memory.peak is the cgroup's high-water mark since the container started (cgroup v2, kernel
  # 5.19+): everything the kernel charged to the container, including the healthcheck's Node
  # processes and the page cache, which is what the 512 MB limit and the OOM killer act on.
  local file=/sys/fs/cgroup/memory.peak bytes
  if ! bytes=$(docker exec "$CONTAINER" cat "$file" 2>/dev/null); then
    file=/sys/fs/cgroup/memory/memory.max_usage_in_bytes # cgroup v1 hosts
    if ! bytes=$(docker exec "$CONTAINER" cat "$file" 2>/dev/null); then
      fail "memory: neither cgroup v2 memory.peak nor cgroup v1 max_usage_in_bytes is readable"
      return
    fi
  fi
  local mib=$((bytes / 1048576))
  metric memory_peak_mib "$mib"
  if [ "$mib" -le "$MAX_MEM_MB" ]; then
    pass "peak memory: ${mib} MiB (budget ${MAX_MEM_MB} MiB, limit 512 MiB)"
  else
    fail "peak memory: ${mib} MiB, over the ${MAX_MEM_MB} MiB budget"
  fi
}

check_disk() {
  # The server has 2 GB for everything: the image, the /data volume and Docker's log files.
  # The image size is uncompressed, as it sits on disk. The log files belong to root on the
  # host, hence sudo (passwordless on CI runners). Rotation caps them at 3 x 10 MB.
  local image_mb data_mb log_path log_kb log_mb total_mb
  image_mb=$(($(docker image inspect --format '{{.Size}}' "$(inspect '{{.Image}}')") / 1000000))
  data_mb=$(($(docker exec "$CONTAINER" du -sk /data | cut -f 1) * 1024 / 1000000))
  log_path=$(inspect '{{.LogPath}}')
  if ! log_kb=$(sudo -n sh -c "du -ck '$log_path'*" 2>/dev/null); then
    fail "disk: cannot read the size of the container log ($log_path)"
    return
  fi
  log_kb=$(printf '%s\n' "$log_kb" | tail -n 1 | cut -f 1)
  log_mb=$((log_kb * 1024 / 1000000))
  total_mb=$((image_mb + data_mb + log_mb))
  metric disk_image_mb "$image_mb"
  metric disk_data_mb "$data_mb"
  metric disk_logs_mb "$log_mb"
  metric disk_total_mb "$total_mb"
  if [ "$total_mb" -le "$MAX_DISK_MB" ]; then
    pass "disk: ${total_mb} MB (image ${image_mb} + data ${data_mb} + logs ${log_mb}; budget ${MAX_DISK_MB} MB)"
  else
    fail "disk: ${total_mb} MB (image ${image_mb} + data ${data_mb} + logs ${log_mb}), over the ${MAX_DISK_MB} MB budget"
  fi
}

# --- Run ---------------------------------------------------------------------------------------

if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
  printf 'FAIL  no container named %s\n' "$CONTAINER"
  exit 1
fi

printf 'Container checks for %s (%s)\n' "$CONTAINER" "$(inspect '{{.Config.Image}}')"
for check in $CHECKS; do
  if declare -F "check_$check" >/dev/null; then
    "check_$check"
  else
    fail "unknown check '$check'"
  fi
done

printf '%d checks, %d failed\n' "$checks" "$failures"
[ "$failures" -eq 0 ]
