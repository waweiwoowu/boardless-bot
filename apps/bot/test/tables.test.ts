import type {GameDef} from '@boardless/engine';
import {toyGame} from '@boardless/engine/toy';
import {spyGame} from '@boardless/game-spy';
import {describe, expect, it} from 'vitest';
import {tableCopy} from '../src/tables/copy.js';
import {newTableButtons, startButtons} from '../src/tables/entry.js';
import {seatLines} from '../src/tables/layout.js';
import {carrySettings} from '../src/tables/service.js';
import {decodeCallback} from '../src/transport/callback.js';
import {lobby, PEOPLE, world} from './helpers/world.js';

const {ming, hua, wang, amy, ken, owner} = PEOPLE;

describe('/new', () => {
  it('offers the games on a page, then opens a lobby with the caller as host, its card pinned', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new');
    expect(w.last(ming)).toBe('🎲 開新桌：玩哪個？');
    await w.tap(ming, '多數決');
    expect(w.tableOf(ming)).toMatchObject({
      code: '4821',
      game_type: 'toy',
      status: 'lobby',
      mode: 'in_person',
      host_user_id: ming.id,
      step: 1,
    });
    // The page goes; the lobby card is all there is, pinned.
    expect(w.texts(ming)).toHaveLength(1);
    expect(w.pinned(ming)).toEqual([expect.stringMatching(/^🧪 多數決（測試）｜桌號 4821\n/)]);
    expect(w.store.audit.recent()[0]).toMatchObject({action: 'table_created', detail: '4821 toy'});
  });

  it('takes the game by name or alias (and 開桌), and says so for a name it does not know', async () => {
    const w = world();
    await w.say(ming, '/new 多數決');
    expect(w.tableOf(ming)?.game_type).toBe('toy');
    await w.say(hua, '/new avalon');
    expect(w.texts(hua)).toEqual(['我不認識「avalon」這個遊戲。', '🎲 開新桌：玩哪個？']);
    await w.say(wang, '開桌');
    expect(w.last(wang)).toBe('🎲 開新桌：玩哪個？');
    await w.say(amy, '/create majority');
    expect(w.tableOf(amy)?.game_type).toBe('toy');
  });

  it('keeps a player at one table (Q12): a guest is told so, the host asked what to do with it', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new toy');
    await w.say(hua, '4821');
    for (const p of [hua, ming]) await w.say(p, '/new toy');
    expect(w.last(hua)).toBe('你已經在牌桌 4821 了（/table 查看，/leave 離開）。');
    // The host's question, and its answers: change-game.test.ts.
    expect(w.last(ming)).toMatch(/^🎮 你的牌桌 4821 還開著/);
    for (const p of [hua, ming]) expect(w.tableOf(p)?.code).toBe('4821');
    expect(w.store.tables.open()).toHaveLength(1);
  });

  it('says so when no game is open (an empty registry)', async () => {
    const w = world({games: []});
    await w.say(ming, '/new');
    await w.say(ming, '/rules');
    expect(w.texts(ming)).toEqual([
      '目前還沒有開放的遊戲，敬請期待！',
      '目前還沒有開放的遊戲，敬請期待！',
    ]);
  });
});

