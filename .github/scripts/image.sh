#!/usr/bin/env bash
# The prod image, checked by ci.yml's `verify` job: built in the background while the Node checks run, then booted.
#   bash .github/scripts/image.sh start    tag it as docker-up.bat does, extract the committed tree, start the build
#   bash .github/scripts/image.sh finish   wait for the build, print its log, boot it with no token, check /health
# The build reads the committed tree (git archive HEAD), not the workspace: the host's pnpm install and build write
# beside it while it runs, and the old separate `image` job had a fresh checkout to itself. RUNNER_TEMP holds the
# tree, the tag, the log and the exit code; IMAGE_HEALTH_PORT and IMAGE_CONTAINER let it run on a PC whose 18090 is
# taken (the prod bot's /health on the owner's PC).
set -euo pipefail
tmp=${RUNNER_TEMP:?RUNNER_TEMP must be set}
port=${IMAGE_HEALTH_PORT:-18090}
container=${IMAGE_CONTAINER:-bot}

case ${1:-} in
start)
  node scripts/deploy/image-tag.mjs > "$tmp/image.env" # BOT_VERSION, BOT_REVISION, BOT_BUILD_TAG
  set -a
  . "$tmp/image.env"
  set +a
  rm -rf "$tmp/image-src" "$tmp/image.rc"
  mkdir -p "$tmp/image-src"
  git archive --format=tar HEAD | tar -x -C "$tmp/image-src"
  nohup bash -c '
    docker build --progress=plain -f "$1/apps/bot/Dockerfile" \
      --build-arg VERSION="$BOT_VERSION" --build-arg REVISION="$BOT_REVISION" -t "boardless-bot:$BOT_BUILD_TAG" "$1"
    echo $? > "$2"' _ "$tmp/image-src" "$tmp/image.rc" > "$tmp/image.log" 2>&1 &
  echo "docker build of boardless-bot:$BOT_BUILD_TAG started in the background (its log: $tmp/image.log)"
  ;;
finish)
  set -a
  . "$tmp/image.env"
  set +a
  # Seven minutes at most, below the job's timeout, so the log is printed even when the build hangs.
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
  # The prod profile with no token: the native better-sqlite3 must load, the migrations must run in /data, and
  # /health must answer for this build. It reports "degraded" (503), as there is no Telegram here.
  docker run -d --name "$container" -p "127.0.0.1:$port:8090" -e APP_ENV=prod "boardless-bot:$BOT_BUILD_TAG"
  health=
  for _ in $(seq 30); do
    health=$(curl -s "http://127.0.0.1:$port/health") && break
    sleep 1
  done
  docker logs "$container"
  echo "$health"
  # The image's Node must be .nvmrc's (CI's): the Dockerfile's FROM lines and .nvmrc move together.
  HEALTH=$health NVMRC=$(cat .nvmrc) node -e '
    const h = JSON.parse(process.env.HEALTH || "{}");
    const {BOT_VERSION: v, BOT_REVISION: r} = process.env;
    const n = process.env.NVMRC.trim().replace(/^v/, "");
    const ok = h.version === v && h.revision === r && h.appEnv === "prod" && h.telegram === "disabled" &&
      h.db?.schemaVersion >= 1;
    if (!ok) {
      console.error(`::error::/health does not describe this build (version ${v}, revision ${r}, prod, no token)`);
      process.exit(1);
    }
    if (h.node !== n) {
      console.error(`::error::the image runs Node ${h.node}, .nvmrc says ${n}: move both FROM lines in the Dockerfile`);
      process.exit(1);
    }
    console.log(`/health: ${v} ${r}, node ${h.node}, schema v${h.db.schemaVersion}, telegram ${h.telegram}`);'
  ;;
*)
  echo "usage: bash .github/scripts/image.sh start|finish" >&2
  exit 2
  ;;
esac
