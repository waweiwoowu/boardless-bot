import {clipText} from '@boardless/engine';
import type {Answer} from './caller.js';
import type {BotConfig, Lang} from '../config.js';
import type {Reply, ReplyButton} from './reply.js';
import type {Store} from '../store/database.js';
import type {UserRow} from '../store/users.js';
import {langFor, messages} from '../copy/i18n.js';
import {encodeCallback, type CallbackData} from '../transport/callback.js';

/**
 * Who may do what (03 §10). Identity is always the Telegram `from.id`; a name is only ever shown. There are two
 * global roles: the **owner** (`OWNER_TELEGRAM_ID`: ops commands, never gated) and everyone else. The host is a
 * per-table role (P1). This module is grammY-free, so the tests gate exactly like the bot.
 */
export function isOwner(config: Pick<BotConfig, 'ownerTelegramId'>, telegramId: number): boolean {
  return config.ownerTelegramId !== undefined && telegramId === config.ownerTelegramId;
}

/** On the emergency deny-list: every update from this id is dropped without a reply. */
export function isBlocked(
  config: Pick<BotConfig, 'blockedTelegramIds'>,
  telegramId: number,
): boolean {
  return config.blockedTelegramIds.includes(telegramId);
}

/** Whether the invite-only gate stops this user: it is on, they aren't the owner, and the owner hasn't approved them. */
export function needsApproval(
  config: Pick<BotConfig, 'whitelistEnabled' | 'ownerTelegramId'>,
  user: Pick<UserRow, 'telegram_id' | 'whitelisted_at'>,
): boolean {
  return (
    config.whitelistEnabled && !isOwner(config, user.telegram_id) && user.whitelisted_at === null
  );
}

/**
 * The gate's answer while nobody can be asked: the user's own id, to send to the owner, with a button that copies it.
 * It is also how the owner of a new bot finds theirs (the README's "Run your own").
 */
export function inviteOnlyReply(telegramId: number, lang: Lang): Reply {
  const m = messages(lang);
  return {
    text: m.inviteOnly(telegramId),
    buttons: [[{label: m.copyMyIdButton(), copyText: String(telegramId)}]],
  };
}

/** How a user is named to the owner: `123456（@amy）`, or just the id for one the bot has never seen. */
export function userLabel(
  telegramId: number,
  user?: Pick<UserRow, 'username' | 'first_name'> | undefined,
): string {
  const name = user?.username ? `@${user.username}` : user?.first_name;
  return name ? `${telegramId}（${name}）` : String(telegramId);
}

/** A message for somebody other than the one who is answered. */
export interface Notice {
  telegramId: number;
  reply: Reply;
}

/** What the owner's `/whitelist` did. */
export interface WhitelistOutcome {
  reply: Reply;
  /** With the list: who is waiting, in a message of its own under it, since its buttons redraw it. */
  waiting?: Reply;
  /** A note for the user who was just approved. Best effort: they may never have started the bot. */
  notify?: Notice;
}

export interface WhitelistDeps {
  config: Pick<
    BotConfig,
    'whitelistEnabled' | 'defaultLang' | 'tz' | 'ownerTelegramId' | 'blockedTelegramIds'
  >;
  store: Pick<Store, 'users' | 'audit' | 'transaction'>;
}

/** What somebody whom the gate stops is told — as a message, or as a press's popup — and what the owner is asked. */
export interface TurnedAway {
  reply: Reply;
  popup: string;
  ask?: Notice;
}

/**
 * Somebody who isn't let in wrote, or pressed a button. The owner is asked about each person once, ever: `audit` says
 * whether they were (`whitelist_ask`), so a restart asks nobody again, and neither does an older version in between.
 * Somebody the owner dismissed hears the same as somebody who waits. With no owner to ask, or once the owner took them
 * out, they get their id instead: nobody is told that the owner was asked who wasn't.
 */
export function turnAway(deps: WhitelistDeps, user: UserRow, lang: Lang, now: number): TurnedAway {
  const {config, store} = deps;
  const m = messages(lang);
  const id = user.telegram_id;
  const owner = config.ownerTelegramId;
  const last = store.audit.lastAtGate(id);
  if (owner === undefined || last?.action === 'whitelist_remove') {
    return {reply: inviteOnlyReply(id, lang), popup: m.inviteOnlyPopup()};
  }
  const told = {reply: {text: m.inviteOnlyAsked()}, popup: m.inviteOnlyAsked()};
  if (last) return told;
  store.audit.record({action: 'whitelist_ask', telegramId: id, detail: String(id)}, now);
  const ownerRow = store.users.get(owner);
  const ownerLang = langFor(ownerRow?.lang, ownerRow?.language_code, config.defaultLang);
  const o = messages(ownerLang);
  return {
    ...told,
    ask: {
      telegramId: owner,
      reply: {
        text: [o.gateAsk(), ...personLines(id, user, ownerLang)].join('\n'),
        buttons: [decideButtons(id, 0, ownerLang)],
        silent: true,
      },
    },
  };
}