describe('joining', () => {
  it('joins by /join, a bare code or a deep link; every card is updated and the host told', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new toy');
    await w.say(hua, '/join 4821');
    await w.say(wang, '4821');
    await w.say(amy, '/start join_4821');
    const t = w.tableOf(ming)!;
    expect(w.store.seats.list(t.id).map((s) => s.user_id)).toEqual([
      ming.id,
      hua.id,
      wang.id,
      amy.id,
    ]);
    for (const p of [hua, wang, amy]) expect(w.tableOf(p)?.id).toBe(t.id);
    // The host hears of each join; the joiners each got their own pinned card.
    // The host's chat: the card, and one buzz.
    expect(w.texts(ming)).toHaveLength(2);
    expect(w.pinned(amy)[0]).toContain('\n1 小明 🏠　2 阿華　3 小王\n4 you\n');
    // Every card is the same table: the host's shows all four too.
    expect(w.pinned(ming)[0]).toContain('\n1 你 🏠　2 阿華　3 小王\n4 Amy');
    expect(t.step).toBe(4); // one step per seat change
  });

  it('buzzes the host once, when enough have joined to start; again for the next game (20261225 Q6)', async () => {
    const w = world({codes: ['4821'], games: [spyGame, toyGame] as GameDef[]});
    const buzzes = () =>
      w.transport
        .messages(ming.id)
        .filter((m) => m.message.text.startsWith('✅ 有'))
        .map((m) => [m.message.text, m.message.silent ?? false]);
    await w.say(ming, '/new 誰是臥底'); // four at least
    for (const p of [hua, wang]) await w.say(p, '4821');
    expect(buzzes()).toEqual([]);
    await w.say(amy, '4821');
    const one = ['✅ 有 4 人了，隨時可以開始！', false];
    expect(buzzes()).toEqual([one]);
    // Neither a fifth nor someone back after leaving buzzes again.
    await w.say(ken, '4821');
    for (const p of [ken, amy]) await w.say(p, '/leave');
    await w.say(amy, '4821');
    expect(buzzes()).toEqual([one]);
    // Between games, the count starts again.
    await w.say(ming, '/go');
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    await w.say(amy, '/leave');
    await w.say(ken, '4821');
    expect(buzzes()).toEqual([one, one]);
  });

  it('refuses a code that is unknown, locked, mid-game or full', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/join 9999');
    expect(w.last(ming)).toBe('找不到桌號 9999，可能已經結束了。');
    await w.say(ming, '/new toy');
    await w.tap(ming, '更多');
    await w.tap(ming, '鎖桌');
    await w.say(hua, '4821');
    expect(w.last(hua)).toBe('牌桌 4821 已鎖定，不接受新玩家。');
    await w.tap(ming, '解鎖'); // ⋯ stays open
    await w.say(hua, '4821');
    await w.say(owner, '/dev fake 8');
    expect(w.store.seats.list(w.tableOf(ming)!.id)).toHaveLength(2);
    await w.say(ming, '/go'); // 2 players, the oracle needs 3
    expect(w.last(ming)).toBe('還不能開始：先知需要至少 3 位玩家');
    await w.say(wang, '/join 4821');
    await w.say(ming, '/go');
    await w.say(amy, '/join 4821');
    expect(w.last(amy)).toBe('Table 4821 is mid-game; join when it ends.');
    await w.say(amy, '/join abc');
    expect(w.last(amy)).toBe('Usage: /join <code> (e.g. /join 4821), or just send the code.');
    // Without a code: the public tables — none here (4821 is private, the default), and how to join a private one.
    await w.say(amy, '/join');
    expect(w.last(amy)).toBe(tableCopy('en').noPublicTables());
  });

  it('refuses a full table', async () => {
    const w = world({codes: ['4821'], config: {ownerTelegramId: ming.id}});
    await w.say(ming, '/new toy');
    await w.say(ming, '/dev fake 9');
    await w.say(hua, '4821');
    expect(w.last(hua)).toBe('牌桌 4821 已滿（最多 10 人）。');
  });

  it('shows your own table again when you join it twice, and refuses a second table', async () => {
    const w = world({codes: ['4821', '1234']});
    await w.say(ming, '/new toy');
    await w.say(hua, '/new toy');
    await w.say(ming, '/join 4821');
    expect(w.pinned(ming)).toHaveLength(1);
    await w.say(ming, '/join 1234');
    expect(w.last(ming)).toBe('你已經在牌桌 4821 了（/table 查看，/leave 離開）。');
  });

  it('reads a bare code only as a join: other text gets how to join, and the start buttons', async () => {
    const w = world();
    await w.say(ming, 'hello');
    await w.say(ming, '12345');
    const reply = '這句我看不懂。要加入朋友的牌桌，直接打 4 位數桌號。';
    expect(w.texts(ming)).toEqual([reply, reply]);
    expect(w.transport.last(ming.id)?.message.buttons).toEqual(startButtons('zh'));
  });
});

