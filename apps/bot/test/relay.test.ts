import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';
import {PEOPLE, world, type Person, type World} from './helpers/world.js';

/**
 * Table talk at an online table (04 §8): text a seated player sends that the game doesn't read goes to the others,
 * silently, labelled with the sender's seat — never stored, never logged. In person, people talk out loud.
 */

const {ming, hua, wang} = PEOPLE;

/** A toy table hosted by 小明 with 阿華 and 小王 seated, switched to 線上 (or left in person). */
async function table(online: boolean): Promise<World> {
  const w = world({codes: ['4821']});
  await w.say(ming, '/new toy');
  if (online) {
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
  }
  await w.say(hua, '/join 4821');
  await w.say(wang, '/join 4821');
  return w;
}

const count = (w: World, who: Person) => w.transport.messages(who.id).length;

describe('table talk (04 §8)', () => {
  it('relays text at an online table to the others, silently, labelled with the seat', async () => {
    const w = await table(true);
    expect(w.pinned(hua)[0]).toContain(tableCopy('zh').onlineTalk());
    const before = count(w, hua);
    await w.say(hua, '大家好，準備好了嗎？');
    expect(w.transport.last(ming.id)!.message).toEqual({
      text: '💬 2 號 阿華：大家好，準備好了嗎？',
      silent: true,
    });
    expect(w.last(wang)).toBe('💬 2 號 阿華：大家好，準備好了嗎？');
    // Nothing comes back to the sender.
    expect(count(w, hua)).toBe(before);
  });

  it('says nothing to the others at an in-person table: the sender’s card comes back to the bottom', async () => {
    const w = await table(false);
    const others = count(w, ming);
    await w.say(hua, '大家好');
    expect(count(w, ming)).toBe(others);
    expect(w.last(hua)).toMatch(/^🧪 多數決（測試）｜桌號 4821\n/);
    expect(w.pinned(hua)).toHaveLength(1);
  });

  it('relays at most one message a second per player', async () => {
    const w = await table(true);
    await w.say(hua, '一');
    await w.say(hua, '二');
    expect(w.last(hua)).toBe('💬 慢一點：每秒最多轉傳一則。');
    expect(w.last(ming)).toBe('💬 2 號 阿華：一');
    w.scheduler.advance(1000);
    await w.say(hua, '三');
    expect(w.last(ming)).toBe('💬 2 號 阿華：三');
  });

  it('relays during a game what the game doesn’t read; a pick is still a pick', async () => {
    const w = await table(true);
    await w.say(ming, '/go');
    await w.say(hua, '我選 2 好了');
    // In the talk above the card, a line of one message.
    const talk = () => w.texts(ming).at(-2)!;
    expect(talk()).toBe('💬 打字大家都看得到\n\n— 第 1 輪 —\n2 阿華：我選 2 好了');
    // A bare "1" is a pick: the game reads it (the cards are edited), and nothing is relayed.
    const others = count(w, wang);
    await w.say(hua, '1');
    expect(count(w, wang)).toBe(others);
    expect(talk()).toBe('💬 打字大家都看得到\n\n— 第 1 輪 —\n2 阿華：我選 2 好了');
  });

  it('cuts a long message and never logs what was said', async () => {
    const w = await table(true);
    await w.say(hua, 'x'.repeat(800));
    expect(w.last(ming)).toBe(`💬 2 號 阿華：${'x'.repeat(500)}`);
    expect(w.logs.some((l) => l.includes('xxxx'))).toBe(false);
  });
});
