// Dev-only: the card lab, U0's phone check (.tasks/analysis/20261225_chat-ux/05_implementation-plan.md). It plays seven
// short scenes with made-up words in the owner's own chat with the test bot and counts what no document says: whether the
// buttons of the last message stay still while the message above it grows, and how many taps an edit swallows.
// No game, no database: it talks to the Bot API by itself, so the dev bot and staging must be down (one token, one
// poller). It waits for the owner's /lab, answers nobody else, and removes its messages after each scene.
// Usage: `pnpm exec tsx scripts/dev/card-lab.ts`. Results: stdout and DATA_DIR/card-lab.json (numbers and answers
// only, never what was typed).
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadConfig} from '../../apps/bot/src/config.js';
import {loadEnvFile} from '../../apps/bot/src/env.js';

type Params = Record<string, unknown>;
/** One Bot API call: its `result`, or an {@link ApiError}. */
export type Call = (method: string, params: Params) => Promise<unknown>;

export class ApiError extends Error {
  constructor(
    readonly code: number,
    readonly description: string,
    readonly retryAfter?: number,
  ) {
    super(`${code}: ${description}`);
  }
}

/** The parts of an update the lab reads. */
export interface Update {
  update_id: number;
  message?: {
    message_id: number;
    from?: {id: number};
    chat: {id: number; type: string};
    text?: string;
  };
  callback_query?: {id: string; from: {id: number}; data?: string};
}

/** One round of ten buttons, each to be tapped once, in order. */
export interface Round {
  /** Different buttons whose tap arrived, of ten. */
  arrived: number;
  missing: number[];
  /** Taps beyond the first on a button, and taps out of order: a finger that met another button. */
  repeated: number;
  outOfOrder: number;
  seconds: number;
  /** Edits made while the round was open: of the talk above, or of the card itself. */
  edits: number;
  /** What ended it: the tenth button, ✅, or {@link QUIET}. */
  end: 'ten' | 'ok' | 'quiet';
  /** Some are missing: whether the owner had tapped them, by their own word. The lab can't know. */
  tapped?: string;
}

export interface Results {
  client: string;
  at: string;
  scenes: Record<string, unknown>;
  /** Telegram's 429s, and how long an edit took. */
  limited: number;
  editMs: {mean: number; max: number};
}

