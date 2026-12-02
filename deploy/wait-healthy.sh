#!/usr/bin/env bash
# Wait for a container's Docker healthcheck to pass (ADR 0041).
#   deploy/wait-healthy.sh <container> <max_seconds>
# Polls every WAIT_STEP_S seconds (default 2, the compose start_interval). Prints "healthy after <n> s" and exits 0,
# or prints "not healthy after <n> s (<state>)" and exits 1: at the limit, as soon as the check reports `unhealthy`,
# or when the container is missing or no longer running.
set -euo pipefail
name=${1:?usage: wait-healthy.sh <container> <max_seconds>}
max=${2:?usage: wait-healthy.sh <container> <max_seconds>}
step=${WAIT_STEP_S:-2}
start=$SECONDS
state=missing
while :; do
  n=$((SECONDS - start))
  state=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null) \
    || state=missing
  case "$state" in
    "running healthy") echo "healthy after $n s"; exit 0 ;;
    "running unhealthy" | exited* | dead* | "running none" | missing) break ;;
  esac
  [ "$n" -lt "$max" ] || break
  sleep "$step"
done
echo "not healthy after $((SECONDS - start)) s ($state)"
exit 1
