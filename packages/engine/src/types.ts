/** The languages the bot speaks: 繁體中文 first, English for English clients (03 §11). */
export type Lang = 'zh' | 'en';

/** How a table plays (04 §6): around one real table, or remotely. One setting, different defaults. */
export type Mode = 'in_person' | 'online';
export const MODES: readonly Mode[] = ['in_person', 'online'];

/** A seat number: 1…N, the order people sit in (clockwise in person, 04 §5). */
export type Seat = number;
