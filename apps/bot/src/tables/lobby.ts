import {
  messageHeight,
  SCREEN_HEIGHT,
  type DevStance,
  type GameDef,
  type Lang,
  type Mode,
  type UiButton,
  type UiMessage,
} from '@boardless/engine';
import type {TableContext} from '../runtime/context.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {fitsThird, fitted, packed, pairs, seatLines} from './layout.js';

/** Which view the host's lobby card shows: the main card, or one of the host's menus drawn on it. */
export type LobbyView =
  | {kind: 'main'}
  | {kind: 'settings'}
  /** A group of settings, one page down from ⚙️ (the roles, the timers, the rarer rules). */
  | {kind: 'group'; group: string}
  | {kind: 'seats'; order: number[]}
  /** ⋯ 更多 (20261225's 04 §2): what is used once an evening. */
  | {kind: 'more'}
  | {kind: 'players'}
  | {kind: 'player'; seat: number}
  /** 🏁 結束牌桌's question, asked on the card itself (the owner's check, 2026-10-11: a new message went unseen). */
  | {kind: 'close'}
  /** 🎮 換遊戲 (20261225's 04 §1): the other games, a button each. */
  | {kind: 'game'}
  /** The owner's 🧪 dev menu (16, dev only), on their own card whether or not they host. */
  | {kind: 'dev'}
  /** 🤖 +1 where the AI service offers several players for the game: which one? */
  | {kind: 'ai'}
  /** A typed setting's question (6b: 🎨 自訂主題): the host's next text is its value. */
  | {kind: 'text'; field: number};

/** 🧪's 矛盾 buttons on the lobby card (16): `sh` the shield, `sp` the spear, `sn` neither. */
const STANCE_ARG: Record<`${DevStance | null}`, string> = {shield: 'sh', spear: 'sp', null: 'sn'};

/** The owner's dev tools on their own lobby card (16, dev only): what is set, and the 🎭 menu's choices. */
export interface LobbyDev {
  /** Whether the game takes a pinned role (🎭): its `composition` and role names. */
  pins: boolean;
  /** The roles a deal hands out at `count`, once each, named in the reader's language: the 🎭 buttons. */
  roles: Array<{role: string; name: string}>;
  /** The count those roles are for: the table's, or the game's limits while it has fewer or more. */
  count: number;
  /** The role pinned for this game, and whether this deal hands it out (else it is dealt at random); null: random. */
  pin: {role: string; name: string; inPlay: boolean} | null;
  /** The 矛盾 the next game starts with (🛡️ shield, 🔱 spear, null: neither); absent: the game has none. */
  stance?: DevStance | null;
  /** Whether 🔮 透視 is on (the fake players' roles on the owner's board); absent: the game has no roles to show. */
  sight?: boolean;
  /** 🎲 補到 N 人: the next size the game is usually played at. Absent: none is left. */
  fill?: number;
}

/** The host's 🤖 (N6b; 20261225's 04 §2). Absent: no 🤖 button. */
export interface LobbyAi {
  /** The AI profiles offered for this game here, by their own name (after the dot) and their lobby line; none in person. */
  profiles: Array<{name: string; about: string}>;
  /** 🤖 補到 N 人: the next size the game is usually played at. Absent: none is left. */
  fill?: number;
  /** 🤖 −1: an AI player sits here, in person too (switched there after they sat), where the start waits for them to go. */
  remove: boolean;
  /** Lines for the host's card: the AI service isn't answering. */
  notes: string[];
}

/** The host's 🎮 page (20261225's 04 §1). Absent: no 🎮 button. */
export interface LobbyChange {
  /** The games this table could change to. */
  games: Array<{id: string; label: string}>;
  /** AI players sit here, and one of these games at least has a player to take over from each. */
  ai: boolean;
}

/** 誰是臥底's pair of the last game, and what the reader thought of it so far (07 §5.5). */
export interface LobbyRating {
  gameId: number;
  words: string;
  mine: 1 | -1 | null;
}

