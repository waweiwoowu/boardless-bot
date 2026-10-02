import {describe, expect, it} from 'vitest';
import type {GameDef} from '../src/contract.js';
import {createRegistry, GameRegistry} from '../src/registry.js';
import {parseSeatList} from '../src/seats.js';
import {toyGame} from '../src/toy/index.js';
import {pick, seatLabel, seatStatusMark, TextBuilder} from '../src/ui.js';

describe('parseSeatList — typed seat numbers (05 §6)', () => {
  it('reads every way of writing 1, 3 and 4', () => {
    for (const text of [
      '1 3 4',
      '1,3,4',
      '1, 3, 4',
      '1、3、4',
      '1，3，4',
      '１３４',
      '134',
      ' 1  3 4 ',
    ]) {
      expect(parseSeatList(text, 5), text).toEqual({ok: true, seats: [1, 3, 4]});
    }
  });

  it('reads compact numbers only at tables of 9 or fewer, where every seat is one digit', () => {
    expect(parseSeatList('1 10', 10)).toEqual({ok: true, seats: [1, 10]});
    expect(parseSeatList('110', 10)).toEqual({ok: false, error: 'range', seat: 110});
    expect(parseSeatList('7', 10)).toEqual({ok: true, seats: [7]});
  });

  it('names the first seat that does not exist, or is repeated', () => {
    expect(parseSeatList('1 6', 5)).toEqual({ok: false, error: 'range', seat: 6});
    expect(parseSeatList('0 1', 5)).toEqual({ok: false, error: 'range', seat: 0});
    expect(parseSeatList('1 3 1', 5)).toEqual({ok: false, error: 'duplicate', seat: 1});
  });

  it('leaves text that is not a list of numbers alone', () => {
    for (const text of ['hello', '1 and 3', '/join 4821', '', '1.5', '一 三']) {
      expect(parseSeatList(text, 5), text).toBeUndefined();
    }
  });
});

describe('TextBuilder', () => {
  it('records spoiler spans in UTF-16 units, emoji included', () => {
    const msg = new TextBuilder()
      .line('🎭 你的身分：')
      .spoiler('梅林 🧙')
      .line()
      .add('end')
      .build({protect: true});
    expect(msg.text).toBe('🎭 你的身分：\n梅林 🧙\nend');
    const [range] = msg.spoilers!;
    expect(msg.text.slice(range!.offset, range!.offset + range!.length)).toBe('梅林 🧙');
    expect(range).toEqual({offset: 9, length: 5});
    expect(msg.protect).toBe(true);
  });

  it('drops trailing newlines, and a message without spoilers has none', () => {
    expect(new TextBuilder().line('a').line().build()).toEqual({text: 'a'});
  });
});

describe('seat helpers', () => {
  const seats = [
    {seat: 1, name: '小明', host: true, fake: false, status: 'active' as const},
    {seat: 3, name: 'Amy', host: false, fake: false, status: 'left' as const},
  ];
  it('labels a seat number first, then the name', () => {
    expect(seatLabel(3, {lang: 'zh', seats})).toBe('3 號 Amy');
    expect(seatLabel(3, {lang: 'en', seats})).toBe('#3 Amy');
    expect(seatLabel(2, {lang: 'zh', seats})).toBe('2 號');
  });
  it('marks a seat that left or cannot be reached', () => {
    expect(seatStatusMark(seats[0])).toBe('');
    expect(seatStatusMark(seats[1])).toBe(' 🚪');
    expect(seatStatusMark({...seats[0]!, status: 'unreachable'})).toBe(' 📵');
  });
  it('pick chooses the copy for the language', () => {
    expect(pick('zh')('中', 'en')).toBe('中');
    expect(pick('en')('中', 'en')).toBe('en');
  });
});

describe('the game registry', () => {
  it('finds a game by id or alias, NFKC- and case-insensitively', () => {
    const registry = new GameRegistry([toyGame as GameDef]);
    expect(registry.get('toy')).toBe(toyGame);
    expect(registry.resolve('多數決')).toBe(toyGame);
    expect(registry.resolve(' MAJORITY ')).toBe(toyGame);
    expect(registry.resolve('ＴＯＹ')).toBe(toyGame);
    expect(registry.resolve('avalon')).toBeUndefined();
    expect(registry.list()).toEqual([toyGame]);
  });

  it('refuses two games with one name', () => {
    const twin = {...toyGame, module: {...toyGame.module, id: 'twin'}} as GameDef;
    expect(() => new GameRegistry([toyGame as GameDef, twin])).toThrow(/used by both toy and twin/);
  });

  it('refuses a dev-only game in prod (the toy game)', () => {
    expect(() => createRegistry([toyGame as GameDef], {prod: true})).toThrow(/dev-only/);
    expect(createRegistry([toyGame as GameDef], {prod: false}).get('toy')).toBe(toyGame);
  });
});
