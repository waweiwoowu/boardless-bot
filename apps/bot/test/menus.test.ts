import type {GameDef, Lang, Mode, UiButton, UiMessage} from '@boardless/engine';
import {avalonGame} from '@boardless/game-avalon';
import {spyGame} from '@boardless/game-spy';
import {werewolfGame} from '@boardless/game-werewolf';
import {beforeAll, describe, expect, it} from 'vitest';
import {decodeCallback} from '../src/transport/callback.js';
import {AiStub} from './helpers/ai-stub.js';
import {hanging, mockLlm} from './helpers/llm.js';
import {height, labelFits, SCREEN} from './helpers/phone.js';
import {OWNER_ID} from './helpers/config.js';
import {T0, world, type Person, type World} from './helpers/world.js';

/**
 * No menu taller than a phone's screen, and no label cut (20261225's 05 §2): every page a host or a friend can open, at
 * each game's largest table, in both languages, online with AI players and in person, before a game and after one, and
 * under every value of every rule. The pages are found by pressing: whatever a new button opens is measured too.
 */

const GAMES = [avalonGame, werewolfGame, spyGame] as GameDef[];
/** As long as names usually are: two to four characters, or a first name. */
const NAMES = {
  zh: '小明 阿華 小王 陳怡君 林家豪 雅婷 志明 大雄 阿土伯 小芳 建國 歐陽志偉'.split(' '),
  en: 'Alex Amy Kenneth Bella Chris Dana Elena Frank Gina Harry Ivan Jessica'.split(' '),
};
const people = (lang: Lang, n: number): Person[] =>
  NAMES[lang].slice(0, n).map((name, i) => ({
    id: 201 + i,
    name,
    lang: lang === 'zh' ? 'zh-hant' : 'en',
  }));

/**
 * The buttons that do something instead of opening a page. Anything else on a card is pressed and what it opens is
 * measured, so a new page needs nothing here and a new action a line.
 */
const ACTS =
  /^(?:h:(?:go|lock|unlock|pub|priv|leave|ar|ax|rd|mol|mip|closeyes|hist|to_.+|[adktux]\d+)|ai:(?:[pf]_.+|less)|dv:.+_.+|dv:(?!menu|back).+|wp:.+|r:.+)$/;

/** Every page behind a chat's lobby card, by the button that opened it, the card itself first. */
async function pages(w: World, who: Person): Promise<Map<string, UiMessage>> {
  const table = w.tableOf(who)!;
  const card = () =>
    w.transport.get(who.id, w.store.ui.live(who.id, table.id, 'lobby')!.message_id)!.message;
  const found = new Map<string, UiMessage>([['the card', card()]]);
  /** The presses that open each page from the card, so that each is opened as a person would. */
  const paths: string[][] = [[]];
  const pressed = new Set<string>();
  for (let path = paths.shift(); path; path = paths.shift()) {
    for (const data of path) await w.pressData(who, data);
    const here = (card().buttons ?? []).flat();
    for (const b of here) {
      const cb = 'data' in b ? decodeCallback(b.data) : undefined;
      if (!cb || pressed.has(`${cb.ns}:${cb.arg}`)) continue;
      const key = `${cb.ns}:${cb.arg}`;
      // A rule's own button moves its value; only a typed one (🎨 自訂主題) opens a question.
      const field = cb.ns === 'h' ? /^s(\d+)$/.exec(cb.arg)?.[1] : undefined;
      const fields = GAMES.find((g) => g.module.id === table.game_type)!.module.settings.fields;
      if (ACTS.test(key) || (field !== undefined && !fields[Number(field)]!.text)) continue;
      pressed.add(key);
      const open = 'data' in b ? b.data : '';
      await w.pressData(who, open);
      const page = card();
      if (![...found.values()].some((m) => JSON.stringify(m) === JSON.stringify(page))) {
        found.set(`${path.length ? `${b.label} (${path.length + 1})` : b.label}`, page);
        paths.push([...path, open]);
      }
      // Back to where this button was.
      await w.pressData(who, `h:${table.code}:${table.step}:mm`);
      for (const data of path) await w.pressData(who, data);
    }
    await w.pressData(who, `h:${table.code}:${table.step}:mm`);
  }
  return found;
}