export interface LobbyCardInput {
  ctx: TableContext;
  game: GameDef;
  /** The table's settings, parsed by the game's schema. */
  settings: Record<string, unknown>;
  lang: Lang;
  /** The reader's seat; undefined for a reader who isn't seated (never sent, but drawable). */
  me: number | undefined;
  host: boolean;
  view: LobbyView;
  /** `https://t.me/<bot>?start=join_<code>`, once the bot knows its username. */
  inviteLink: string | undefined;
  /**
   * At a finished table: how the last game ended — and its name, when the table has changed to another game since (🎮):
   * ▶️ then starts a game instead of another round, and the record is the last game's.
   */
  lastGame: {result: string; name?: string} | undefined;
  /** At a finished table: whether its last game has a record to show (📜 本局紀錄). */
  history?: boolean;
  /** The host's 🎮 page: absent for everyone else, or with no other game. */
  change?: LobbyChange;
  /** What the last change of game did to the seats (🎮), until they change again. */
  notes?: string[];
  /** The host has gone quiet: the reader (not the host) may take over (👑 接手房主, 04 §9). */
  claim?: boolean;
  /** The owner's own card with the dev tools on (16): 🧪, and what they have set. Absent for everyone else. */
  dev?: LobbyDev;
  /** The host's 🤖 (N6b): absent for everyone else, or with nothing to offer. */
  ai?: LobbyAi;
  /** What else keeps the table from starting, in words (N6b: AI seats at an in-person table). */
  issues?: string[];
  /**
   * At a finished 誰是臥底 table, for a reader who played its last game: that game's pair, to rate 👍 / 👎.
   */
  rating?: LobbyRating;
  /** What the bot offers that a setting may need (6b: `llm`): a field whose need is missing is left out. */
  capabilities?: ReadonlySet<string>;
  /** The start waits for its content (6b: a custom theme's batch from the LLMs). */
  preparing?: boolean;
}

/** A setting that applies now, with its index in the game's list. */
export interface ShownField {
  field: GameDef['module']['settings']['fields'][number];
  index: number;
}

/**
 * The menu's fields that apply to these settings and that this bot can offer (a field's `needs`, 6b), with their
 * index in the game's list (the button's `s<i>`).
 */
export function shownFields(
  game: GameDef,
  settings: Record<string, unknown>,
  capabilities?: ReadonlySet<string>,
): ShownField[] {
  return game.module.settings.fields.flatMap((field, index) =>
    (field.shown?.(settings) ?? true) &&
    (field.needs === undefined || (capabilities?.has(field.needs) ?? false))
      ? [{field, index}]
      : [],
  );
}

/** A setting's name without its emoji, for a list of several in one line. */
const bare = (label: string): string =>
  label.replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '');

/** "警長 不選" / "Sheriff: none". */
function said(game: GameDef, key: string, value: unknown, lang: Lang): string {
  return tableCopy(lang).setting(
    bare(game.ui.settingLabel(key, lang)),
    game.ui.settingValue(key, value, lang),
  );
}

/**
 * Every rule of the table as one line, for `/rules` at it: "警長 選｜上帝視角 開｜時限 開｜夜晚 1 分…". What the game's own
 * lines say (the roles in play) is left out.
 */
export function settingsSummary(
  game: GameDef,
  settings: Record<string, unknown>,
  lang: Lang,
  capabilities?: ReadonlySet<string>,
): string {
  return tableCopy(lang).settingsLine(
    shownFields(game, settings, capabilities)
      .filter(({field}) => !field.setup)
      .map(({field}) => said(game, field.key, settings[field.key], lang)),
  );
}

/** Rules that differ, named one by one on the card; from one more on, the first few and how many there are. */
const CHANGES_MAX = 4;

/**
 * The rules that aren't this mode's default, each in a few words (20261225's 04 §2): all a reader who knows the game has to
 * be told. Whatever the game's own lines say isn't repeated.
 */
