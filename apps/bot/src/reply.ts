/**
 * An answer to one update that knows nothing about Telegram, so the console can render it too (P1). P1 grows it
 * into 03 §3's `UiMessage`: spoilers, coloured buttons and step-token callbacks.
 */
export interface Reply {
  /** Plain text, no parse mode (user-chosen names need no escaping). Split past 4096 characters when sent. */
  text: string;
  /** Rows of buttons under the (last part of the) message. */
  buttons?: ReplyButton[][];
  /** Send without a notification sound: only your turn, results and game over buzz a phone (02 §6). */
  silent?: boolean;
}

/** A button that needs no callback: it copies a text, or opens a link. */
export type ReplyButton = {label: string; copyText: string} | {label: string; url: string};