describe('the lobby card (04 §4; short since 20261225’s 04 §2)', () => {
  it('seats three to a line, fewer where the names are long: no name is broken in two', () => {
    const sit = (...names: string[]) => seatLines(names.map((name, i) => `${i + 1} ${name}`));
    expect(sit('小明', '阿華', '小王', 'Amy')).toEqual(['1 小明　2 阿華　3 小王', '4 Amy']);
    expect(sit('歐陽志偉歐陽', '司馬中原', '小王')).toEqual([
      '1 歐陽志偉歐陽　2 司馬中原',
      '3 小王',
    ]);
    expect(sit('一二三四五六七八九十一二三四五六', '小明')).toEqual([
      '1 一二三四五六七八九十一二三四五六',
      '2 小明',
    ]);
  });

  it('says who sits where and the rules in a few lines; the host gets the host’s buttons, the others 🚪', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, amy]);
    w.tables.setBotUsername('BoardlessTestBot');
    await w.say(ming, '/table');
    const host = w.transport.pinned(ming.id)[0]!;
    expect(host.message.text).toBe(
      ['🧪 多數決（測試）｜桌號 4821', '面對面・3 人（2–10）', '', '1 你 🏠　2 阿華　3 Amy'].join(
        '\n',
      ),
    );
    const rows = (card: typeof host) => card.message.buttons!.map((r) => r.map((b) => b.label));
    expect(rows(host)).toEqual([['▶️ 開始遊戲'], ['⚙️ 設定', '📤 邀請'], ['⋯ 更多'], ['🔀 座位']]);
    const guest = w.transport.pinned(amy.id)[0]!;
    expect(guest.message.text).toBe(
      [
        '🧪 Majority (test)｜table 4821',
        'In person · 3 players (2–10)',
        '',
        '1 小明 🏠　2 阿華　3 you',
        '',
        'Waiting for the host to start',
      ].join('\n'),
    );
    // Before the bot knows its name (getMe) there is no link; afterwards everyone gets it.
    expect(rows(guest)).toEqual([['📖 Rules'], ['📤 Invite', '🚪 Leave']]);
    // What is used once an evening is behind ⋯.
    await w.tap(ming, '更多');
    const more = w.transport.pinned(ming.id)[0]!;
    expect(more.message.text).toMatch(/^⋯ 更多・桌號 4821\n/);
    expect(rows(more)).toEqual([
      ['👥 玩家', '📋 複製連結'],
      ['📣 公開', '🔒 鎖桌'],
      ['🏁 結束牌桌'],
      ['⬅️ 返回'],
    ]);
    expect(w.buttonsOf(more)).toContainEqual({
      label: '📋 複製連結',
      copyText: 'https://t.me/BoardlessTestBot?start=join_4821',
    });
  });

  it('says how the friends get in until there are enough of them, and names only the rules that differ', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new toy');
    expect(w.pinned(ming)[0]).toContain('\n朋友直接打 4821 就能加入');
    expect(w.pinned(ming)[0]).not.toContain('不同於預設');
    await w.say(hua, '4821');
    expect(w.pinned(ming)[0]).not.toContain('朋友直接打');
    await w.tap(ming, '設定');
    await w.tap(ming, '輪數');
    await w.tap(ming, '投票時限');
    await w.tap(ming, '返回');
    expect(w.pinned(ming)[0]).toContain('\n不同於預設：輪數 5 輪、投票時限 30 秒');
    // ↩️ takes every one of them back, whatever the mode.
    await w.tap(ming, '設定');
    expect(await w.tap(ming, '恢復預設')).toEqual({text: '↩️ 已恢復預設'});
    expect(w.pinned(hua)[0]).not.toContain('不同於預設');
    expect(JSON.parse(w.tableOf(ming)!.settings_json)).toEqual({
      rounds: 3,
      oracle: true,
      voteSeconds: 0,
    });
  });

  it('📖 on a friend’s card is the rules of the game they sit at', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.tap(hua, '📖 規則');
    expect(w.last(hua)).toMatch(/^🧪 多數決（測試用）[\s\S]*\n\n這桌的設定 —— /);
  });

  it('edits every card on every change, and the step only moves on seat changes', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    const card = w.transport.pinned(hua.id)[0]!;
    const before = w.tableOf(ming)!.step;
    await w.tap(ming, '設定');
    await w.tap(ming, '輪數');
    expect(w.tableOf(ming)!.step).toBe(before);
    expect(w.transport.get(hua.id, card.id)?.message.text).toContain('輪數 5 輪');
  });
});