export function changedSettings(
  game: GameDef,
  settings: Record<string, unknown>,
  players: number,
  mode: Mode,
  lang: Lang,
  capabilities?: ReadonlySet<string>,
): string[] {
  const defaults = game.module.settings.defaults(players, mode) as Record<string, unknown>;
  return shownFields(game, settings, capabilities)
    .filter(
      ({field}) =>
        !field.setup && JSON.stringify(settings[field.key]) !== JSON.stringify(defaults[field.key]),
    )
    .map(({field}) => said(game, field.key, settings[field.key], lang));
}

/** The problems that keep this table from starting, in words. */
export function settingsIssues(
  game: GameDef,
  settings: Record<string, unknown>,
  players: number,
  mode: Mode,
  lang: Lang,
): string[] {
  return game.module.settings
    .validate(settings, players, mode)
    .map((issue) => game.ui.issue(issue, lang));
}

/** Everything that keeps this table from starting but too few players, a ⚠️ line each. */
function issueLines({ctx, game, settings, lang, issues}: LobbyCardInput): string[] {
  const copy = tableCopy(lang);
  const {max} = game.module.players;
  const count = ctx.infos.length;
  return [
    // People don't leave with a change of game (🎮): the table waits until the new one can seat them all.
    ...(count > max ? [copy.tooMany(count, max)] : []),
    ...settingsIssues(game, settings, count, ctx.table.mode, lang),
    ...(issues ?? []),
  ].map((issue) => copy.issue(issue));
}

type Press = (label: string, arg: string, style?: UiButton['style']) => UiButton;

/** The makers of the card's buttons: the table's own (`h`), the host's 🤖 (`ai`), the owner's 🧪 (`dv`). */
function presses({table}: TableContext): {btn: Press; aiBtn: Press; devBtn: Press} {
  const maker =
    (ns: string): Press =>
    (label, arg, style) => ({
      label,
      data: encodeCallback({ns, code: table.code, step: table.step, arg}),
      ...(style ? {style} : {}),
    });
  return {btn: maker('h'), aiBtn: maker('ai'), devBtn: maker('dv')};
}

/**
 * The lobby card (04 §4; short since 20261225's 04 §2–§3): the same facts in every seat's chat, edited live. It has to fit
 * a phone's screen with its buttons, so the seats stand three to a line and only the rules that differ from the default
 * are said. A page of the host's (⚙️, ⋯, 👥…) is about that page alone, not under the whole lobby.
 */
export function lobbyCard(input: LobbyCardInput): UiMessage {
  const page = (input.host || input.view.kind === 'dev') && menuPage(input);
  return {...(page || mainCard(input)), silent: true};
}

