@echo off
REM ---------------------------------------------------------------------------
REM Deploy Boardless to the PROD container on THIS machine (no registry;
REM docs\deployment.md).
REM   scripts\deploy\docker-up.bat         build this working tree as the
REM                                        image boardless-bot:<version>-<sha>,
REM                                        then deploy it
REM   scripts\deploy\docker-up.bat <tag>   deploy an image that already exists,
REM                                        with no build: the <version>-<sha>
REM                                        that was rehearsed on the test bot, or
REM                                        previous to roll back
REM :latest is always the image prod runs. Before moving it, this keeps the
REM outgoing image as :previous. Then it waits until the container is healthy
REM (long polling has started) and prints http://127.0.0.1:18090/health.
REM
REM Reads .env.production and keeps the database in the named volume
REM boardless-data. The container runs on the PRODUCTION token (@BoardlessBot),
REM so the dev bot (the TEST token) can keep running alongside it.
REM Deploy between game sessions: a rules change can end games in flight.
REM Logs:  docker compose logs -f     Stop:  docker compose down
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
set IMAGE=boardless-bot

if not exist ".env.production" (
  echo [docker] Missing .env.production - copy .env.production.example and fill it in.
  exit /b 1
)

if not "%~1"=="" goto have_tag

REM ---- Build this working tree as <version>-<sha> ----
set BOT_VERSION=
set BOT_REVISION=
set BOT_BUILD_TAG=
for /f "usebackq tokens=1,* delims==" %%a in (`node scripts\deploy\image-tag.mjs`) do set "%%a=%%b"
if not defined BOT_BUILD_TAG (
  echo [docker] Could not work out the image tag - see the message above.
  exit /b 1
)
echo %BOT_REVISION% | findstr /c:"-dirty" >nul
if not errorlevel 1 (
  echo [docker] WARNING: the working tree has uncommitted changes, so this image is tagged %BOT_BUILD_TAG%
  echo [docker] and is not a commit you can check out again. Deploy a committed build when you can.
)
set TAG=%BOT_BUILD_TAG%
set BOT_IMAGE_TAG=%TAG%
echo [docker] Building %IMAGE%:%TAG% ...
REM --pull: a copy of the base tag in the local image store would otherwise win over Docker Hub's, however old.
docker compose build --pull
if errorlevel 1 (
  echo [docker] The build failed.
  exit /b 1
)
goto deploy

:have_tag
set TAG=%~1
docker image inspect %IMAGE%:%TAG% >nul 2>&1
if errorlevel 1 (
  echo [docker] There is no image %IMAGE%:%TAG% on this machine. These are:
  docker images %IMAGE% --format "  {{.Tag}}   built {{.CreatedSince}}"
  exit /b 1
)

:deploy
REM Tag by image id, not by name: with "previous" as the tag, moving :previous first must not change what we deploy.
set NEW_ID=
set CUR_ID=
for /f %%i in ('docker image inspect -f "{{.Id}}" %IMAGE%:%TAG%') do set NEW_ID=%%i
for /f %%i in ('docker image inspect -f "{{.Id}}" %IMAGE%:latest 2^>nul') do set CUR_ID=%%i
if defined CUR_ID if not "%CUR_ID%"=="%NEW_ID%" (
  docker tag %CUR_ID% %IMAGE%:previous
  echo [docker] The image prod ran until now is kept as %IMAGE%:previous.
)
docker tag %NEW_ID% %IMAGE%:latest
set HAS_PREVIOUS=
docker image inspect %IMAGE%:previous >nul 2>&1 && set HAS_PREVIOUS=1
set BOT_IMAGE_TAG=latest
echo [docker] Deploying %IMAGE%:%TAG% as :latest, then waiting until the container is healthy...
docker compose up -d --no-build --wait --wait-timeout 180
if errorlevel 1 (
  echo [docker] The container never became healthy. Its log:
  docker compose logs --no-log-prefix --tail 40
  if defined HAS_PREVIOUS echo [docker] Roll back with:  scripts\deploy\docker-up.bat previous
  exit /b 1
)

echo.
echo [docker] Up and healthy. /health:
curl -s http://127.0.0.1:18090/health
echo.
echo.
echo [docker] Deployed %IMAGE%:%TAG%.
if defined HAS_PREVIOUS echo [docker] Roll back with:  scripts\deploy\docker-up.bat previous
echo [docker] Logs: docker compose logs -f