describe('leaving', () => {
  it('frees the seat and closes the gap; the host is told', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.say(hua, '/leave');
    expect(w.last(hua)).toBe('👋 你已離開牌桌 4821。');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(w.pinned(hua)).toEqual([]);
    const t = w.tableOf(ming)!;
    expect(w.store.seats.list(t.id).map((s) => [s.seat_no, s.user_id])).toEqual([
      [1, ming.id],
      [2, wang.id],
    ]);
    expect(w.transport.last(ming.id)?.message).toEqual({
      text: '➖ 阿華 離開了（2 人）',
      silent: true,
    });
    expect(w.pinned(wang)[0]).toContain('\n1 小明 🏠　2 你\n');
    // Free to sit elsewhere now.
    await w.say(hua, '/new toy');
    expect(w.tableOf(hua)?.id).not.toBe(t.id);
  });

  it('passes the host role to the lowest seat when the host leaves, and closes an empty table', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.say(ming, '/leave');
    const t = w.tableOf(hua)!;
    expect(t.host_user_id).toBe(hua.id);
    expect(w.texts(hua)).toContain('👑 你現在是牌桌 4821 的房主。');
    expect(w.store.audit.recent()[0]).toMatchObject({
      action: 'host_transfer',
      detail: `4821 ${hua.id}`,
    });
    await w.say(hua, '/leave');
    await w.say(wang, '/leave');
    expect(w.store.tables.get(t.id)?.status).toBe('closed');
  });

  it('asks first during a game, then marks the seat 🚪 and tells everyone', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.say(ming, '/go');
    await w.say(wang, '/leave');
    expect(w.last(wang)).toContain('\n確定要離開嗎？本局會無法正常進行。\n');
    await w.tap(wang, '確定離開');
    expect(w.texts(wang)).toContain('👋 你已離開牌桌 4821。');
    expect(w.tableOf(wang)).toBeUndefined();
    const t = w.tableOf(ming)!;
    expect(w.store.seats.get(t.id, 3)).toMatchObject({status: 'left'});
    expect(w.texts(ming)).toContain(
      '🚪 3 號 小王 離開了本局。\n可以等他回來，或按 ⋯ 裡的 🏁 結束本局。',
    );
    expect(w.texts(hua)).toContain('🚪 3 號 小王 離開了本局。');
    // The leaver's card is gone from their chat.
    expect(w.store.ui.liveOfTable(t.id, wang.id)).toEqual([]);
    // The others' cards stay live: a leave is not a new step.
    expect(await w.tap(hua, '1 號球')).toEqual({text: '✅ 已投票'});
  });

  it('a "cancel" leaves things as they were', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.say(ming, '/go');
    await w.say(wang, '/leave');
    // The question goes: the game is back on the card.
    await w.tap(wang, '取消');
    expect(w.texts(wang).some((t) => t.includes('確定要離開嗎？'))).toBe(false);
    expect(w.last(wang)).toMatch(/^選 1 或 2｜第 1 輪\n/);
    expect(w.tableOf(wang)).toBeDefined();
  });
});

