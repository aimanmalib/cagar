#!/usr/bin/env bash
# Deploy the live site (ADR 0024): one container with the app, relayer, indexer and keeper, behind the host's proxy.
#   deploy/deploy.sh              build HEAD from a clean `git archive`, run it, install the route, verify
#   deploy/deploy.sh --rollback   run the previous image again (held by the stopped `cagar-undur` container) with the
#                                 compose file of the commit it was built from, so its healthcheck comes back too
#   deploy/deploy.sh --status     container, tags, rollback image and the public status code
# Verification through the public URL (retried while a new route or certificate settles): /api/status, the judge
# path pages, the X-Robots-Tag, Cache-Control and security headers and compression. A failed check after a deploy rolls back.
# The new container must pass its healthcheck within HEALTH_WAIT_S seconds, or the deploy rolls back at once (ADR 0041);
# every run adds a line to state/deploy/HISTORY.log.
# It only reads; it never sends a transaction. Host values: deploy/hos.env (not tracked; see hos.env.example).
# Keys: the repository's .env (not tracked), read by docker compose for the names listed in compose.yaml only.
set -euo pipefail
SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
cd "$(dirname "$SELF")"
[ -r hos.env ] || { echo "deploy/hos.env missing (copy hos.env.example)"; exit 1; }
# shellcheck disable=SC1091
. ./hos.env
: "${CAGAR_DOMAIN:?}" "${CAGAR_PROXY_NETWORK:?}" "${PROXY_CONTAINER:?}" "${PROXY_DYNAMIC_DIR:?}" "${CERT_RESOLVER:?}" "${CAGAR_ROBOTS:?}"
BUILD_CMD=${BUILD_CMD:-docker build}
MIN_FREE_GB=${MIN_FREE_GB:-20}
HEALTH_WAIT_S=${HEALTH_WAIT_S:-60}
export CAGAR_PROXY_NETWORK CAGAR_CPUS="${CAGAR_CPUS:-1}" CAGAR_MEM="${CAGAR_MEM:-1g}"
DC="docker compose -f compose.yaml --env-file ../.env"
URL="https://$CAGAR_DOMAIN"
HOLDER=cagar-undur
TAGS=../state/deploy
mkdir -p "$TAGS" ../state/live

# One line per run: <UTC time> <mode> <tag> healthy_s=<seconds|-> <ok|rollback|failed>.
log_run() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ${mode#--} ${TAG:--} healthy_s=$1 $2" >> "$TAGS/HISTORY.log"; }

dns_ok() { getent ahosts "$CAGAR_DOMAIN" >/dev/null; }  # the certificate uses HTTP-01: the name must resolve
status_code() { curl -s -m 20 -o /dev/null -w '%{http_code}' "$URL/api/status" || true; }
listing() { node -e 'console.log(require(process.argv[1]).web.judgeListing)' "$(pwd)/../config/cagar.json"; }

# Read-only checks of the public site. Prints what failed; returns non-zero on any failure.
verify() {
  local bad=0 path code hdr
  for path in / /docs /activity /host /agent "/stay/$(listing)"; do
    code=$(curl -s -m 30 -o /dev/null -w '%{http_code}' "$URL$path" || true)
    [ "$code" = 200 ] || { echo "FAIL $path answered $code"; bad=1; }
  done
  hdr=$(curl -s -m 30 -D - -o /dev/null -H 'Accept-Encoding: gzip' "$URL/" | tr -d '\r' | tr '[:upper:]' '[:lower:]')
  grep -q "^x-robots-tag: $(printf '%s' "$CAGAR_ROBOTS" | tr '[:upper:]' '[:lower:]')$" <<<"$hdr" || { echo "FAIL X-Robots-Tag is not '$CAGAR_ROBOTS'"; bad=1; }
  grep -q '^cache-control: .*no-transform' <<<"$hdr" || { echo "FAIL HTML Cache-Control has no no-transform"; bad=1; }
  grep -q '^content-encoding: ' <<<"$hdr" || { echo "FAIL HTML is not compressed"; bad=1; }
  # Security headers from config web.securityHeaders (ADR 0033): no other site may frame the pages.
  grep -q "^content-security-policy: .*frame-ancestors " <<<"$hdr" || { echo "FAIL no Content-Security-Policy frame-ancestors"; bad=1; }
  ! grep -q '^x-powered-by: ' <<<"$hdr" || { echo "FAIL X-Powered-By is still sent"; bad=1; }
  # Pages add a nonce script policy from config web.scriptPolicy (ADR 0034).
  grep -q "^content-security-policy: .*script-src .*'nonce-" <<<"$hdr" || { echo "FAIL pages have no nonce script-src"; bad=1; }
  # ... and a connect-src with the Aevum RPC from config web.connectPolicy (ADR 0035).
  grep -q "^content-security-policy: .*connect-src 'self' https://" <<<"$hdr" || { echo "FAIL pages have no connect-src with the RPC"; bad=1; }
  # The page carries the public config: pinned addresses that fail to load leave every button disabled.
  curl -s -m 30 "$URL/stay/$(listing)" | grep '\\"contracts\\":{' >/dev/null || { echo "FAIL the page has no contract addresses"; bad=1; }
  code=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "$URL/sw.js" || true)
  [ "$code" = 404 ] || { echo "FAIL /sw.js answered $code (there must be no service worker)"; bad=1; }
  curl -s -m 20 "$URL/api/status" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);
    console.log("status", JSON.stringify(j)); process.exit(j.rpc==="up"?0:1)})' || { echo "FAIL /api/status does not report the RPC as up"; bad=1; }
  return $bad
}