/** The rows made for three: a stepper's ➖ value ➕, and the owner's 矛 / 盾 / neither. */
const isTriple = (row: readonly UiButton[]): boolean =>
  row[0]!.label === '➖' || ('data' in row[0]! && /^dv:.*:sp$/.test(row[0].data));

/**
 * What doesn't fit, a line each: empty when all is well. Three small buttons to a row are wrong too, but where one more row
 * would be past the screen, the blank lines gone (the owner's check, 2026-12-25: "buttons are too small").
 */
function misfits(name: string, m: UiMessage): string[] {
  const rows = m.buttons ?? [];
  const tall = height(m);
  const packed = {text: m.text.replace(/\n{2,}/g, '\n'), buttons: [...rows, []]};
  return [
    ...(tall > SCREEN ? [`${name}: ${tall} dp of ${SCREEN}\n${m.text}`] : []),
    ...rows.flatMap((row) =>
      row
        .filter((b) => !labelFits(b.label, row.length))
        .map((b) => `${name}: 「${b.label}」 is cut, ${row.length} to a row`),
    ),
    ...rows
      .filter((row) => row.length > 3 || (row.length === 3 && !isTriple(row)))
      .filter((row) => row.length > 3 || height(packed) <= SCREEN)
      .map((row) => `${name}: ${row.length} to a row: ${row.map((b) => b.label).join(' | ')}`),
  ];
}

/** A full table of `game`: people in person, one person and AI players online. */
async function full(
  game: GameDef,
  lang: Lang,
  mode: Mode,
  intro = 0,
): Promise<{w: World; all: Person[]}> {
  const {max} = game.module.players;
  const w = world({
    codes: ['4821'],
    games: GAMES,
    intro,
    ai: new AiStub(),
    wordLlm: mockLlm(() => hanging()).llm,
    // Room for a full table of AI players. The host isn't the owner, whose 🧪 is measured below.
    config: {aiMaxSeats: 24},
  });
  w.tables.setBotUsername('BoardlessBot');
  await w.settle();
  const all = people(lang, mode === 'online' ? 1 : max);
  const [host, ...others] = all;
  await w.say(host!, '/new');
  await w.tap(host!, mode === 'online' ? /^(線上|Online)/ : /^(面對面|In person)/);
  await w.tap(host!, game.ui.name(lang));
  for (const p of others) await w.say(p, '4821');
  while (w.store.seats.list(w.tableOf(host!)!.id).length < max) await w.tap(host!, /^🤖 .*\d/);
  return {w, all};
}

/** The table's last game, finished, everyone but the host having won it: the longest result a card can say. */
function finished(w: World, host: Person, game: GameDef): void {
  const table = w.tableOf(host)!;
  const seats = w.store.seats.list(table.id);
  const row = w.store.games.create(
    {
      tableId: table.id,
      gameType: game.module.id,
      rulesVersion: game.module.rulesVersion,
      seed: 'menus',
      settingsJson: table.settings_json,
      mode: table.mode,
      playerCount: seats.length,
      startStep: table.step,
    },
    T0,
  );
  w.store.games.addPlayers(
    row.id,
    game.module.id,
    seats.map((s) => ({
      seat: s.seat_no,
      userId: s.user_id,
      kind: s.kind,
      fakeName: s.fake_name,
      aiProfile: s.ai_profile,
    })),
  );
  if (game.module.id === 'spy') {
    const [pair] = w.store.wordPairs.candidates();
    w.store.wordPairs.dealt(pair!.id, row.id, T0);
  }
  const winners = seats.map((s) => s.seat_no).filter((n) => n !== 1);
  w.store.games.finish(row.id, JSON.stringify({winners}), T0);
  w.store.tables.setStatus(table.id, 'finished', T0);
  w.tables.refreshLobby(table.id);
}

const langs = ['zh', 'en'] as const;
const modes = ['in_person', 'online'] as const;