function mainCard(input: LobbyCardInput): UiMessage {
  const {ctx, game, settings, lang, me, host, capabilities, dev, rating, ai} = input;
  const copy = tableCopy(lang);
  const {table, infos} = ctx;
  const {min, max} = game.module.players;
  const {btn, aiBtn, devBtn} = presses(ctx);
  const online = table.mode === 'online';
  const count = infos.length;
  // The table plays another game than its last one (🎮).
  const changed = input.lastGame?.name !== undefined;
  const again = table.status === 'finished' && !changed;
  const changes = changedSettings(game, settings, count, table.mode, lang, capabilities);

  const top = [
    copy.title(game.ui.icon, game.ui.name(lang), table.code),
    copy.tableLine({
      mode: table.mode,
      count,
      min,
      max,
      locked: Boolean(table.locked),
      public: Boolean(table.public),
    }),
  ];
  const seats = seatLines(
    infos.map(
      (s) =>
        `${s.seat} ${s.seat === me ? copy.you() : s.name}${s.host ? ' 🏠' : ''}` +
        (s.status === 'unreachable' ? ' 📵' : s.status === 'left' ? ' 🚪' : ''),
    ),
  );
  const lines = [
    // What the settings come to at this many players (Avalon: the roles).
    ...(game.ui.lobby?.(settings, count, lang) ?? []),
    ...(changes.length ? [copy.changedLine(changes.slice(0, CHANGES_MAX), changes.length)] : []),
    ...issueLines(input),
    ...(input.notes ?? []),
    ...(host ? (ai?.notes ?? []) : []),
  ];
  if (input.preparing) lines.push(copy.preparingLine());
  if (input.lastGame) lines.push(copy.lastGame(input.lastGame.result, input.lastGame.name));
  if (rating) lines.push(copy.rateLine(rating.words));
  // Saying it (20261103's Q69): what is typed here reaches the AI service too.
  if (online) lines.push(copy.onlineTalk(ctx.ai.length > 0));
  // The owner's dev tools (16): what the next deal gives them, said wherever they look at the table.
  if (dev && (dev.pin || dev.stance || dev.sight)) {
    lines.push(
      copy.devLine([
        ...(dev.pin ? [copy.devPinPart(dev.pin.name, dev.pin.inPlay)] : []),
        ...(dev.stance ? [copy.devStancePart(dev.stance)] : []),
        ...(dev.sight ? [copy.devSightPart()] : []),
      ]),
    );
  }
  // One line of advice at most: how the friends get in, until there are enough of them.
  if (host && count < min) lines.push(copy.invite(table.code));
  if (!host && me !== undefined) lines.push(again ? copy.finishedWaiting() : copy.waiting());

  const invite: UiButton[] = input.inviteLink
    ? [
        {
          label: copy.shareButton(),
          url:
            'https://t.me/share/url?url=' +
            encodeURIComponent(input.inviteLink) +
            '&text=' +
            encodeURIComponent(copy.shareText(game.ui.name(lang), table.code)),
        },
      ]
    : [];
  // After a game: its record (📜 本局紀錄), for everyone at the table.
  const history = input.history ? [btn(copy.historyButton(changed), 'hist')] : [];
  const rateRow = rating ? ratingRow(table.code, rating, lang) : [];
  const devRow = dev ? [devBtn(copy.devButton(), 'menu')] : [];
  // Who fills the seats (🤖): one more, one fewer, or as many as the game is usually played with.
  // At a full table +1 says so where it stood: gone, it would leave 🤖 −1 under the finger that was filling the table.
  const [only, ...others] = ai?.profiles ?? [];
  const add = count >= max ? copy.aiFullButton() : copy.aiAddButton();
  const crew = [
    ...(online ? [] : [btn(copy.seatsButton(), 'ma')]),
    ...(only ? [aiBtn(add, others.length ? 'menu' : `p_${only.name}`)] : []),
    ...(ai?.remove ? [aiBtn(copy.aiRemoveButton(), 'less')] : []),
    ...(ai?.fill ? [aiBtn(copy.aiFillButton(ai.fill), `f_${ai.fill}`)] : []),
  ];
  const rows = (crewRows: UiButton[][]): UiButton[][] =>
    (host
      ? [
          [btn(again ? copy.againButton() : copy.startButton(), 'go', 'success'), ...history],
          ...pairs([
            ...(input.change ? [btn(copy.changeGameButton(), 'mg')] : []),
            btn(copy.settingsButton(), 'ms'),
            ...invite,
            btn(copy.moreButton(), 'mx'),
          ]),
          ...crewRows,
          rateRow,
          devRow,
        ]
      : [
          [
            ...history,
            {
              label: copy.rulesButton(),
              data: encodeCallback({ns: 'r', code: '0', step: 0, arg: game.module.id}),
            },
          ],
          rateRow,
          [...invite, btn(copy.leaveButton(), 'leave')],
          input.claim ? [btn(copy.claimButton(), 'claim')] : [],
          devRow,
        ]
    ).filter((row) => row.length > 0);
  const text = (gap: string[]): string =>
    [...top, ...gap, ...seats, ...(lines.length ? [...gap, ...lines] : [])].join('\n');
  // Two buttons to a row, the blank lines giving way to them; a table too full for that has its 🤖 in one row. 補到 N stands
  // above +1 and −1, which are pressed again and again: it comes and goes, and a card grows upwards.
  const cards = [[crew.slice(2), crew.slice(0, 2)], [crew]].flatMap((crewRows) =>
    [[''], []].map((gap) => ({text: text(gap), buttons: rows(crewRows)})),
  );
  return cards.find((card) => messageHeight(card) <= SCREEN_HEIGHT) ?? cards.at(-1)!;
}