hold_previous() {  # $1 = image ID the replaced container ran: keep it by ID in a stopped container
  local prev id=${1:-}
  prev=$(cat "$TAGS/PREVIOUS_TAG" 2>/dev/null) || { echo "note: first deploy, no rollback image yet"; return 0; }
  [ -n "$id" ] || id=$(docker image inspect -f '{{.Id}}' "cagar:$prev" 2>/dev/null) || id=""
  [ -n "$id" ] || { echo "WARNING: rollback image cagar:$prev not found; --rollback will fail" >&2; return 1; }
  docker rm -fv "$HOLDER" >/dev/null 2>&1 || true
  docker tag "$id" "cagar:$prev"
  docker create --name "$HOLDER" --network none --restart no --label "sasateguh.tag=$prev" "cagar:$prev" >/dev/null
  echo "rollback image held: cagar:$prev (${id:7:12})"
}

mode=${1:-deploy}
case "$mode" in
  --status)
    docker ps -a --filter name='^cagar$' --format '{{.Names}} {{.Image}} {{.Status}}'
    echo "current $(cat "$TAGS/CURRENT_TAG" 2>/dev/null || echo -) · previous $(cat "$TAGS/PREVIOUS_TAG" 2>/dev/null || echo -)"
    docker inspect -f 'rollback holder: {{index .Config.Labels "sasateguh.tag"}}' "$HOLDER" 2>/dev/null || echo "rollback holder: none"
    echo "public /api/status $(status_code)"; exit 0 ;;
  --verify) verify; exit $? ;;
  --rollback)
    dns_ok || { echo "$CAGAR_DOMAIN does not resolve, nothing was changed"; exit 1; }
    TAG=$(cat "$TAGS/PREVIOUS_TAG" 2>/dev/null) || { echo "no previous tag"; exit 1; }
    if ! docker image inspect "cagar:$TAG" >/dev/null 2>&1; then
      id=$(docker inspect -f '{{.Image}}' "$HOLDER" 2>/dev/null) || { echo "image cagar:$TAG is gone"; exit 1; }
      docker tag "$id" "cagar:$TAG"
    fi
    # The compose file of the commit the previous image was built from (tags start with the short SHA).
    if git -C .. show "${TAG%%-*}:deploy/compose.yaml" > "$TAGS/compose-rollback.yaml" 2>/dev/null; then
      DC="docker compose -f $TAGS/compose-rollback.yaml --project-directory . --env-file ../.env"
    else
      echo "WARNING: commit ${TAG%%-*} not found, rolling back with the current compose.yaml" >&2
    fi
    [ -r "$TAGS/CURRENT_TAG" ] && cp "$TAGS/CURRENT_TAG" "$TAGS/PREVIOUS_TAG" ;;
  deploy)
    dns_ok || { echo "$CAGAR_DOMAIN does not resolve: create the DNS record first, nothing was changed"; exit 1; }
    [ -z "$(git -C .. status --porcelain)" ] || { echo "working tree not clean: commit first (the image is built from HEAD)"; exit 1; }
    free=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
    [ "$free" -ge "$MIN_FREE_GB" ] || { echo "less than ${MIN_FREE_GB} GB free on /, stopping"; exit 1; }
    TAG=$(git -C .. rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M)
    ctx=$(mktemp -d); trap 'rm -rf "$ctx"' EXIT
    git -C .. archive HEAD | tar -x -C "$ctx"   # clean tree: untracked and ignored files never reach the image
    $BUILD_CMD --platform linux/amd64 -f "$ctx/deploy/Dockerfile" -t "cagar:$TAG" "$ctx"
    [ -r "$TAGS/CURRENT_TAG" ] && cp "$TAGS/CURRENT_TAG" "$TAGS/PREVIOUS_TAG" ;;
  *) echo "usage: deploy.sh [--rollback|--status|--verify]"; exit 2 ;;
