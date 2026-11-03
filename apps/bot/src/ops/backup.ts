import {mkdirSync, readdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {errorText, type Log} from '../log.js';
import type {Store} from '../store/database.js';

/** A backup day starts at this hour in `TZ`: the nightly backup is taken at the first chance after it. */
export const BACKUP_HOUR = 4;

const DAY_MS = 86_400_000;
const NAME = /^boardless-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;

export interface BackupOptions {
  store: Store;
  /** `DATA_DIR/backups`. */
  dir: string;
  /** `BACKUP_KEEP_DAYS`: older backups are deleted (the newest never is). */
  keepDays: number;
  /** `TZ`: when a backup day starts. */
  tz: string;
  log: Log;
}

export interface BackupFile {
  name: string;
  path: string;
  /** When it was taken (epoch ms), read from its name. */
  at: number;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** A backup's file name: when it was taken, in UTC — sortable, with no time zone to get wrong. */
export function backupName(at: number): string {
  const d = new Date(at);
  return (
    `boardless-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z.db`
  );
}

/** The start of the backup day `now` falls in: the latest BACKUP_HOUR:00 in `tz` at or before it. */
export function backupDayStart(now: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(now))
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const {year, month, day, hour, minute, second} = parts as Record<string, number>;
  // The zone's offset now: the wall-clock time read as UTC, minus the instant (to the second).
  const offset = Date.UTC(year!, month! - 1, day!, hour!, minute!, second!) - (now - (now % 1000));
  const start = Date.UTC(year!, month! - 1, day!, BACKUP_HOUR) - offset;
  return start > now ? start - DAY_MS : start;
}

/**
 * Nightly SQLite backups (03 §13, 08 §6) into `DATA_DIR/backups`: one per backup day (from 04:00 in TZ), taken with
 * better-sqlite3's online `backup()` — safe while the bot writes — and rotated after `BACKUP_KEEP_DAYS`. Due-ness is
 * read from the files themselves, so a restart neither skips a night nor takes a second one. A copy off this PC is
 * still the operator's to make (docs/deployment.md).
 */
export class Backups {
  private running = false;

  constructor(private readonly o: BackupOptions) {}

  /** The backups on disk, newest first. */
  list(): BackupFile[] {
    let names: string[];
    try {
      names = readdirSync(this.o.dir);
    } catch {
      return [];
    }
    return names
      .flatMap((name) => {
        const m = NAME.exec(name);
        if (!m) return [];
        const [, y, mo, d, h, mi, s] = m.map(Number) as number[];
        return [{name, path: join(this.o.dir, name), at: Date.UTC(y!, mo! - 1, d!, h!, mi!, s!)}];
      })
      .sort((a, b) => b.at - a.at);
  }

  /** Whether tonight's backup is due: none taken since this backup day started, and none running. */
  due(now: number): boolean {
    if (this.running) return false;
    const newest = this.list()[0];
    return !newest || newest.at < backupDayStart(now, this.o.tz);
  }

  /** Take a backup now (when due, or the owner's /admin backup), then rotate. */
  async run(now: number): Promise<{file: BackupFile; removed: string[]}> {
    if (this.running) throw new Error('a backup is already running');
    this.running = true;
    try {
      mkdirSync(this.o.dir, {recursive: true});
      const name = backupName(now);
      const path = join(this.o.dir, name);
      await this.o.store.backup(path);
      const removed = this.rotate(now);
      this.o.log(
        `[backup] ${name}` +
          (removed.length > 0
            ? `; removed ${removed.length} older than ${this.o.keepDays} day(s)`
            : ''),
      );
      return {file: {name, path, at: now}, removed};
    } finally {
      this.running = false;
    }
  }

  /** Every minute: the nightly backup, when due. A failure is logged, never thrown. */
  tick(now: number): void {
    if (!this.due(now)) return;
    this.run(now).catch((err: unknown) => this.o.log(`[backup] failed: ${errorText(err)}`));
  }

  /** Delete the backups older than BACKUP_KEEP_DAYS — never the newest. */
  private rotate(now: number): string[] {
    const cutoff = now - this.o.keepDays * DAY_MS;
    const [, ...older] = this.list();
    const old = older.filter((b) => b.at < cutoff);
    for (const b of old) rmSync(b.path, {force: true});
    return old.map((b) => b.name);
  }
}
