# syntax=docker/dockerfile:1
# Multi-stage build for the Boardless bot. The build context is the repo root (docker-compose sets `context: .`),
# so the image never depends on the git-ignored references/.
# The runner gets only what the process needs: production node_modules and the built dist/. No sources, tests,
# docs, scripts or dev tooling. Anything the process reads from disk at runtime needs its own COPY below, or it
# works in the tests and fails in the image (CI boots the image to catch that, 01 L12).

# The Node both stages run, pinned to the patch: the same commit builds the same runtime, and a bump is a reviewed
# change. Keep it equal to .nvmrc (CI's Node; CI's boot check compares /health's `node` with it) and at or above
# package.json's engines (.tasks/analysis/20261030_runtime-cves: 24.22.1 fixed CVE-2026-111497 and trusts no
# eMudhra intermediate). A floating tag gave prod the fix only by a build's timing, and a copy of a tag in the local
# image store wins over Docker Hub's: the launchers build with --pull.
# The AI service's image (apps/ai/Dockerfile) has the same base and builder stages, line for line: built one after the
# other, the second reuses the first's layers. Keep them equal.
# ---- base: pnpm, the native toolchain and the workspace manifests ------------
FROM node:24.22.2-trixie-slim AS base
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

# ---- prod-deps: production dependencies only ---------------------------------
# The same lockfile without devDependencies (typescript, vitest, tsx, prettier, @types), the native addon built.
FROM base AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --frozen-lockfile --prod --store-dir /pnpm/store

# ---- runner: minimal runtime image ------------------------------------------
FROM node:24.22.2-trixie-slim AS runner
ENV NODE_ENV=production
ENV TZ=Asia/Taipei
ENV HEALTH_PORT=8090
# Debian's fixes since the base image was built (see base); Node's own Brotli, zlib and OpenSSL are compiled into
# `node`, so only the FROM line moves those.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app /app
COPY --from=builder --chown=node:node /app/apps/bot/dist apps/bot/dist
# The bot imports the workspace packages built (their package.json `exports` point at dist/).
COPY --from=builder --chown=node:node /app/packages/engine/dist packages/engine/dist
COPY --from=builder --chown=node:node /app/packages/game-avalon/dist packages/game-avalon/dist
COPY --from=builder --chown=node:node /app/packages/game-werewolf/dist packages/game-werewolf/dist
COPY --from=builder --chown=node:node /app/packages/game-spy/dist packages/game-spy/dist
# 誰是臥底's word pairs (P6): the static list is in its dist/ (tsc copies the JSON there).
COPY --from=builder --chown=node:node /app/packages/wordgen/dist packages/wordgen/dist
# The LLM plumbing (0.2.0's N5): FailoverLlm and the OpenAI SDK's clients, which wordgen and the bot import.
COPY --from=builder --chown=node:node /app/packages/llm/dist packages/llm/dist
# The contract with the AI service (0.2.0's N6a).
COPY --from=builder --chown=node:node /app/packages/ai-protocol/dist packages/ai-protocol/dist
# A game's pictures and their manifest, read at runtime (the 🖼 role picture): beside its dist/, where the game says.
COPY --from=builder --chown=node:node /app/packages/game-avalon/assets packages/game-avalon/assets
COPY --from=builder --chown=node:node /app/packages/game-werewolf/assets packages/game-werewolf/assets

# The database volume mounts at /data. Create it owned by `node` in the image so a fresh named volume inherits that
# ownership; otherwise Docker mounts /data as root and the non-root process can't create the database
# ("SqliteError: unable to open database file").
RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 8090

# No curl in slim: the compiled Node probe. The container is "healthy" only while the bot is long polling.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "apps/bot/dist/health-check.js"]

# Build metadata last, so a new commit changes only these small layers. docker-up.bat and CI pass both
# (scripts/deploy/image-tag.mjs); /health and the boot banner report the revision.
ARG VERSION=""
ARG REVISION=""
LABEL org.opencontainers.image.title="boardless-bot" \
  org.opencontainers.image.version="${VERSION}" \
  org.opencontainers.image.revision="${REVISION}"
ENV BOT_REVISION="${REVISION}"

CMD ["node", "apps/bot/dist/index.js"]
