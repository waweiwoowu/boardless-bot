import type {DevStance, GameDef, Lang, Mode, UiButton, UiMessage} from '@boardless/engine';
import type {TableContext} from '../runtime/context.js';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';

/** Which view the host's lobby card shows: the main card, or one of the host's menus drawn on it. */
export type LobbyView =
  | {kind: 'main'}
  | {kind: 'settings'}
  /** A group of settings on a submenu of its own (Avalon's 自訂 role toggles). */
  | {kind: 'group'; group: string}
  | {kind: 'seats'; order: number[]}
  | {kind: 'players'}
  | {kind: 'player'; seat: number}
  /** 🏁 結束牌桌's question, asked on the card itself (the owner's check, 2026-10-11: a new message went unseen). */
  | {kind: 'close'}
  /** 🎮 換遊戲 (20261225's 04 §1): the other games, a button each. */
  | {kind: 'game'}
  /** The owner's 🧪 dev menu (16, dev only), on their own card whether or not they host. */
  | {kind: 'dev'}
  /** The host's 🤖 AI 玩家 menu (N6b, 04 §10): a +1 per AI profile, and the owner's 🎲 in dev. */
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
}

/** The host's 🤖 menu (N6b, 04 §10): what it offers this reader now. Absent: no 🤖 button. */
export interface LobbyAi {
  /** The AI profiles offered for this game here: a +1 each, by its own name (after the dot) and its lobby line. */
  profiles: Array<{name: string; about: string}>;
  /** 🎲 假玩家（測試）+1: the owner's, in dev. */
  fakes: boolean;
  /** Lines under the menu: why there is no +1 (in person, switched off, none for this game), the service down. */
  notes: string[];
}

/** The host's 🎮 page (20261225's 04 §1). Absent: no 🎮 button. */
export interface LobbyChange {
  /** The games this table could change to. */
  games: Array<{id: string; label: string}>;
  /** AI players sit here, and one of these games at least has a player to take over from each. */
  ai: boolean;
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
  /** The host's 🤖 menu (N6b): absent for everyone else, or with nothing to offer. */
  ai?: LobbyAi;
  /** What else keeps the table from starting, in words (N6b: AI seats at an in-person table). */
  issues?: string[];
  /**
   * At a finished 誰是臥底 table, for a reader who played its last game: that game's pair, to rate 👍 / 👎 (07 §5.5),
   * and the reader's rating so far.
   */
  rating?: {gameId: number; words: string; mine: 1 | -1 | null};
  /** What the bot offers that a setting may need (6b: `llm`): a field whose need is missing is left out. */
  capabilities?: ReadonlySet<string>;
  /** The start waits for its content (6b: a custom theme's batch from the LLMs). */
  preparing?: boolean;
}

/**
 * The menu's fields that apply to these settings and that this bot can offer (a field's `needs`, 6b), with their
 * index in the game's list (the button's `s<i>`).
 */
export function shownFields(
  game: GameDef,
  settings: Record<string, unknown>,
  capabilities?: ReadonlySet<string>,
): Array<{field: GameDef['module']['settings']['fields'][number]; index: number}> {
  return game.module.settings.fields.flatMap((field, index) =>
    (field.shown?.(settings) ?? true) &&
    (field.needs === undefined || (capabilities?.has(field.needs) ?? false))
      ? [{field, index}]
      : [],
  );
}

/**
 * The game's settings as one line: "輪數 3 輪｜先知 開｜投票時限 無". A group's fields are left out: the game's lobby
 * lines say what they come to (Avalon's roles at this count).
 */
