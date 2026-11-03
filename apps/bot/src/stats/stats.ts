import type {GameDef, GameRegistry, Lang, PlayerRecord} from '@boardless/engine';
import type {Caller} from '../app/caller.js';
import type {Store} from '../store/database.js';
import type {PlayedRow} from '../store/stats.js';
import {displayName} from '../store/users.js';
import {tableCopy} from '../tables/copy.js';
import type {Outbox} from '../transport/outbox.js';
import {statsCopy} from './copy.js';

/** Fewer finished games of a kind than this, and a player isn't ranked (08 §4.1: no one-game 100 % win rates). */
export const MIN_RANKED_GAMES = 5;

/** A record and the player's streaks of wins: the one now, and the longest. */
export type Tally = PlayerRecord & {streak: {current: number; best: number}};

const add = (into: Record<string, number>, from: Record<string, number>): void => {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
};

/** The numbers a game's `stats()` wrote for one seat (bad JSON or a non-number counts as nothing). */
function numbers(json: string | null): Record<string, number> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

/** Sum a player's finished games of one kind (08 §4), oldest first: what a game's UI words, and the streaks. */
export function recordOf(rows: readonly PlayedRow[]): Tally {
  const teams = new Map<string, {team: string; games: number; wins: number}>();
  const roles = new Map<string, {role: string; games: number; wins: number}>();
  const totals: Record<string, number> = {};
  const byTeam: Record<string, Record<string, number>> = {};
  const byRole: Record<string, Record<string, number>> = {};
  let wins = 0;
  let run = 0;
  let best = 0;
  for (const row of rows) {
    const won = row.won === 1;
    if (won) wins += 1;
    run = won ? run + 1 : 0;
    best = Math.max(best, run);
    const stats = numbers(row.stats_json);
    add(totals, stats);
    if (row.team) {
      const t = teams.get(row.team) ?? {team: row.team, games: 0, wins: 0};
      t.games += 1;
      if (won) t.wins += 1;
      teams.set(row.team, t);
      add((byTeam[row.team] ??= {}), stats);
    }
    if (row.role) {
      const r = roles.get(row.role) ?? {role: row.role, games: 0, wins: 0};
      r.games += 1;
      if (won) r.wins += 1;
      roles.set(row.role, r);
      add((byRole[row.role] ??= {}), stats);
    }
  }
  const byGames = <T extends {games: number}>(list: T[]) => list.sort((a, b) => b.games - a.games);
  return {
    games: rows.length,
    wins,
    teams: byGames([...teams.values()]),
    roles: byGames([...roles.values()]),
    totals,
    byTeam,
    byRole,
    streak: {current: run, best},
  };
}

export interface StatsServiceOptions {
  store: Store;
  games: GameRegistry;
  outbox: Outbox;
}

/**
 * `/stats` and `/top` (08 §4–§5): a player's own record across games or in one, and the leaderboard of one game
 * among the people they have played with — built from `game_players`, which every finished game completes. Plain
 * text, one fact per line, no monospace tables (CJK widths break them).
 */
export class StatsService {
  constructor(private readonly o: StatsServiceOptions) {}

  /** `/stats [game]`: every game the caller has finished (a line or two each), or one game's whole card. */
  stats(caller: Caller, name?: string): void {
    const {store, games} = this.o;
    const copy = statsCopy(caller.lang);
    const id = caller.user.telegram_id;
    const me = displayName(caller.user);
    if (name) {
      const game = games.resolve(name);
      if (!game) return this.unknown(caller, name);
      const record = recordOf(store.stats.played(id, game.module.id));
      if (record.games === 0)
        return this.reply(caller, copy.noGamesOf(this.title(game, caller.lang)));
      const lines = [
        copy.cardTitle(me, game.ui.name(caller.lang)),
        '',
        copy.gamesLine(record.games, record.wins),
        copy.streak(record.streak.current, record.streak.best),
        ...this.gameLines(game, record, caller.lang, true),
        ...this.mates(id, caller.lang, game.module.id),
      ];
      return this.reply(caller, lines.join('\n'));
    }
    const sections: string[] = [];
    for (const game of games.list()) {
      const record = recordOf(store.stats.played(id, game.module.id));
      if (record.games === 0) continue;
      sections.push(
        [
          `${this.title(game, caller.lang)}　${copy.gamesLine(record.games, record.wins)}`,
          ...this.gameLines(game, record, caller.lang, false).filter((l) => l !== ''),
        ].join('\n'),
      );
    }
    if (sections.length === 0) return this.reply(caller, copy.noGames());
    const first = games.list().find((g) => store.stats.count(id, g.module.id) > 0)!;
    this.reply(
      caller,
      [
        copy.overviewTitle(me),
        '',
        sections.join('\n\n'),
        ...this.mates(id, caller.lang),
        '',
        copy.more(first.ui.name(caller.lang)),
      ].join('\n'),
    );
  }

  /** `/top [game]`: the leaderboard among the caller and the people they have finished a game with (08 §6). */
  top(caller: Caller, name?: string): void {
    const {store, games} = this.o;
    const copy = statsCopy(caller.lang);
    const game = name ? games.resolve(name) : games.list()[0];
    if (!game) return name ? this.unknown(caller, name) : this.reply(caller, copy.noGames());
    const id = caller.user.telegram_id;
    const rows = store.stats.standings(id, game.module.id, MIN_RANKED_GAMES);
    const lines = [
      copy.topTitle(this.title(game, caller.lang)),
      copy.topRule(MIN_RANKED_GAMES),
      '',
    ];
    if (rows.length === 0) lines.push(copy.topEmpty(MIN_RANKED_GAMES));
    rows.forEach((row, i) => {
      const user = store.users.get(row.user_id);
      const who =
        (user ? displayName(user) : String(row.user_id)) + (row.user_id === id ? copy.you() : '');
      lines.push(copy.topLine(i + 1, who, row.games, row.wins));
    });
    const mine = store.stats.count(id, game.module.id);
    if (mine < MIN_RANKED_GAMES) lines.push('', copy.notRanked(mine, MIN_RANKED_GAMES - mine));
    this.reply(caller, lines.join('\n'));
  }

  private title(game: GameDef, lang: Lang): string {
    return `${game.ui.icon} ${game.ui.name(lang)}`;
  }

  /** The game's own lines, after a blank line (none from a game that has no words for a record). */
  private gameLines(game: GameDef, record: Tally, lang: Lang, detail: boolean): string[] {
    const lines = game.ui.record?.(record, lang, detail) ?? [];
    return lines.length > 0 ? ['', ...lines] : [];
  }

  /** "最常一起玩：阿華（31 局）、Amy（28 局）", after a blank line; nothing for someone who only played with fakes. */
  private mates(userId: number, lang: Lang, gameType?: string): string[] {
    const {store} = this.o;
    const mates = store.stats.tablemates(userId, 3, gameType).map((m) => {
      const user = store.users.get(m.user_id);
      return {name: user ? displayName(user) : String(m.user_id), games: m.games};
    });
    return mates.length > 0 ? ['', statsCopy(lang).mates(mates)] : [];
  }

  private unknown(caller: Caller, name: string): void {
    this.reply(caller, tableCopy(caller.lang).unknownGame(name));
  }

  private reply(caller: Caller, text: string): void {
    this.o.outbox.send(caller.user.telegram_id, {text});
  }
}
