import {Converter} from 'opencc-js/cn2t';
import {foldVariants} from './words.js';

/**
 * A word as Taiwan writes it (07 §5.1, §5.3): the LLM's words go through OpenCC's Simplified → Traditional with
 * Taiwan's phrases (`s2twp`: 软件 → 軟體, 鼠标 → 滑鼠, 方便面 → 泡麵, 出租车 → 計程車), then two things OpenCC doesn't do
 * for a party game — the variant characters a Taiwanese keyboard types both ways, folded to the everyday one (OpenCC
 * writes 臺 for 台: 陽臺, 月臺; `VARIANTS`), and a short map of mainland words it leaves alone (地鐵, 摩托車, 菠蘿) to
 * Taiwan's (捷運, 機車, 鳳梨).
 */

/** Built on first use: a bot without an LLM never pays for OpenCC's dictionaries. */
let s2twp: ((text: string) => string) | undefined;
let s2tw: ((text: string) => string) | undefined;

/**
 * Mainland words OpenCC's `s2twp` leaves as they are, as Taiwan says them — whole words only (a word is one term).
 * Keys are in OpenCC's output, folded. Edit freely: it is a curator's list, like the static pairs.
 */
export const TAIWAN_WORDS: Readonly<Record<string, string>> = {
  地鐵: '捷運',
  地鐵站: '捷運站',
  公交車: '公車',
  公交: '公車',
  摩托車: '機車',
  出租車: '計程車',
  大巴: '遊覽車',
  西紅柿: '番茄',
  菠蘿: '鳳梨',
  酸奶: '優格',
  紅薯: '地瓜',
  獼猴桃: '奇異果',
  薯片: '洋芋片',
  雪糕: '冰棒',
  冰激凌: '冰淇淋',
  盒飯: '便當',
  外賣: '外送',
  便利店: '便利商店',
  酒店: '飯店',
  賓館: '旅館',
  服務員: '服務生',
  空調: '冷氣',
  洗髮水: '洗髮精',
  沐浴露: '沐浴乳',
  洗衣液: '洗衣精',
  柔順劑: '柔軟精',
  洗潔精: '洗碗精',
  電飯煲: '電鍋',
  電飯鍋: '電鍋',
  垃圾筒: '垃圾桶',
  紙巾: '面紙',
  // What `s2twp` converts from Simplified, written in Traditional characters (kept as written otherwise).
  軟件: '軟體',
  網絡: '網路',
  信息: '資訊',
  視頻: '影片',
  鼠標: '滑鼠',
  打印機: '印表機',
  內存: '記憶體',
  硬盤: '硬碟',
  屏幕: '螢幕',
  方便麵: '泡麵',
  自行車: '腳踏車',
  短信: '簡訊',
  激光: '雷射',
  三文魚: '鮭魚',
  金槍魚: '鮪魚',
  圓珠筆: '原子筆',
  橡皮: '橡皮擦',
  訂書機: '釘書機',
  黃油: '奶油',
  芝士: '起司',
  乒乓球: '桌球',
  檯球: '撞球',
  台球: '撞球',
  保安: '警衛',
  小區: '社區',
  寫字樓: '辦公大樓',
};

/**
 * A word the LLM wrote, as the bot would store it: NFKC, without whitespace, punctuation or symbols, in Traditional
 * characters — with Taiwan's phrases (`s2twp`) **only when it was written in Simplified ones** — its variants folded, and
 * a mainland word replaced by Taiwan's.
 *
 * Phrases only for Simplified text (the owner's first dev boot, 2026-10-17): `s2twp`'s phrase table rewrites Traditional
 * words too — 博客來 (a Taiwanese bookshop) became 部落格來 — so a word already in Traditional characters keeps its
 * spelling, and {@link TAIWAN_WORDS} takes the Traditional forms of the mainland words OpenCC would have caught (軟件, 網絡).
 */
export function toTaiwan(word: string): string {
  const phrases = (s2twp ??= Converter({from: 'cn', to: 'twp'}));
  const characters = (s2tw ??= Converter({from: 'cn', to: 'tw'}));
  const cleaned = word.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
  // Already Traditional, character for character (variants folded): kept as written.
  const simplified = foldVariants(characters(cleaned)) !== foldVariants(cleaned);
  const traditional = foldVariants(simplified ? phrases(cleaned) : cleaned);
  return TAIWAN_WORDS[traditional] ?? traditional;
}
