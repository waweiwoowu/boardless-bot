import {describe, expect, it} from 'vitest';
import {TELEGRAM_TEXT_LIMIT, splitMessageText} from '../src/telegram/message-limit.js';

describe('splitMessageText', () => {
  it('returns a text that fits as its one part, unchanged', () => {
    expect(splitMessageText('hello\n\nworld')).toEqual(['hello\n\nworld']);
    const exact = 'x'.repeat(TELEGRAM_TEXT_LIMIT);
    expect(splitMessageText(exact)).toEqual([exact]);
  });

  it('breaks between paragraphs first, so a section stays whole', () => {
    const a = `A:\n${'a'.repeat(30)}`;
    const b = `B:\n${'b'.repeat(30)}`;
    const c = `C:\n${'c'.repeat(30)}`;
    expect(splitMessageText(`${a}\n\n${b}\n\n${c}`, 80)).toEqual([`${a}\n\n${b}`, c]);
  });

  it('breaks a paragraph too long on its own between lines', () => {
    const lines = Array.from({length: 10}, (_, i) => `line ${i} ${'.'.repeat(10)}`);
    const parts = splitMessageText(lines.join('\n'), 60);
    expect(parts.every((p) => p.length <= 60)).toBe(true);
    // Nothing is lost or reordered — only the line breaks between parts go.
    expect(parts.join('\n')).toBe(lines.join('\n'));
  });

  it('does not send a short header alone before a paragraph that must be split anyway', () => {
    const lines = Array.from({length: 10}, (_, i) => `line ${i} ${'.'.repeat(10)}`);
    const parts = splitMessageText(`Votes\n\n${lines.join('\n')}`, 60);
    expect(parts[0]!.startsWith(`Votes\n\n${lines[0]}`)).toBe(true);
    expect(parts.every((p) => p.length <= 60)).toBe(true);
  });

  it('cuts a single over-long line, but never through an emoji', () => {
    const line = `${'x'.repeat(9)}😀${'y'.repeat(5)}`; // the emoji is two code units, at 9–10
    const parts = splitMessageText(line, 10);
    expect(parts).toEqual(['x'.repeat(9), `😀${'y'.repeat(5)}`]);
    expect(parts.join('')).toBe(line);
  });

  it('keeps every part within the real limit for a long game record', () => {
    // A 10-player Avalon vote track with every proposal: the kind of output that outgrows one message (08 §5).
    const record = [
      '📜 投票紀錄｜阿瓦隆 4821',
      ...Array.from({length: 5}, (_, round) =>
        [
          `\n第 ${round + 1} 輪（4 人）`,
          ...Array.from(
            {length: 60},
            (_, i) => ` ${round + 1}-${i + 1} 👑4 → 1,4,7,9　✅ 1 3 4 7 9　❌ 2 5 6 8 10　否決`,
          ),
        ].join('\n'),
      ),
    ].join('\n');
    expect(record.length).toBeGreaterThan(TELEGRAM_TEXT_LIMIT);
    const parts = splitMessageText(record);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length > 0 && p.length <= TELEGRAM_TEXT_LIMIT)).toBe(true);
  });
});
