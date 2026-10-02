@echo off
REM ---------------------------------------------------------------------------
REM The console: a dev-only simulator of the bot with ten simulated players in
REM one terminal (docs\development.md). It runs the bot's own core on an
REM in-memory database and never talks to Telegram, so it can run while the
REM dev bot is running. ":help" lists its commands; ":quit" (or Ctrl+C) exits.
REM A script piped in runs unattended, with fixed seeds and table codes:
REM   type script.txt | scripts\console.bat
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0.."
set APP_ENV=dev

REM The workspace packages are imported built; the console itself runs from source.
call pnpm --filter "./packages/**" build
if errorlevel 1 (
  echo [console] Build failed.
  exit /b 1
)

call pnpm console