/** 👍 👎, on the lobby card and the result: the game's id rides in the step, and the press is answered by state. */
export function ratingRow(code: string, {gameId, mine}: LobbyRating, lang: Lang): UiButton[] {
  const copy = tableCopy(lang);
  const rate = (label: string, arg: string, on: boolean): UiButton => ({
    label: `${label}${on ? ' ✓' : ''}`,
    data: encodeCallback({ns: 'wp', code, step: gameId, arg}),
  });
  return [
    rate(copy.rateUpButton(), 'u', mine === 1),
    rate(copy.rateDownButton(), 'd', mine === -1),
  ];
}

/** The host's page, or the owner's 🧪; undefined for the main card, or for a page that has nothing to show any more. */
function menuPage(input: LobbyCardInput): UiMessage | undefined {
  const {ctx, game, settings, lang, view} = input;
  const copy = tableCopy(lang);
  const {table, infos} = ctx;
  const {btn, aiBtn} = presses(ctx);
  const back = (arg: string): UiButton[] => [btn(copy.backButton(), arg)];
  const page = (lines: string[], buttons: UiButton[][]): UiMessage => ({
    text: lines.join('\n'),
    buttons,
  });
  switch (view.kind) {
    case 'main':
      return undefined;
    case 'settings':
      return settingsPage(input);
    case 'group':
      return groupPage(input, view.group);
    case 'text': {
      // A typed setting (6b): the host's next text is its value; 🗑️ takes it back to its default.
      const field = game.module.settings.fields[view.field];
      if (!field?.text) return undefined;
      const value = settings[field.key];
      return page(
        [
          copy.typedSettingPrompt(
            game.ui.settingLabel(field.key, lang),
            field.text.max,
            game.ui.settingValue(field.key, value, lang),
            game.ui.settingHint?.(field.key, lang),
          ),
        ],
        [
          ...(value !== null && value !== undefined
            ? [[btn(copy.clearSettingButton(), `x${view.field}`)]]
            : []),
          back('ms'),
        ],
      );
    }
    case 'more':
      return page(
        [copy.moreMenu(table.code), copy.moreHint()],
        [
          [
            btn(copy.playersButton(), 'mp'),
            ...(input.inviteLink
              ? [{label: copy.copyInviteButton(), copyText: input.inviteLink}]
              : []),
          ],
          [
            table.public ? btn(copy.privateButton(), 'priv') : btn(copy.publicButton(), 'pub'),
            table.locked ? btn(copy.unlockButton(), 'unlock') : btn(copy.lockButton(), 'lock'),
          ],
          [btn(copy.closeButton(), 'close')],
          back('mm'),
        ],
      );
    case 'seats': {
      const name = (seat: number) => infos.find((s) => s.seat === seat)?.name ?? '?';
      const left = infos.filter((s) => !view.order.includes(s.seat));
      return page(
        [
          copy.seatsMenu(),
          ...(view.order.length > 0
            ? [copy.seatsSoFar(view.order.map((s) => `${s} ${name(s)}`).join(' → '))]
            : []),
        ],
        [
          ...pairs(left.map((s) => btn(copy.seat(s.seat, s.name), `a${s.seat}`))),
          [btn(copy.randomButton(), 'ar'), btn(copy.resetButton(), 'ax')],
          back('mm'),
        ],
      );
    }
    case 'players':
      return page(
        [copy.playersMenu()],
        [
          ...pairs(
            infos.filter((s) => !s.host).map((s) => btn(copy.seat(s.seat, s.name), `p${s.seat}`)),
          ),
          back('mx'),
        ],
      );
    case 'player': {
      const target = infos.find((s) => s.seat === view.seat);
      if (!target) return undefined;
      return page(
        [copy.playerMenu(copy.seat(target.seat, target.name))],
        [
          [
            // A host is a person: no 👑 for a fake or an AI player.
            ...(ctx.seats.find((s) => s.seat_no === target.seat)?.kind === 'human'
              ? [btn(copy.makeHostButton(), `t${target.seat}`)]
              : []),
            btn(copy.kickButton(), `k${target.seat}`, 'danger'),
          ],
          back('mp'),
        ],
      );
    }
    case 'ai': {
      if (!input.ai?.profiles.length) return undefined;
      const full = infos.length >= game.module.players.max;
      const add = full ? copy.aiFullButton() : copy.aiAddButton();
      return page(
        [copy.aiMenu(), ...input.ai.notes],
        [
          ...input.ai.profiles.map((p) => [aiBtn(`${add} ${p.about}`, `p_${p.name}`)]),
          [
            ...(input.ai.remove ? [aiBtn(copy.aiRemoveButton(), 'less')] : []),
            aiBtn(copy.backButton(), 'back'),
          ],
        ],
      );
    }
    case 'game':
      if (!input.change) return undefined;
      return page(
        [copy.changeGameMenu(input.change.ai)],
        [...fitted(input.change.games.map((g) => btn(g.label, `to_${g.id}`))), back('mm')],
      );
    case 'close':
      return page(
        [copy.confirmCloseTable()],
        [[btn(copy.confirmCloseButton(), 'closeyes', 'danger'), btn(copy.cancelButton(), 'mm')]],
      );
    case 'dev':
      // Anyone else's (the dev tools off) is the main card.
      return input.dev && devPage(input, input.dev);
  }
}

