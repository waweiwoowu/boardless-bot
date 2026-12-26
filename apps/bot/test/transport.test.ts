import type {UiMessage} from '@boardless/engine';
import {afterEach, describe, expect, it} from 'vitest';
import {openStore, type Store} from '../src/store/database.js';
import {
  bindOptions,
  CALLBACK_MAX_BYTES,
  decodeCallback,
  encodeCallback,
  withoutButtons,
} from '../src/transport/callback.js';
import {MemoryTransport} from '../src/transport/memory.js';
import {Outbox, type Slot} from '../src/transport/outbox.js';
import {TransportError, type Transport} from '../src/transport/transport.js';

describe('the callback codec (03 §8)', () => {
  it('round-trips <ns>:<code>:<step>:<arg>', () => {
    const data = {ns: 'v', code: '4821', step: 37, arg: '1'};
    expect(encodeCallback(data)).toBe('v:4821:37:1');
    expect(decodeCallback('v:4821:37:1')).toEqual(data);
    expect(decodeCallback('pk:4821:52:')).toEqual({ns: 'pk', code: '4821', step: 52, arg: ''});
  });

  it('never exceeds 64 bytes, even with every part at its longest', () => {
    const longest = encodeCallback({
      ns: 'abc',
      code: '99999999',
      step: 9_999_999_999,
      arg: 'x'.repeat(32),
    });
    expect(Buffer.byteLength(longest)).toBeLessThanOrEqual(CALLBACK_MAX_BYTES);
  });

  it('refuses to encode what it could not decode', () => {
    expect(() => encodeCallback({ns: 'V', code: '4821', step: 1, arg: ''})).toThrow();
    expect(() => encodeCallback({ns: 'v', code: '48a1', step: 1, arg: ''})).toThrow();
    expect(() => encodeCallback({ns: 'v', code: '4821', step: -1, arg: ''})).toThrow();
    expect(() => encodeCallback({ns: 'v', code: '4821', step: 1, arg: 'a:b'})).toThrow();
    expect(() => encodeCallback({ns: 'v', code: '4821', step: 1, arg: 'x'.repeat(33)})).toThrow();
  });

  it('decodes nothing it did not make', () => {
    for (const data of [
      '',
      'x',
      'v:4821:37',
      'v:4821:x:1',
      'cfm:abc:ok',
      'v:4821:37:1:2',
      'vvvv:1:1:1',
    ]) {
      expect(decodeCallback(data), data).toBeUndefined();
    }
  });

  it('binds a prompt’s option buttons to a table and step, leaving the rest alone', () => {
    const msg: UiMessage = {
      text: 'pick',
      buttons: [
        [
          {label: '1', option: '1', style: 'success'},
          {label: 'copy', copyText: 'x'},
        ],
      ],
    };
    expect(bindOptions(msg, {ns: 'v', code: '4821', step: 7}).buttons).toEqual([
      [
        {label: '1', style: 'success', data: 'v:4821:7:1'},
        {label: 'copy', copyText: 'x'},
      ],
    ]);
    expect(withoutButtons(msg)).toEqual({text: 'pick'});
  });
});

// --- the outbox ----------------------------------------------------------------------------------------------

