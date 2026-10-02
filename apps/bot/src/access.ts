import type {BotConfig, Lang} from './config.js';
import type {Reply} from './reply.js';
import type {Store} from './store/database.js';
import type {UserRow} from './store/users.js';
import {langFor, messages} from './telegram/i18n.js';

/**
 * Who may do what (03 §10). Identity is always the Telegram `from.id`; a name is only ever shown. There are two
 * global roles: the **owner** (`OWNER_TELEGRAM_ID`: ops commands, never gated) and everyone else. The host is a
 * per-table role (P1). This module is grammY-free, so the console (P1) gates exactly like the bot.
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

/** The gate's answer: the user's own id, to send to the owner, with a button that copies it. */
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

/** What the owner's `/whitelist` did. */
export interface WhitelistOutcome {
  reply: Reply;
  /** A note for the user who was just approved. Best effort: they may never have started the bot. */
  notify?: {telegramId: number; reply: Reply};
}

export interface WhitelistDeps {
  config: Pick<BotConfig, 'whitelistEnabled' | 'defaultLang' | 'tz'>;
  store: Pick<Store, 'users' | 'audit'>;
}

const ID = /^\d{1,16}$/;
const REMOVE = ['remove', 'rm', 'del', 'delete'];

/**
 * The owner's `/whitelist`: `list` (the default), `<id>` or `add <id>` to approve, `remove <id>` to withdraw. Only
 * the owner reaches it — anyone else gets the unknown-command reply, so the command can't be discovered. Every
 * change is audited. It works with the gate off too (approve friends before switching it on), and says so.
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
    const date = new Intl.DateTimeFormat('sv-SE', {timeZone: config.tz, dateStyle: 'short'});
    const lines = store.users
      .whitelisted()
      .map((u) => `${userLabel(u.telegram_id, u)} · ${date.format(u.whitelisted_at!)}`);
    return {reply: withGateNote(lines.length ? m.whitelistList(lines) : m.whitelistEmpty())};
  }

  const addId = second === undefined ? target(first) : sub === 'add' ? target(second) : undefined;
  if (addId !== undefined) {
    const label = userLabel(addId, store.users.get(addId));
    if (!store.users.approve(addId, now)) return {reply: withGateNote(m.whitelistAlready(label))};
    store.audit.record({action: 'whitelist_add', telegramId: ownerId, detail: String(addId)}, now);
    const user = store.users.get(addId);
    const theirLang = langFor(user?.lang, user?.language_code, config.defaultLang);
    return {
      reply: withGateNote(m.whitelistAdded(label)),
      notify: {telegramId: addId, reply: {text: messages(theirLang).approvedNotice()}},
    };
  }

  const removeId = sub !== undefined && REMOVE.includes(sub) ? target(second) : undefined;
  if (removeId !== undefined) {
    const label = userLabel(removeId, store.users.get(removeId));
    if (!store.users.revoke(removeId, now))
      return {reply: withGateNote(m.whitelistNotListed(label))};
    store.audit.record(
      {action: 'whitelist_remove', telegramId: ownerId, detail: String(removeId)},
      now,
    );
    return {reply: withGateNote(m.whitelistRemoved(label))};
  }

  return {reply: {text: m.whitelistUsage()}};
}
