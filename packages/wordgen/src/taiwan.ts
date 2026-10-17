import {Converter} from 'opencc-js/cn2t';
import {foldVariants} from './words.js';

/**
 * A word as Taiwan writes it (07 §5.1, §5.3): the LLM's words go through OpenCC's Simplified → Traditional, **character
 * for character** (`s2tw`), then two things OpenCC doesn't do for a party game — the variant characters a Taiwanese
 * keyboard types both ways, folded to the everyday one (OpenCC writes 臺 for 台: 陽臺, 月臺; `VARIANTS`), and a map of
 * mainland words to Taiwan's (地鐵 → 捷運, 摩托車 → 機車, 軟件 → 軟體).
 *
 * **No phrase table** (the owner's live checks, 2026-10-17): OpenCC's `s2twp` rewrites words by its phrases — the
 * model's 博客來 (a Taiwanese bookshop) became 部落格來, and 宏观 became 巨集觀 (宏 as "macro" in its IT phrases) — so the
 * vocabulary it would fix is in {@link TAIWAN_WORDS} instead, where a wrong entry can be seen and edited.
 */

/** Built on first use: a bot without an LLM never pays for OpenCC's dictionaries. */
let s2tw: ((text: string) => string) | undefined;

/**
 * Mainland words as Taiwan says them — whole words only (a word is one term). Keys are in Traditional characters, as
 * OpenCC's `s2tw` gives them, folded. Edit freely: it is a curator's list, like the static pairs.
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
  土豆片: '洋芋片',
  概率: '機率',
};

/**
 * A word the LLM wrote, as the bot would store it: NFKC, without whitespace, punctuation or symbols, in Traditional
 * characters (OpenCC `s2tw`, character for character — a Traditional word keeps its spelling), its variants folded, and
 * a mainland word replaced by Taiwan's.
 */
export function toTaiwan(word: string): string {
  const characters = (s2tw ??= Converter({from: 'cn', to: 'tw'}));
  const cleaned = word.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
  const traditional = foldVariants(characters(cleaned));
  return TAIWAN_WORDS[traditional] ?? traditional;
}
