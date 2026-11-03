@echo off
REM ---------------------------------------------------------------------------
REM Run Boardless on this machine for development (the dev profile), with live
REM logs in this console (Ctrl+C to stop). It uses the dev stack in the repo
REM root: .env and .\data (docs\development.md).
REM
REM Put the TEST bot's token in .env (@BoardlessTestBot), never the production
REM one. One token allows one running process (a second one on the SAME token
REM gets HTTP 409), so the dev bot and the production container can run side by
REM side on their own tokens. Staging (P7) shares the TEST token: run one of the
REM two at a time.
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\.."
set APP_ENV=dev

if not exist ".env" (
  echo [dev] Missing .env - copy .env.example to .env and fill it in.
  exit /b 1
)

REM The game packages (P1 on) are imported built; the bot itself runs from source.
echo [dev] Building the workspace packages...
call pnpm --filter "./packages/**" build
if errorlevel 1 (
  echo [dev] Build failed.
  exit /b 1
)

echo [dev] Starting the bot in watch mode (cwd = repo root). Logs stream below; Ctrl+C to stop.
REM The root `dev` script keeps earlier log lines on screen and restarts the bot on every save.
REM It does not watch .env: after editing it, stop the bot and start this script again.
call pnpm dev
