import type {UiButton, UiMessage} from '@boardless/engine';

/**
 * The callback data behind every button (03 §8): `<ns>:<table code>:<step>:<arg>`, e.g. `v:4821:37:1` (vote 1 at
 * step 37). Telegram allows 1–64 **bytes**; this grammar tops out at 56, all ASCII. A press is only ever trusted
 * after decoding: the code must be the presser's own table, the step the table's current one, and the arg one of the
 * options the presser is offered right now.
 */
export interface CallbackData {
  /** The namespace: the bot's own ({@link RESERVED_NS}) or a game prompt's. */
  ns: string;
  /** The table code; `0` for a button that belongs to no table (🎲 開新桌's page). */
  code: string;
  step: number;
  arg: string;
}

/**
 * Namespaces the bot keeps for itself: `h` table and host actions, `pk` the 👁 peek, `n` 🎲 開新桌's page, `l` the
 * `/lang` picker, `j` the public tables `/join` lists (the table's id in the step), `r` the `/rules` picker, `ad`
 * the owner's /admin, `nm` `/name`'s ✏️, `dv` the owner's dev tools (🧪, 🎭, 🛡️ — dev only, 16), `wp` 誰是臥底's
 * 👍/👎 for a game's word pair on its result (P6; the game's id in the step), `ai` the host's AI players (N6b:
 * 🤖 補到 N 人 and ⋯'s 🤖 page), `st` the start buttons (🎲 開新桌, 🌐 公開牌桌, 📖 怎麼玩: a command each), `rs` the
 * pages of a finished game's result (📜 復盤, its record, the way back; the game's id in the step), `wl` the owner's
 * answer to somebody who isn't let in (the list's page in the step, 0 under the message about one person).
 */
export const RESERVED_NS: readonly string[] = [
  'h',
  'pk',
  'n',
  'l',
  'j',
  'r',
  'ad',
  'nm',
  'dv',
  'wp',
  'ai',
  'st',
  'rs',
  'wl',
];

export const CALLBACK_MAX_BYTES = 64;

const NS = /^[a-z]{1,3}$/;
const CODE = /^\d{1,8}$/;
const ARG = /^[A-Za-z0-9_-]{0,32}$/;
const PATTERN = /^([a-z]{1,3}):(\d{1,8}):(\d{1,10}):([A-Za-z0-9_-]{0,32})$/;

export function encodeCallback(data: CallbackData): string {
  if (!NS.test(data.ns) || !CODE.test(data.code) || !ARG.test(data.arg)) {
    throw new Error(`invalid callback data ${JSON.stringify(data)}`);
  }
  if (!Number.isSafeInteger(data.step) || data.step < 0 || data.step > 9_999_999_999) {
    throw new Error(`invalid callback step ${data.step}`);
  }
  const encoded = `${data.ns}:${data.code}:${data.step}:${data.arg}`;
  // ASCII by construction, so characters are bytes; checked anyway, the limit is Telegram's.
  if (Buffer.byteLength(encoded) > CALLBACK_MAX_BYTES)
    throw new Error(`callback data too long: ${encoded}`);
  return encoded;
}

/** The parts of a button's data, or undefined for anything the bot didn't make (never trust a press blindly). */
export function decodeCallback(data: string): CallbackData | undefined {
  const m = PATTERN.exec(data);
  if (!m) return undefined;
  return {ns: m[1]!, code: m[2]!, step: Number(m[3]), arg: m[4]!};
}

/**
 * Turn a game prompt's `{option: arg}` buttons into step-checked callback data for one table and step. Every other
 * button is left as it is.
 */
export function bindOptions(
  message: UiMessage,
  target: {ns: string; code: string; step: number},
): UiMessage {
  if (!message.buttons) return message;
  const buttons = message.buttons.map((row) =>
    row.map((b): UiButton => {
      if (!('option' in b)) return b;
      const {option, ...rest} = b;
      return {
        ...(rest as {label: string; style?: UiButton['style']}),
        data: encodeCallback({...target, arg: option}),
      };
    }),
  );
  return {...message, buttons};
}

/** The same message without buttons: how a retired prompt or card is left behind. */
export function withoutButtons(message: UiMessage): UiMessage {
  const {buttons: _buttons, ...rest} = message;
  return rest;
}
