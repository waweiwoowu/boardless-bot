import {describe, expect, it} from 'vitest';
import {
  aroundTable,
  nextAround,
  passTurn,
  speakerOf,
  speechTalk,
  startTurns,
  turnDeadline,
  turnsDone,
  upcoming,
} from '../src/speech.js';

describe('speech turns (06 §5, 07 §4)', () => {
  it('goes round the table clockwise from a seat, wrapping, leaving out who does not speak', () => {
    expect(aroundTable(9, 4)).toEqual([4, 5, 6, 7, 8, 9, 1, 2, 3]);
    expect(aroundTable(9, 4, (s) => s !== 6 && s !== 1)).toEqual([4, 5, 7, 8, 9, 2, 3]);
    expect(aroundTable(5, 2, () => true, 'counterclockwise')).toEqual([2, 1, 5, 4, 3]);
    expect(aroundTable(5, 1, () => false)).toEqual([]);
  });

  it('finds the next seat after one, clockwise, skipping the ones left out', () => {
    expect(nextAround(9, 3)).toBe(4);
    expect(nextAround(9, 9)).toBe(1);
    expect(nextAround(9, 3, (s) => s !== 4 && s !== 5)).toBe(6);
    // Never the seat itself, and nothing when no other seat is kept.
    expect(nextAround(5, 2, (s) => s === 2)).toBeUndefined();
  });

  it('passes the turn speaker by speaker, each turn timed from its own start', () => {
    let turns = startTurns([4, 5, 7], 1000);
    expect(speakerOf(turns)).toBe(4);
    expect(upcoming(turns)).toEqual([5, 7]);
    expect(turnDeadline(turns, 'speech', 90, 'end')).toEqual({
      key: 'speech',
      at: 91_000,
      action: 'end',
    });
    turns = passTurn(turns, 5000);
    expect(speakerOf(turns)).toBe(5);
    expect(turnDeadline(turns, 'speech', 90, 'end', {remind: true})).toEqual({
      key: 'speech',
      at: 95_000,
      from: 5000,
      action: 'end',
    });
    turns = passTurn(passTurn(turns, 6000), 7000);
    expect(turnsDone(turns)).toBe(true);
    expect(speakerOf(turns)).toBeNull();
    expect(turnDeadline(turns, 'speech', 90, 'end')).toBeUndefined();
    // Passing an over round changes nothing.
    expect(passTurn(turns, 8000).at).toBe(3);
  });

  it('lets only the speaker be heard, by everyone else', () => {
    const turns = startTurns([2, 3], 0);
    expect(speechTalk(turns, 2, [1, 2, 3, 4])).toEqual({channel: 'speech', to: [1, 3, 4]});
    expect(speechTalk(turns, 3, [1, 2, 3, 4])).toBeNull();
  });
});
