import {appendFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';

/** Where a module writes its log lines; tests pass a recorder instead of the process logger. */
export type Log = (line: string) => void;

/** The file every line is also appended to (dev only: `logToFile`). */
let file: string | undefined;

/**
 * Dev only: every log line also goes to `<dir>/dev-<date>.log` (UTC date at boot), so a live check's log can be read
 * back from the file instead of pasted from the console (the owner's live checks, 2026-10-05). The lines are the
 * console's, masked the same way; `DATA_DIR` is git-ignored. Returns the file's path.
 */
export function logToFile(dir: string): string {
  mkdirSync(dir, {recursive: true});
  file = join(dir, `dev-${new Date().toISOString().slice(0, 10)}.log`);
  return file;
}

/**
 * One timestamped line on stdout. Never log a token, and from P1 never a secret game field: the owner plays too and
 * can read these logs (03 §5 S6).
 */
export const log: Log = (line) => {
  const text = `[${new Date().toISOString()}] ${line}\n`;
  process.stdout.write(text);
  if (file === undefined) return;
  try {
    appendFileSync(file, text);
  } catch {
    // A full disk or a locked file must not stop the bot: the console still has the line.
  }
};

/** The message of anything thrown, for a one-line log entry. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
