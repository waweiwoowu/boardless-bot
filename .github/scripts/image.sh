#!/usr/bin/env bash
# The prod images, checked by ci.yml's `verify` job: the bot's and the AI service's (0.2.0's N7), built in the
# background while the Node checks run, then booted side by side.
#   bash .github/scripts/image.sh start    tag them as docker-up.bat does, extract the committed tree, start the builds
#   bash .github/scripts/image.sh finish   wait for the builds, print their log, boot both with no token or LLM, the
#                                          bot pointed at the AI service, and check both /health
# The builds read the committed tree (git archive HEAD), not the workspace: the host's pnpm install and build write
# beside it while they run, and the old separate `image` job had a fresh checkout to itself. They run one after the
# other: the AI image's base and builder stages are the bot's, so the second reuses the first's layers. RUNNER_TEMP
# holds the tree, the tag, the log and the exit code. IMAGE_HEALTH_PORT, IMAGE_AI_HEALTH_PORT and IMAGE_CONTAINER let
# it run on a PC whose 18090 and 18092 are taken (prod's /health on the owner's PC): the containers are
# $IMAGE_CONTAINER and $IMAGE_CONTAINER-ai, on the network $IMAGE_CONTAINER-net, and stay there until removed.
set -euo pipefail
tmp=${RUNNER_TEMP:?RUNNER_TEMP must be set}
port=${IMAGE_HEALTH_PORT:-18090}
ai_port=${IMAGE_AI_HEALTH_PORT:-18092}
container=${IMAGE_CONTAINER:-bot}
ai_container=$container-ai
network=$container-net

# health_of <url> [<text>]: up to 30 s for a /health that answers (and no longer holds <text>), else its last body.
health_of() {
  local body=
  for _ in $(seq 30); do
    if body=$(curl -s "$1") && [[ -z ${2:-} || $body != *"$2"* ]]; then break; fi
    sleep 1
  done
  printf '%s' "$body"
}

case ${1:-} in
start)
  node scripts/deploy/image-tag.mjs > "$tmp/image.env" # BOT_VERSION, BOT_REVISION, BOT_BUILD_TAG
  set -a
  . "$tmp/image.env"
  set +a
  rm -rf "$tmp/image-src" "$tmp/image.rc"
  mkdir -p "$tmp/image-src"
  git archive --format=tar HEAD | tar -x -C "$tmp/image-src"
  # The shared stages, compared without their comments: apart, the second build would build every package again.
  stages() { awk '/ AS base$/{on=1} / AS prod-deps$/{on=0} on && !/^#/' "$tmp/image-src/apps/$1/Dockerfile"; }
  if ! diff <(stages bot) <(stages ai) > /dev/null; then
    echo "::warning::apps/ai/Dockerfile's base and builder stages differ from apps/bot/Dockerfile's: keep them equal"
  fi
  nohup bash -c '
    for app in bot ai; do
      docker build --progress=plain -f "$1/apps/$app/Dockerfile" \
        --build-arg VERSION="$BOT_VERSION" --build-arg REVISION="$BOT_REVISION" -t "boardless-$app:$BOT_BUILD_TAG" "$1" ||
        { echo "boardless-$app, exit code $?" > "$2"; exit; }
    done
    echo 0 > "$2"' _ "$tmp/image-src" "$tmp/image.rc" > "$tmp/image.log" 2>&1 &
  echo "docker build of boardless-bot and boardless-ai:$BOT_BUILD_TAG started in the background (its log: $tmp/image.log)"
  ;;
finish)
  set -a
  . "$tmp/image.env"
  set +a
  # Seven minutes at most, below the job's timeout, so the log is printed even when a build hangs.
  for _ in $(seq 420); do
    [ -s "$tmp/image.rc" ] && break
    sleep 1
  done
  echo "::group::docker build"
  cat "$tmp/image.log"
  echo "::endgroup::"
  rc=$(cat "$tmp/image.rc" 2>/dev/null || echo "still running after 7 minutes")
  if [ "$rc" != 0 ]; then
    echo "::error::docker build failed: $rc"
    exit 1
  fi
  docker network inspect "$network" > /dev/null 2>&1 || docker network create "$network" > /dev/null

  # The AI service first, as prod with no LLM: no profile to offer, and /health "ok" for this build. It answers to
  # boardless-ai on the network, the name compose gives it.
  docker run -d --name "$ai_container" --network "$network" --network-alias boardless-ai \
    -p "127.0.0.1:$ai_port:8091" -e APP_ENV=prod "boardless-ai:$BOT_BUILD_TAG"
  ai_health=$(health_of "http://127.0.0.1:$ai_port/health")
  docker logs "$ai_container"
  echo "$ai_health"

  # Then the bot: the prod profile with no token, so the native better-sqlite3 must load, the migrations must run in
  # /data, and /health must answer for this build. It reports "degraded" (503), as there is no Telegram here. It asks
  # the AI service for its profiles at boot, in the background: /health says whether it answered once it has.
  docker run -d --name "$container" --network "$network" -p "127.0.0.1:$port:8090" \
    -e APP_ENV=prod -e AI_SERVICE_URL=http://boardless-ai:8091 "boardless-bot:$BOT_BUILD_TAG"
  health=$(health_of "http://127.0.0.1:$port/health" '"reachable":null')
  docker logs "$container"
  echo "$health"

  # Each image's Node must be .nvmrc's (CI's): both Dockerfiles' FROM lines and .nvmrc move together.
  HEALTH=$health AI_HEALTH=$ai_health NVMRC=$(cat .nvmrc) node -e '
    const read = (text) => { try { return JSON.parse(text || "{}"); } catch { return {}; } };
    const h = read(process.env.HEALTH);
    const a = read(process.env.AI_HEALTH);
    const {BOT_VERSION: v, BOT_REVISION: r} = process.env;
    const n = process.env.NVMRC.trim().replace(/^v/, "");
    const fail = (why) => { console.error(`::error::${why}`); process.exitCode = 1; };
    if (!(a.version === v && a.revision === r && a.appEnv === "prod" && a.status === "ok" && !a.provider))
      fail(`the AI service /health does not describe this build (version ${v}, revision ${r}, prod, no LLM)`);
    if (!(h.version === v && h.revision === r && h.appEnv === "prod" && h.telegram === "disabled" &&
      h.db?.schemaVersion >= 1))
      fail(`the bot /health does not describe this build (version ${v}, revision ${r}, prod, no token)`);
    if (h.ai?.reachable !== true)
      fail(`the bot did not reach the AI service at http://boardless-ai:8091 (ai: ${JSON.stringify(h.ai ?? null)})`);
    for (const [name, health] of [["boardless-bot", h], ["boardless-ai", a]])
      if (health.node !== n)
        fail(`${name} runs Node ${health.node}, .nvmrc says ${n}: move the FROM lines of both Dockerfiles`);
    if (process.exitCode) process.exit();
    console.log(`/health: ${v} ${r}, node ${h.node}, schema v${h.db.schemaVersion}, telegram ${h.telegram}`);
    console.log(`the AI service: ${a.status}, node ${a.node}; the bot reaches it, ${h.ai.profiles} profile(s) offered`);'
  ;;
*)
  echo "usage: bash .github/scripts/image.sh start|finish" >&2
  exit 2
  ;;
esac
