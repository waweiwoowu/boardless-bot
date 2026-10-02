/** Where a module writes its log lines; tests pass a recorder instead of the process logger. */
export type Log = (line: string) => void;

/**
 * One timestamped line on stdout. Never log a token, and from P1 never a secret game field: the owner plays too and
 * can read these logs (03 §5 S6).
 */
export const log: Log = (line) => {
  process.stdout.write(`[${new Date().toISOString()}] ${line}\n`);
};

/** The message of anything thrown, for a one-line log entry. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