/** A Telegram first name on one line, whatever its owner put in it. */
const oneLine = (name: string): string => name.replace(/\s+/g, ' ').trim();

/** Who somebody is, a line each, so that a name can't pass for a @username or an id. */
function personLines(id: number, user: UserRow | undefined, lang: Lang): string[] {
  return [
    ...(user?.first_name ? [oneLine(user.first_name)] : []),
    user?.username ? `@${user.username}` : messages(lang).noUsername(),
    `ID ${id}`,
  ];
}

/** ✅ and ✖️ for one person: under the message about them (`page` 0), or on that page of the list, by number. */
function decideButtons(id: number, page: number, lang: Lang, n?: number): ReplyButton[] {
  const m = messages(lang);
  const data = (verb: 'in' | 'no') =>
    encodeCallback({ns: 'wl', code: '0', step: page, arg: `${verb}_${id}`});
  return [
    {label: m.letInButton(n), data: data('in'), style: 'success'},
    {label: m.dismissButton(n), data: data('no')},
  ];
}

/** Let somebody in, audited. The note for them; undefined when they were in already, so nobody is told twice. */
function letIn(deps: WhitelistDeps, ownerId: number, id: number, now: number): Notice | undefined {
  const {config, store} = deps;
  const added = store.transaction(() => {
    if (!store.users.approve(id, now)) return false;
    store.audit.record({action: 'whitelist_add', telegramId: ownerId, detail: String(id)}, now);
    return true;
  });
  if (!added) return undefined;
  const user = store.users.get(id);
  const theirLang = langFor(user?.lang, user?.language_code, config.defaultLang);
  return {telegramId: id, reply: {text: messages(theirLang).approvedNotice()}};
}

/** How many people a page of the list shows: as many as a phone's screen holds with their buttons, long names too. */
export const WAITING_PER_PAGE = 4;

/** Who waits for the owner's answer: anybody who ever wrote to the bot, but for the owner and the blocked. */
function waitingPeople({config, store}: WhitelistDeps): UserRow[] {
  return store.users
    .waiting()
    .filter((u) => !isOwner(config, u.telegram_id) && !isBlocked(config, u.telegram_id));
}

/** A date as the lists show it, in `TZ`: 2026-10-02. */
const dateIn = (tz: string): ((at: number) => string) => {
  const date = new Intl.DateTimeFormat('sv-SE', {timeZone: tz, dateStyle: 'short'});
  return (at) => date.format(at);
};

/** A page of those who wait, the latest first, each with their buttons; undefined when nobody does. */
function waitingList(deps: WhitelistDeps, page: number, lang: Lang): Reply | undefined {
  const people = waitingPeople(deps);
  if (people.length === 0) return undefined;
  const m = messages(lang);
  const date = dateIn(deps.config.tz);
  const pages = Math.ceil(people.length / WAITING_PER_PAGE);
  // The last person of the last page was just decided on: the page before it.
  const at = Math.min(Math.max(1, page), pages);
  const first = (at - 1) * WAITING_PER_PAGE;
  const shown = people.slice(first, first + WAITING_PER_PAGE);
  const turn = (to: number, label: string): ReplyButton => ({
    label,
    data: encodeCallback({ns: 'wl', code: '0', step: to, arg: 'page'}),
  });
  const turns = [
    ...(at > 1 ? [turn(at - 1, m.newerButton())] : []),
    ...(at < pages ? [turn(at + 1, m.olderButton())] : []),
  ];
  return {
    text: m.waitingList(
      shown.map((u, i) => {
        const name = clipText(oneLine(u.first_name ?? ''), 12);
        const username = u.username ? `@${u.username}` : m.noUsername();
        return `${first + i + 1}. ${name} ${username}\nID ${u.telegram_id} · ${date(u.last_seen_at!)}`;
      }),
      people.length,
      at,
      pages,
    ),
    buttons: [
      ...shown.map((u, i) => decideButtons(u.telegram_id, at, lang, first + i + 1)),
      ...(turns.length ? [turns] : []),
    ],
  };
}

/** What a press under somebody who waits did: the popup, what its message says now, and a note for them. */
export interface GatePress {
  answer: Answer;
  message: Reply;
  notify?: Notice | undefined;
}

