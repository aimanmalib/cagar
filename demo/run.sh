#!/usr/bin/env bash
# Cagar on your machine with one command (ADR 0019). Needs Docker and an internet connection (the image build and
# the fork of Aevum testnet). Builds the demo image, starts a local fork of Aevum testnet with the real tUSD8, deploys
# Cagar, funds the demo accounts on the fork and serves the app. No wallet, key or token is needed.
#
#   bash demo/run.sh [--port N] [--check] [--help]
#
# --port N   serve on 127.0.0.1:N (default: the first free port from demoRun.firstPort in config/cagar.json)
# --check    start, wait until the app and its indexer are ready, fetch /, then stop (used to test this script)
# Ctrl+C stops the container and removes it. Env: CAGAR_DEMO_IMAGE = use an image you already built;
# CAGAR_DOCKER_BUILD = the build command (default `docker build`).
# Written for bash 3.2 (the macOS default): CI parses and runs it under the bash:3.2 image.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '[run] %s\n' "$*"; }
die() { printf '[run] %s\n' "$*" >&2; exit 1; }
PORT=
CHECK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --port) [ $# -ge 2 ] || { echo "--port needs a number" >&2; exit 2; }; PORT=$2; shift 2 ;;
    --check) CHECK=1; shift ;;
    -h|--help) sed -n '2,12p' demo/run.sh | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option $1 (see bash demo/run.sh --help)" >&2; exit 2 ;;
  esac
done
command -v docker >/dev/null || die "Docker is required: https://docs.docker.com/get-docker/"
command -v curl >/dev/null || die "curl is required"

# The contract libraries are git submodules.
if [ ! -f contracts/lib/openzeppelin-contracts/package.json ] || [ ! -f contracts/lib/forge-std/src/Test.sol ]; then
  git rev-parse --git-dir >/dev/null 2>&1 || die "contracts/lib is empty: clone the repository with --recursive"
  say "fetching the contract libraries (git submodules)"
  git submodule update --init --recursive
fi

# Foundry's release for this image is linux/amd64; Docker on Apple silicon runs it under emulation.
IMAGE=${CAGAR_DEMO_IMAGE:-cagar-demo:local}
if [ -z "${CAGAR_DEMO_IMAGE:-}" ]; then
  say "building the demo image (the first build takes a few minutes)"
  ${CAGAR_DOCKER_BUILD:-docker build} --platform linux/amd64 -t "$IMAGE" .
fi
# Wait time and ports come from config/cagar.json (demoRun), read with the image's own node.
read -r READY FIRST CHAIN_PORT < <(docker run --rm --platform linux/amd64 --entrypoint node "$IMAGE" -e \
  'const d = require("/app/config/cagar.json").demoRun; console.log(d.readySeconds, d.firstPort, d.chainPort)')

in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
if [ -z "$PORT" ]; then
  PORT=$FIRST
  while in_use "$PORT"; do PORT=$((PORT + 1)); done
fi
in_use "$PORT" && die "port $PORT is in use; pick another with --port"
# The browser wallet's "Local fork" network expects the fork on chainPort; the demo guest needs no wallet.
CHAIN_ARGS=()
if in_use "$CHAIN_PORT"; then
  say "port $CHAIN_PORT is busy: the fork is not published, so 'Use my wallet' is off (the demo guest works)"
else
  CHAIN_ARGS=(-p "127.0.0.1:$CHAIN_PORT:$CHAIN_PORT")
fi

NAME="cagar-demo-$$"
cleanup() { docker rm -fv "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM
docker run -d --name "$NAME" --init --platform linux/amd64 --tmpfs /app/state \
  -p "127.0.0.1:$PORT:3000" ${CHAIN_ARGS[@]+"${CHAIN_ARGS[@]}"} "$IMAGE" >/dev/null

URL="http://127.0.0.1:$PORT"
say "starting (fork, deploy, app); up to $READY s"
for _ in $(seq 1 "$READY"); do
  curl -fsS -m 5 "$URL/api/status" 2>/dev/null | grep '"indexer":"ok"' >/dev/null && break
  [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = true ] \
    || { docker logs --tail 40 "$NAME" >&2; die "the demo container stopped"; }
  sleep 1
done
curl -fsS -m 5 "$URL/api/status" 2>/dev/null | grep '"indexer":"ok"' >/dev/null \
  || { docker logs --tail 40 "$NAME" >&2; die "the app was not ready after $READY s"; }

if [ "$CHECK" = 1 ]; then
  code=$(curl -sS -o /dev/null -w '%{http_code}' -m 30 "$URL/")
  docker logs "$NAME" 2>&1 | grep -E '^\[demo\]|tUSD8 balance' || true
  say "GET / -> $code"
  [ "$code" = 200 ] || { docker logs --tail 40 "$NAME" >&2; die "GET / returned $code"; }
  say "check passed; removing the container"
  exit 0
fi
say "Cagar is running at $URL  (Ctrl+C stops and removes it)"
docker logs -f "$NAME" 2>&1 | grep -v '^\[indexer\] indexed' || true
