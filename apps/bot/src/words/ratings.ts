import type {Answer, Caller} from '../app/caller.js';
import {messages} from '../copy/i18n.js';
import {tableCopy} from '../tables/copy.js';
import type {TableServiceOptions} from '../tables/service.js';
import type {TableParts} from '../tables/shared.js';
import type {CallbackData} from '../transport/callback.js';

/** 👍 / 👎 on a result, and on the lobby card after it (07 §5.5): 誰是臥底's last pair, rated by those who played it. */
export class Ratings {
  constructor(private readonly rt: TableParts) {}

  private get o(): TableServiceOptions {
    return this.rt.o;
  }

  /**
   * 👍 / 👎 after a game (07 §5.5): the pair of the table's last game, rated by someone who played it —
   * answered by state (the game's id rides in the step); the same button again takes the rating back. Their card shows
   * ✓ on it; the pair is retired once the table's 👎 outweigh its 👍 (`WordPairs.rate`).
   */
  ratePair(caller: Caller, cb: CallbackData): Answer {
    const copy = tableCopy(caller.lang);
    const expired: Answer = {text: messages(caller.lang).buttonExpired()};
    const words = this.o.words;
    const seated = this.rt.seated(caller.user);
    if (!words || !seated || seated.table.code !== cb.code || seated.table.status !== 'finished') {
      return expired;
    }
    const game = this.o.store.games.latestOfTable(seated.table.id);
    const id = caller.user.telegram_id;
    if (
      !game ||
      game.id !== cb.step ||
      game.status !== 'finished' ||
      game.pair_id === null ||
      !this.o.store.games.players(game.id).some((p) => p.user_id === id)
    ) {
      return expired;
    }
    const wanted = cb.arg === 'u' ? 1 : cb.arg === 'd' ? -1 : undefined;
    if (wanted === undefined) return expired;
    const next = words.ratingOf(game.id, id) === wanted ? null : wanted;
    words.rate(game.id, id, next, this.rt.now());
    this.rt.service.refreshLobby(seated.table.id, {only: id});
    return {text: next === null ? copy.unrated() : copy.rated(next === 1)};
  }
}
