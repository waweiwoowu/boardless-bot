import type {Caller} from '../app/caller.js';
import {displayName} from '../store/users.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import type {TableParts} from './shared.js';
import type {TableServiceOptions} from './service.js';

const NICKNAME_MAX = 16;
/** What a nickname may hold: letters and marks of any script, digits, spaces, and - _ . · ・ ' (after NFKC). */
const NICKNAME = /^[\p{L}\p{M}\p{N} _\-.·・']+$/u;
/** After ✏️ 改名字, the next text is taken as the name for this long. */
const RENAME_MS = 5 * 60_000;

/** `/name` and ✏️ 改名字 (the friends' game, 2026-10-04): the name shown at tables, typed or after the button. */
export class Names {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /** Players who pressed ✏️ 改名字, and until when their next text is taken as the name (in memory). */
  private readonly renaming = new Map<number, number>();

  /** Text after ✏️ 改名字: the name, if the press is recent. True when the text was taken (as a name, or refused). */
  renameTyped(caller: Caller, text: string): boolean {
    const id = caller.user.telegram_id;
    const until = this.renaming.get(id);
    if (until === undefined) return false;
    this.renaming.delete(id);
    if (this.rt.now() > until) return false;
    // A refused name keeps the ✏️ wait, so the next try is just the name again.
    if (this.name(caller, text) === 'invalid') this.renaming.set(id, until);
    return true;
  }

  /**
   * `/name <nickname>`: the name shown at tables. `/name` alone shows the current one with ✏️ 改名字, after which
   * the next text is the name (the friends' game, 2026-10-04: people sent `/name`, then the name on its own).
   */
  name(caller: Caller, text: string): 'set' | 'invalid' | 'usage' {
    const copy = tableCopy(caller.lang);
    const name = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!name) {
      this.o.outbox.send(caller.user.telegram_id, {
        text: copy.nameUsage(displayName(caller.user)),
        buttons: [
          [
            {
              label: copy.renameButton(),
              data: encodeCallback({ns: 'nm', code: '0', step: 0, arg: 'edit'}),
            },
          ],
        ],
      });
      return 'usage';
    }
    // A name is at most 16 characters (code points) of letters, digits, spaces and a few marks — no "/" (a command
    // in disguise: "/name" and "/history" were taken as names), no "*", no emoji, no control characters.
    if ([...name].length > NICKNAME_MAX || !NICKNAME.test(name)) {
      this.rt.reply(caller, copy.nameInvalid(NICKNAME_MAX));
      return 'invalid';
    }
    this.renaming.delete(caller.user.telegram_id);
    this.o.store.users.setNickname(caller.user.telegram_id, name, this.rt.now());
    this.rt.reply(caller, copy.nameSet(name));
    const seated = this.rt.seated(caller.user);
    if (seated) this.rt.service.redraw(seated.table.id);
    return 'set';
  }

  /** ✏️ 改名字 pressed: the next text this player sends is the name, for a while (a command cancels it). */
  ask(caller: Caller): void {
    this.renaming.set(caller.user.telegram_id, this.rt.now() + RENAME_MS);
    this.rt.reply(caller, tableCopy(caller.lang).renameAsk(NICKNAME_MAX));
  }

  /** A command was sent instead of a name: the ✏️ press is forgotten. */
  forget(userId: number): void {
    this.renaming.delete(userId);
  }
}