describe('host powers', () => {
  it('only the host may press the host’s buttons; anyone else gets a popup', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    const {data} = w.find(ming, '開始遊戲');
    expect(await w.pressData(hua, data)).toEqual({text: '只有房主可以這樣做', alert: true});
    await w.say(hua, '/go');
    expect(w.last(hua)).toBe('只有房主可以這樣做');
  });

  it('cycles a setting; switching the mode keeps what the host changed and moves the rest (Q52)', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    // About the settings alone: the lobby isn't above them.
    expect(w.pinned(ming)[0]).toMatch(/^⚙️ 多數決（測試）・3 人\n?/);
    expect(w.pinned(ming)[0]).not.toContain('阿華');
    await w.tap(ming, '投票時限');
    expect(JSON.parse(w.tableOf(ming)!.settings_json)).toMatchObject({voteSeconds: 30});
    // The host changed the vote's time: it stays when the table goes online.
    await w.tap(ming, '線上');
    expect(w.tableOf(ming)).toMatchObject({mode: 'online'});
    expect(JSON.parse(w.tableOf(ming)!.settings_json)).toEqual({
      rounds: 3,
      oracle: true,
      voteSeconds: 30,
    });
    expect(w.pinned(hua)[0]).toContain('\n線上・3 人（2–10）\n');
    // And back: still the host's.
    await w.tap(ming, '面對面');
    expect(w.tableOf(ming)).toMatchObject({mode: 'in_person'});
    expect(JSON.parse(w.tableOf(ming)!.settings_json)).toMatchObject({voteSeconds: 30});
  });

  it('carries the host’s settings over a mode switch, the rest to the new mode’s defaults (Q52)', () => {
    const inPerson = {reveal: true, endAt: 'three', timers: false, voteSeconds: 45, theme: null};
    const online = {reveal: true, endAt: 'three', timers: true, voteSeconds: 45, theme: null};
    // The friends' table (2026-10-18): 不公布 and 人數一樣多 set in person, then 線上.
    expect(carrySettings({...inPerson, reveal: false, endAt: 'parity'}, inPerson, online)).toEqual({
      reveal: false,
      endAt: 'parity',
      timers: true,
      voteSeconds: 45,
      theme: null,
    });
    // Timers the host turned on in person stay on back from 線上's default; a value equal to both defaults stays.
    expect(carrySettings({...online, timers: false}, online, inPerson)).toMatchObject({
      timers: false,
    });
    expect(carrySettings(online, online, inPerson)).toEqual(inPerson);
  });

  it('arranges the seats in the order the host taps them (04 §5)', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '座位');
    await w.tap(ming, '3 號 小王');
    await w.tap(ming, '1 號 小明');
    expect(w.pinned(ming)[0]).toContain('已點：3 小王 → 1 小明');
    await w.tap(ming, '2 號 阿華');
    const t = w.tableOf(ming)!;
    expect(w.store.seats.list(t.id).map((s) => s.user_id)).toEqual([wang.id, ming.id, hua.id]);
    expect(w.pinned(ming)[0]).toContain('\n1 小王　2 你 🏠　3 阿華');
    // 🎲 隨機 shuffles every seat (the test world reverses them) and moves the step; the main card is back.
    await w.tap(ming, '座位');
    const step = w.tableOf(ming)!.step;
    expect(await w.tap(ming, '隨機')).toEqual({});
    expect(w.store.seats.list(t.id).map((s) => s.user_id)).toEqual([hua.id, ming.id, wang.id]);
    expect(w.tableOf(ming)!.step).toBe(step + 1);
    expect(w.logs).toContain('[table] 4821 seats arranged');
    expect(w.find(ming, '開始遊戲').data).toBe(`h:4821:${step + 1}:go`);
    // 重來 starts the picking over, without touching the seats.
    await w.tap(ming, '座位');
    await w.tap(ming, '3 號 小王');
    expect(w.pinned(ming)[0]).toContain('已點：3 小王');
    expect(await w.tap(ming, '重來')).toEqual({});
    expect(w.pinned(ming)[0]).not.toContain('已點：');
    expect(w.store.seats.list(t.id).map((s) => s.user_id)).toEqual([hua.id, ming.id, wang.id]);
  });

  it('removes a player, who is told; audited', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '更多');
    await w.tap(ming, '玩家');
    await w.tap(ming, '2 號 阿華');
    await w.tap(ming, '請離開');
    expect(w.last(hua)).toBe('👢 房主請你離開了牌桌 4821。');
    expect(w.tableOf(hua)).toBeUndefined();
    expect(w.store.audit.recent()[0]).toMatchObject({action: 'kick'});
    await w.say(ming, '/kick 9');
    expect(w.last(ming)).toBe('沒有 9 號。');
    await w.say(ming, '/kick 1');
    expect(w.last(ming)).toBe('要離開請用 /leave。');
  });

  it('hands the host role over', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.tap(ming, '更多');
    await w.tap(ming, '玩家');
    await w.tap(ming, '2 號 阿華');
    await w.tap(ming, '設為房主');
    expect(w.tableOf(ming)?.host_user_id).toBe(hua.id);
    expect(w.texts(hua)).toContain('👑 你現在是牌桌 4821 的房主。');
    expect(w.buttonsOf(w.transport.pinned(hua.id)[0]!).map((b) => b.label)).toContain(
      '▶️ 開始遊戲',
    );
    expect(w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label)).toContain('🚪 離開');
  });

  it('closes the table after a confirmation: every seat freed, the cards gone, one notice each', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    const t = w.tableOf(ming)!;
    // Asked on the card itself (the owner's check, 2026-10-11: a new message under a card at the top went unseen).
    const card = () =>
      w.transport.get(ming.id, w.store.ui.live(ming.id, t.id, 'lobby')!.message_id)!;
    const sent = w.transport.messages(ming.id).length;
    await w.tap(ming, '更多');
    await w.tap(ming, '結束牌桌');
    expect(w.transport.messages(ming.id)).toHaveLength(sent);
    expect(card().message.text).toBe('確定要結束牌桌嗎？所有人都會離開。');
    expect(w.buttonsOf(card()).map((b) => b.label)).toEqual(['🏁 確定結束牌桌', '取消']);
    await w.tap(ming, '取消'); // back to the card as it was
    expect(card().message.text).toMatch(/^🧪 多數決（測試）｜桌號 4821\n/);
    await w.tap(ming, '更多');
    await w.tap(ming, '結束牌桌');
    await w.tap(ming, '確定結束牌桌');
    expect(w.store.tables.get(t.id)?.status).toBe('closed');
    for (const p of [ming, hua]) {
      expect(w.tableOf(p)).toBeUndefined();
      expect(w.pinned(p)).toEqual([]);
      // Said once: the lobby card goes, the notice comes with the way to a new table.
      expect(w.last(p)).toBe('🏁 牌桌 4821 已結束，謝謝遊玩！');
      expect(w.texts(p).filter((text) => text.includes('4821'))).toHaveLength(1);
      expect(w.transport.last(p.id)?.message.buttons).toEqual(newTableButtons('zh'));
    }
    expect(w.store.audit.recent()[0]).toMatchObject({
      action: 'table_closed',
      detail: '4821 host_closed',
    });
    // The code is free again.
    expect(w.store.tables.openByCode('4821')).toBeUndefined();
  });

  it('treats a stale or forged table button as expired', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    const {data} = w.find(ming, '開始遊戲');
    await w.say(wang, '/join 4821'); // a seat change: the step moves on
    expect(await w.pressData(ming, data)).toEqual({text: '這個按鈕已過期'});
    const cb = decodeCallback(data)!;
    expect(await w.pressData(ming, `h:9999:${cb.step}:go`)).toEqual({text: '這個按鈕已過期'});
    expect(await w.pressData(ming, 'garbage')).toEqual({text: '這個按鈕已過期'});
    expect(w.tableOf(ming)?.status).toBe('lobby');
  });
});