/**
 * ⚙️ (20261225's 04 §3): the settings alone, two to a row, what they come to above them. Online or in person comes first,
 * since most of the rest depends on it; what is rarer is one page down, behind a ›.
 */
function settingsPage(input: LobbyCardInput): UiMessage {
  const {ctx, game, settings, lang, capabilities} = input;
  const copy = tableCopy(lang);
  const {table, infos} = ctx;
  const {btn} = presses(ctx);
  const shown = shownFields(game, settings, capabilities);
  const keyOf = ({field}: ShownField): string => field.group ?? field.key;
  const keys = shown.map(keyOf);
  const order = (game.module.settings.menu ?? []).filter((key) => keys.includes(key));
  const items = [...new Set([...order, ...keys])].map((key): UiButton | UiButton[][] => {
    const entries = shown.filter((entry) => keyOf(entry) === key);
    const [first] = entries;
    if (first!.field.group === undefined) return fieldItem(input, first!);
    const lead = entries.find(({field}) => field.lead)?.field;
    return btn(
      copy.groupButton(
        game.ui.settingLabel(key, lang),
        lead && game.ui.settingValue(lead.key, settings[lead.key], lang),
      ),
      `g${first!.index}`,
    );
  });
  const mode = (which: Mode, arg: string): UiButton =>
    btn(`${copy.mode(which)}${table.mode === which ? ' ✓' : ''}`, arg);
  return {
    text: [
      copy.settingsMenu(game.ui.name(lang), infos.length),
      ...(game.ui.lobby?.(settings, infos.length, lang, true) ?? []),
      ...issueLines(input),
    ].join('\n'),
    buttons: [
      [mode('online', 'mol'), mode('in_person', 'mip')],
      ...packed(items),
      [btn(copy.defaultsButton(), 'rd'), btn(copy.backButton(), 'mm')],
    ],
  };
}

