import {addUsage, type Usage} from '@boardless/llm';
import {times, type Times} from '../core/times.js';
import {addMeasures, MEASURES, type Measure} from './measures.js';
import type {ArenaSeat, GameRecord} from './run.js';

/**
 * The arena's numbers (0.2.0's 04 §12), per player — an AI profile, or `fake` — over a run's games: how often it won,
 * by side and by role; what its seats did (moves, refusals, turns left to the fallback, failures, words); how long an
 * answer took, in all, by the seat's role and by the prompt it answered; what the LLM read and wrote; and the game's
 * own numbers (`measures.ts`: 誰是臥底's since N8), per player and per game.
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
  /** Its failures by reason: the player's error's name, `cancelled`, or the service's code. */
  failedBy: Record<string, number>;
  /** Its answers without the LLM it asked, by why: the player played on (阿瓦隆's). */
  missedBy: Record<string, number>;
  moves: number;
  refused: number;
  fallbacks: number;
  autoplayed: number;
  /** Its words relayed, and their characters in all (a speech's length, 04 §12). */
  says: number;
  chars: number;
  /** An answer's wall time, ms: undefined without one. */
  ms?: Times;
  /**
   * The same by the seat's role and by the prompt answered: whether one role's answers take longer than another's,
   * which a think time shorter than them would show (R39), and which question is the slow one.
   */
  msByRole?: Record<string, Times>;
  msByPrompt?: Record<string, Times>;
  /**
   * The answers that asked the LLM alone, all and by prompt: a player whose code plays most turns at once has a p95 of
   * next to nothing otherwise (Q86's "in time").
   */
  llmMs?: Times;
  llmByPrompt?: Record<string, Times>;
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

/** Each key's times, the keys with none left out; undefined when none has any. */
function timesBy(by: ReadonlyMap<string, number[]>): Record<string, Times> | undefined {
  const entries = [...by].filter(([, all]) => all.length > 0);
  return entries.length === 0
    ? undefined
    : Object.fromEntries(entries.map(([key, all]) => [key, times(all)]));
}

const push = (into: Map<string, number[]>, key: string, ms: readonly number[]): void => {
  into.set(key, [...(into.get(key) ?? []), ...ms]);
};

type Gathering = PlayerNumbers & {
  all: number[];
  byRoleMs: Map<string, number[]>;
  byPromptMs: Map<string, number[]>;
  byPromptLlm: Map<string, number[]>;
};

export function report(records: readonly GameRecord[]): Report {
  const players = new Map<string, Gathering>();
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
          failedBy: {},
          missedBy: {},
          moves: 0,
          refused: 0,
          fallbacks: 0,
          autoplayed: 0,
          says: 0,
          chars: 0,
          all: [],
          byRoleMs: new Map(),
          byPromptMs: new Map(),
          byPromptLlm: new Map(),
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
      for (const [why, n] of Object.entries(s.failedBy))
        p.failedBy[why] = (p.failedBy[why] ?? 0) + n;
      for (const [why, n] of Object.entries(s.missedBy))
        p.missedBy[why] = (p.missedBy[why] ?? 0) + n;
      p.moves += s.moves;
      p.refused += s.refused;
      p.fallbacks += s.fallbacks;
      p.autoplayed += s.autoplayed;
      p.says += s.says;
      p.chars += s.chars;
      p.all.push(...s.ms);
      if (result?.role !== undefined) push(p.byRoleMs, result.role, s.ms);
      for (const [key, ms] of Object.entries(s.msByPrompt)) push(p.byPromptMs, key, ms);
      for (const [key, ms] of Object.entries(s.llmByPrompt)) push(p.byPromptLlm, key, ms);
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
    players: [...players.values()].map(({all, byRoleMs, byPromptMs, byPromptLlm, ...p}) => {
      if (all.length === 0) return p;
      const byRole = timesBy(byRoleMs);
      const byPrompt = timesBy(byPromptMs);
      const llm = timesBy(byPromptLlm);
      return {
        ...p,
        ms: times(all),
        ...(byRole ? {msByRole: byRole} : {}),
        ...(byPrompt ? {msByPrompt: byPrompt} : {}),
        ...(llm ? {llmMs: times([...byPromptLlm.values()].flat()), llmByPrompt: llm} : {}),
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
const timesLine = (t: Record<string, Times>): string =>
  Object.entries(t)
    .sort((a, b) => b[1].n - a[1].n)
    .map(([k, v]) => `${k} ${ms(v.median)} · ${ms(v.p95)} (${num(v.n)})`)
    .join('   ');
const failedLine = (by: Record<string, number>): string => {
  const parts = Object.entries(by).sort((x, y) => y[1] - x[1]);
  return parts.length === 0 ? '' : ` (${parts.map(([k, n]) => `${k} ${num(n)}`).join(', ')})`;
};
const missedLine = (by: Record<string, number>): string => {
  const n = Object.values(by).reduce((a, b) => a + b, 0);
  return n === 0 ? '' : `, without the LLM ${num(n)}${failedLine(by)}`;
};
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
      `  answers ${num(p.requests)}, failed ${num(p.failures)}${failedLine(p.failedBy)}${missedLine(p.missedBy)} · moves ${num(p.moves)}, refused ${num(p.refused)} (${pct(p.refused, p.moves + p.refused)}) · fallback turns ${num(p.fallbacks)} (${num(p.autoplayed)} moves) · words ${num(p.says)}${p.says > 0 ? ` (${num(p.chars / p.says)} characters each)` : ''}`,
    );
    if (p.ms) {
      lines.push(
        `  an answer: median ${ms(p.ms.median)}, p95 ${ms(p.ms.p95)}, max ${ms(p.ms.max)}`,
        ...(p.msByRole ? [`    by role, median · p95: ${timesLine(p.msByRole)}`] : []),
        ...(p.msByPrompt ? [`    by prompt, median · p95: ${timesLine(p.msByPrompt)}`] : []),
        ...(p.llmMs && p.llmByPrompt
          ? [
              `  the LLM’s, ${num(p.llmMs.n)} of them: median ${ms(p.llmMs.median)}, p95 ${ms(p.llmMs.p95)}, max ${ms(p.llmMs.max)}`,
              `    by prompt, median · p95: ${timesLine(p.llmByPrompt)}`,
            ]
          : []),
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
