import type Database from 'better-sqlite3';

export type SeatKind = 'human' | 'fake';
export type SeatStatus = 'active' | 'left' | 'unreachable';

/** A `seats` row (08 §2). */
export interface SeatRow {
  table_id: number;
  seat_no: number;
  /** NULL for a fake player (dev only). */
  user_id: number | null;
  kind: SeatKind;
  fake_name: string | null;
  status: SeatStatus;
  joined_at: number;
  left_at: number | null;
}

/**
 * The `seats` table. Seat numbers are 1…N with no gaps: in a lobby a seat that empties is deleted and the seats
 * after it move down (`remove`); the host's arrangement renumbers them all (`arrange`). During a game the numbers
 * are frozen — a seat is marked left or unreachable instead.
 */
export class SeatRepo {
  constructor(private readonly db: Database.Database) {}

  /** The table's seats in seat order. */
  list(tableId: number): SeatRow[] {
    return this.db
      .prepare('SELECT * FROM seats WHERE table_id = ? ORDER BY seat_no')
      .all(tableId) as SeatRow[];
  }

  get(tableId: number, seatNo: number): SeatRow | undefined {
    return this.db
      .prepare('SELECT * FROM seats WHERE table_id = ? AND seat_no = ?')
      .get(tableId, seatNo) as SeatRow | undefined;
  }

  /** The user's seat at this table. */
  ofUser(tableId: number, userId: number): SeatRow | undefined {
    return this.db
      .prepare('SELECT * FROM seats WHERE table_id = ? AND user_id = ?')
      .get(tableId, userId) as SeatRow | undefined;
  }

  /** Seat a user in the next free number. */
  addHuman(tableId: number, userId: number, now: number): SeatRow {
    return this.add(tableId, {userId, kind: 'human', fakeName: null}, now);
  }

  /** Seat a dev-only fake player. */
  addFake(tableId: number, name: string, now: number): SeatRow {
    return this.add(tableId, {userId: null, kind: 'fake', fakeName: name}, now);
  }

  /** Empty a lobby seat: the row goes, and the seats after it move down one, so numbers stay 1…N. */
  remove(tableId: number, seatNo: number): void {
    this.db.prepare('DELETE FROM seats WHERE table_id = ? AND seat_no = ?').run(tableId, seatNo);
    // Through negative numbers, so no step of the shift collides with a seat that hasn't moved yet.
    this.db
      .prepare('UPDATE seats SET seat_no = -seat_no WHERE table_id = ? AND seat_no > ?')
      .run(tableId, seatNo);
    this.db
      .prepare('UPDATE seats SET seat_no = -seat_no - 1 WHERE table_id = ? AND seat_no < 0')
      .run(tableId);
  }

  /**
   * Renumber every seat: `order` lists the current seat numbers in their new order (the host's clockwise taps, or a
   * shuffle), so `order[0]` becomes seat 1. It must name each seat exactly once.
   */
  arrange(tableId: number, order: readonly number[]): void {
    const current = this.list(tableId).map((s) => s.seat_no);
    const sorted = [...order].sort((a, b) => a - b);
    if (sorted.length !== current.length || sorted.some((n, i) => n !== current[i])) {
      throw new Error(
        `arrange: ${JSON.stringify(order)} is not an order of seats ${JSON.stringify(current)}`,
      );
    }
    const move = this.db.prepare('UPDATE seats SET seat_no = ? WHERE table_id = ? AND seat_no = ?');
    order.forEach((from, i) => move.run(-(i + 1), tableId, from));
    this.db
      .prepare('UPDATE seats SET seat_no = -seat_no WHERE table_id = ? AND seat_no < 0')
      .run(tableId);
  }

  setStatus(tableId: number, seatNo: number, status: SeatStatus, now: number): void {
    this.db
      .prepare(
        `UPDATE seats SET status = ?, left_at = CASE WHEN ? = 'left' THEN ? ELSE left_at END
         WHERE table_id = ? AND seat_no = ?`,
      )
      .run(status, status, now, tableId, seatNo);
  }

  /** Swap who sits in two seats (the dev tools' `/dev as`): the occupants move, the seat numbers stay. */
  swapOccupants(tableId: number, a: number, b: number): void {
    const sa = this.get(tableId, a);
    const sb = this.get(tableId, b);
    if (!sa || !sb) throw new Error(`swapOccupants: no seat ${sa ? b : a} at table ${tableId}`);
    const put = this.db.prepare(
      'UPDATE seats SET user_id = ?, kind = ?, fake_name = ?, status = ? WHERE table_id = ? AND seat_no = ?',
    );
    put.run(sb.user_id, sb.kind, sb.fake_name, sb.status, tableId, a);
    put.run(sa.user_id, sa.kind, sa.fake_name, sa.status, tableId, b);
  }

  private add(
    tableId: number,
    who: {userId: number | null; kind: SeatKind; fakeName: string | null},
    now: number,
  ): SeatRow {
    return this.db
      .prepare(
        `INSERT INTO seats (table_id, seat_no, user_id, kind, fake_name, status, joined_at)
         VALUES (?, (SELECT coalesce(max(seat_no), 0) + 1 FROM seats WHERE table_id = ?), ?, ?, ?, 'active', ?)
         RETURNING *`,
      )
      .get(tableId, tableId, who.userId, who.kind, who.fakeName, now) as SeatRow;
  }
}