describe('starting a game', () => {
  it('needs enough players and settings that work', async () => {
    const w = world({codes: ['4821']});
    await w.say(ming, '/new toy');
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: '還不能開始：需要 2–10 人，現在 1 人',
      alert: true,
    });
    await w.say(hua, '4821');
    expect(w.pinned(ming)[0]).toContain('⚠️ 先知需要至少 3 位玩家');
    expect(await w.tap(ming, '開始遊戲')).toEqual({
      text: '還不能開始：先知需要至少 3 位玩家',
      alert: true,
    });
    await w.tap(ming, '設定');
    await w.tap(ming, '先知');
    expect(await w.tap(ming, '返回')).toEqual({});
    expect(await w.tap(ming, '開始遊戲')).toEqual({});
    expect(w.tableOf(ming)?.status).toBe('playing');
  });

  it('takes every lobby card away and shuffles an online table’s seats', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, wang]);
    await w.tap(ming, '設定');
    await w.tap(ming, '線上');
    await w.tap(ming, '返回');
    await w.tap(ming, '開始遊戲');
    const t = w.tableOf(ming)!;
    // The test world "shuffles" by reversing.
    expect(w.store.seats.list(t.id).map((s) => s.user_id)).toEqual([wang.id, hua.id, ming.id]);
    for (const p of [ming, hua, wang]) {
      expect(w.store.ui.live(p.id, t.id, 'lobby')).toBeUndefined();
      // Online, the talk above the card says that typing here is table talk.
      expect(w.texts(p).slice(-2)).toEqual([
        '💬 打字大家都看得到',
        expect.stringMatching(/^選 1 或 2/),
      ]);
    }
  });
});

describe('the idle sweep', () => {
  it('leaves a lobby card too old to delete without its buttons and its pin', async () => {
    const w = world({codes: ['4821'], config: {tableIdleCloseMinutes: 120}});
    await lobby(w, [ming, hua]);
    const card = w.transport.get(
      hua.id,
      w.store.ui.live(hua.id, w.tableOf(hua)!.id, 'lobby')!.message_id,
    )!;
    // Telegram deletes nothing older than 48 hours: the bot was down over a weekend.
    w.transport.fail = (call) => (call.method === 'delete' ? 'failed' : undefined);
    w.scheduler.advance(72 * 3_600_000);
    w.tables.sweep();
    await w.settle();
    expect(card.message.text).toBe('⌛ 牌桌 4821 閒置太久，已自動結束。');
    expect(w.buttonsOf(card)).toEqual([]);
    expect(w.pinned(hua)).toEqual([]);
    expect(w.transport.last(hua.id)?.message.buttons).toEqual(newTableButtons('zh'));
  });

  it('closes a lobby idle for TABLE_IDLE_CLOSE_MINUTES, with a notice', async () => {
    const w = world({codes: ['4821'], config: {tableIdleCloseMinutes: 120}});
    await lobby(w, [ming, hua]);
    w.scheduler.advance(119 * 60_000);
    expect(w.tables.sweep()).toEqual({closed: 0});
    w.scheduler.advance(2 * 60_000);
    expect(w.tables.sweep()).toEqual({closed: 1});
    await w.settle();
    expect(w.last(hua)).toBe('⌛ 牌桌 4821 閒置太久，已自動結束。');
    expect(w.tableOf(hua)).toBeUndefined();
  });

  it('ends a game idle for GAME_IDLE_ABORT_HOURS and closes its table', async () => {
    const w = world({codes: ['4821'], config: {gameIdleAbortHours: 12}});
    await lobby(w, [ming, hua, wang]);
    await w.say(ming, '/go');
    const t = w.tableOf(ming)!;
    const gameId = w.runner.gameOf(t.id)!;
    w.scheduler.advance(12 * 3_600_000 + 1);
    w.tables.sweep();
    await w.settle();
    expect(w.store.games.get(gameId)).toMatchObject({
      status: 'aborted',
      abort_reason: 'table_closed',
    });
    expect(w.store.tables.get(t.id)?.status).toBe('closed');
    expect(w.runner.gameOf(t.id)).toBeUndefined();
    expect(w.last(ming)).toBe('⌛ 牌桌 4821 閒置太久，已自動結束。');
  });
});