esac

old_id=$(docker inspect -f '{{.Image}}' cagar 2>/dev/null || true)
CAGAR_TAG=$TAG $DC up -d --force-recreate cagar
echo "$TAG" > "$TAGS/CURRENT_TAG"

route=$(mktemp)
sed -e "s|@DOMAIN@|$CAGAR_DOMAIN|g" -e "s|@CERT_RESOLVER@|$CERT_RESOLVER|g" -e "s|@ROBOTS@|$CAGAR_ROBOTS|g" \
  traefik.yaml.tmpl > "$route"
chmod 644 "$route"
docker cp "$route" "$PROXY_CONTAINER:$PROXY_DYNAMIC_DIR/cagar.yaml"; rm -f "$route"

healthy_s=-
if waited=$(./wait-healthy.sh cagar "$HEALTH_WAIT_S"); then
  echo "$waited"; healthy_s=$(tr -dc 0-9 <<<"$waited")
else
  echo "$waited"
  prev=$(cat "$TAGS/PREVIOUS_TAG" 2>/dev/null || true)
  if [ "$mode" = deploy ] && [ -n "$prev" ] && { docker image inspect "cagar:$prev" >/dev/null 2>&1 || docker inspect "$HOLDER" >/dev/null 2>&1; }; then
    log_run - rollback; echo "not healthy within $HEALTH_WAIT_S s: rolling back"; rm -rf "${ctx:-/nonexistent}"; exec "$SELF" --rollback
  fi
  log_run - failed; echo "not healthy within $HEALTH_WAIT_S s and no rollback (mode $mode)"; exit 1
fi
no_rollback=0; [ "$mode" = --rollback ] || hold_previous "$old_id" || no_rollback=1

# Keep only the current and previous images of this project; the host disk is shared.
docker images cagar --format '{{.Tag}}' | grep -vxF -e "$TAG" -e "$(cat "$TAGS/PREVIOUS_TAG" 2>/dev/null || echo -)" \
  | sed 's/^/cagar:/' | xargs -r docker rmi >/dev/null 2>&1 || true

# A new route or certificate can take a little while: wait and retry before calling it a failure.
code=000
for _ in $(seq 9); do code=$(status_code); [ "$code" = 200 ] && break; sleep 10; done
echo "tag $TAG · public /api/status $code"
ok=0
if [ "$code" = 200 ]; then
  for _ in 1 2 3; do verify && { ok=1; break; }; sleep 10; done
fi
if [ "$ok" = 0 ]; then
  if [ "$mode" = deploy ] && [ -r "$TAGS/PREVIOUS_TAG" ] && [ "$no_rollback" = 0 ]; then
    log_run "$healthy_s" rollback; echo "public checks failed: rolling back"; rm -rf "${ctx:-/nonexistent}"; exec "$SELF" --rollback
  fi
  log_run "$healthy_s" failed; echo "public checks failed; undo with deploy/deploy.sh --rollback"; exit 1
fi
[ "$no_rollback" = 0 ] || { log_run "$healthy_s" failed; echo "live, but no rollback image is held (warning above)"; exit 1; }
log_run "$healthy_s" ok
echo "live: $URL"
