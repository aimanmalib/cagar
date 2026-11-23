#!/bin/sh
# CAGAR_NOTIFY_CMD inside the live container (ADR 0024): the keeper calls `<cmd> "<message>" <level>`. The container
# has no route to the host's notification tool, so the alert is appended to a file in the state volume and
# deploy/monitor.sh, run by the host's cron, forwards each new line.
set -eu
file=${CAGAR_ALERT_FILE:?CAGAR_ALERT_FILE is not set}
printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${2:-warn}" "$(printf '%s' "$1" | tr '\t\n' '  ')" >> "$file"
