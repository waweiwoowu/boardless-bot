@echo off
REM ---------------------------------------------------------------------------
REM Deploy Boardless to the PROD containers on THIS machine (no registry;
REM docs\deployment.md): the bot and the AI service beside it, one commit's
REM two images.
REM   scripts\deploy\docker-up.bat         build this working tree as the
REM                                        images boardless-bot and
REM                                        boardless-ai:<version>-<sha>, then
REM                                        deploy them
REM   scripts\deploy\docker-up.bat <tag>   deploy images that already exist,
REM                                        with no build: the <version>-<sha>
REM                                        that was rehearsed on the test bot, or
REM                                        previous to roll back
REM :latest is always the image prod runs. Before moving it, this keeps the
REM outgoing image as :previous. Then it waits until the containers are healthy
REM (the bot long polling) and prints http://127.0.0.1:18090/health and the AI
REM service's http://127.0.0.1:18092/health, and says when Node has a newer
REM release than the one now running.
REM Before all that it stops when .env.production or .env.ai.production lacks
REM a setting that the image's own template has, and names it.
REM
REM Reads .env.production (the bot) and .env.ai.production (the AI service,
REM optional: without it the service has no LLM), and keeps the database in the
REM named volume boardless-data. The bot runs on the PRODUCTION token
REM (@BoardlessBot), so staging (the TEST token) can keep running alongside.
REM Deploy between game sessions: a rules change can end games in flight.
REM Logs:  docker compose logs -f     Stop:  docker compose down
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
set IMAGE=boardless-bot
set AI_IMAGE=boardless-ai

if not exist ".env.production" (
  echo [docker] Missing .env.production - copy .env.production.example and fill it in.
  exit /b 1
)
if not exist ".env.ai.production" (
  echo [docker] No .env.ai.production: the AI service runs without an LLM. To give it one, copy
  echo [docker] .env.ai.production.example to .env.ai.production and name the server there.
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
  echo [docker] WARNING: the working tree has uncommitted changes, so these images are tagged %BOT_BUILD_TAG%
  echo [docker] and are not a commit you can check out again. Deploy a committed build when you can.
)
set TAG=%BOT_BUILD_TAG%
set BOT_IMAGE_TAG=%TAG%
set AI_IMAGE_TAG=%TAG%
echo [docker] Building %IMAGE%:%TAG% and %AI_IMAGE%:%TAG% ...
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
REM A tag from before the AI service (0.2.0-alpha.2) has no AI image: the AI service keeps the one it runs.
set AI_TAGGED=
docker image inspect %AI_IMAGE%:%TAG% >nul 2>&1 && set AI_TAGGED=1
REM The settings: the script behind /env-update, in the dev-kit repo beside this one, compares .env.production with the
REM template of the commit the bot's image was built from, and .env.ai.production, when there is one, with that of the
REM AI service's image. It names what is missing, never a value, and answers 3. Without an answer the deploy goes on.
REM So does a rollback: those images ran with these files.
set ENV_CHECK=..\dev-kit\skills\env-update\env-update.mjs
set MISSING=
if exist "%ENV_CHECK%" (
  node "%ENV_CHECK%" check .env.production %IMAGE%:%TAG%
  if errorlevel 3 if not errorlevel 4 set MISSING=1
  if defined AI_TAGGED if exist ".env.ai.production" (
    node "%ENV_CHECK%" check .env.ai.production %AI_IMAGE%:%TAG%
    if errorlevel 3 if not errorlevel 4 set MISSING=1
  )
) else (
  echo [docker] The env files are not checked for missing settings: there is no dev-kit beside this folder.
)
if defined MISSING if /i "%TAG%"=="previous" (
  echo [docker] A roll-back goes on without them.
) else (
  echo [docker] Nothing is deployed: prod runs on as it was.
  exit /b 1
)
call :retag %IMAGE% %TAG%
if defined AI_TAGGED (
  call :retag %AI_IMAGE% %TAG%
) else (
  echo [docker] There is no %AI_IMAGE%:%TAG%: the AI service keeps the image it runs.
)
set SERVICES=
docker image inspect %AI_IMAGE%:latest >nul 2>&1
if errorlevel 1 (
  echo [docker] There is no %AI_IMAGE%:latest at all: only the bot starts, with no AI players.
  set SERVICES=boardless-bot
)
set HAS_PREVIOUS=
docker image inspect %IMAGE%:previous >nul 2>&1 && set HAS_PREVIOUS=1
set BOT_IMAGE_TAG=latest
set AI_IMAGE_TAG=latest
echo [docker] Deploying %TAG% as :latest, then waiting until the containers are healthy...
docker compose up -d --no-build --wait --wait-timeout 180 %SERVICES%
if errorlevel 1 (
  echo [docker] A container never became healthy. The logs:
  docker compose logs --tail 40
  if defined HAS_PREVIOUS echo [docker] Roll back with:  scripts\deploy\docker-up.bat previous
  exit /b 1
)

echo.
echo [docker] Up and healthy. The bot's /health:
curl -s http://127.0.0.1:18090/health
echo.
if not defined SERVICES (
  echo [docker] The AI service's /health:
  curl -s http://127.0.0.1:18092/health
  echo.
)
echo.
REM It only reminds, and never fails. :latest, since "previous" already names another image by now.
node scripts\check\node-check.mjs %IMAGE%:latest
echo [docker] Deployed %TAG%.
if defined HAS_PREVIOUS echo [docker] Roll back with:  scripts\deploy\docker-up.bat previous
echo [docker] Logs: docker compose logs -f
exit /b 0

REM ---- :retag <image> <tag> --------------------------------------------------
REM Points <image>:latest at <image>:<tag>, keeping the outgoing :latest as :previous. By image id, not by name: with
REM "previous" as the tag, moving :previous first must not change what is deployed.
:retag
set NEW_ID=
set CUR_ID=
for /f %%i in ('docker image inspect -f "{{.Id}}" %1:%2') do set NEW_ID=%%i
for /f %%i in ('docker image inspect -f "{{.Id}}" %1:latest 2^>nul') do set CUR_ID=%%i
if defined CUR_ID if not "%CUR_ID%"=="%NEW_ID%" (
  docker tag %CUR_ID% %1:previous
  echo [docker] The image prod ran until now is kept as %1:previous.
)
docker tag %NEW_ID% %1:latest
exit /b 0
