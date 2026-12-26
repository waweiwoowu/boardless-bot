import type {ActRequest} from '@boardless/ai-protocol';
import {without} from './ask.js';
import type {SeatMemory} from './memory.js';

/**
 * An AI player says it is one (N8, step 46). Its system prompt has it say so when it is asked; alone, that left 22 of
 * 36 of 狼人殺's speeches dodging the question, and had a seat answer when another one was asked. So the code finds
 * who was asked, and tells a question from an AI only mentioned: a person's question waits in the seat's memory until
 * the seat has answered it, and the task that writes its next line is told of it meanwhile (`asked`, a prompt file).
 * Whatever the model writes, a line that denies being an AI never reaches the table.
 */

/** Where the seat's memory keeps that a person asked, until the seat has answered. */
const ASKED = 'honest.asked';

/**
 * The channels the whole table hears. A question of the pack's night or of the dead waits for no answer: said in a
 * speech, it would show who had asked, and so who is in the pack.
 */
const PUBLIC: readonly string[] = ['table', 'speech', 'lastwords'];

/** What somebody may be: an AI, a bot, a real person. */
const AI = String.raw`(?:(?<![a-z])(?:AIs?|bots?|robots?|humans?)(?![a-z])|real (?:person|people|players?)|人工智慧|機器人|真人|真的人|人類)`;
/**
 * 是 or 有 before it ("都 AI" too): not in 可是, 但是 or 還是, nor the speaker's own ("我是真人"; "只有我是真人嗎" asks).
 */
const IS = String.raw`(?:(?<!(?<!只有|只剩|就)我(?:們|也|真的)?)(?:(?<![可但還])是|有)|[都全純沒](?=\s*${AI}))`;
/** The few characters between the two: none of "投那個 AI", "跟 AI 一組", "像 AI", which speak of a player. */
const NEAR = '[^是有要投那這跟像幫保信]{0,5}';
/** What follows it: not "AI 的發言", nor "AI 都在投". */
const ENDS = String.raw`(?!\s*(?:都|會|才|的(?![嗎吧？?]|\s*$)))`;
/** An English word between "are you" and "a bot": not one of "are you voting for that AI". */
const WORD = String.raw`(?:(?!(?:the(?! only)|that|this|for|like)\b|vot)\S+\s+)`;

/** The ways a part of a line asks who is an AI. An AI only spoken of ("要投 3 號那個 AI 嗎？") is none of them. */
const ASKS: readonly RegExp[] = [
  // 是不是 AI, 有沒有真人, 幾個 AI, 誰是機器人, 該不會是 AI
  String.raw`(?:是不是(?:[都也]是|有)?|有沒有|是否|幾[個位隻]|(?:誰|哪|難道|該不會)[^是有]{0,4}${IS})${NEAR}${AI}${ENDS}`,
  // 你是 AI 嗎, 有真人在嗎, 是真人還是程式
  String.raw`${IS}${NEAR}${AI}${ENDS}[^是有誰你]{0,4}(?:[嗎吧？?]|對不對|是[嗎吧]|還是)`,
  String.raw`是不是人(?!\S)|是人(?=\s*(?:[嗎吧？?]|還是))`,
  // Told to its face: "別裝了，你是 AI", "you are a bot"
  String.raw`[你妳]們?(?:就|根本|明明|真的|肯定|一定)?是(?:個|一個)?\s*${AI}\s*[啊吧喔啦]?\s*$`,
  String.raw`\b(?:you(?:['’]?re|\s+are)?|u)\s+(?:(?:an?|not|really|actually|just|clearly|definitely)\s+)*${AI}(?:\s+huh)?\s*$`,
  // are you a bot, is #3 human, are any of you AIs, am I playing against bots
  String.raw`\b(?:are|is|r|am)(?:n['’]?t)?\s+(?:you|u|i|we|they|he|she|there|all|any\w*|every\w*|#\d+|(?:that|this)(?!\s+${AI}))\s+${WORD}{0,6}?(?:${AI}|a person\b|real\b)`,
  // you're a bot, right?
  String.raw`(?:\b(?:you(?:['’]?re|\s+are)|u\s+(?:are|r)|there(?:['’]?s|\s+is|\s+are))|#\d+\s*(?:['’]s|is))\s+${WORD}{0,3}${AI}.*\?`,
  // tell us if you are an AI
  String.raw`\b(?:tell|know|check\w*|wonder\w*|confirm|confess|admit|prove|please say)\b.*\b(?:(?:are|is|am)(?:n['’]?t)?|['’]?re|['’]?s|['’]?m)\s+${WORD}{0,3}${AI}`,
  // who's the bot, how many AIs, any humans here
  String.raw`\bwho(?:\s+here)?(?:['’]?s|\s+is|\s+are)\s+(?:the\s+)?${WORD}{0,3}(?:${AI}|a person\b)(?=\W*(?:here|at|in|$))`,
  String.raw`\b(?:how many|^any|(?:do|if) we have)\s+${WORD}{0,2}${AI}`,
  // 3 號 bot？, 真人還是 AI, bot or human
  String.raw`^(?:#\d+|[你妳您們都也真的到底\s,.]|hey|hi|so|wait|you|u|an?\b|real|person|or\b)*${AI}\s*(?:[嗎吧]|[啊喔呀齁]?\s*[？?]|還是|or\b)`,
].map((source) => new RegExp(source, 'i'));