export function settingsSummary(
  game: GameDef,
  settings: Record<string, unknown>,
  lang: Lang,
  capabilities?: ReadonlySet<string>,
): string {
  const copy = tableCopy(lang);
  return copy.settingsLine(
    shownFields(game, settings, capabilities)
      .filter(({field}) => field.group === undefined)
      .map(({field}) =>
        copy.setting(
          game.ui.settingLabel(field.key, lang),
          game.ui.settingValue(field.key, settings[field.key], lang),
        ),
      ),
  );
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

/**
 * The lobby card (04 §4): the same card in every seat's chat, edited live, with "（你）" on the reader's own seat.
 * The host's carries the host's buttons and menus; everyone else's, the invite and 🚪.
 */
export function lobbyCard(input: LobbyCardInput): UiMessage {
  const {ctx, game, settings, lang, me, host, view, capabilities} = input;
  const copy = tableCopy(lang);
  const {table, infos} = ctx;
  const {min, max} = game.module.players;
  const hostName = infos.find((s) => s.host)?.name ?? '?';
  // The table plays another game than its last one (🎮).
  const changed = input.lastGame?.name !== undefined;
  const lines = [
    copy.title(game.ui.icon, game.ui.name(lang), table.code),
    copy.hostAndMode(hostName, table.mode),
    copy.players(infos.length, min, max),
    ...infos.map(
      (s) =>
        ` ${copy.seat(s.seat, s.name)}${s.host ? ' 🏠' : ''}${s.seat === me ? copy.you() : ''}` +
        (s.status === 'unreachable' ? ' 📵' : s.status === 'left' ? ' 🚪' : ''),
    ),
    settingsSummary(game, settings, lang, capabilities),
    // What the settings come to at this many players (Avalon: the roles and the team sizes).
    ...(game.ui.lobby?.(settings, infos.length, lang) ?? []),
    // People don't leave with a change of game (🎮): the table waits until the new one can seat them all.
    ...(infos.length > max ? [copy.issue(copy.tooMany(infos.length, max))] : []),
    ...settingsIssues(game, settings, infos.length, table.mode, lang).map((i) => copy.issue(i)),
    ...(input.issues ?? []).map((i) => copy.issue(i)),
    ...(input.notes ?? []),
  ];
  if (input.preparing) lines.push(copy.preparingLine());
  if (table.locked) lines.push(copy.locked());
  if (table.public) lines.push(copy.publicTable());
  if (table.mode === 'online') lines.push(copy.onlineTalk());
  // Saying it (Q69): what is typed here reaches the AI service too.
  if (table.mode === 'online' && ctx.ai.length > 0) lines.push(copy.aiReadsTalk());
  if (input.lastGame) lines.push(copy.lastGame(input.lastGame.result, input.lastGame.name));
  if (input.rating) lines.push(copy.rateLine(input.rating.words));
  // The owner's dev tools (16): what the next deal gives them, said wherever they look at the table.
  const dev = input.dev;
  if (dev && (dev.pin || dev.stance || dev.sight)) {
    lines.push(
      copy.devLine([
        ...(dev.pin ? [copy.devPinPart(dev.pin.name, dev.pin.inPlay)] : []),
        ...(dev.stance ? [copy.devStancePart(dev.stance)] : []),
        ...(dev.sight ? [copy.devSightPart()] : []),
      ]),
    );
  }
  if (host) lines.push(copy.invite(table.code));
  else if (me !== undefined)
    lines.push(table.status === 'finished' && !changed ? copy.finishedWaiting() : copy.waiting(me));

  const data = (arg: string): string =>
    encodeCallback({ns: 'h', code: table.code, step: table.step, arg});
  const btn = (label: string, arg: string, style?: UiButton['style']): UiButton => ({
    label,
    data: data(arg),
    ...(style ? {style} : {}),
  });
  const invite: UiButton[] = input.inviteLink
    ? [
        {label: copy.copyInviteButton(), copyText: input.inviteLink},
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
  // 誰是臥底's pair, rated by those who played it (07 §5.5): the game's id rides in the step, answered by state.
  const rating = input.rating;
  const rateRow: UiButton[][] = rating
    ? [
        [
          {
            label: `${copy.rateUpButton()}${rating.mine === 1 ? ' ✓' : ''}`,
            data: encodeCallback({ns: 'wp', code: table.code, step: rating.gameId, arg: 'u'}),
          },
          {
            label: `${copy.rateDownButton()}${rating.mine === -1 ? ' ✓' : ''}`,
            data: encodeCallback({ns: 'wp', code: table.code, step: rating.gameId, arg: 'd'}),
          },
        ],
      ]
    : [];
  // The owner's dev buttons (16): a namespace of their own, which only the owner's presses get through.
  const devBtn = (label: string, arg: string): UiButton => ({
    label,
    data: encodeCallback({ns: 'dv', code: table.code, step: table.step, arg}),
  });
  const devRow = dev ? [[devBtn(copy.devButton(), 'menu')]] : [];
  // The host's 🤖 menu (N6b): the bot's own namespace `ai`, answered by state.
  const aiBtn = (label: string, arg: string): UiButton => ({
    label,
    data: encodeCallback({ns: 'ai', code: table.code, step: table.step, arg}),
  });
  // Under ▶️: another game (🎮), and who fills the seats (🤖).
  const gameRow = [
    ...(input.change ? [btn(copy.changeGameButton(), 'mg')] : []),
    ...(input.ai ? [aiBtn(copy.aiButton(), 'menu')] : []),
  ];

  if (dev && view.kind === 'dev') {
    lines.push(
      '',
      copy.devMenu(
        dev.pins,
        dev.stance !== undefined,
        dev.sight !== undefined,
        dev.count,
        dev.roles.length,
      ),
    );
    const mark = (on: boolean) => (on ? ' ✓' : '');
    return {
      text: lines.join('\n'),
      silent: true,
      buttons: [
        ...(dev.pins
          ? fitted([
              ...dev.roles.map((r) =>
                devBtn(`${r.name}${mark(dev.pin?.role === r.role)}`, `r_${r.role}`),
              ),
              devBtn(`${copy.devRandomButton()}${mark(dev.pin === null)}`, 'rx'),
            ])
          : []),
        // 矛盾: one at a time, so a row of three with ✓ on the one the next game starts with — 矛 before 盾, as the
        // word reads (the owner's check, 2026-10-12).
        ...(dev.stance !== undefined
          ? [
              (['spear', 'shield', null] as const).map((s) =>
                devBtn(`${copy.devStanceButton(s)}${mark(dev.stance === s)}`, STANCE_ARG[`${s}`]),
              ),
            ]
          : []),
        ...(dev.sight !== undefined ? [[devBtn(copy.devSightButton(dev.sight), 'sg')]] : []),
        [devBtn(copy.backButton(), 'back')],
      ],
    };
  }

  if (!host) {
    return {
      text: lines.join('\n'),
      silent: true,
      buttons: [
        ...rateRow,
        ...(invite.length ? [invite] : []),
        ...(input.claim ? [[btn(copy.claimButton(), 'claim')]] : []),
        [...history, btn(copy.leaveButton(), 'leave')],
        ...devRow,
      ],
    };
  }

  const fieldButton = ({field, index}: ReturnType<typeof shownFields>[number]): UiButton =>
    btn(
      copy.settingButton(
        game.ui.settingLabel(field.key, lang),
        game.ui.settingValue(field.key, settings[field.key], lang),
      ),
      `s${index}`,
    );
  // A stepper (Q29, the timers): ➖ and ➕ beside the field's own button, which sets 不限時 and gives the value back.
  const fieldRow = (entry: ReturnType<typeof shownFields>[number]): UiButton[] =>
    entry.field.stepper
      ? [
          btn(copy.stepDown(), `d${entry.index}`),
          fieldButton(entry),
          btn(copy.stepUp(), `u${entry.index}`),
        ]
      : [fieldButton(entry)];
  switch (view.kind) {
    case 'settings': {
      lines.push('', copy.settingsMenu(), copy.modeNote());
      const rows: UiButton[][] = [[btn(copy.modeSetting(table.mode), 'sm')]];
      const groups = new Set<string>();
      for (const entry of shownFields(game, settings, capabilities)) {
        const {group} = entry.field;
        if (group === undefined) {
          rows.push(fieldRow(entry));
        } else if (!groups.has(group)) {
          // One blue button opens the group's own menu, where its first field was.
          groups.add(group);
          rows.push([
            btn(copy.groupButton(game.ui.settingLabel(group, lang)), `g${entry.index}`, 'primary'),
          ]);
        }
      }
      rows.push([btn(copy.backButton(), 'mm')]);
      return {text: lines.join('\n'), silent: true, buttons: rows};
    }
    case 'text': {
      // A typed setting (6b): the host's next text is its value; 🗑️ takes it back to its default.
      const field = game.module.settings.fields[view.field];
      if (!field?.text) break;
      const value = settings[field.key];
      lines.push(
        '',
        copy.typedSettingPrompt(
          game.ui.settingLabel(field.key, lang),
          field.text.max,
          game.ui.settingValue(field.key, value, lang),
          game.ui.settingHint?.(field.key, lang),
        ),
      );
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          ...(value !== null && value !== undefined
            ? [[btn(copy.clearSettingButton(), `x${view.field}`)]]
            : []),
          [btn(copy.backButton(), 'ms')],
        ],
      };
    }
    case 'group': {
      const fields = shownFields(game, settings, capabilities).filter(
        ({field}) => field.group === view.group,
      );
      lines.push('', copy.groupMenu(game.ui.settingLabel(view.group, lang)));
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          // A menu with a stepper gives every field its own row; else two a row when they fit.
          ...(fields.some((f) => f.field.stepper)
            ? fields.map(fieldRow)
            : fitted(fields.map(fieldButton))),
          [btn(copy.backButton(), 'ms')],
        ],
      };
    }
    case 'seats': {
      lines.push('', copy.seatsMenu());
      if (view.order.length > 0) {
        const name = (seat: number) => infos.find((s) => s.seat === seat)?.name ?? '?';
        lines.push(copy.seatsSoFar(view.order.map((s) => copy.seat(s, name(s))).join(' → ')));
      }
      const left = infos.filter((s) => !view.order.includes(s.seat));
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          ...pairs(left.map((s) => btn(copy.seat(s.seat, s.name), `a${s.seat}`))),
          [
            btn(copy.randomButton(), 'ar'),
            btn(copy.resetButton(), 'ax'),
            btn(copy.backButton(), 'mm'),
          ],
        ],
      };
    }
    case 'players': {
      lines.push('', copy.playersMenu());
      const others = infos.filter((s) => !s.host);
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          ...pairs(others.map((s) => btn(copy.seat(s.seat, s.name), `p${s.seat}`))),
          [btn(copy.backButton(), 'mm')],
        ],
      };
    }
    case 'player': {
      const target = infos.find((s) => s.seat === view.seat);
      if (target) {
        lines.push('', copy.playerMenu(copy.seat(target.seat, target.name)));
        const row = [
          // A host is a person: no 👑 for a fake or an AI player.
          ...(ctx.seats.find((s) => s.seat_no === target.seat)?.kind === 'human'
            ? [btn(copy.makeHostButton(), `t${target.seat}`)]
            : []),
          btn(copy.kickButton(), `k${target.seat}`, 'danger'),
        ];
        return {
          text: lines.join('\n'),
          silent: true,
          buttons: [row, [btn(copy.backButton(), 'mp')]],
        };
      }
      break;
    }
    case 'ai': {
      const ai = input.ai;
      if (!ai) break;
      const said = [...(ai.profiles.length ? [copy.aiMenu()] : []), ...ai.notes];
      if (said.length) lines.push('', ...said);
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          ...(ai.fakes ? [[aiBtn(copy.aiFakeButton(), 'fk')]] : []),
          ...ai.profiles.map((p) => [aiBtn(copy.aiAddButton(p.about), `p_${p.name}`)]),
          [aiBtn(copy.backButton(), 'back')],
        ],
      };
    }
    case 'game': {
      // Short on purpose (04 §1): the question, what stays, the games — not the whole lobby above them.
      if (!input.change) break;
      return {
        text: copy.changeGameMenu(input.change.ai),
        silent: true,
        buttons: [
          ...fitted(input.change.games.map((g) => btn(g.label, `to_${g.id}`))),
          [btn(copy.backButton(), 'mm')],
        ],
      };
    }
    case 'dev':
      // Drawn above for the owner's card; anyone else's (the dev tools off) gets the main card.
      break;
    case 'close':
      lines.push('', copy.confirmCloseTable());
      return {
        text: lines.join('\n'),
        silent: true,
        buttons: [
          [btn(copy.confirmCloseButton(), 'closeyes', 'danger'), btn(copy.cancelButton(), 'mm')],
        ],
      };
    case 'main':
      break;
  }
  const count = infos.length;
  return {
    text: lines.join('\n'),
    silent: true,
    buttons: [
      [
        btn(copy.settingsButton(), 'ms'),
        btn(copy.seatsButton(), 'ma'),
        btn(copy.playersButton(), 'mp'),
      ],
      [
        table.status === 'finished' && !changed
          ? btn(copy.againButton(count), 'go', 'success')
          : btn(copy.startButton(count), 'go', 'success'),
        ...history,
      ],
      ...(gameRow.length ? [gameRow] : []),
      ...rateRow,
      ...(invite.length ? [invite] : []),
      [
        table.public ? btn(copy.privateButton(), 'priv') : btn(copy.publicButton(), 'pub'),
        table.locked ? btn(copy.unlockButton(), 'unlock') : btn(copy.lockButton(), 'lock'),
        btn(copy.closeButton(), 'close'),
      ],
      ...devRow,
    ],
  };
}

/** Buttons two to a row. */
function pairs(buttons: UiButton[]): UiButton[][] {
  const rows: UiButton[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

/**
 * How wide a label is on a phone, in half-width units: a CJK character or an emoji counts two. Half a row shows about
 * 20 (「女巫自救：只有第一晚」 fits; 「解藥用完後看刀口：看得到」 is cut).
 */
export function labelWidth(label: string): number {
  let width = 0;
  for (const ch of label)
    width += /[\p{Script=Han}\p{Emoji_Presentation}　-ヿ＀-￯]/u.test(ch) ? 2 : 1;
  return width;
}

/** The widest label that still fits half a row. */
const HALF_ROW = 20;

/**
 * Buttons two to a row while every label fits half a row, else one a row — all of them, so the menu stays even
 * (the owner's live check, 2026-10-05: Werewolf's house rules were cut to 「解藥用完後看刀口：…」).
 */
export function fitted(buttons: UiButton[]): UiButton[][] {
  return buttons.every((b) => labelWidth(b.label) <= HALF_ROW)
    ? pairs(buttons)
    : buttons.map((b) => [b]);
}