export interface LabOptions {
  call: Call;
  ownerId: number;
  log: (line: string) => void;
  /** Called after each scene, so a run that stops halfway keeps what it has. */
  save: (all: Results[]) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

type Row = Array<[label: string, value: string]>;
type Event =
  {type: 'press'; step: number; value: string} | {type: 'text'; id: number; text: string};

/** The owner sent /lab again: start over. */
class Restart extends Error {}

const NAMES = ['小明', '阿福', '小安', '阿傑', '小美', '阿狼', '小英', '阿德', '小芳', '志偉'];
const SAID = [
  '冬天的時候特別想要它',
  '用久了要記得清洗',
  '去超市很容易買到',
  '小朋友和大人都會喜歡',
  '家裡通常會有一兩個',
  '拿在手上有點重量',
];
/** Talk of different lengths: inside the card, a long line makes the buttons wider. */
const TALK = [
  '投 5 號',
  '1 號的用途和我們不同。',
  '我覺得 3 號怪怪的，你們覺得呢？',
  '5 號說的顏色不太對。',
  '嗯',
  '4 號像在猜，先投他。',
  '3 號說得太籠統，投他。',
  '等一下，我再看一次大家說的',
];
const TABLE = SAID.map((text, i) => `${i + 1} ${NAMES[i]}：${text}`);
const TEN: Row[] = [
  ...[0, 3, 6].map((at): Row =>
    [0, 1, 2].map((i) => [`${at + i + 1} ${NAMES[at + i]}`, `${at + i + 1}`]),
  ),
  [
    [`10 ${NAMES[9]}`, '10'],
    ['✅ 確定', 'ok'],
  ],
];
const UTILITY: Row = [
  ['👁 身分', '-'],
  ['📜 紀錄', '-'],
  ['⋯', '-'],
];
/** 誰是臥底 with twelve, as the prototype drew it: 17 lines, five rows, 0.99 of the simulated screen. */
const TALLEST = [
  '🗳️ 投票：誰是臥底？｜第 1 輪',
  '',
  '上一票：平票，沒人出局',
  ...Array.from(
    {length: 12},
    (_, i) => `${i + 1} ${NAMES[i % 6]}${i >= 6 ? ' 2' : ''}：${SAID[i % 6]}`,
  ),
  '',
  '等 12 人　⏰ 20:02:31',
].join('\n');
const TALLEST_ROWS: Row[] = [
  ...[0, 4, 8].map((at): Row =>
    [0, 1, 2, 3].map((i) => [`${at + i + 1} ${NAMES[(at + i) % 6]}`, '-']),
  ),
  [['✅ 確定', '-']],
];

/** ms after the last tap that end a round; edits before a first tap. */
const QUIET = 8_000;
const UNTOUCHED = 10;

const MOVED: Row[] = [
  [
    ['👍 Never', 'never'],
    ['A little', 'a little'],
    ['👎 Yes', 'yes'],
  ],
];
const talkLine = (i: number): string => `${(i % 6) + 1} ${NAMES[i % 6]}：${TALK[i % TALK.length]}`;

export class CardLab {
  private readonly queue: Event[] = [];
  private waiting:
    {want: (e: Event) => boolean; ok: (e: Event) => void; no: (err: Error) => void} | undefined;
  private restart = false;
  /** A screen's number, in its buttons' data: a press on an older screen counts for nothing. */
  private step: number;
  /** What the lab has in the chat, to remove. */
  private readonly live = new Set<number>();
  private limited = 0;
  private editMs: number[] = [];
  private readonly results: Results[] = [];
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(private readonly o: LabOptions) {
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = o.now ?? Date.now;
    // Each run counts from its own number, so a button left by an earlier run counts for nothing.
    this.step = Math.floor(this.now() / 1000);
  }

  // --- what comes in ------------------------------------------------------------------------------------------------

  feed(u: Update): void {
    const press = u.callback_query;
    if (press) {
      if (press.from.id !== this.o.ownerId) return;
      // Answered at once and without words: a popup would hide what the scene is about.
      void this.api('answerCallbackQuery', {callback_query_id: press.id}).catch(() => {});
      const m = /^lab:(\d+):(.+)$/.exec(press.data ?? '');
      if (m) this.push({type: 'press', step: Number(m[1]), value: m[2]!});
      return;
    }
    const msg = u.message;
    if (!msg || msg.from?.id !== this.o.ownerId || msg.chat.type !== 'private') return;
    if (/^\/lab\b/.test(msg.text ?? '')) {
      this.live.add(msg.message_id);
      this.restart = true;
      this.waiting?.no(new Restart());
      this.waiting = undefined;
      return;
    }
    this.push({type: 'text', id: msg.message_id, text: msg.text ?? '（圖）'});
  }

  private push(e: Event): void {
    const w = this.waiting;
    if (w?.want(e)) {
      this.waiting = undefined;
      w.ok(e);
    } else this.queue.push(e);
  }

  private next<T extends Event>(want: (e: Event) => e is T): Promise<T> {
    if (this.restart) return Promise.reject(new Restart());
    const at = this.queue.findIndex(want);
    if (at >= 0) return Promise.resolve(this.queue.splice(at, 1)[0] as T);
    return new Promise<T>((ok, no) => {
      this.waiting = {want, ok: ok as (e: Event) => void, no};
    });
  }

  private async press(): Promise<string> {
    const step = this.step;
    const e = await this.next(
      (x): x is Extract<Event, {type: 'press'}> =>
        x.type === 'press' && x.step === step && x.value !== '-',
    );
    return e.value;
  }

  // --- what goes out ------------------------------------------------------------------------------------------------