const stores: Store[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** An outbox over the memory transport, with a hand-driven clock: `sleep` moves time instead of waiting. */
function setup(opts: {maxCallsPerSec?: number; attach?: boolean} = {}) {
  const store = openStore(':memory:');
  stores.push(store);
  store.users.seen({telegramId: 100, firstName: 'Amy'}, 1);
  const table = store.tables.create(
    {code: '4821', gameType: 'toy', mode: 'in_person', hostUserId: 100, settingsJson: '{}'},
    1,
  );
  const transport = new MemoryTransport();
  const logs: string[] = [];
  const blocked: number[] = [];
  let clock = 0;
  const outbox = new Outbox({
    ui: store.ui,
    log: (line) => logs.push(line),
    maxCallsPerSec: opts.maxCallsPerSec ?? 1000,
    onBlocked: (chatId) => blocked.push(chatId),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  if (opts.attach !== false) outbox.attach(transport);
  const slot = (chatId: number, kind: Slot['kind'], key?: string): Slot => ({
    chatId,
    tableId: table.id,
    kind,
    ...(key ? {key} : {}),
  });
  const track = {gameId: null, seat: 1, step: 3};
  return {store, table, transport, outbox, logs, blocked, slot, track, clock: () => clock};
}

const texts = (t: MemoryTransport, chatId: number) => t.messages(chatId).map((m) => m.message.text);

describe('Outbox', () => {
  it('delivers a chat’s messages in the order they were enqueued', async () => {
    const t = setup();
    for (const text of ['a', 'b', 'c']) t.outbox.send(100, {text});
    t.outbox.send(200, {text: 'z'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['a', 'b', 'c']);
    expect(texts(t.transport, 200)).toEqual(['z']);
  });

  it('sends a slot once, then edits it in place, and skips an edit that changes nothing', async () => {
    const t = setup();
    const board = t.slot(100, 'board');
    t.outbox.show(board, {text: 'v1'}, {track: t.track});
    await t.outbox.drain();
    t.outbox.show(board, {text: 'v2'}, {track: {...t.track, step: 4}});
    await t.outbox.drain();
    t.outbox.show(board, {text: 'v2'}, {track: t.track});
    await t.outbox.drain();
    expect(t.transport.calls.map((c) => c.method)).toEqual(['send', 'edit']);
    expect(texts(t.transport, 100)).toEqual(['v2']);
    const row = t.store.ui.live(100, t.table.id, 'board');
    expect(row).toMatchObject({message_id: t.transport.last(100)!.id, seat_no: 1, step: 4});
  });

  it('coalesces edits still waiting: the latest content wins, one call', async () => {
    const t = setup({attach: false});
    const board = t.slot(100, 'board');
    t.outbox.show(board, {text: 'v1'}, {track: t.track});
    t.outbox.show(board, {text: 'v2'}, {track: t.track});
    t.outbox.send(100, {text: 'news'});
    t.outbox.show(board, {text: 'v3'}, {track: t.track});
    expect(t.outbox.stats().queued).toBe(2);
    t.outbox.attach(t.transport);
    await t.outbox.drain();
    expect(t.transport.calls.map((c) => [c.method, c.message?.text])).toEqual([
      ['send', 'v3'],
      ['send', 'news'],
    ]);
  });

  it('sends a fresh message at the bottom, pins it, and deletes or unpins the old one', async () => {
    const t = setup();
    const lobby = t.slot(100, 'lobby');
    t.outbox.show(lobby, {text: 'lobby 1'}, {track: t.track, pin: true});
    await t.outbox.drain();
    const first = t.transport.last(100)!;
    expect(first.pinned).toBe(true);
    t.outbox.show(
      lobby,
      {text: 'lobby 2'},
      {track: t.track, fresh: true, pin: true, previous: 'delete'},
    );
    await t.outbox.drain();
    expect(t.transport.get(100, first.id)?.deleted).toBe(true);
    expect(t.transport.pinned(100).map((m) => m.message.text)).toEqual(['lobby 2']);

    const board = t.slot(100, 'board');
    t.outbox.show(board, {text: 'game 1'}, {track: t.track, pin: true});
    t.outbox.show(board, {text: 'game 2'}, {track: t.track, fresh: true, pin: true});
    await t.outbox.drain();
    // The old board keeps its last state, unpinned.
    expect(texts(t.transport, 100)).toEqual(['lobby 2', 'game 1', 'game 2']);
    expect(t.transport.pinned(100).map((m) => m.message.text)).toEqual(['lobby 2', 'game 2']);
  });

  it('retires a prompt: edited into its outcome without buttons, no longer live', async () => {
    const t = setup();
    const vote = t.slot(100, 'prompt', 'vote');
    t.outbox.show(
      vote,
      {text: 'pick', buttons: [[{label: '1', data: 'v:4821:3:1'}]]},
      {track: t.track},
    );
    await t.outbox.drain();
    t.outbox.retire(vote, {text: 'you picked 1', buttons: [[{label: 'x', data: 'y:1:1:1'}]]});
    await t.outbox.drain();
    expect(t.transport.last(100)?.message).toEqual({text: 'you picked 1'});
    expect(t.store.ui.live(100, t.table.id, 'prompt', 'vote')).toBeUndefined();
    t.outbox.retire(vote, {text: 'again'}); // nothing live: nothing to do
    await t.outbox.drain();
    expect(t.transport.calls.filter((c) => c.method === 'edit')).toHaveLength(1);
  });

  it('removes a prompt: deleted, no longer live, and the next one starts afresh', async () => {
    const t = setup();
    const quest = t.slot(100, 'prompt', 'quest');
    t.outbox.show(quest, {text: 'play'}, {track: t.track});
    await t.outbox.drain();
    const first = t.transport.last(100)!;
    t.outbox.remove(quest);
    t.outbox.show(quest, {text: 'play again'}, {track: t.track});
    await t.outbox.drain();
    expect(t.transport.get(100, first.id)?.deleted).toBe(true);
    expect(texts(t.transport, 100)).toEqual(['play again']);
    t.outbox.remove(quest);
    t.outbox.remove(quest); // nothing live: nothing to do
    await t.outbox.drain();
    expect(t.transport.calls.map((c) => c.method)).toEqual(['send', 'delete', 'send', 'delete']);
    expect(t.store.ui.live(100, t.table.id, 'prompt', 'quest')).toBeUndefined();
  });

  it('sweeps a table out of a chat: lobby and prompts edited, the board left as it was, all unpinned', async () => {
    const t = setup();
    t.outbox.show(t.slot(100, 'lobby'), {text: 'lobby'}, {track: t.track, pin: true});
    t.outbox.show(t.slot(100, 'board'), {text: 'board'}, {track: t.track, pin: true});
    t.outbox.show(t.slot(100, 'prompt', 'vote'), {text: 'vote'}, {track: t.track});
    const buttons = [[{label: '✅', data: 'v:4821:3:1'}]];
    t.outbox.sweep(100, t.table.id, {
      lobby: {text: '🏁 closed', buttons},
      prompt: {text: '⌛ over'},
    });
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['🏁 closed', 'board', '⌛ over']);
    expect(t.transport.messages(100).some((m) => m.message.buttons)).toBe(false);
    expect(t.transport.pinned(100)).toEqual([]);
    expect(t.store.ui.liveOfTable(t.table.id)).toEqual([]);
    expect(t.store.ui.pinnedOfTable(t.table.id)).toEqual([]);
  });

  it('sends a fresh message when the one to edit is gone', async () => {
    const t = setup();
    const board = t.slot(100, 'board');
    t.outbox.show(board, {text: 'v1'}, {track: t.track});
    await t.outbox.drain();
    await t.transport.delete(100, t.transport.last(100)!.id); // the user deleted it
    t.outbox.show(board, {text: 'v2'}, {track: t.track});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['v2']);
    expect(t.store.ui.live(100, t.table.id, 'board')?.message_id).toBe(t.transport.last(100)!.id);
  });

  it('on a 403 reports the chat once and drops its queue, other chats unaffected', async () => {
    const t = setup({attach: false});
    t.transport.fail = ({chatId}) => (chatId === 100 ? 'blocked' : undefined);
    t.outbox.send(100, {text: 'a'});
    t.outbox.send(100, {text: 'b'});
    t.outbox.send(200, {text: 'z'});
    t.outbox.attach(t.transport);
    await t.outbox.drain();
    expect(t.blocked).toEqual([100]);
    expect(texts(t.transport, 200)).toEqual(['z']);
    expect(t.outbox.stats()).toMatchObject({failed: 1, dropped: 1, queued: 0});
    expect(t.logs).toEqual([expect.stringMatching(/^\[outbox\] 100 send failed \(blocked\)/)]);
  });

  it('retries a network error with backoff, then drops the op with a log line', async () => {
    const t = setup();
    let failures = 2;
    t.transport.fail = () => (failures-- > 0 ? 'network' : undefined);
    t.outbox.send(100, {text: 'eventually'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['eventually']);
    expect(t.clock()).toBeGreaterThanOrEqual(1000 + 2000);

    t.transport.fail = () => 'network';
    t.outbox.send(100, {text: 'never'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['eventually']);
    expect(t.logs.at(-1)).toMatch(/send failed \(network\)/);
  });

  it('paces calls globally: n calls take at least (n − 1)/rate seconds', async () => {
    const t = setup({maxCallsPerSec: 10});
    for (let chat = 1; chat <= 5; chat++) t.outbox.send(chat, {text: `hi ${chat}`});
    await t.outbox.drain();
    expect(t.transport.calls).toHaveLength(5);
    expect(t.clock()).toBeGreaterThanOrEqual(400);
  });

  it('keeps other chats moving while one chat waits on a slow call', async () => {
    const t = setup();
    let release!: () => void;
    const slow: Transport = {
      ...t.transport,
      send: (chatId, message) =>
        chatId === 100
          ? new Promise<number>((resolve) => {
              release = () => void t.transport.send(chatId, message).then(resolve);
            })
          : t.transport.send(chatId, message),
      edit: (...a) => t.transport.edit(...a),
      delete: (...a) => t.transport.delete(...a),
      pin: (...a) => t.transport.pin(...a),
      unpin: (...a) => t.transport.unpin(...a),
    };
    t.outbox.attach(slow);
    t.outbox.send(100, {text: 'slow'});
    t.outbox.send(200, {text: 'fast'});
    await new Promise((r) => setTimeout(r, 0));
    expect(texts(t.transport, 200)).toEqual(['fast']);
    expect(texts(t.transport, 100)).toEqual([]);
    release();
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['slow']);
  });

  it('treats an edit that changes nothing as done', async () => {
    const t = setup();
    t.outbox.send(100, {text: 'x'});
    await t.outbox.drain();
    t.outbox.edit(100, t.transport.last(100)!.id, {text: 'x'});
    await t.outbox.drain();
    expect(t.logs).toEqual([]);
    expect(t.transport.calls.map((c) => c.method)).toEqual(['send']);
  });

  it('turns an unexpected error into one log line and moves on', async () => {
    const t = setup();
    const broken: Transport = {
      ...t.transport,
      send: () => Promise.reject(new TransportError('failed', 'Bad Request: chat not found')),
      edit: (...a) => t.transport.edit(...a),
      delete: (...a) => t.transport.delete(...a),
      pin: (...a) => t.transport.pin(...a),
      unpin: (...a) => t.transport.unpin(...a),
    };
    t.outbox.attach(broken);
    t.outbox.send(100, {text: 'x'});
    await t.outbox.drain();
    expect(t.logs).toEqual(['[outbox] 100 send failed (failed): Bad Request: chat not found']);
    expect(t.blocked).toEqual([]);
  });

  it("never names a prompt's key in a failure line: some prompts go to one role only (P7.6)", async () => {
    const t = setup();
    const broken: Transport = {
      send: () => Promise.reject(new TransportError('failed', 'Bad Request: chat not found')),
      edit: (...a) => t.transport.edit(...a),
      delete: (...a) => t.transport.delete(...a),
      pin: (...a) => t.transport.pin(...a),
      unpin: (...a) => t.transport.unpin(...a),
    };
    t.outbox.attach(broken);
    t.outbox.show(t.slot(100, 'prompt', 'assassin'), {text: 'x'}, {track: t.track});
    t.outbox.show(t.slot(100, 'section', 'vote'), {text: 'y'}, {track: t.track});
    await t.outbox.drain();
    expect(t.logs).toEqual([
      '[outbox] 100 show prompt failed (failed): Bad Request: chat not found',
      '[outbox] 100 show section:vote failed (failed): Bad Request: chat not found',
    ]);
  });
});

describe('Outbox: the card and the talk (20261225’s 03)', () => {
  const card = (text: string, silent = true): UiMessage => ({
    text,
    ...(silent ? {silent} : {}),
    buttons: [[{label: '✅', data: 'v:4821:3:1'}]],
  });
  const calls = (t: ReturnType<typeof setup>) =>
    t.transport.calls.map((c) => `${c.method} ${c.message?.text ?? '-'}`.trim());
  /** A chat with a talk and the card under it. */
  async function table(opts: {maxCallsPerSec?: number} = {}) {
    const t = setup(opts);
    const show = (kind: 'card' | 'talk', message: UiMessage, how = {}) =>
      t.outbox.show(t.slot(100, kind), message, {track: t.track, ...how});
    show('talk', {text: 'talk', silent: true}, {fresh: true});
    show('card', card('one'), {fresh: true});
    await t.outbox.drain();
    t.transport.calls.length = 0;
    return {...t, show};
  }

  it('edits the card in place, and skips an edit that changes nothing it shows', async () => {
    const t = await table();
    t.show('card', card('two'));
    await t.outbox.drain();
    t.show('card', card('two', false));
    await t.outbox.drain();
    expect(calls(t)).toEqual(['edit two']);
    expect(texts(t.transport, 100)).toEqual(['talk', 'two']);
  });

  it('skips an edit that changes nothing by the time it is due', async () => {
    const t = await table();
    // Every call tried: the memory transport lists only those that went through.
    const tried = async (what: () => void) => {
      const before = t.outbox.stats().calls;
      what();
      await t.outbox.drain();
      return t.outbox.stats().calls - before;
    };
    // Somebody votes while the card is on its way under a role picture (the owner's game, 2026-12-26).
    t.transport.onCall = (call) => {
      if (call.message?.text === 'one') t.show('card', card('one'), {pace: true});
    };
    expect(await tried(() => t.outbox.send(100, {text: 'a picture'}))).toBe(3);
    expect(calls(t)).toEqual(['send a picture', 'delete -', 'send one']);
    t.transport.onCall = undefined;
    // A change taken back before its edit went out: the card's, the talk's, another slot's.
    const lobby = (text: string) => t.outbox.show(t.slot(100, 'lobby'), {text}, {track: t.track});
    lobby('lobby');
    await t.outbox.drain();
    const back = await tried(() => {
      t.outbox.edit(100, t.transport.messages(100)[1]!.id, {text: 'the picture'});
      t.show('card', card('two'));
      t.show('card', card('one'));
      t.show('talk', {text: 'a line', silent: true});
      t.show('talk', {text: 'talk', silent: true});
      lobby('three join');
      lobby('lobby');
    });
    expect(back).toBe(1);
    // The next real change is made.
    expect(await tried(() => t.show('card', card('two')))).toBe(1);
    expect(texts(t.transport, 100)).toEqual(['talk', 'the picture', 'lobby', 'two']);
  });

  it('a new question: the old card goes first, then the new one comes, with its buzz', async () => {
    const t = await table();
    t.show('card', card('two', false), {fresh: true});
    await t.outbox.drain();
    expect(calls(t)).toEqual(['delete -', 'send two']);
    expect(t.transport.last(100)!.message.silent).toBeUndefined();
    expect(t.store.ui.liveOfTable(t.table.id, 100).map((r) => r.kind)).toEqual(['talk', 'card']);
  });

  it('whatever lands under the card, the card comes again below it, without a sound', async () => {
    const t = await table();
    t.show('card', card('a question', false), {fresh: true});
    await t.outbox.drain();
    t.outbox.send(100, {text: 'the rules'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'the rules', 'a question']);
    expect(t.transport.last(100)!.message.silent).toBe(true);
    // A tracked message counts too, and several at once need the card once.
    t.transport.calls.length = 0;
    t.outbox.send(100, {text: 'a notice'});
    t.outbox.show(t.slot(100, 'role'), {text: 'role'}, {track: t.track, fresh: true});
    await t.outbox.drain();
    expect(calls(t)).toEqual(['send a notice', 'send role', 'delete -', 'send a question']);
    // In a chat without a card, nothing changes.
    t.outbox.remove(t.slot(100, 'card'));
    t.outbox.send(100, {text: 'later'});
    await t.outbox.drain();
    expect(texts(t.transport, 100).at(-1)).toBe('later');
  });

  it('a card about to change is sent once, as it is by then, under what landed', async () => {
    const t = await table();
    t.outbox.send(100, {text: 'a notice'});
    t.show('card', card('two'), {pace: true});
    t.show('card', card('three'), {pace: true});
    await t.outbox.drain();
    expect(calls(t)).toEqual(['send a notice', 'delete -', 'send three']);
  });

  it('keeps a question’s buzz when the card changes again before it is sent', async () => {
    const t = await table();
    t.outbox.send(100, {text: 'busy'});
    t.show('card', card('a question', false), {fresh: true});
    t.show('card', card('a question, one vote in'), {pace: true});
    await t.outbox.drain();
    expect(t.transport.last(100)!.message).toMatchObject({text: 'a question, one vote in'});
    expect(t.transport.last(100)!.message.silent).toBeUndefined();
  });

  it('paces the edits nobody waits for, one a second in a chat; a tap’s own goes at once', async () => {
    const t = await table();
    const from = t.clock();
    t.show('card', card('a'), {pace: true});
    t.show('talk', {text: 'talk 1'}, {pace: true});
    t.show('talk', {text: 'talk 2'}, {pace: true});
    await t.outbox.drain();
    expect(calls(t)).toEqual(['edit a', 'edit talk 2']);
    // The card was sent just before: each edit waited its second.
    expect(t.clock() - from).toBeGreaterThanOrEqual(1990);
    const then = t.clock();
    t.show('card', card('b'));
    await t.outbox.drain();
    expect(calls(t).at(-1)).toBe('edit b');
    expect(t.clock() - then).toBeLessThan(100);
  });

  it('wakes a waiting chat for anything that can’t wait', async () => {
    const t = await table();
    let ring!: () => void;
    const slow = new Outbox({
      ui: t.store.ui,
      log: () => {},
      maxCallsPerSec: 1000,
      now: () => 0,
      sleep: (ms) => (ms < 500 ? Promise.resolve() : new Promise((r) => (ring = r))),
    });
    slow.attach(t.transport);
    const show = (text: string, how: object) =>
      slow.show(t.slot(100, 'card'), card(text), {track: t.track, ...how});
    show('a', {});
    await slow.drain();
    show('b', {pace: true});
    await new Promise((r) => setTimeout(r, 0));
    expect(texts(t.transport, 100)).toEqual(['talk', 'a']);
    show('c', {});
    await slow.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'c']);
    // The wake-up it had asked for finds nothing to do.
    ring();
    await new Promise((r) => setTimeout(r, 0));
    expect(texts(t.transport, 100)).toEqual(['talk', 'c']);
    // And one that is waited for comes by itself.
    show('d', {pace: true});
    await new Promise((r) => setTimeout(r, 0));
    ring();
    await slow.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'd']);
  });

  it('a second message of talk: the first says all it had to, the card goes below the second', async () => {
    const t = await table();
    t.show('talk', {text: 'talk, full'}, {pace: true});
    t.show('talk', {text: 'talk, part 2', silent: true}, {fresh: true});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk, full', 'talk, part 2', 'one']);
    expect(t.store.ui.liveOfTable(t.table.id, 100).map((r) => r.kind)).toEqual(['talk', 'card']);
  });

  it('a table left: the card goes, the talk stays with its last line, a card still waiting is moot', async () => {
    const t = await table();
    t.show('talk', {text: 'talk, the last line'}, {pace: true});
    t.show('card', card('too late'), {pace: true});
    t.outbox.sweep(100, t.table.id, {});
    t.outbox.send(100, {text: 'you left'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk, the last line', 'you left']);
    expect(t.store.ui.liveOfTable(t.table.id, 100)).toEqual([]);
    // One sent again since goes too, whether it is still waiting or there already.
    t.show('card', card('again'), {fresh: true});
    t.outbox.sweep(100, t.table.id, {});
    await t.outbox.drain();
    t.show('card', card('and again'), {fresh: true});
    await t.outbox.drain();
    t.outbox.sweep(100, t.table.id, {});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk, the last line', 'you left']);
  });

  it('a card retired stays where it is, with the buttons asked for, whatever comes under it', async () => {
    const t = await table();
    // The last one is still waiting behind something else: the chat gets it before it becomes history.
    t.outbox.send(100, {text: 'an answer'});
    t.show('card', card('the result', false), {fresh: true});
    t.outbox.retire(t.slot(100, 'card'), card('the result, 📜 alone'), {buttons: true});
    t.outbox.send(100, {text: 'the lobby'});
    await t.outbox.drain();
    expect(calls(t)).toEqual([
      'send an answer',
      'delete -',
      'send the result',
      'edit the result, 📜 alone',
      'send the lobby',
    ]);
    expect(t.transport.messages(100)[2]!.message.buttons).toHaveLength(1);
    expect(t.store.ui.live(100, t.table.id, 'card')).toBeUndefined();
    // The next card is a message of its own, and only that one is kept last.
    t.show('card', card('the next game'), {fresh: true});
    t.outbox.send(100, {text: 'a notice'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual([
      'talk',
      'an answer',
      'the result, 📜 alone',
      'the lobby',
      'a notice',
      'the next game',
    ]);
    // Without asking, a retired card loses them, as any message does.
    t.outbox.retire(t.slot(100, 'card'), card('over'));
    await t.outbox.drain();
    expect(t.transport.last(100)!.message).toMatchObject({text: 'over'});
    expect(t.transport.last(100)!.message.buttons).toBeUndefined();
  });

  it('what a player typed goes; if Telegram keeps it, the card goes under it', async () => {
    const t = await table();
    t.outbox.delete(100, t.transport.type(100, 'hello'));
    await t.outbox.drain();
    expect(t.transport.screen(100).map((m) => m.message.text)).toEqual(['talk', 'one']);
    expect(calls(t)).toEqual(['delete -']);
    const kept = t.transport.type(100, 'stays');
    let refused = 0;
    t.transport.fail = ({method}) =>
      method === 'delete' && refused++ === 0 ? 'failed' : undefined;
    t.outbox.delete(100, kept);
    await t.outbox.drain();
    expect(t.transport.screen(100).map((m) => m.message.text)).toEqual(['talk', 'stays', 'one']);
  });

  it('a card too old to delete loses its buttons, and the new one comes', async () => {
    const t = await table();
    t.transport.fail = ({method}) => (method === 'delete' ? 'failed' : undefined);
    t.show('card', card('two', false), {fresh: true});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'one', 'two']);
    expect(t.transport.messages(100).map((m) => m.message.buttons?.length ?? 0)).toEqual([0, 0, 1]);
  });

  it('survives a call that fails between the old card and the new one', async () => {
    const t = await table();
    // The network drops once: the same op goes on where it was, and the question still buzzes.
    let sends = 0;
    t.transport.fail = ({method}) => (method === 'send' && sends++ === 0 ? 'network' : undefined);
    t.show('card', card('two', false), {fresh: true});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'two']);
    expect(t.transport.last(100)!.message.silent).toBeUndefined();
    // It never comes back: no card, no loop, and the next change brings one.
    t.transport.fail = ({method}) => (method === 'send' ? 'failed' : undefined);
    t.show('card', card('three'), {fresh: true});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk']);
    t.transport.fail = undefined;
    t.show('card', card('three'));
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'three']);
  });

  it('gives up on a card it can’t send again now, instead of trying on and on', async () => {
    const t = await table();
    t.transport.fail = ({method}) => (method === 'delete' ? 'rate_limited' : undefined);
    t.outbox.send(100, {text: 'a notice'});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'one', 'a notice']);
    expect(t.logs).toHaveLength(1);
  });

  it('a card the player deleted themselves comes back; one who blocked the bot gets nothing', async () => {
    const t = await table();
    await t.transport.delete(100, t.transport.last(100)!.id);
    t.show('card', card('two'), {pace: true});
    await t.outbox.drain();
    expect(texts(t.transport, 100)).toEqual(['talk', 'two']);
    expect(t.transport.last(100)!.message.silent).toBe(true);
    t.transport.fail = () => 'blocked';
    t.outbox.send(100, {text: 'x'});
    t.show('card', card('three'), {pace: true});
    await t.outbox.drain();
    expect(t.blocked).toEqual([100]);
    expect(t.outbox.stats()).toMatchObject({queued: 0, inFlight: 0});
  });
});
