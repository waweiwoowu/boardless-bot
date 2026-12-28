# syntax=docker/dockerfile:1
# Multi-stage build for the Boardless AI service (apps/ai, 0.2.0's N7). The build context is the repo root, like the
# bot's (docker-compose sets `context: .`, and the same .dockerignore applies).
# Its `base` and `builder` stages are the bot's, line for line (apps/bot/Dockerfile): built one after the other on the
# same machine, the second reuses the first's layers. Keep them equal. Only `prod-deps` and the runner differ: the
# service's production dependencies alone (no grammY, no SQLite, no native addon) and its dist/.

# The Node both stages run, pinned to the patch, as the bot's: keep it equal to .nvmrc (CI's boot check compares
# /health's `node` with it) and to apps/bot/Dockerfile's.
# ---- base: pnpm, the native toolchain and the workspace manifests ------------
FROM node:24.24.0-trixie-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
# Debian's own fixes first: Docker Hub stops rebuilding a patch tag once the next one is out. Then better-sqlite3's
# native toolchain (node-gyp at install time): python3, make and g++.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Manifests first, for layer caching on dependency-only changes. Each workspace package adds its package.json here.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY apps/bot/package.json apps/bot/
COPY packages/engine/package.json packages/engine/
COPY packages/game-avalon/package.json packages/game-avalon/
COPY packages/game-werewolf/package.json packages/game-werewolf/
COPY packages/game-spy/package.json packages/game-spy/
COPY packages/wordgen/package.json packages/wordgen/
COPY packages/llm/package.json packages/llm/
COPY packages/ai-protocol/package.json packages/ai-protocol/
COPY apps/ai/package.json apps/ai/

# ---- builder: every dependency + the tsc build (packages -> apps) -----------
FROM base AS builder
# The cache mount keeps pnpm's store between builds and shares it with prod-deps below.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --frozen-lockfile --store-dir /pnpm/store
COPY . .
RUN pnpm -r build

# ---- prod-deps: the service's production dependencies only ------------------
# `ai...`: apps/ai and the workspace packages it depends on, without devDependencies — not the bot's.
FROM base AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --frozen-lockfile --prod --filter "ai..." --store-dir /pnpm/store

# ---- runner: minimal runtime image ------------------------------------------
FROM node:24.24.0-trixie-slim AS runner
ENV NODE_ENV=production
ENV TZ=Asia/Taipei
ENV AI_PORT=8091
# Debian's fixes since the base image was built (see base).
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app /app
COPY --from=builder --chown=node:node /app/apps/ai/dist apps/ai/dist
# The LLM players' prompt files (N8), read at boot from beside dist/: plain text, so .dockerignore keeps them.
COPY --from=builder --chown=node:node /app/apps/ai/prompts apps/ai/prompts
# The service imports the workspace packages built (their package.json `exports` point at dist/): the contract, the
# engine and the games (an AI player reads its game's views; the arena plays them), the LLM plumbing, and wordgen
# (the arena's word pairs).
COPY --from=builder --chown=node:node /app/packages/ai-protocol/dist packages/ai-protocol/dist
COPY --from=builder --chown=node:node /app/packages/engine/dist packages/engine/dist
COPY --from=builder --chown=node:node /app/packages/game-avalon/dist packages/game-avalon/dist
COPY --from=builder --chown=node:node /app/packages/game-werewolf/dist packages/game-werewolf/dist
COPY --from=builder --chown=node:node /app/packages/game-spy/dist packages/game-spy/dist
COPY --from=builder --chown=node:node /app/packages/llm/dist packages/llm/dist
COPY --from=builder --chown=node:node /app/packages/wordgen/dist packages/wordgen/dist

# No volume, no database: what it remembers of a game is in memory only (04 §8).
USER node
EXPOSE 8091

# The compiled Node probe (no curl in slim): healthy while /health answers 200.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "apps/ai/dist/health-check.js"]

# Build metadata last, so a new commit changes only these small layers. The launchers and CI pass both
# (scripts/deploy/image-tag.mjs); /health and the boot banner report the revision.
ARG VERSION=""
ARG REVISION=""
LABEL org.opencontainers.image.title="boardless-ai" \
  org.opencontainers.image.version="${VERSION}" \
  org.opencontainers.image.revision="${REVISION}"
ENV AI_REVISION="${REVISION}"

CMD ["node", "apps/ai/dist/index.js"]
