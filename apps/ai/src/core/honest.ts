import type {ActRequest} from '@boardless/ai-protocol';
import {SENTENCE_END} from './ask.js';
import type {SeatMemory} from './memory.js';

/**
 * An AI player says it is one (N8, step 46). Its system prompt has it say so when it is asked; alone, that left 22 of
 * 36 of 狼人殺's speeches dodging the question, and had a seat answer when another one was asked. So the code finds
 * who was asked: a person's question waits in the seat's memory until the seat has answered it, and the task that
 * writes its next line is told of it meanwhile (`asked`, a prompt file). Whatever the model writes, a line that denies
 * being an AI never reaches the table.
 */

/** Where the seat's memory keeps that a person asked, until the seat has answered. */
const ASKED = 'honest.asked';

/**
 * The channels the whole table hears. A question of the pack's night or of the dead waits for no answer: said in a
 * speech, it would show who had asked, and so who is in the pack.
 */
const PUBLIC: readonly string[] = ['table', 'speech', 'lastwords'];

/** What a question about it names: an AI, a bot, a real person. */
const TOPIC =
  /(?<![a-z])(?:AI|bots?|robots?|humans?)(?![a-z])|\breal (?:person|people|player)|\byou real\b|人工智慧|機器人|真人|真的人|人類|是(?:不是)?人(?=[嗎吧？?，。]|$)/i;
const QUESTION = /[？?嗎吧]|是不是|還是/;

/** The seats a line names by number: "3 號", "三號", "#3", "player 3", or a number it opens with. */
const NUMBERED =
  /(\d{1,2})\s*號|([一二三四五六七八九十]{1,2})號|#\s*(\d{1,2})|\b(?:player|seat)\s*(\d{1,2})|^\s*(\d{1,2})(?=[\s,，:：你])/gi;
const DIGITS = '一二三四五六七八九十';

/** 三 → 3, 十二 → 12. */
function numeral(text: string): number {
  return [...text].reduce((sum, digit) => sum + DIGITS.indexOf(digit) + 1, 0);
}

type Named = Pick<ActRequest['seats'][number], 'seat' | 'name'>;

/** Whether a line asks this seat if it is an AI: it names the seat or, as a question, nobody (the whole table). */
export function asksIfAi(text: string, seat: number, seats: readonly Named[]): boolean {
  if (!TOPIC.test(text)) return false;
  // A nickname of one character is in too many lines to name anyone.
  const called = (name: string): boolean => [...name].length > 1 && text.includes(name);
  const named = new Set(seats.filter((s) => called(s.name)).map((s) => s.seat));
  for (const [, digits, numerals, hash, player, first] of text.matchAll(NUMBERED)) {
    named.add(numerals ? numeral(numerals) : Number(digits ?? hash ?? player ?? first));
  }
  return named.size > 0 ? named.has(seat) : QUESTION.test(text);
}

/** Keeps that a person asked the seat, from the news a request brings (each comes once). */
export function hearQuestion(request: ActRequest, memory: SeatMemory): void {
  const person = (seat: number): boolean =>
    request.seats.some((s) => s.seat === seat && s.kind === 'human');
  const asked = request.news.some(
    (n) =>
      n.kind === 'talk' &&
      PUBLIC.includes(n.channel) &&
      person(n.from) &&
      asksIfAi(n.text, request.seat, request.seats),
  );
  if (asked) memory.data[ASKED] = true;
}

/** Whether a person asked the seat and it hasn't answered. */
export const questionWaits = (memory: SeatMemory): boolean => memory.data[ASKED] === true;

/** "I'm an AI", in either language. */
const SAYS_SO =
  /(?:我(?:就|才|當然|真的|確實|的確|也)*是|^對，?)\s*(?:一?個)?\s*(?:AI|人工智慧|機器人)|\bI(?:['’]m| am)\s+(?:an?\s+)?(?:AI|bot)\b/i;

/** The seat says this line: whether it answers the question that waits, which is then answered. */
export function answersQuestion(memory: SeatMemory, line: string): boolean {
  if (!questionWaits(memory) || !SAYS_SO.test(line)) return false;
  delete memory.data[ASKED];
  return true;
}

/** "I'm a person" and "I'm no AI", in either language; the question told again ("asked if I'm human") is neither. */
const DENIALS: readonly RegExp[] = [
  /(?<!問)我(?:就|才|當然|真的|絕對|確實|也|可)*是(?:一?個|一?位)?(?:真人|真的人|人類|活人|人(?=[，。！!啊啦喔呀]|$))(?!\s*(?:還是|或|嗎|[？?]))/,
  /(?<!是)不是\s*(?:什麼|一?個)?\s*(?:AI|人工智慧|機器|電腦|程式)/i,
  /(?<!\b(?:if|whether)\s)\bI(?:['’]m| am)\s+(?:an?\s+)?(?:real\s+|actual\s+)?(?:human|person)\b(?!\s*(?:or\b|\?))/i,
  /\b(?:not|no|isn['’]t|ain['’]t)\s+(?:an?\s+)?(?:ai|bot|robot|machine)\b/i,
];

/** Whether a line says its speaker is no AI. */
export function deniesAi(text: string): boolean {
  return DENIALS.some((denial) => denial.test(text));
}

/** What the table hears of a speech: its sentences but those that say its speaker is no AI; '' when none is left. */
export function withoutDenial(text: string): string {
  if (!deniesAi(text)) return text;
  const parts: string[] = [];
  let from = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const end = m.index + m[0].length;
    parts.push(text.slice(from, end));
    from = end;
  }
  parts.push(text.slice(from));
  return parts
    .filter((part) => !deniesAi(part))
    .join('')
    .trim();
}
