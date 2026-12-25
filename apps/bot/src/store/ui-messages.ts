import type Database from 'better-sqlite3';

/**
 * What a tracked message is: the lobby card, the pinned board, the role card, a prompt, or one of a game's status
 * sections (03 §8); for a game with a card (20261225's 03), its card and the table talk above it. A prompt's or a
 * section's key is in `prompt_key`.
 */
export type UiKind = 'lobby' | 'board' | 'role' | 'prompt' | 'section' | 'card' | 'talk';

/** A `ui_messages` row: one of the bot's messages that it edits later. */
export interface UiMessageRow {
  chat_id: number;
  message_id: number;
  table_id: number;
  game_id: number | null;
  seat_no: number | null;
  kind: UiKind;
  prompt_key: string | null;
  step: number | null;
  status: 'live' | 'retired';
  pinned: number;
  created_at: number;
  updated_at: number;
}

export interface NewUiMessage {
  chatId: number;
  messageId: number;
  tableId: number;
  gameId: number | null;
  seat: number | null;
  kind: UiKind;
  /** A prompt's or a section's key; null for the other kinds. */
  key: string | null;
  step: number | null;
  pinned: boolean;
}

/**
 * The `ui_messages` table: which message in which chat is the live lobby card, board, role card or prompt, so a
 * later edit, retirement or unpin finds it — after a restart too. At most one **live** row per (chat, table, kind,
 * key); the outbox keeps it so.
 */
export class UiMessageRepo {
  constructor(private readonly db: Database.Database) {}

  /** The live message of one slot: a chat's lobby card, board or role card at a table, or its prompt or section of `key`. */
  live(
    chatId: number,
    tableId: number,
    kind: UiKind,
    key: string | null = null,
  ): UiMessageRow | undefined {
    return this.db
      .prepare(
        `SELECT * FROM ui_messages
         WHERE chat_id = ? AND table_id = ? AND kind = ? AND prompt_key IS ? AND status = 'live'
         ORDER BY created_at DESC, message_id DESC LIMIT 1`,
      )
      .get(chatId, tableId, kind, key) as UiMessageRow | undefined;
  }

  /** Every live message of a table, or only those in one chat. */
  liveOfTable(tableId: number, chatId?: number): UiMessageRow[] {
    return (
      chatId === undefined
        ? this.db
            .prepare(
              "SELECT * FROM ui_messages WHERE table_id = ? AND status = 'live' ORDER BY chat_id, message_id",
            )
            .all(tableId)
        : this.db
            .prepare(
              "SELECT * FROM ui_messages WHERE table_id = ? AND chat_id = ? AND status = 'live' ORDER BY message_id",
            )
            .all(tableId, chatId)
    ) as UiMessageRow[];
  }

  /** Every pinned message of a table (to unpin them when it closes). */
  pinnedOfTable(tableId: number, chatId?: number): UiMessageRow[] {
    return (
      chatId === undefined
        ? this.db
            .prepare('SELECT * FROM ui_messages WHERE table_id = ? AND pinned = 1')
            .all(tableId)
        : this.db
            .prepare('SELECT * FROM ui_messages WHERE table_id = ? AND chat_id = ? AND pinned = 1')
            .all(tableId, chatId)
    ) as UiMessageRow[];
  }

  get(chatId: number, messageId: number): UiMessageRow | undefined {
    return this.db
      .prepare('SELECT * FROM ui_messages WHERE chat_id = ? AND message_id = ?')
      .get(chatId, messageId) as UiMessageRow | undefined;
  }

  /** A message just sent: it becomes the slot's live message. */
  record(msg: NewUiMessage, now: number): void {
    this.db
      .prepare(
        `INSERT INTO ui_messages (chat_id, message_id, table_id, game_id, seat_no, kind, prompt_key, step, status,
                                  pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?)`,
      )
      .run(
        msg.chatId,
        msg.messageId,
        msg.tableId,
        msg.gameId,
        msg.seat,
        msg.kind,
        msg.key,
        msg.step,
        msg.pinned ? 1 : 0,
        now,
        now,
      );
  }

  /** The message no longer is its slot's live one (edited into its outcome, replaced, or deleted). */
  retire(chatId: number, messageId: number, now: number): void {
    this.db
      .prepare(
        "UPDATE ui_messages SET status = 'retired', updated_at = ? WHERE chat_id = ? AND message_id = ?",
      )
      .run(now, chatId, messageId);
  }

  /** A live message was edited to show another step, game or seat. */
  update(
    chatId: number,
    messageId: number,
    fields: {step?: number | null; gameId?: number | null; seat?: number | null},
    now: number,
  ): void {
    const row = this.get(chatId, messageId);
    if (!row) return;
    this.db
      .prepare(
        'UPDATE ui_messages SET step = ?, game_id = ?, seat_no = ?, updated_at = ? WHERE chat_id = ? AND message_id = ?',
      )
      .run(
        fields.step === undefined ? row.step : fields.step,
        fields.gameId === undefined ? row.game_id : fields.gameId,
        fields.seat === undefined ? row.seat_no : fields.seat,
        now,
        chatId,
        messageId,
      );
  }

  setPinned(chatId: number, messageId: number, pinned: boolean, now: number): void {
    this.db
      .prepare(
        'UPDATE ui_messages SET pinned = ?, updated_at = ? WHERE chat_id = ? AND message_id = ?',
      )
      .run(pinned ? 1 : 0, now, chatId, messageId);
  }
}
