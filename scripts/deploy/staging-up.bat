@echo off
REM ---------------------------------------------------------------------------
REM Staging: run the prod Docker image on the TEST bot (@BoardlessTestBot), as a
REM rehearsal before a release or a deploy (docs\deployment.md).
REM   scripts\deploy\staging-up.bat         build this working tree as
REM                                         boardless-bot:candidate (also
REM                                         tagged <version>-<sha>, the tag to
REM                                         deploy), and run it
REM   scripts\deploy\staging-up.bat <tag>   run an image that already exists,
REM                                         no build
REM It is its own compose project, boardless-staging: .env.staging,
REM APP_ENV=staging and its own database volume, boardless-data-staging. It
REM never touches the prod container, the prod image tag (:latest) or the prod
REM database. Health: http://127.0.0.1:18091/health (this PC only).
REM
REM Staging uses the dev bot's TEST token, and one token allows one polling
REM process: this script refuses to start while scripts\dev\dev.bat is
REM running, and starting dev.bat later knocks staging off (it never restarts
REM by itself).
REM Logs:  docker compose -f docker-compose.staging.yml logs -f
REM Stop:  docker compose -f docker-compose.staging.yml down
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
set IMAGE=boardless-bot
set COMPOSE=docker compose -p boardless-staging -f docker-compose.staging.yml

if not exist ".env.staging" (
  echo [staging] Missing .env.staging - copy .env.staging.example and fill it in: the TEST bot's token.
  exit /b 1
)

REM The dev bot answers /health on 127.0.0.1:8090. On the shared TEST token, starting staging would knock it off.
curl -s -o nul -m 3 http://127.0.0.1:8090/health 2>nul
if not errorlevel 1 (
  echo [staging] A bot is answering on 127.0.0.1:8090 - that is scripts\dev\dev.bat, on the same TEST token.
  echo [staging] Stop it first with Ctrl+C in its window, then run this again.
  exit /b 1
)

findstr /r /c:"^TELEGRAM_BOT_TOKEN=." .env.staging >nul
if errorlevel 1 (
  echo [staging] WARNING: .env.staging has no TELEGRAM_BOT_TOKEN - staging starts without Telegram, /health only.
)

if not "%~1"=="" goto have_tag

REM ---- Build this working tree as :candidate and :<version>-<sha> ----
set BOT_VERSION=
set BOT_REVISION=
set BOT_BUILD_TAG=
for /f "usebackq tokens=1,* delims==" %%a in (`node scripts\deploy\image-tag.mjs`) do set "%%a=%%b"
if not defined BOT_BUILD_TAG (
  echo [staging] Could not work out the image tag - see the message above.
  exit /b 1
)
echo %BOT_REVISION% | findstr /c:"-dirty" >nul
if not errorlevel 1 (
  echo [staging] WARNING: the working tree has uncommitted changes, so this image is tagged %BOT_BUILD_TAG%
  echo [staging] and is not a commit you can check out again. Rehearse a committed build before a release.
)
set TAG=%BOT_BUILD_TAG%
REM Always build :candidate from this tree. BOT_IMAGE_TAG picks an existing image only for a manual run.
set BOT_IMAGE_TAG=candidate
echo [staging] Building %IMAGE%:candidate, also tagged %TAG% ...
REM --pull: a copy of the base tag in the local image store would otherwise win over Docker Hub's, however old.
%COMPOSE% build --pull
if errorlevel 1 (
  echo [staging] The build failed.
  exit /b 1
)
docker tag %IMAGE%:candidate %IMAGE%:%TAG%
goto up

:have_tag
set TAG=%~1
docker image inspect %IMAGE%:%TAG% >nul 2>&1
if errorlevel 1 (
  echo [staging] There is no image %IMAGE%:%TAG% on this machine. These are:
  docker images %IMAGE% --format "  {{.Tag}}   built {{.CreatedSince}}"
  exit /b 1
)
set BOT_IMAGE_TAG=%TAG%

:up
echo [staging] Starting %IMAGE%:%BOT_IMAGE_TAG% on the TEST bot, then waiting until the container is healthy...
%COMPOSE% up -d --no-build --wait --wait-timeout 180
if errorlevel 1 (
  echo [staging] The container never became healthy. Its log:
  %COMPOSE% logs --no-log-prefix --tail 40
  exit /b 1
)

echo.
echo [staging] Up and healthy. The boot log:
%COMPOSE% logs --no-log-prefix
echo.
echo [staging] /health:
curl -s http://127.0.0.1:18091/health
echo.
echo.
echo [staging] Now on the test bot: /new, a short game played to the end, /stats. Steps: docs\deployment.md
echo [staging] If the rehearsal passes, deploy this exact image to prod:  scripts\deploy\docker-up.bat %TAG%
echo [staging] Logs: %COMPOSE% logs -f
echo [staging] Stop: %COMPOSE% down   - before you start scripts\dev\dev.bat again
