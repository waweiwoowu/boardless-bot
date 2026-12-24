import {addUsage, type Usage} from '@boardless/llm';
import {times} from './times.js';

/**
 * What one profile's seats answered in one game (0.2.0's 04 §8): its line in the log once the game is over, when every
 * role is public. While the game runs, a single answer's time, its tokens or its failure can name a role: at night only
 * 狼人殺's witch asks the LLM, and a wolf's prompt is longer than a villager's.
 */
export class Tally {
  private answers = 0;
  /** The wall times of the answers the LLM gave, ms; the others are code, at once. */
  private readonly llmMs: number[] = [];
  private usage: Usage | undefined;
  private longest = 0;
  private readonly failures = new Map<string, number>();
  /** Answers a player gave without the LLM it asked, by why: its failure's name, or `Late`. */
  private readonly misses = new Map<string, number>();
  private cancels = 0;

  answered(ms: number, usage: Usage | undefined, missed?: string): void {
    this.answers += 1;
    if (missed !== undefined) this.misses.set(missed, (this.misses.get(missed) ?? 0) + 1);
    if (!usage) return;
    this.llmMs.push(ms);
    this.usage = addUsage(this.usage, usage);
    this.longest = Math.max(this.longest, usage.input);
  }

  /** A failure, by its error's name: never what the error says. */
  failed(reason: string): void {
    this.failures.set(reason, (this.failures.get(reason) ?? 0) + 1);
  }

  cancelled(): void {
    this.cancels += 1;
  }

  /** `202 answered (41 by the LLM: median 2852 ms, …; 86018+4059 tokens, …), 1 failed (TimeoutError 1), 0 cancelled`. */
  toString(): string {
    const counted = (by: ReadonlyMap<string, number>, what: string): string => {
      const n = [...by.values()].reduce((a, b) => a + b, 0);
      const reasons = [...by].map(([reason, count]) => `${reason} ${count}`).join(', ');
      return `${n} ${what}${n > 0 ? ` (${reasons})` : ''}`;
    };
    return (
      `${this.answers} answered${this.llm()}, ` +
      (this.misses.size > 0 ? `${counted(this.misses, 'played without the LLM')}, ` : '') +
      `${counted(this.failures, 'failed')}, ${this.cancels} cancelled`
    );
  }

  private llm(): string {
    if (!this.usage) return '';
    const t = times(this.llmMs);
    return (
      ` (${t.n} by the LLM: median ${t.median} ms, p95 ${t.p95} ms, max ${t.max} ms; ` +
      `${tokensOf(this.usage)}, ${this.longest} in at most)`
    );
  }
}

/** `900+40 tokens, 512 cached, 12 thinking`: in and out, and what the server says of them. */
export function tokensOf(u: Usage): string {
  return (
    `${u.input}+${u.output} tokens` +
    (u.cached === undefined ? '' : `, ${u.cached} cached`) +
    (u.reasoning === undefined ? '' : `, ${u.reasoning} thinking`)
  );
}
