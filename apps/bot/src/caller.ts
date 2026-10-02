import type {Lang} from '@boardless/engine';
import type {UserRow} from './store/users.js';

/**
 * Who sent an update, worked out once per update (by the Telegram middleware, or the console) for everything after
 * it. Identity is always the Telegram id (`user.telegram_id`), never a typed name (03 §10).
 */
export interface Caller {
  user: UserRow;
  lang: Lang;
  /** `OWNER_TELEGRAM_ID`: the ops commands. */
  owner: boolean;
}

/** A button press's answer: a short toast, or a popup (`alert`) the user dismisses; nothing just stops the spinner. */
export interface Answer {
  text?: string;
  alert?: boolean;
}