/**
 * The owner's buttons (`wl:0:<page>:in_<id> | no_<id> | page`); undefined for data they never had. A press can come twice
 * or after a typed command: letting in somebody who is in tells nobody, and dismissing them changes nothing and says so.
 * The message about one person then says how it stands, without buttons; the list is drawn again without them.
 */
export function gatePress(
  deps: WhitelistDeps,
  ownerId: number,
  cb: CallbackData,
  lang: Lang,
  now: number,
): GatePress | undefined {
  const {store} = deps;
  const m = messages(lang);
  const list = (page: number): Reply => waitingList(deps, page, lang) ?? {text: m.nobodyWaiting()};
  if (cb.arg === 'page') return {answer: {}, message: list(cb.step)};
  const choice = /^(in|no)_(\d{1,16})$/.exec(cb.arg);
  if (!choice) return undefined;
  const id = Number(choice[2]);
  const wantsIn = choice[1] === 'in';
  const notify = wantsIn ? letIn(deps, ownerId, id, now) : undefined;
  const user = store.users.get(id);
  const isIn = user?.whitelisted_at != null;
  if (!isIn) {
    const last = store.audit.lastAtGate(id)?.action;
    if (last !== 'whitelist_dismiss' && last !== 'whitelist_remove') {
      store.audit.record(
        {action: 'whitelist_dismiss', telegramId: ownerId, detail: String(id)},
        now,
      );
    }
  }
  const label = userLabel(id, user);
  const answer: Answer = isIn && !wantsIn ? {text: m.whitelistAlready(label), alert: true} : {};
  if (cb.step === 0) {
    const did = isIn ? m.gateLetIn() : m.gateDismissed();
    return {answer, message: {text: [did, ...personLines(id, user, lang)].join('\n')}, notify};
  }
  const did = isIn ? m.whitelistAdded(label) : m.whitelistDismissed(label);
  const rest = list(cb.step);
  return {answer, message: {...rest, text: `${did}\n\n${rest.text}`}, notify};
}

const ID = /^\d{1,16}$/;
const REMOVE = ['remove', 'rm', 'del', 'delete'];

/**
 * The owner's `/whitelist`: `list` (the default), `<id>` or `add <id>` to approve, `remove <id>` to withdraw. Only
 * the owner reaches it — anyone else gets the unknown-command reply, so the command can't be discovered. Every
 * change is audited. The list also says who is waiting ({@link gatePress} answers its buttons). It works with the gate
 * off too (approve friends before switching it on), and says so.
 */
export function whitelistCommand(
  deps: WhitelistDeps,
  ownerId: number,
  args: readonly string[],
  lang: Lang,
  now: number,
): WhitelistOutcome {
  const {config, store} = deps;
  const m = messages(lang);
  const withGateNote = (text: string): Reply => ({
    text: config.whitelistEnabled ? text : `${text}\n\n${m.whitelistGateOff()}`,
  });
  const [first, second, ...rest] = args;
  const sub = first?.toLowerCase();
  const target = (raw: string | undefined): number | undefined =>
    raw !== undefined && ID.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;

  if (rest.length > 0) return {reply: {text: m.whitelistUsage()}};

  if (sub === undefined || (sub === 'list' && second === undefined)) {
    const date = dateIn(config.tz);
    const lines = store.users
      .whitelisted()
      .map((u) => `${userLabel(u.telegram_id, u)} · ${date(u.whitelisted_at!)}`);
    const waiting = waitingList(deps, 1, lang);
    return {
      reply: withGateNote(lines.length ? m.whitelistList(lines) : m.whitelistEmpty()),
      ...(waiting ? {waiting} : {}),
    };
  }

  const addId = second === undefined ? target(first) : sub === 'add' ? target(second) : undefined;
  if (addId !== undefined) {
    const label = userLabel(addId, store.users.get(addId));
    const notify = letIn(deps, ownerId, addId, now);
    if (!notify) return {reply: withGateNote(m.whitelistAlready(label))};
    return {reply: withGateNote(m.whitelistAdded(label)), notify};
  }

  const removeId = sub !== undefined && REMOVE.includes(sub) ? target(second) : undefined;
  if (removeId !== undefined) {
    const label = userLabel(removeId, store.users.get(removeId));
    // Both or neither: without the row, somebody taken out would ask again.
    const removed = store.transaction(() => {
      if (!store.users.revoke(removeId, now)) return false;
      store.audit.record(
        {action: 'whitelist_remove', telegramId: ownerId, detail: String(removeId)},
        now,
      );
      return true;
    });
    return {reply: withGateNote(removed ? m.whitelistRemoved(label) : m.whitelistNotListed(label))};
  }

  return {reply: {text: m.whitelistUsage()}};
}