  private async api(method: string, params: Params): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.o.call(method, params);
      } catch (err) {
        // Told to wait, no answer (0) or a server's error: again. Anything else is the caller's.
        if (!(err instanceof ApiError) || attempt >= 3) throw err;
        if (err.code === 429) this.limited += 1;
        else if (err.code === 0 || err.code >= 500) this.o.log(`lab: ${err.message}; again`);
        else throw err;
        await this.sleep((err.retryAfter ?? 1) * 1000);
      }
    }
  }

  private keyboard(rows: Row[]): Params {
    return {
      inline_keyboard: rows.map((r) =>
        r.map(([text, value]) => ({text, callback_data: `lab:${this.step}:${value}`})),
      ),
    };
  }

  private async send(text: string, rows: Row[] = [], buzz = false): Promise<number> {
    const sent = (await this.api('sendMessage', {
      chat_id: this.o.ownerId,
      text,
      disable_notification: !buzz,
      ...(rows.length ? {reply_markup: this.keyboard(rows)} : {}),
    })) as {message_id: number};
    this.live.add(sent.message_id);
    return sent.message_id;
  }

  private async edit(id: number, text: string, rows: Row[] = []): Promise<void> {
    const from = this.now();
    try {
      await this.api('editMessageText', {
        chat_id: this.o.ownerId,
        message_id: id,
        text,
        reply_markup: this.keyboard(rows),
      });
    } catch (err) {
      if (!(err instanceof ApiError) || !/not modified/i.test(err.description)) throw err;
    }
    this.editMs.push(this.now() - from);
  }

  /** Whether Telegram deleted it. */
  private async remove(id: number): Promise<boolean> {
    this.live.delete(id);
    try {
      await this.api('deleteMessage', {chat_id: this.o.ownerId, message_id: id});
      return true;
    } catch {
      return false;
    }
  }

  private async clear(): Promise<void> {
    for (const id of [...this.live]) await this.remove(id);
  }

  // --- the scenes ---------------------------------------------------------------------------------------------------

  /** Until the owner says it is finished. */
  async run(): Promise<Results[]> {
    await this.next((e): e is Event => false).catch(() => {});
    for (;;) {
      this.restart = false;
      this.queue.length = 0;
      try {
        await this.clear();
        for (;;) {
          this.step += 1;
          const done = this.results.map((r) => r.client);
          const menu = await this.send(
            [
              '🧪 Card lab: seven short scenes, about five minutes.',
              done.length ? `Done: ${done.join(', ')}` : 'Which Telegram are you on now?',
              ...(done.length ? ['Now the other one, or finish.'] : []),
            ].join('\n'),
            [
              [
                ['📱 Phone', 'phone'],
                ['🌐 Web', 'web'],
                ['💻 Desktop', 'desktop'],
              ],
              ...(done.length ? [[['🏁 Finished', 'finished']] as Row] : []),
            ],
          );
          const client = await this.press();
          await this.remove(menu);
          if (client === 'finished') {
            await this.send('🧪 Thank you! The results are saved. You can close this.');
            return this.results;
          }
          await this.client(client);
        }
      } catch (err) {
        if (!(err instanceof Restart)) throw err;
        this.o.log('lab: started over');
      }
    }
  }

  private async client(client: string): Promise<void> {
    this.limited = 0;
    this.editMs = [];
    const scenes: Record<string, unknown> = {};
    const list: Array<[string, string, () => Promise<unknown>]> = [
      [
        'talk above',
        'The talk is in a message of its own and grows every 2 seconds.\n\nTap 1 to 10 in order, ONCE each, even if 收到 (arrived) lags behind; never go back to one. A round ends at 10/10, or by itself 8 seconds after your last tap. Three rounds.\n\nWatch the buttons: do they move?',
        () => this.tapping(true, 2_000),
      ],
      [
        'talk inside',
        'The same, with the talk inside the card.\n\nTap 1 to 10 in order, once each. One round.',
        () => this.tapping(false, 2_000),
      ],
      ['new question', 'A new question comes six times. Just watch.', () => this.fresh()],
      [
        'buzz',
        'Press Start, then lock the phone or go to another chat at once. In 12 seconds a new question comes. Count the buzzes, then come back.',
        () => this.buzz(),
      ],
      [
        'typing',
        'Type three short lines, like at an online table. Each one goes and comes back in the talk.',
        () => this.typing(),
      ],
      [
        'countdown',
        'The clock on the card changes every second while you tap.\n\nTap 1 to 10 in order, once each. Three rounds.',
        () => this.countdown(),
      ],
      [
        'tallest',
        'The tallest card there is, twelve players. Close the keyboard first.',
        () => this.tallest(),
      ],
    ];
    for (const [i, [name, text, play]] of list.entries()) {
      this.step += 1;
      const intro = await this.send(`${i + 1}/${list.length} · ${text}`, [
        [
          ['▶️ Start', 'start'],
          ['⏭️ Skip', 'skip'],
        ],
      ]);
      const go = await this.press();
      await this.remove(intro);
      scenes[name] = go === 'skip' ? 'skipped' : await play();
      await this.clear();
      this.o.log(`${client} | ${name} | ${JSON.stringify(scenes[name])}`);
      const others = this.results.filter((r) => r.client !== client);
      this.o.save([...others, this.result(client, scenes)]);
    }
    const result = this.result(client, scenes);
    const again = this.results.findIndex((r) => r.client === client);
    if (again >= 0) this.results.splice(again, 1);
    this.results.push(result);
    this.o.save(this.results);
    this.o.log(
      `${client} | done | 429s ${result.limited} | edits ${JSON.stringify(result.editMs)}`,
    );
  }

  private result(client: string, scenes: Record<string, unknown>): Results {
    const ms = this.editMs;
    return {
      client,
      at: new Date(this.now()).toISOString(),
      scenes: {...scenes},
      limited: this.limited,
      editMs: {
        mean: Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)),
        max: Math.round(Math.max(0, ...ms)),
      },
    };
  }

  /**
   * Rounds of ten taps; `tick` edits a message every `every` ms while one is open and shows how many taps arrived, on a
   * message that is edited anyway. A round ends at ten, at ✅, or {@link QUIET} ms after the last tap; before the first
   * tap it stops growing after {@link UNTOUCHED} edits. `show` gives the card's id.
   */
  private async rounds(
    show: (round: number) => Promise<number>,
    tick: (round: number, count: string) => Promise<void>,
    every: number,
    of = 3,
  ): Promise<Round[]> {
    const rounds: Round[] = [];
    for (let round = 1; round <= of; round++) {
      this.step += 1;
      const card = await show(round);
      const got: number[] = [];
      let end: Round['end'] = 'ten';
      let open = true;
      let edits = 0;
      let from = 0;
      let last = 0;
      let failed: unknown;
      const ticking = (async () => {
        let took = 0;
        while (open) {
          await this.sleep(Math.max(0, every - took));
          if (!open) return;
          if (got.length > 0 && this.now() - last > QUIET) {
            this.push({type: 'press', step: this.step, value: 'quiet'});
            return;
          }
          if (got.length === 0 && edits >= UNTOUCHED) continue;
          const began = this.now();
          await tick(round, `收到 ${new Set(got).size}/10`);
          took = this.now() - began;
          edits += 1;
        }
      })().catch((err: unknown) => {
        failed = err;
      });
      try {
        while (new Set(got).size < 10) {
          const value = await this.press();
          // A ✅ before the first tap was meant for the round before.
          if (value === 'ok' && got.length === 0) continue;
          if (value === 'ok' || value === 'quiet') {
            end = value;
            break;
          }
          if (got.length === 0) from = this.now();
          got.push(Number(value));
          last = this.now();
        }
      } finally {
        open = false;
      }
      const seconds = from ? Math.round((last - from) / 100) / 10 : 0;
      await ticking;
      if (failed) throw failed;
      const first = [...new Set(got)];
      const missing = Array.from({length: 10}, (_, i) => i + 1).filter((n) => !first.includes(n));
      const tapped = await this.pause(card, round, missing);
      rounds.push({
        arrived: first.length,
        missing,
        repeated: got.length - first.length,
        outOfOrder: first.filter((n, i) => i > 0 && n < first[i - 1]!).length,
        seconds,
        edits,
        end,
        ...(missing.length ? {tapped} : {}),
      });
      this.o.log(`  round ${round}: ${JSON.stringify(rounds.at(-1))}`);
    }
    return rounds;
  }

  /**
   * Between two rounds, on the card: a ✅ pressed a moment too late lands on the last row here, where it does no harm.
   * When taps never arrived, the owner says whether they were made.
   */
  private pause(card: number, round: number, missing: number[]): Promise<string> {
    const text = `Round ${round}: ${10 - missing.length}/10 arrived.`;
    if (!missing.length) return this.ask(card, text, [[['▶️ Go on', 'go on']]]);
    const them = missing.length > 1 ? 'them' : 'it';
    return this.ask(card, `${text}\n\n${missing.join(', ')} did not. Did you tap ${them}?`, [
      [[`I tapped ${them}`, 'tapped']],
      [["I didn't", 'not tapped']],
      [['Not sure', 'not sure']],
    ]);
  }

  private async ask(id: number, text: string, rows: Row[]): Promise<string> {
    this.step += 1;
    await this.edit(id, text, rows);
    return this.press();
  }

  /** Scenes 1 and 2: the talk grows above the card, or in it (the newest eight lines, as in the prototype). */
  private async tapping(above: boolean, every: number): Promise<unknown> {
    const said: string[] = [talkLine(0)];
    const text = (round: number, count = '收到 0/10'): string =>
      [
        `👉 依序點 1 到 10｜第 ${round} 輪`,
        '',
        ...TABLE,
        ...(above ? [] : ['', ...said.slice(-8)]),
        '',
        `${above ? '等 1 號' : count}　⏰ 20:01:42`,
      ].join('\n');
    const talk = above ? await this.send(said.join('\n')) : 0;
    let card = 0;
    const rounds = await this.rounds(
      async (round) => {
        if (card) await this.edit(card, text(round), TEN);
        else card = await this.send(text(round), TEN);
        return card;
      },
      async (round, count) => {
        said.push(talkLine(said.length));
        if (above) await this.edit(talk, [...said, '', `第 ${round} 輪：${count}`].join('\n'));
        else await this.edit(card, text(round, count), TEN);
      },
      every,
      above ? 3 : 1,
    );
    const moved = await this.ask(card, 'Did the buttons move while you tapped?', MOVED);
    return {rounds, moved};
  }

  /** Scene 3: a new question. Three times as the outbox does it (send, then delete), three times the other way. */
  private async fresh(): Promise<unknown> {
    await this.send(Array.from({length: 6}, (_, i) => talkLine(i)).join('\n'));
    const text = (way: string, n: number): string =>
      [`🗳️ 投票：誰是臥底？｜${way}-${n}`, '', ...TABLE, '', '等 6 人　⏰ 20:01:42'].join('\n');
    this.step += 1;
    let card = await this.send(text('A', 0), [...TEN.slice(0, 2), UTILITY]);
    for (const way of ['A', 'B']) {
      for (let n = 1; n <= 3; n++) {
        await this.sleep(2_500);
        const old = card;
        if (way === 'B') await this.remove(old);
        card = await this.send(text(way, n), [...TEN.slice(0, 2), UTILITY]);
        if (way === 'A') await this.remove(old);
      }
      if (way === 'A') await this.sleep(1_500);
    }
    await this.sleep(1_500);
    const calmer = await this.ask(card, 'Which three were calmer: A (the first) or B?', [
      [
        ['A', 'A: send, then delete'],
        ['B', 'B: delete, then send'],
        ['The same', 'the same'],
      ],
    ]);
    const jumped = await this.ask(card, 'And the calmer one: did the chat jump?', MOVED);
    return {calmer, jumped};
  }

  /** Scene 4: silent edits of the talk, one new question that buzzes, with the owner out of the chat. */
  private async buzz(): Promise<unknown> {
    const said = [talkLine(0)];
    const talk = await this.send(said[0]!);
    this.step += 1;
    const old = await this.send(['🕵️ 2 阿福 描述中', '', ...TABLE].join('\n'), [UTILITY]);
    for (let i = 1; i <= 6; i++) {
      await this.sleep(2_000);
      said.push(talkLine(i));
      await this.edit(talk, said.join('\n'));
    }
    const card = await this.send(
      ['🗳️ 投票：誰是臥底？', '', 'How many times did it buzz or notify you?'].join('\n'),
      [
        [
          ['0', '0'],
          ['1', '1'],
          ['2 or more', '2+'],
        ],
      ],
      true,
    );
    await this.remove(old);
    const buzzes = await this.press();
    const preview = await this.ask(card, 'What did the notification show?', [
      [
        ['The question', 'the question'],
        ['Something else', 'something else'],
      ],
      [['No notification seen', 'none seen']],
    ]);
    return {buzzes, preview};
  }

  /** Scene 5: what is typed goes, and comes back in the talk (Q2). */
  private async typing(): Promise<unknown> {
    const said = [talkLine(1), talkLine(2)];
    const talk = await this.send(said.join('\n'));
    this.step += 1;
    const card = await this.send(
      ['🗳️ 投票：誰是臥底？｜第 1 輪', '', ...TABLE, '', '等 1 號　⏰ 20:01:42'].join('\n'),
      [...TEN.slice(0, 2), UTILITY],
    );
    // Only what is typed from here on.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i]!.type === 'text') this.queue.splice(i, 1);
    }
    let deleted = 0;
    const took: number[] = [];
    for (let i = 0; i < 3; i++) {
      const e = await this.next((x): x is Extract<Event, {type: 'text'}> => x.type === 'text');
      const from = this.now();
      this.live.add(e.id);
      said.push(`1 你：${e.text.slice(0, 200)}`);
      const [gone] = await Promise.all([this.remove(e.id), this.edit(talk, said.join('\n'))]);
      if (gone) deleted += 1;
      took.push(this.now() - from);
    }
    await this.sleep(1_500);
    const feels = await this.ask(card, 'Your line goes and comes back in the talk. How is that?', [
      [
        ['👍 Fine', 'fine'],
        ['Odd, but OK', 'odd but ok'],
        ['👎 No', 'no'],
      ],
    ]);
    return {deleted: `${deleted} of 3`, ms: took, feels};
  }

  /** Scene 6: the card itself is edited every second for as long as the owner taps; a game does it six times. */
  private async countdown(): Promise<unknown> {
    const clock = [10, 5, 4, 3, 2, 1];
    let at = 0;
    let card = 0;
    const text = (round: number, count = '收到 0/10'): string =>
      [
        `👉 依序點 1 到 10｜第 ${round} 輪`,
        '',
        ...TABLE,
        '',
        `${count}　⏰ 剩 ${clock[at % clock.length]} 秒`,
      ].join('\n');
    const rounds = await this.rounds(
      async (round) => {
        at = 0;
        if (card) await this.edit(card, text(round), TEN);
        else card = await this.send(text(round), TEN);
        return card;
      },
      async (round, count) => {
        at += 1;
        await this.edit(card, text(round, count), TEN);
      },
      1_000,
    );
    const felt = await this.ask(card, 'Did a tap feel lost?', [
      [
        ['👍 No', 'no'],
        ['Once or twice', 'once or twice'],
        ['👎 Often', 'often'],
      ],
    ]);
    return {rounds, felt};
  }

  /** Scene 7: twelve seats. The answers are the card's last row, so asking adds no height. */
  private async tallest(): Promise<unknown> {
    this.step += 1;
    await this.send(TALLEST, [
      ...TALLEST_ROWS,
      [
        ['👍 I see it all', 'all of it'],
        ['✂️ Top is cut', 'the top is cut'],
      ],
    ]);
    return {fits: await this.press()};
  }
}