describe.each(GAMES.map((g) => [g.module.id, g] as const))('%s at its largest table', (_, game) => {
  describe.each(langs)('%s', (lang) => {
    it.each(modes)(
      'fits the screen on every page, %s, before a game and after one',
      async (mode) => {
        const {w, all} = await full(game, lang, mode);
        const host = all[0]!;
        const wrong: string[] = [];
        for (const when of ['before', 'after']) {
          if (when === 'after') finished(w, host, game);
          await w.settle();
          const opened = await pages(w, host);
          // ⚙️, its groups, 🔀 (in person), ⋯, 👥 and a player's page, 🎮, 🏁: the crawl did find them.
          expect(opened.size).toBeGreaterThanOrEqual(8);
          for (const [name, page] of opened) wrong.push(...misfits(`${when}, ${name}`, page));
          if (all[1]) {
            for (const [name, page] of await pages(w, all[1])) {
              wrong.push(...misfits(`${when}, a friend’s ${name}`, page));
            }
          }
        }
        // One seat short of full, the host has the most buttons: 🤖 補到 N beside 🤖 +1 and 🤖 −1.
        if (mode === 'online') {
          await w.tap(host, '🤖 −1');
          const {message} = w.transport.pinned(host.id)[0]!;
          const ai = message.buttons!.flat().filter((b) => b.label.startsWith('🤖'));
          expect(ai).toHaveLength(3);
          wrong.push(...misfits('after, one AI player fewer', message));
        }
        expect(wrong).toEqual([]);
      },
    );

    it('fits the screen under every value of every rule, and with all of them changed', async () => {
      const wrong: string[] = [];
      for (const mode of modes) {
        const {w, all} = await full(game, lang, mode);
        const host = all[0]!;
        const {id} = w.tableOf(host)!;
        const {fields, schema, defaults} = game.module.settings;
        const base = defaults(game.module.players.max, mode) as Record<string, unknown>;
        const theme = lang === 'zh' ? '一群老朋友的京都旅行' : 'Old friends on a trip';
        const values = (f: (typeof fields)[number]) => (f.text ? [theme] : f.values);
        const last = Object.fromEntries(fields.map((f) => [f.key, values(f).at(-1)]));
        const other = Object.fromEntries(
          fields.map((f) => [f.key, values(f).find((v) => v !== base[f.key]) ?? base[f.key]]),
        );
        const each = fields.flatMap((f) => values(f).map((v) => ({[f.key]: v})));
        const press = (arg: string) => {
          const {code, step} = w.tableOf(host)!;
          return w.pressData(host, `h:${code}:${step}:${arg}`);
        };
        const card = () =>
          w.transport.get(host.id, w.store.ui.live(host.id, id, 'lobby')!.message_id)!.message;
        for (const change of [...each, last, other]) {
          w.store.tables.setSettings(id, JSON.stringify(schema.parse({...base, ...change})), T0);
          w.tables.refreshLobby(id);
          await w.settle();
          const [key, more] = Object.keys(change);
          if (more !== undefined) {
            for (const [name, page] of await pages(w, host)) {
              wrong.push(...misfits(`${mode}, all changed, ${name}`, page));
            }
            continue;
          }
          // One rule moved shows on the card, on ⚙️ and on its group's page.
          const what = `${mode}, ${JSON.stringify(change)}`;
          wrong.push(...misfits(`${what}, the card`, card()));
          await press('ms');
          wrong.push(...misfits(`${what}, ⚙️`, card()));
          const at = fields.findIndex((f) => f.key === key);
          if (fields[at]!.group !== undefined) {
            await press(`g${at}`);
            wrong.push(...misfits(`${what}, ${fields[at]!.group}`, card()));
          }
          await press('mm');
        }
      }
      expect(wrong).toEqual([]);
    });
  });
});

