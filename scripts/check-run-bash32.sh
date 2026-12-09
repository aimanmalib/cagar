#!/usr/bin/env bash
# Runs demo/run.sh under bash 3.2, the bash macOS ships, without Docker: the script must parse, print its help,
# refuse unknown options and stop with a named message when Docker is missing. CI runs this file inside the
# bash:3.2 image with no network (.github/workflows/ci.yml, job run-sh-bash32). Run it from the repository root.
set -eu
bash --version | head -1
bash -n demo/run.sh
bash demo/run.sh --help | grep -F 'bash demo/run.sh [--port N]' >/dev/null
rc=0; bash demo/run.sh --no-such-option 2>/dev/null || rc=$?
[ "$rc" = 2 ] || { echo "unknown option: expected exit 2, got $rc" >&2; exit 1; }
rc=0; bash demo/run.sh --port 2>/dev/null || rc=$?
[ "$rc" = 2 ] || { echo "--port without a value: expected exit 2, got $rc" >&2; exit 1; }
if command -v docker >/dev/null 2>&1; then
  echo "docker is on PATH here; the missing-Docker check needs the bare bash:3.2 image" >&2
  exit 1
fi
rc=0; out=$(bash demo/run.sh --check 2>&1) || rc=$?
printf '%s\n' "$out"
[ "$rc" = 1 ] || { echo "without Docker: expected exit 1, got $rc" >&2; exit 1; }
printf '%s\n' "$out" | grep -F 'Docker is required' >/dev/null
echo "demo/run.sh passes under $(bash -c 'echo $BASH_VERSION')"
