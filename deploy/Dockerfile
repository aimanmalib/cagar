# syntax=docker/dockerfile:1
# Production image for the live site (ADR 0024): the Next app with its relayer, indexer and keeper, pointed at
# Aevum testnet. Unlike the demo image (Dockerfile, ADR 0019) it carries no Foundry, no contracts and no local
# chain. Built by deploy/deploy.sh from a clean `git archive` of HEAD; keys arrive at run time from .env.
FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS build
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# `next build` sometimes stops on a transient error and passes when run again (ADR 0014): up to three tries.
RUN for try in 1 2 3; do NEXT_PUBLIC_NETWORKS=aevum pnpm build && exit 0; echo "next build failed (try $try of 3)"; done; exit 1
RUN rm -rf web/.next/cache contracts

FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    CAGAR_NETWORK=aevum CAGAR_CONFIG=/app/config/cagar.json CAGAR_WORKER=on \
    CAGAR_DB=/app/state/indexer.sqlite CAGAR_AGENT_DB=/app/state/agent.sqlite \
    CAGAR_NOTIFY_CMD=/app/deploy/alert-file.sh CAGAR_ALERT_FILE=/app/state/alerts.log
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
WORKDIR /app/web
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
