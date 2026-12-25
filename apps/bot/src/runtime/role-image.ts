import {existsSync} from 'node:fs';
import type {GameEvent, Lang} from '@boardless/engine';
import {pickPicture} from '../art/pictures.js';
import type {UserRow} from '../store/users.js';
import {tableCopy} from '../tables/copy.js';
import type {CallbackData} from '../transport/callback.js';
import type {Slot} from '../transport/outbox.js';
import {tableContext} from './context.js';
import type {LiveGame, RunnerOptions, Runtime} from './live.js';

/**
 * How long the 🖼 role picture stays in the chat. A photo spoiler, once tapped, stays open like a text one (the
 * friends' game), so the secret picture is deleted again after this long, or when the game ends.
 */
export const ROLE_IMAGE_MS = 15_000;

/**
 * 🖼, the role picture (20261012_role-images): which picture a seat was dealt, sending it blurred and protected, and
 * deleting it again — after {@link ROLE_IMAGE_MS}, at the game's end, or when the table moves on.
 */
export class RoleImages {
  constructor(private readonly rt: Runtime) {}

  private get o(): RunnerOptions {
    return this.rt.o;
  }

  /** The deletion timer of each chat's 🖼 role picture, while one is shown (in memory). */
  private readonly imageTimers = new Map<number, unknown>();

  /**
   * The role picture each seat was dealt, by game: seat → asset id (`roles/merlin`), folded from the start of the log
   * once per game and boot ({@link dealtOf}). The picking reads the deal, never the roles now (05 §5).
   */
  private readonly dealtArt = new Map<number, ReadonlyMap<number, string>>();

  /**
   * 🖼 on the role card (`pk:<code>:<step>:img`): the seat's role picture, blurred and protected, at the bottom of the
   * chat (above the card of a game that has one) — deleted again after {@link ROLE_IMAGE_MS} (a tapped photo spoiler
   * stays open) or when the game ends. A second press replaces it. Returns the toast, or undefined for a stale press.
   */
  roleImage(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    const seated = this.rt.seatOf(user, cb.code);
    if (!seated) return this.roleImageFinished(user, cb, lang);
    if (cb.step < seated.live.game.start_step) return undefined;
    const {live, seat} = seated;
    const copy = tableCopy(lang);
    const found = this.roleImageFile(live, seat);
    if (!found) return copy.noRoleImage();
    const ctx = tableContext(this.o.store, live.game.table_id, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.seat === seat);
    if (!a) return undefined;
    const seconds = Math.round(ROLE_IMAGE_MS / 1000);
    const slot = this.imageSlot(ctx.table.id, a.chatId);
    this.o.outbox.show(
      slot,
      {
        text: tableCopy(a.lang).roleImageCaption(seconds),
        photo: {asset: found.asset, file: found.file, spoiler: true},
        protect: true,
        silent: true,
      },
      {track: this.rt.track(live, a, ctx.table.step), fresh: true, previous: 'delete'},
    );
    this.o.scheduler.clearTimeout(this.imageTimers.get(a.chatId));
    this.imageTimers.set(
      a.chatId,
      this.o.scheduler.setTimeout(() => {
        this.imageTimers.delete(a.chatId);
        this.o.outbox.remove(slot);
      }, ROLE_IMAGE_MS),
    );
    return copy.roleImageSent(seconds, this.rt.card.on(live) && !this.rt.intro.held(live, a));
  }

  /**
   * 🖼 after the end (the owner's live check of role pictures, 2026-10-13: it said "已過期" the moment the game ended,
   * while 👁 kept answering): the finished game's picture of the seat's role — the same draw as during the game — still
   * blurred and protected, but **kept**: the roles are out once the game is over, so it isn't deleted after
   * {@link ROLE_IMAGE_MS}, only when the table's next game starts or the table closes (`flushOutro`). Until then,
   * like 👁 (the runner's `peekFinished`); a game ended early has an expired 🖼, as its 👁.
   */
  private roleImageFinished(user: UserRow, cb: CallbackData, lang: Lang): string | undefined {
    if (user.active_table_id === null) return undefined;
    const table = this.o.store.tables.get(user.active_table_id);
    if (!table || table.code !== cb.code || this.rt.byTable.has(table.id)) return undefined;
    const last = this.rt.recovery.lastFinished(table.id);
    if (!last || cb.step < last.game.start_step) return undefined;
    const played = this.o.store.games
      .players(last.game.id)
      .find((p) => p.user_id === user.telegram_id);
    if (!played) return undefined;
    const ctx = tableContext(this.o.store, table.id, this.o.defaultLang);
    const a = ctx.audience.find((x) => x.chatId === user.telegram_id);
    if (!a) return undefined;
    const game: LiveGame = {
      game: last.game,
      def: last.def,
      state: last.state,
      seq: 0,
      phase: last.def.module.phase(last.state),
    };
    const found = this.roleImageFile(game, played.seat_no, false);
    if (!found) return tableCopy(lang).noRoleImage();
    this.o.scheduler.clearTimeout(this.imageTimers.get(a.chatId));
    this.imageTimers.delete(a.chatId);
    this.o.outbox.show(
      this.imageSlot(table.id, a.chatId),
      {
        text: tableCopy(a.lang).roleImageCaptionKept(),
        photo: {asset: found.asset, file: found.file, spoiler: true},
        protect: true,
        silent: true,
      },
      {
        track: {gameId: last.game.id, seat: played.seat_no, step: table.step},
        fresh: true,
        previous: 'delete',
      },
    );
    return tableCopy(lang).roleImageKept();
  }