describe('/name, /table and /rules', () => {
  it('sets a nickname shown at the table, and refuses a bad one', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.say(hua, '/name 華仔');
    expect(w.last(hua)).toBe('✅ 你在牌桌上的名字是「華仔」。');
    expect(w.pinned(ming)[0]).toContain('　2 華仔\n');
    await w.say(hua, `/name ${'長'.repeat(17)}`);
    const invalid = '名字最多 16 個字，只能用文字、數字、空格和 - _ . ·（不能有 / * 或表情符號）。';
    expect(w.last(hua)).toBe(invalid);
    // No "/" (the friends set "/name" and "/history" as names), no "*", no emoji.
    for (const bad of ['/name', '/history', '*星*', '小明🎉']) {
      await w.say(hua, `/name ${bad}`);
      expect(w.last(hua)).toBe(invalid);
    }
    await w.say(hua, '/name 阿-華_2.0');
    expect(w.last(hua)).toBe('✅ 你在牌桌上的名字是「阿-華_2.0」。');
  });

  it('/name alone offers ✏️ 改名字, after which the next text is the name (the friends’ game)', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.say(hua, '/name');
    expect(w.last(hua)).toBe(
      '你現在的名字是「阿華」。\n按下面的「✏️ 改名字」再輸入新名字，或直接輸入 /name 新名字，例如 /name 小明',
    );
    expect(await w.tap(hua, '改名字')).toEqual({});
    expect(w.last(hua)).toBe('✏️ 請直接輸入你的新名字（最多 16 個字：文字、數字、空格）。');
    // A refused name keeps the wait; the next one is taken.
    await w.say(hua, '/name');
    await w.tap(hua, '改名字');
    await w.say(hua, '志明!');
    expect(w.last(hua)).toMatch(/^名字最多 16 個字/);
    await w.say(hua, '志明');
    expect(w.last(hua)).toBe('✅ 你在牌桌上的名字是「志明」。');
    expect(w.pinned(ming)[0]).toContain('　2 志明\n');
    // Only the next text: after that, text is text again; and a command cancels the wait.
    await w.say(hua, '你好');
    expect(w.store.users.get(hua.id)!.nickname).toBe('志明');
    await w.tap(hua, '改名字');
    await w.say(hua, '/table');
    await w.say(hua, '小華');
    expect(w.store.users.get(hua.id)!.nickname).toBe('志明');
  });

  it('reads /name志明 without a space, and points a mistyped command at the one meant', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua]);
    await w.say(hua, '/name志明');
    expect(w.last(hua)).toBe('✅ 你在牌桌上的名字是「志明」。');
    // /history left the menu and the hints (Q28): 📜 does it.
    await w.say(hua, '/histroy');
    expect(w.last(hua)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    await w.say(hua, '/tabel');
    expect(w.last(hua)).toBe('沒有 /tabel 這個指令，你是要 /table 嗎？');
    await w.say(hua, '/stat');
    expect(w.last(hua)).toBe('沒有 /stat 這個指令，你是要 /stats 嗎？');
    // Nothing close: the usual answer. Owner commands are never suggested to anyone else.
    await w.say(hua, '/clear');
    expect(w.last(hua)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    for (const cmd of ['/admin', '/admn', '/whitelst', '/dev']) {
      await w.say(hua, cmd);
      expect(w.last(hua)).toBe('我不認識這個指令。輸入 /help 看看能做什麼。');
    }
  });

  it('/table sends the card again at the bottom, or says you are not at one', async () => {
    const w = world({codes: ['4821']});
    await w.say(hua, '/table');
    expect(w.last(hua)).toBe('你目前不在任何牌桌。朋友開好桌了？直接打桌號就能加入。');
    await lobby(w, [ming, hua]);
    const first = w.transport.pinned(ming.id)[0]!;
    await w.say(ming, '/table');
    expect(w.transport.get(ming.id, first.id)?.deleted).toBe(true);
    expect(w.transport.last(ming.id)).toMatchObject({pinned: true});
  });

  it('/rules offers a button per game, shows one, and adds the table’s settings when seated', async () => {
    const w = world({codes: ['4821']});
    await w.say(amy, '/rules');
    expect(w.last(amy)).toBe('📖 Which game’s rules?');
    const picker = w.transport.last(amy.id)!;
    expect(w.buttonsOf(picker).map((b) => b.label)).toEqual(['🧪 Majority (test)']);
    expect(await w.tap(amy, 'Majority')).toEqual({});
    expect(w.last(amy)).toMatch(/^🧪 Majority \(for testing\)/);
    // The picker stays, for another game's rules.
    expect(w.buttonsOf(w.transport.get(amy.id, picker.id)!)).toHaveLength(1);
    await w.say(amy, '/rules majority');
    expect(w.last(amy)).toMatch(/^🧪 Majority \(for testing\)/);
    await lobby(w, [ming, hua]);
    await w.say(hua, '/rules');
    expect(w.last(hua)).toMatch(
      /^🧪 多數決（測試用）[\s\S]*\n\n這桌的設定 —— 設定：輪數 3 輪｜先知 開｜投票時限 無$/,
    );
    await w.say(hua, '/rules chess');
    expect(w.texts(hua).at(-2)).toBe('我不認識「chess」這個遊戲。');
  });
});