// --- the process ----------------------------------------------------------------------------------------------------

/** The Bot API over fetch. Neither the token nor a URL is ever in an error: both would reach the log. */
function botApi(token: string): Call {
  return async (method, params) => {
    let body: {
      ok: boolean;
      result?: unknown;
      error_code?: number;
      description?: string;
      parameters?: {retry_after?: number};
    };
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(40_000),
      });
      body = (await res.json()) as typeof body;
    } catch {
      throw new ApiError(0, `${method}: no answer from Telegram`);
    }
    if (body.ok) return body.result;
    throw new ApiError(
      body.error_code ?? 0,
      body.description ?? 'unknown',
      body.parameters?.retry_after,
    );
  };
}

/** Polls for the lab until the owner is finished. Rejects when nobody can poll: a bad token, another poller. */
export async function serve(
  call: Call,
  lab: Pick<CardLab, 'run' | 'feed'>,
  log: (line: string) => void,
): Promise<void> {
  let offset = 0;
  let finished = false;
  const poll = async (): Promise<void> => {
    while (!finished) {
      try {
        const updates = (await call('getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message', 'callback_query'],
        })) as Update[];
        for (const u of updates) {
          offset = u.update_id + 1;
          lab.feed(u);
        }
      } catch (err) {
        // The last call below ends this one with a 409: no other process.
        if (finished) return;
        const code = err instanceof ApiError ? err.code : -1;
        if (code === 409) throw new Error('another process is polling this token');
        if (code === 401) throw new Error('Telegram refused the token');
        log(`polling: ${err instanceof Error ? err.message : 'failed'}; again in 2 s`);
        await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  };
  await Promise.race([lab.run(), poll()]);
  finished = true;
  // Confirm what was read, so the dev bot doesn't get the lab's last presses. Ends the open poll as well.
  await call('getUpdates', {offset, timeout: 0}).catch(() => {});
}

