/** Where a module writes its log lines; tests pass a recorder instead of the process logger. */
export type Log = (line: string) => void;

/**
 * One timestamped line on stdout. The service logs what each game's profiles answered, once the game is over: never a
 * view, a prompt, the LLM's words, a move, a `note` or a role (0.2.0's 04 §8), and a single answer's line in dev only —
 * the owner reads these logs and plays.
 */
export const log: Log = (line) => {
  process.stdout.write(`[${new Date().toISOString()}] ${line}\n`);
};

/** An error's name, for a log line: a message may quote what failed — an LLM's words, a request's text. */
export function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}
