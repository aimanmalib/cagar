# syntax=docker/dockerfile:1
# Demo image for demo/run.sh (ADR 0019): the app, the contracts and Foundry in one container that forks Aevum
# testnet locally. Built for linux/amd64 (the Foundry release pinned here).
FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee

# Same Foundry release and checksum as scripts/gerbang-ujian.sh.
ARG FOUNDRY_VERSION=v1.8.7
ARG FOUNDRY_SHA256=ba470eb718e779e4b0e3f1520b5284231b1bf98e9a39de07fb8f77ed70525bcf
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl make openssl \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL -o /tmp/foundry.tgz \
    "https://github.com/foundry-rs/foundry/releases/download/${FOUNDRY_VERSION}/foundry_${FOUNDRY_VERSION}_linux_amd64.tar.gz" \
  && echo "${FOUNDRY_SHA256}  /tmp/foundry.tgz" | sha256sum -c - \
  && tar -xzf /tmp/foundry.tgz -C /usr/local/bin forge cast anvil \
  && rm /tmp/foundry.tgz

ENV NO_COLOR=1 FOUNDRY_DISABLE_NIGHTLY_WARNING=1 NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
RUN corepack enable
COPY . .
RUN test -f contracts/lib/openzeppelin-contracts/package.json \
  || { echo "contracts/lib is empty: run 'git submodule update --init --recursive' first" >&2; exit 1; }
RUN pnpm install --frozen-lockfile
RUN cd contracts && forge build
# `next build` sometimes stops on a transient error and passes when run again (ADR 0014): up to three tries.
RUN for try in 1 2 3; do NEXT_PUBLIC_NETWORKS=fork pnpm build && exit 0; echo "next build failed (try $try of 3)"; done; exit 1

EXPOSE 3000 8555
ENTRYPOINT ["bash", "demo/start.sh"]
