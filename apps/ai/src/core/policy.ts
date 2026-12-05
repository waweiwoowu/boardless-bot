import type {ActPrompt, ActRequest, Move} from '@boardless/ai-protocol';
import type {Rng} from '@boardless/engine';

/**
 * What the baseline players share (N7): reading a request's prompts as a fake player reads the state's. A baseline
 * re-expresses its game's `autoplay` over what the seat sees — the view and the prompts — since the service never
 * gets the state (04 §6).
 */

/** The prompt that waits on the seat — one with an option that isn't `aside` — or undefined: news only (Q85). */
export function waiting(request: Pick<ActRequest, 'prompts'>): ActPrompt | undefined {
  return request.prompts.find((p) => p.options.some((o) => !o.aside));
}

/** The prompt's options that name a seat (`'4'`), never 🙅's `'0'`. */
export function seatOptions(prompt: ActPrompt): number[] {
  return prompt.options
    .filter((o) => !o.aside && /^[1-9]\d*$/.test(o.arg))
    .map((o) => Number(o.arg));
}

export const has = (prompt: ActPrompt, arg: string): boolean =>
  prompt.options.some((o) => o.arg === arg && !o.aside);

/** A press on the prompt. */
export const press = (prompt: ActPrompt, arg: string | number): Move => ({
  prompt: prompt.key,
  option: String(arg),
});

/** A pick, then ✅ when the prompt has one: two moves, one answer (the bot applies them in order). */
export function pickThenOk(prompt: ActPrompt, arg: string | number): Move[] {
  return has(prompt, 'ok') && String(arg) !== 'ok'
    ? [press(prompt, arg), press(prompt, 'ok')]
    : [press(prompt, arg)];
}

/** Whether the bot refused the seat's last move: its news ends with the game's words for it. */
export function refusedLast(request: Pick<ActRequest, 'news'>): boolean {
  return request.news.at(-1)?.kind === 'refused';
}

/**
 * What a baseline plays after a refusal, when it can't tell why: nobody or nothing (🙅 `0`) then ✅, else the pass
 * or the end of a turn (`x`), else the first option. The bot asks again after a refusal, and after three plays the
 * game's own fallback (Q72), so this only has to be unlikely to be refused too.
 */
export function safeMoves(prompt: ActPrompt): Move[] {
  if (has(prompt, '0')) return pickThenOk(prompt, '0');
  if (has(prompt, 'x')) return [press(prompt, 'x')];
  const first = prompt.options.find((o) => !o.aside && o.arg !== 'ok') ?? prompt.options[0]!;
  return pickThenOk(prompt, first.arg);
}

/** A random seat of the list, or `fallback` when it is empty. */
export function anyOf(rng: Rng, seats: readonly number[], fallback = 0): number {
  return seats.length > 0 ? rng.pick(seats) : fallback;
}

/** A baseline's line in the host's 🤖 menu. */
export const BASELINE_ABOUT = {
  zh: '基準（測試用）：照假玩家的規則下',
  en: 'Baseline (testing): plays like a fake player',
};

/** What a baseline's seats are called, in order. */
export const BASELINE_NAMES = [
  '小安',
  '阿福',
  '小美',
  '阿傑',
  '小英',
  '阿德',
  '小芳',
  '阿凱',
  '小雯',
  '阿豪',
  '阿狼',
];

/** True `percent` times in a hundred. */
export const chance = (rng: Rng, percent: number): boolean => rng.int(100) < percent;
