import type {GameDef, Lang, Mode, UiButton, UiMessage} from '@boardless/engine';
import {encodeCallback} from '../transport/callback.js';
import {tableCopy} from './copy.js';
import {fitted} from './layout.js';

/**
 * The way in (20261225's 04 §4): the buttons under /start, /help and every message that leaves someone without a table,
 * and 🎲 開新桌's page. Pure: who gets them, and what a press does, is the router's and the table service's.
 */

/** The start buttons (`st:0:0:<command>`): each does what the command of that name does, typed. */
const START_COMMANDS = ['new', 'join', 'help'] as const;
export type StartCommand = (typeof START_COMMANDS)[number];

export const isStartCommand = (arg: string): arg is StartCommand =>
  (START_COMMANDS as readonly string[]).includes(arg);

const start = (label: string, command: StartCommand): UiButton => ({
  label,
  data: encodeCallback({ns: 'st', code: '0', step: 0, arg: command}),
});

/** 🎲 開新桌 alone: under the message a table leaves behind when it closes, or when someone leaves it. */
export const newTableButtons = (lang: Lang): UiButton[][] => [
  [start(tableCopy(lang).newTableButton(), 'new')],
];

/** What someone without a table can do: 🎲 開新桌, 🌐 公開牌桌, 📖 怎麼玩. */
export const startButtons = (lang: Lang): UiButton[][] => [
  ...newTableButtons(lang),
  [
    start(tableCopy(lang).publicTablesButton(), 'join'),
    start(tableCopy(lang).howToButton(), 'help'),
  ],
];

const gameLabel = (game: GameDef, lang: Lang): string => `${game.ui.icon} ${game.ui.name(lang)}`;

/** A button per game for its rules (`r:0:0:<game>`): `/rules` away from a table, and 📖 怎麼玩. */
export const rulesButtons = (games: readonly GameDef[], lang: Lang): UiButton[][] =>
  fitted(
    games.map((g) => ({
      label: gameLabel(g, lang),
      data: encodeCallback({ns: 'r', code: '0', step: 0, arg: g.module.id}),
    })),
  );

/** A mode as the step of 🎲's buttons; 0 is a button from before the page had modes: the host's last. */
const MODE_STEP: Readonly<Record<Mode, number>> = {in_person: 1, online: 2};

/** The mode a button of 🎲's page carries, if it says one. */
export const pickedMode = (step: number): Mode | undefined =>
  step === MODE_STEP.online ? 'online' : step === MODE_STEP.in_person ? 'in_person' : undefined;

/**
 * 🎲 開新桌's page: 線上 or 面對面 (`n:0:<mode>:`, which marks it in place), and a button per game (`n:0:<mode>:<game>`),
 * which opens the table.
 */
export function newTablePage(games: readonly GameDef[], mode: Mode, lang: Lang): UiMessage {
  const copy = tableCopy(lang);
  const pick = (label: string, which: Mode, arg: string): UiButton => ({
    label,
    data: encodeCallback({ns: 'n', code: '0', step: MODE_STEP[which], arg}),
  });
  const modeButton = (which: Mode): UiButton =>
    pick(`${copy.mode(which)}${which === mode ? ' ✓' : ''}`, which, '');
  return {
    text: copy.pickGame(),
    buttons: [
      [modeButton('online'), modeButton('in_person')],
      ...fitted(games.map((g) => pick(gameLabel(g, lang), mode, g.module.id))),
    ],
  };
}