async function main(): Promise<void> {
  const env = loadEnvFile();
  const config = loadConfig({root: env.root});
  const {telegramBotToken: token, ownerTelegramId: ownerId} = config;
  const log = (line: string): void => console.log(line);
  const refuse = (why: string): never => {
    console.error(`card lab: ${why}`);
    process.exit(1);
  };
  if (config.appEnv !== 'dev') return refuse(`dev only (APP_ENV=${config.appEnv})`);
  if (!token || !ownerId) return refuse('TELEGRAM_BOT_TOKEN and OWNER_TELEGRAM_ID must be set');
  // Dev and staging poll the same token: their /health answers while they run.
  for (const [name, port] of [
    ['the dev bot', config.healthPort],
    ['staging', 18091],
  ] as const) {
    const up = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(2_000),
    }).then(
      () => true,
      () => false,
    );
    if (up) return refuse(`${name} is running on this token (port ${port}); stop it first`);
  }
  const call = botApi(token);
  const me = (await call('getMe', {})) as {username: string};
  if (me.username === 'BoardlessBot') return refuse('this is the production bot');

  const file = join(config.dataDir, 'card-lab.json');
  mkdirSync(config.dataDir, {recursive: true});
  const lab = new CardLab({
    call,
    ownerId,
    log,
    save: (all) => writeFileSync(file, `${JSON.stringify(all, null, 1)}\n`),
  });
  log(`card lab on @${me.username}: send /lab from the owner's account. Results: ${file}`);

  await serve(call, lab, log);
  log('card lab: finished');
  process.exit(0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err: unknown) => {
    console.error(`card lab: ${err instanceof Error ? err.message : 'failed'}`);
    process.exit(1);
  });
}
