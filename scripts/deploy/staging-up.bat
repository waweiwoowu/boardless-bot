@echo off
REM ---------------------------------------------------------------------------
REM Staging: run the prod Docker images on the TEST bot (@BoardlessTestBot), as
REM a rehearsal before a release or a deploy (docs\deployment.md): the bot and
REM the AI service beside it.
REM   scripts\deploy\staging-up.bat         build this working tree as
REM                                         boardless-bot and boardless-ai
REM                                         :candidate (also tagged
REM                                         <version>-<sha>, the tag to
REM                                         deploy), and run them
REM   scripts\deploy\staging-up.bat <tag>   run images that already exist,
REM                                         no build
REM It is its own compose project, boardless-staging: .env.staging and
REM .env.ai.staging (optional: without it the AI service has no LLM),
REM APP_ENV=staging and its own database volume, boardless-data-staging. It
REM never touches the prod containers, the prod image tags (:latest) or the prod
REM database. Health: http://127.0.0.1:18091/health (the bot) and
REM http://127.0.0.1:18093/health (the AI service), this PC only.
REM
REM Staging uses the dev bot's TEST token, and one token allows one polling
REM process: this script refuses to start while scripts\dev\dev.bat is
REM running, and starting dev.bat later knocks staging off (it never restarts
REM by itself).
REM A new container starts a new log, so the log of the one it replaces is
REM written to logs\staging first (git-ignored).
REM Logs:  docker compose -f docker-compose.staging.yml logs -f
REM Stop:  docker compose -f docker-compose.staging.yml stop
REM        (not down: it deletes the containers, and their logs with them)
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
set IMAGE=boardless-bot
set AI_IMAGE=boardless-ai
set COMPOSE=docker compose -p boardless-staging -f docker-compose.staging.yml

if not exist ".env.staging" (
  echo [staging] Missing .env.staging - copy .env.staging.example and fill it in: the TEST bot's token.
  exit /b 1
)
if not exist ".env.ai.staging" (
  echo [staging] No .env.ai.staging: the AI service runs without an LLM - the baselines need none. To give it
  echo [staging] one, copy .env.ai.staging.example to .env.ai.staging.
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
  echo [staging] WARNING: the working tree has uncommitted changes, so these images are tagged %BOT_BUILD_TAG%
  echo [staging] and are not a commit you can check out again. Rehearse a committed build before a release.
)
set TAG=%BOT_BUILD_TAG%
REM Always build :candidate from this tree. BOT_IMAGE_TAG and AI_IMAGE_TAG pick existing images only for a manual run.
set BOT_IMAGE_TAG=candidate
set AI_IMAGE_TAG=candidate
echo [staging] Building %IMAGE%:candidate and %AI_IMAGE%:candidate, also tagged %TAG% ...
REM --pull: a copy of the base tag in the local image store would otherwise win over Docker Hub's, however old.
%COMPOSE% build --pull
if errorlevel 1 (
  echo [staging] The build failed.
  exit /b 1
)
docker tag %IMAGE%:candidate %IMAGE%:%TAG%
docker tag %AI_IMAGE%:candidate %AI_IMAGE%:%TAG%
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
REM A tag from before the AI service (0.2.0-alpha.2) has no AI image: the AI service runs :candidate, if there is one.
set AI_IMAGE_TAG=%TAG%
docker image inspect %AI_IMAGE%:%TAG% >nul 2>&1
if errorlevel 1 (
  set AI_IMAGE_TAG=candidate
  echo [staging] There is no %AI_IMAGE%:%TAG%: the AI service runs %AI_IMAGE%:candidate.
)

:up
set SERVICES=
docker image inspect %AI_IMAGE%:%AI_IMAGE_TAG% >nul 2>&1
if errorlevel 1 (
  echo [staging] There is no %AI_IMAGE%:%AI_IMAGE_TAG%: only the bot starts, with no AI players.
  set SERVICES=boardless-bot
)
REM The settings that .env.staging or .env.ai.staging lacks, by name, as docker-up.bat checks prod's. Here it only says
REM so: on the test bot a missing setting does no harm.
set ENV_CHECK=..\dev-kit\skills\env-update\env-update.mjs
set MISSING=
if exist "%ENV_CHECK%" (
  node "%ENV_CHECK%" check .env.staging %IMAGE%:%BOT_IMAGE_TAG%
  if errorlevel 3 if not errorlevel 4 set MISSING=1
  if not defined SERVICES if exist ".env.ai.staging" (
    node "%ENV_CHECK%" check .env.ai.staging %AI_IMAGE%:%AI_IMAGE_TAG%
    if errorlevel 3 if not errorlevel 4 set MISSING=1
  )
) else (
  echo [staging] The env files are not checked for missing settings: there is no dev-kit beside this folder.
)
if defined MISSING echo [staging] The rehearsal goes on without them.
call :keep_log boardless-bot
call :keep_log boardless-ai
echo [staging] Starting %IMAGE%:%BOT_IMAGE_TAG% on the TEST bot, then waiting until the containers are healthy...
%COMPOSE% up -d --no-build --wait --wait-timeout 180 %SERVICES%
if errorlevel 1 (
  echo [staging] A container never became healthy. The logs:
  %COMPOSE% logs --tail 40
  exit /b 1
)

echo.
echo [staging] Up and healthy. The boot logs:
%COMPOSE% logs
echo.
echo [staging] The bot's /health:
curl -s http://127.0.0.1:18091/health
echo.
if not defined SERVICES (
  echo [staging] The AI service's /health:
  curl -s http://127.0.0.1:18093/health
  echo.
)
echo.
echo [staging] Now on the test bot: /new, a short game played to the end, /stats; an online table with AI seats
echo [staging] from the host's AI players menu. Steps: docs\deployment.md
echo [staging] If the rehearsal passes, deploy these exact images to prod:  scripts\deploy\docker-up.bat %TAG%
echo [staging] Logs: %COMPOSE% logs -f
echo [staging] Stop: %COMPOSE% stop   - before you start scripts\dev\dev.bat again
exit /b

REM ---- Write what the service's container has logged so far to logs\staging, named by when the container was created
REM      (UTC, as its lines are). A log that can't be kept is a warning: it stops no rehearsal. ----
:keep_log
set OLD=
for /f %%i in ('%COMPOSE% ps -a -q %1 2^>nul') do set OLD=%%i
if not defined OLD exit /b 0
set CREATED=
for /f %%t in ('docker inspect -f "{{.Created}}" %OLD%') do set CREATED=%%t
set KEPT=%CREATED:~0,19%Z_%1.log
set KEPT=logs\staging\%KEPT::=-%
if not exist "logs\staging" mkdir "logs\staging"
docker logs %OLD% >"%KEPT%" 2>&1
if errorlevel 1 (
  echo [staging] WARNING: the log of the last %1 could not be kept in %KEPT%.
) else (
  echo [staging] The log of the last %1 is kept in %KEPT%
)
exit /b 0