/** One group of settings, a page down from ⚙️; the roles' says what they come to. */
function groupPage(input: LobbyCardInput, group: string): UiMessage {
  const {ctx, game, settings, lang, capabilities} = input;
  const copy = tableCopy(lang);
  const {btn} = presses(ctx);
  const entries = shownFields(game, settings, capabilities).filter(
    ({field}) => field.group === group,
  );
  const setup = entries.some(({field}) => field.setup);
  return {
    text: [
      copy.groupMenu(game.ui.settingLabel(group, lang), ctx.infos.length),
      ...(setup ? (game.ui.lobby?.(settings, ctx.infos.length, lang) ?? []) : []),
      ...issueLines(input),
    ].join('\n'),
    buttons: [
      ...packed(entries.map((entry) => fieldItem(input, entry))),
      [btn(copy.backButton(), 'ms')],
    ],
  };
}

/**
 * One setting: a button that moves it to its next value. A stepper (20261002's Q29: the timers) is a row, ➖ and ➕ beside
 * the button, which then sets 不限時 and gives the value back; when one of its values is too long for a third of a row,
 * ➖ and ➕ stand under the button instead, whatever the value now, so nothing moves while someone presses.
 */
function fieldItem(input: LobbyCardInput, {field, index}: ShownField): UiButton | UiButton[][] {
  const {ctx, game, settings, lang} = input;
  const copy = tableCopy(lang);
  const {btn} = presses(ctx);
  const label = game.ui.settingLabel(field.key, lang);
  const press = `s${index}`;
  const full = btn(
    copy.settingButton(label, game.ui.settingValue(field.key, settings[field.key], lang)),
    press,
  );
  if (!field.stepper) return full;
  const down = btn(copy.stepDown(), `d${index}`);
  const up = btn(copy.stepUp(), `u${index}`);
  const short = (value: unknown) =>
    copy.stepperButton(label, game.ui.settingValue(field.key, value, lang, true));
  return field.values.every((value) => fitsThird(short(value)))
    ? [[down, btn(short(settings[field.key]), press), up]]
    : [[full], [down, up]];
}

/** The owner's 🧪 (16, dev only), on their own card whether or not they host. */
function devPage({ctx, lang}: LobbyCardInput, dev: LobbyDev): UiMessage {
  const copy = tableCopy(lang);
  const {devBtn} = presses(ctx);
  const mark = (on: boolean) => (on ? ' ✓' : '');
  return {
    text: copy.devMenu(
      dev.pins,
      dev.stance !== undefined,
      dev.sight !== undefined,
      dev.count,
      dev.roles.length,
    ),
    buttons: [
      [
        devBtn(copy.devFakeButton(), 'fk'),
        ...(dev.fill ? [devBtn(copy.devFillButton(dev.fill), `f_${dev.fill}`)] : []),
      ],
      ...(dev.pins
        ? fitted([
            ...dev.roles.map((r) =>
              devBtn(`${r.name}${mark(dev.pin?.role === r.role)}`, `r_${r.role}`),
            ),
            devBtn(`${copy.devRandomButton()}${mark(dev.pin === null)}`, 'rx'),
          ])
        : []),
      // 矛盾: one at a time, so a row of three with ✓ on the one the next game starts with — 矛 before 盾, as the word
      // reads (the owner's check, 2026-10-12).
      ...(dev.stance !== undefined
        ? [
            (['spear', 'shield', null] as const).map((s) =>
              devBtn(`${copy.devStanceButton(s)}${mark(dev.stance === s)}`, STANCE_ARG[`${s}`]),
            ),
          ]
        : []),
      [
        ...(dev.sight !== undefined ? [devBtn(copy.devSightButton(dev.sight), 'sg')] : []),
        devBtn(copy.backButton(), 'back'),
      ],
    ],
  };
}

/** The next size a game is usually played at with more than `count` players, if any: what 補到 N 人 fills up to. */
export function nextSize(game: GameDef, count: number): number | undefined {
  return game.module.players.usual?.find((size) => size > count);
}
