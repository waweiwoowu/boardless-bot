import {addUsage, type Usage} from '@boardless/llm';
import {addMeasures, MEASURES, type Measure} from './measures.js';
import type {ArenaSeat, GameRecord} from './run.js';

/**
 * The arena's numbers (0.2.0's 04 §12), per player — an AI profile, or `fake` — over a run's games: how often it won,
 * by side and by role; what its seats did (moves, refusals, turns left to the fallback, failures, words); how long an
 * answer took; what the LLM read and wrote; and the game's own numbers (`measures.ts`: 誰是臥底's since N8), per player
 * and per game.
 */

export interface Tally {
  seats: number;
  wins: number;
}

export interface PlayerNumbers {
  /** The profile's id, or `fake`. */
  player: string;
  seats: number;
  wins: number;
  byTeam: Record<string, Tally>;
  byRole: Record<string, Tally>;
  requests: number;
  failures: number;
  moves: number;
  refused: number;
  fallbacks: number;
  autoplayed: number;
  says: number;
  /** An answer's wall time, ms: undefined without one. */
  ms?: {median: number; p95: number; max: number};
  usage?: Usage;
  /** The game's own numbers for this player's seats, where the game has some. */
  measures?: Record<string, Measure>;
}

export interface Report {
  game: string;
  games: number;
  /** How the games ended, by the game's reason. */
  ends: Record<string, number>;
  /** Commands a game, deadlines among them. */
  commands: number;
  deadlines: number;
  /** The game's own numbers over the run, where the game has some. */
  measures?: Record<string, Measure>;
  players: PlayerNumbers[];
}

const playerOf = (seat: ArenaSeat): string => (seat.kind === 'ai' ? seat.profile : 'fake');

function tally(into: Record<string, Tally>, key: string | undefined, won: boolean): void {
  if (key === undefined) return;
  const t = (into[key] ??= {seats: 0, wins: 0});
  t.seats += 1;
  if (won) t.wins += 1;
}

/** The value at `q` (0–1) of sorted numbers. */
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

export function report(records: readonly GameRecord[]): Report {
  const players = new Map<string, PlayerNumbers & {all: number[]}>();
  const ends: Record<string, number> = {};
  const measures: Record<string, Measure> = {};
  let commands = 0;
  let deadlines = 0;
  for (const r of records) {
    ends[r.outcome.reason] = (ends[r.outcome.reason] ?? 0) + 1;
    commands += r.commands;
    deadlines += r.deadlines;
    const measured = MEASURES[r.game]?.(r);
    if (measured) addMeasures(measures, measured.game);
    r.seats.forEach((seat, i) => {
      const key = playerOf(seat);
      let p = players.get(key);
      if (!p) {
        p = {
          player: key,
          seats: 0,
          wins: 0,
          byTeam: {},
          byRole: {},
          requests: 0,
          failures: 0,
          moves: 0,
          refused: 0,
          fallbacks: 0,
          autoplayed: 0,
          says: 0,
          all: [],
        };
        players.set(key, p);
      }
      const result = r.outcome.results.find((x) => x.seat === i + 1);
      const won = result?.won === true;
      p.seats += 1;
      if (won) p.wins += 1;
      tally(p.byTeam, result?.team, won);
      tally(p.byRole, result?.role, won);
      const s = r.bySeat[i]!;
      p.requests += s.requests;
      p.failures += s.failures;
      p.moves += s.moves;
      p.refused += s.refused;
      p.fallbacks += s.fallbacks;
      p.autoplayed += s.autoplayed;
      p.says += s.says;
      p.all.push(...s.ms);
      const usage = addUsage(p.usage, s.usage);
      if (usage) p.usage = usage;
      const own = measured?.seats[i];
      if (own) addMeasures((p.measures ??= {}), own);
    });
  }
  const n = Math.max(records.length, 1);
  return {
    game: records[0]?.game ?? '',
    games: records.length,
    ends,
    commands: commands / n,
    deadlines: deadlines / n,
    ...(Object.keys(measures).length > 0 ? {measures} : {}),
    players: [...players.values()].map(({all, ...p}) => {
      if (all.length === 0) return p;
      const sorted = [...all].sort((a, b) => a - b);
      return {
        ...p,
        ms: {median: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: sorted.at(-1)!},
      };
    }),
  };
}

const pct = (part: number, whole: number): string =>
  whole === 0 ? '–' : `${((100 * part) / whole).toFixed(1)}%`;
const num = (n: number): string => Math.round(n).toLocaleString('en-US');
const ms = (n: number): string => (n < 10 ? `${n.toFixed(1)} ms` : `${num(n)} ms`);
const tallies = (t: Record<string, Tally>): string =>
  Object.entries(t)
    .sort((a, b) => b[1].seats - a[1].seats)
    .map(([k, v]) => `${k} ${v.seats} · ${pct(v.wins, v.seats)}`)
    .join('   ');
const measureLine = (m: Record<string, Measure>): string =>
  Object.entries(m)
    .map(([k, v]) =>
      v.mean
        ? `${k} ${v.of === 0 ? '–' : (v.n / v.of).toFixed(1)}`
        : `${k} ${num(v.n)}/${num(v.of)} (${pct(v.n, v.of)})`,
    )
    .join(' · ');

/** The report as the command line prints it. */
export function reportText(r: Report, failed: readonly string[] = []): string {
  const lines = [
    `${r.game}: ${r.games} games${failed.length > 0 ? `, ${failed.length} failed (${failed.join(', ')})` : ''}`,
    `ends: ${Object.entries(r.ends)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}`,
    `a game: ${r.commands.toFixed(1)} commands, ${r.deadlines.toFixed(1)} of them deadlines`,
    ...(r.measures ? [`the game: ${measureLine(r.measures)}`] : []),
  ];
  for (const p of r.players) {
    lines.push(
      '',
      `${p.player}: ${p.seats} seats, won ${pct(p.wins, p.seats)}`,
      `  by side: ${tallies(p.byTeam)}`,
      `  by role: ${tallies(p.byRole)}`,
      ...(p.measures ? [`  ${measureLine(p.measures)}`] : []),
    );
    if (p.player === 'fake') {
      lines.push(`  moves ${num(p.autoplayed)}`);
      continue;
    }
    lines.push(
      `  answers ${num(p.requests)}, failed ${num(p.failures)} · moves ${num(p.moves)}, refused ${num(p.refused)} (${pct(p.refused, p.moves + p.refused)}) · fallback turns ${num(p.fallbacks)} (${num(p.autoplayed)} moves) · words ${num(p.says)}`,
    );
    if (p.ms) {
      lines.push(
        `  an answer: median ${ms(p.ms.median)}, p95 ${ms(p.ms.p95)}, max ${ms(p.ms.max)}`,
      );
    }
    if (p.usage) {
      const u = p.usage;
      const per = (x: number) => num(x / Math.max(p.requests, 1));
      lines.push(
        `  tokens: ${num(u.input)} in, ${num(u.output)} out (${per(u.input)} + ${per(u.output)} an answer)` +
          (u.cached === undefined ? '' : `, ${num(u.cached)} cached (${pct(u.cached, u.input)})`) +
          (u.reasoning === undefined ? '' : `, ${num(u.reasoning)} thinking`),
      );
    }
  }
  return lines.join('\n');
}