  /** The asset id of the picture for this seat's role now (`roles/merlin`), if the game names one. */
  private roleAsset(live: LiveGame, seat: number): string | undefined {
    return live.def.ui.roleImage?.(live.def.module.view(live.state, {seat}));
  }

  /** Whether this seat's role has a picture: one under `ART_DIR`, or its placeholder. */
  hasRoleImage(live: LiveGame, seat: number): boolean {
    const asset = this.roleAsset(live, seat);
    return asset !== undefined && (this.o.assets?.has(live.def.module.id, asset) ?? false);
  }

  /**
   * The seat's role picture (20261012_role-images 05): one of its role's pictures under `ART_DIR`, drawn from the
   * game's seed over the roles dealt ({@link pickPicture}) — the same at every press and after a restart, different for
   * seats that share a role while the pool lasts — else the role's placeholder. **Never logged:** a picture's path
   * holds its role. A picture gone from disk since the boot gives the placeholder (a failed upload's log line would
   * name its path).
   */
  private roleImageFile(
    live: LiveGame,
    seat: number,
    keep = true,
  ): {asset: string; file: string} | undefined {
    const asset = this.roleAsset(live, seat);
    const {assets} = this.o;
    if (asset === undefined || !assets) return undefined;
    const game = live.def.module.id;
    const drawn = pickPicture({
      seed: live.game.seed,
      game,
      seat,
      dealt: this.dealtOf(live, keep),
      now: asset,
      pool: assets.pool(game, asset),
    });
    const file = drawn !== undefined && existsSync(drawn) ? drawn : assets.file(game, asset);
    return file === undefined ? undefined : {asset, file};
  }

  /**
   * The picture each seat was dealt: the first role its view named, folded from the start of the log until every seat
   * has one (the deal is the log's first event) — so a role that changes later moves nobody else's picture (05 §5).
   * Once per game and boot; a finished game's (`keep` false: 🖼 after the end) isn't kept.
   */
  private dealtOf(live: LiveGame, keep = true): ReadonlyMap<number, string> {
    const known = this.dealtArt.get(live.game.id);
    if (known) return known;
    const {module, ui} = live.def;
    const dealt = new Map<number, string>();
    let state = module.initial();
    for (const row of this.o.store.games.events(live.game.id)) {
      state = module.evolve(state, JSON.parse(row.payload_json) as GameEvent);
      for (let seat = 1; seat <= live.game.player_count; seat++) {
        if (dealt.has(seat)) continue;
        let asset: string | undefined;
        try {
          asset = ui.roleImage?.(module.view(state, {seat}));
        } catch {
          // A state between two of the deal's events may not have a view yet: no role shown so far.
        }
        if (asset !== undefined) dealt.set(seat, asset);
      }
      if (dealt.size === live.game.player_count) break;
    }
    if (keep) this.dealtArt.set(live.game.id, dealt);
    return dealt;
  }

  /** The role picture's slot: tracked, so it can be deleted (a section slot nothing else draws into). */
  private imageSlot(tableId: number, chatId: number): Slot {
    return {chatId, tableId, kind: 'section', key: 'role-image'};
  }

  /** A shown role picture goes now (the game ended, a restart left one behind). */
  dropImage(tableId: number, chatId: number): void {
    this.o.scheduler.clearTimeout(this.imageTimers.get(chatId));
    this.imageTimers.delete(chatId);
    this.o.outbox.remove(this.imageSlot(tableId, chatId));
  }

  /** A game is over: its dealt pictures are forgotten (a finished game's are folded again for 🖼 after the end). */
  forget(gameId: number): void {
    this.dealtArt.delete(gameId);
  }

  /** Every deletion timer stops (shutdown, or a test's simulated restart). */
  stop(): void {
    for (const timer of this.imageTimers.values()) this.o.scheduler.clearTimeout(timer);
    this.imageTimers.clear();
  }
}