describe('a stepper', () => {
  it('has its ➖ and ➕ beside it when every value fits there, else under it, whatever the value now', async () => {
    const rows = async (lang: Lang, value: string) => {
      const {w, all} = await full(spyGame as GameDef, lang, 'in_person');
      const table = w.tableOf(all[0]!)!;
      const settings = {...(JSON.parse(table.settings_json) as object), category: value};
      w.store.tables.setSettings(table.id, JSON.stringify(settings), T0);
      const at = spyGame.module.settings.fields.findIndex((f) => f.key === 'category');
      await w.pressData(all[0]!, `h:4821:${table.step}:g${at}`);
      const {message} = w.transport.pinned(all[0]!.id)[0]!;
      return message.buttons!.slice(0, 2).map((row) => row.map((b) => b.label));
    };
    expect((await rows('zh', 'food'))[0]).toEqual(['➖', expect.stringMatching(/^類別 /), '➕']);
    // "Festivals & customs" needs a row to itself, so every category has one.
    for (const value of ['any', 'food']) {
      expect(await rows('en', value)).toEqual([
        [expect.stringMatching(/^Category: /)],
        ['➖', '➕'],
      ]);
    }
  });
});

describe.each(langs)('a new game’s first page (20261225’s 03 §7), %s', (lang) => {
  const tables = GAMES.flatMap((g) =>
    (['online', 'in_person'] as const).map((mode) => [g.module.id, mode, g] as const),
  );
  it.each(tables)('fits the screen at a full table: %s, %s', async (_, mode, game) => {
    const {w, all} = await full(game, lang, mode, 20_000);
    await w.say(all[0]!, '/go');
    for (const p of all) {
      const {message} = w.transport.last(p.id)!;
      expect(message.text).toMatch(/^🎲 (開始了！|Here we go!)/);
      expect(misfits(p.name, message)).toEqual([]);
    }
    // Online the table is one person's: everybody else is an AI player, and the page says which seats.
    const ais = /🤖 ([^\n]+?) (?:號是 AI|are AI players)$/m.exec(w.last(all[0]!))?.[1];
    expect(ais?.split(/、|, /) ?? []).toHaveLength(
      mode === 'online' ? game.module.players.max - 1 : 0,
    );
  });
});

describe('the owner’s 🧪 (dev only)', () => {
  it.each(GAMES.map((g) => [g.module.id, g] as const))('fits the screen: %s', async (_, game) => {
    const w = world({games: GAMES, codes: ['4821']});
    const owner = {id: OWNER_ID, name: '小明', lang: 'zh-hant'};
    await w.say(owner, `/new ${game.module.id}`);
    await w.say(owner, `/dev fake ${game.module.players.max - 1}`);
    const opened = await pages(w, owner);
    expect([...opened.keys()].some((name) => name.startsWith('🧪'))).toBe(true);
    expect([...opened].flatMap(([name, page]) => misfits(name, page))).toEqual([]);
  });
});

describe.each(langs)('what is sent as a message, %s', (lang) => {
  let w: World;
  const [host, friend] = people(lang, 2) as [Person, Person];
  beforeAll(async () => {
    w = world({games: GAMES, ai: new AiStub()});
    await w.settle();
  });

  it('fits: /start, 🎲, 📖, the rules picker, /lang, and /new at the host’s own table', async () => {
    const wrong: string[] = [];
    const answer = async (who: Person, text: string) => {
      await w.say(who, text);
      wrong.push(...misfits(text, w.transport.last(who.id)!.message));
    };
    for (const text of ['/start', '/new', '/help', '/rules', '/lang', '/table', '你好']) {
      await answer(host, text);
    }
    await w.say(host, '/new spy');
    for (const text of ['/new', '/new avalon', '/help']) await answer(host, text);
    // A full list of public tables.
    for (let i = 0; i < 9; i++) {
      const p = {id: 301 + i, name: NAMES[lang][i]!, lang: 'zh-hant'};
      await w.say(p, '/new 狼人殺');
      await w.tap(p, '更多');
      await w.tap(p, '📣 公開');
    }
    await answer(friend, '/join');
    expect(w.transport.last(friend.id)!.message.buttons).toHaveLength(8);
    expect(wrong).toEqual([]);
  });
});