describe('public tables (/join without a code)', () => {
  it('lists a public table to anyone who sends /join; a tap joins it', async () => {
    const w = world({codes: ['4821', '5555']});
    await w.say(ming, '/new toy');
    await w.tap(ming, '更多');
    await w.tap(ming, '公開');
    expect(w.buttonsOf(w.transport.pinned(ming.id)[0]!).map((b) => b.label)).toContain('🙈 改私人');
    await w.tap(ming, '返回');
    expect(w.pinned(ming)[0]).toContain('\n面對面・1 人（2–10）・📣 公開\n');
    expect(w.logs).toContain('[table] 4821 public');
    expect(w.store.audit.recent(1)[0]).toMatchObject({action: 'table_public', detail: '4821'});
    // A second table stays private (the default): not listed.
    await w.say(wang, '/new toy');
    await w.say(hua, '/join');
    expect(w.last(hua)).toBe(tableCopy('zh').publicTables());
    const list = w.transport.last(hua.id)!;
    expect(w.buttonsOf(list).map((b) => b.label)).toEqual([
      '🧪 多數決（測試）｜桌號 4821｜小明（1/10 人）',
    ]);
    await w.tap(hua, '桌號 4821');
    expect(w.tableOf(hua)?.code).toBe('4821');
    expect(w.pinned(hua)[0]).toMatch(/^🧪 多數決（測試）｜桌號 4821/);
  });

  it('leaves out a table that is locked, full or playing, and refuses a button for one made private', async () => {
    const w = world({codes: ['4821'], config: {ownerTelegramId: ming.id}});
    await w.say(ming, '/new toy');
    await w.tap(ming, '更多');
    await w.tap(ming, '公開');
    await w.say(amy, '/join');
    const stale = w.find(amy, '4821').data;
    await w.tap(ming, '鎖桌');
    await w.say(hua, '/join');
    expect(w.last(hua)).toBe(tableCopy('zh').noPublicTables());
    await w.tap(ming, '解鎖');
    // Playing: not listed (a game can't be joined); between games it is again.
    await w.say(ming, '/dev fake 2');
    await w.say(ming, '/go');
    await w.say(hua, '/join');
    expect(w.last(hua)).toBe(tableCopy('zh').noPublicTables());
    await w.say(ming, '/end');
    await w.tap(ming, '確定結束');
    await w.say(hua, '/join');
    expect(w.last(hua)).toBe(tableCopy('zh').publicTables());
    // Full: not listed.
    await w.say(ming, '/dev fake 7');
    await w.say(hua, '/join');
    expect(w.last(hua)).toBe(tableCopy('zh').noPublicTables());
    await w.tap(ming, '更多');
    await w.tap(ming, '改私人');
    expect(w.logs).toContain('[table] 4821 private');
    expect(await w.pressData(amy, stale)).toEqual({
      text: tableCopy('en').tableNotPublic(),
      alert: true,
    });
    expect(w.tableOf(amy)).toBeUndefined();
    // A button whose table closed (its code may be reused by another) is simply expired.
    await w.tap(ming, '公開');
    await w.tap(ming, '結束牌桌');
    await w.tap(ming, '確定結束牌桌');
    expect(await w.pressData(amy, stale)).toEqual({text: 'This button has expired.'});
  });
});

describe('unreachable players (04 §9)', () => {
  it('marks a seat 📵 on a 403 and tells the host; it is active again when they write', async () => {
    const w = world({codes: ['4821']});
    await lobby(w, [ming, hua, ken]);
    await w.say(ming, '/go');
    const t = w.tableOf(ming)!;
    w.transport.fail = ({chatId}) => (chatId === ken.id ? 'blocked' : undefined);
    await w.tap(ming, '1 號球'); // the cards change: Ken's edit gets the 403
    expect(w.store.seats.get(t.id, 3)?.status).toBe('unreachable');
    expect(w.store.users.get(ken.id)?.unreachable_at).not.toBeNull();
    expect(w.texts(ming)).toContain(
      '📵 3 號 Ken 收不到訊息（可能封鎖了機器人）。可以等待，或按 ⋯ 裡的 🏁 結束本局。',
    );
    w.transport.fail = undefined;
    await w.say(ken, '/table');
    expect(w.store.seats.get(t.id, 3)?.status).toBe('active');
    expect(w.last(ken)).toContain('\n3 you ');
  });
});