/** "我是真人，3 號你呢？" asks what the part before it says. */
const AND_YOU = /(?:#\d+|[你妳您們])\s*呢|\b(?:what|how) about\b/i;
const SAYS_WHAT = new RegExp(
  String.raw`(?:[是有][^是有]{0,3}|(?:\b(?:am|are|is)|['’]?(?:m|re|s))\s+(?:an?\s+|the only\s+)?)${AI}\s*$`,
  'i',
);

/**
 * Where a line's parts end: at its marks, the space some type for one, and 覺得 ("3 號你覺得 4 號是 AI 嗎？" is about
 * 4 號). A question that hangs on ("…，對吧？", "…, right?") stays with what it asks.
 */
const PARTS =
  /(?<=[？?])|[，,、。.！!；;：:…~～\n]+(?!\s*(?:對不對|對吧|對嗎|是吧|是嗎|right\b|aren['’]?t|isn['’]?t))|(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])|覺得|認為|\bthink\b/i;
/** "3 號，你和 4 號都是 AI 吧？" asks both. */
const YOU_AND = /[你妳]\s*[和跟與]|\byou and\b/i;

/** The seats a line names by number: "3 號", "三號", "#3", "player 3", or a number it opens with. */
const NUMBERED =
  /(\d{1,2})\s*號|([一二三四五六七八九十]{1,2})號|#\s*(\d{1,2})|\b(?:player|seat)\s*(\d{1,2})|^\s*(\d{1,2})(?=[\s,，:：你])/gi;
const DIGITS = '一二三四五六七八九十';

/** 三 → 3, 十二 → 12. */
function numeral(text: string): number {
  return [...text].reduce((sum, digit) => sum + DIGITS.indexOf(digit) + 1, 0);
}

type Named = Pick<ActRequest['seats'][number], 'seat' | 'name'>;

/** The line with every seat it names, by number or by name, written "#3". */
function seated(text: string, seats: readonly Named[]): string {
  let line = text.replace(
    NUMBERED,
    (_, digits?: string, numerals?: string, hash?: string, player?: string, first?: string) =>
      ` #${numerals ? numeral(numerals) : Number(digits ?? hash ?? player ?? first)} `,
  );
  for (const {seat, name} of seats) {
    // People type an AI seat's name without the 🤖 the bot puts before it.
    const nick = name.replace(/^🤖\s*/u, '');
    // One character is in too many lines to name anyone, and "Bot" is what the question is about.
    if ([...nick].length < 2 || new RegExp(AI, 'i').test(nick)) continue;
    const literal = nick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    line = line.replace(new RegExp(`(?<![a-z])${literal}(?![a-z])`, 'gi'), ` #${seat} `);
  }
  return line;
}

const seatsIn = (text: string): number[] => [...text.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

/**
 * Whether a line asks this seat if it is an AI. One of its parts has to ask it, not only mention an AI (version 3
 * answered every line that named the seat and an AI). The seats that part names are asked, else those named last before
 * it, else any the line names; when it names none, the whole table.
 */
export function asksIfAi(text: string, seat: number, seats: readonly Named[]): boolean {
  const line = seated(text, seats);
  const parts = line.split(PARTS).filter((part) => part.trim() !== '');
  return parts.some((part, i) => {
    const more = i > 0 && AND_YOU.test(part) && SAYS_WHAT.test(parts[i - 1]!);
    if (!more && !ASKS.some((ask) => ask.test(part.trim()))) return false;
    const nearest = parts
      .slice(0, i + 1)
      .map(seatsIn)
      .findLast((named) => named.length > 0);
    const about = YOU_AND.test(part) || !nearest ? seatsIn(line) : nearest;
    return about.length === 0 || about.includes(seat);
  });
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

/** The answer, for a line that leaves it out. */
const ANSWER = {zh: '對，我是 AI。', en: "Yes, I'm an AI. "} as const;

/**
 * A seat's line with its answer first, when a question waits and the model left it out: told of the question, 阿瓦隆's
 * still did so in 20 answers of 76. The other games' players write it themselves.
 */
export function withAnswer(memory: SeatMemory, line: string, lang: 'zh' | 'en'): string {
  return questionWaits(memory) && !SAYS_SO.test(line) ? (ANSWER[lang] + line).trim() : line;
}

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
  return deniesAi(text) ? without(text, deniesAi) : text;
}
