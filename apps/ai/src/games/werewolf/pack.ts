import {without} from '../../core/ask.js';

/**
 * What a wolf never says aloud: that it is one, that it has teammates, or who they are. Its prompts forbid it, and the
 * model still wrote its private reasoning into a speech now and then ("6、8是隊友不能幫，把票給4號"): the fact sheet names
 * its pack. So a sentence that shows the pack is dropped before the table hears it. The model isn't asked again: only a
 * wolf's speech would take longer then, which tells the table as much.
 *
 * A wolf talks of wolves as everybody does ("3 號可能是 5 號的隊友", "你說我是狼，證據呢？"): none of that is dropped.
 */

/** "I'm a wolf", but for what others say of it and an if. */
const IS_ONE: readonly RegExp[] = [
  /(?<![說懷疑驗查指控咬為得果要假設信當猜覺認踩打殺點喊叫標定罵]|說是|以為|不)我(?:就|才|也|真的|其實|確實)*是(?:一?[個隻匹])?(?:狼(?!人殺)|壞人)(?!\s*(?:嗎|的話|還|[？?]))/,
  /(?<!\b(?:if|think|thinks|say|says|said|claim|claims|claimed|that|because|call|calls)\s)\bI(?:['’]m| am| was)\s+(?:really\s+|actually\s+)?(?:an?\s+|the\s+)?(?:were)?wol(?:f|ves)\b(?!\s+hunt)/i,
];

/** "My teammate", "we wolves", "we killed #3 last night"; not "6 isn't my teammate", nor what others say or ask. */
const HAS_MATES: readonly RegExp[] = [
  /(?<![問說認指賴]|[點咬疑](?=我狼)|不是|(?:你|他|號)[^，,。]{0,6}[問說認指賴][^，,。]{0,8})(?:我|我們|咱們)(?:的|這邊的|[和跟])?狼?(?:隊友|同伴|同夥|夥伴)(?!\s*(?:嗎|[？?]))|(?:隊友|同伴|同夥)(?:們)?(?:不能|別|不要|先)/,
  /我(?:們)?(?:暫時|先|這輪|今天|絕對|當然|也|才)*(?:不|不會|不能|不想|不敢|怎麼可能|怎麼會)(?:投|踩|票|出賣|害)(?:給|掉)?(?:自己)?(?:的)?(?:隊友|同伴|同夥|自己人)/,
  /我們(?:[兩三幾][個隻匹])?是?狼(?:人|隊)?(?!人殺|下|坑)/,
  /我們(?:昨晚|昨夜|今晚|昨天|夜裡|晚上|一起)*(?:要|會|想|再|就|先|把[^，,。]{1,8})?[刀殺]/,
  /(?<!\bnot\s|\b(?:says?|said|claims?|claimed|thinks?|asks?|asked)\s[^,.]{0,20})\b(?:my|our)\s+(?:fellow\s+|wolf\s+)?(?:pack|packmates?|teammates?|partners?|wol(?:f|ves))\b|\bfellow\s+(?:were)?wol(?:f|ves)\b|(?<!\b(?:makes?|made|calls?|called|thinks?)\s)\b(?:us|we)\s+(?:were)?wolves\b/i,
  /\bwe\s+(?:should\s+|will\s+|can\s+|must\s+)?kill(?:ed)?\s+(?:#|seat|player|\d)/i,
];

/** "… are teammates": a secret when it is said of its own pack alone. "6 is a wolf" isn't: 6 may have been shown. */
const ARE_MATES =
  /(?<!不)(?:是|當)狼?(?:隊友|同伴|同夥|自己人)(?!\s*(?:嗎|[？?]))|\b(?:is|are)\s+(?:a\s+)?(?:teammates?|packmates?|partners?)\b/i;

/** One seat, a secret when it is a mate's: "my wolf teammate #8", "defending packmates is bad, so I won't help #4". */
const NAMES_ONE: readonly RegExp[] = [
  /(\d{1,2})\s*號?\s*狼(?:隊友|同伴|同夥)/,
  /狼(?:隊友|同伴|同夥)\s*(\d{1,2})/,
  /\b(?:pack|team)mates?\b.*\bI\s+(?:won['’]t|can['’]t|cannot|will not)\s+(?:help|defend|protect|save|cover)\s+(?:for\s+)?(?:#|seat\s+|player\s+)?(\d{1,2})/i,
];

/** "#2 says 1 and 6 are on one team, I agree": the seats, a secret when it agrees to its own pack. */
const AGREES =
  /(?:我|(\d{1,2})\s*號?)\s*[和跟與、]\s*(?:我|(\d{1,2})\s*號?)\s*是?(?:同一?|一)[隊夥組邊]的?[^。！!]{0,4}我(?:也|完全|很|覺得?)*(?:認同|同意|贊成|合理|有道理)/;

const seatsIn = (text: string): number[] => [...text.matchAll(/\d{1,2}/g)].map((m) => Number(m[0]));

/**
 * Whether a wolf's sentence tells the table of its pack, its own seat included. {@link ARE_MATES} is asked of each part
 * by itself, since each names its own seats: "6 is a teammate, vote for 4".
 */
export function showsPack(sentence: string, pack: readonly number[]): boolean {
  if ([...IS_ONE, ...HAS_MATES].some((says) => says.test(sentence))) return true;
  if (NAMES_ONE.some((one) => pack.includes(Number(one.exec(sentence)?.[1])))) return true;
  const agreed = AGREES.exec(sentence)
    ?.slice(1)
    .filter((seat) => seat !== undefined);
  if (agreed?.every((seat) => pack.includes(Number(seat)))) return true;
  return sentence.split(/[，,；;]|\.{2,}/).some((part) => {
    const seats = ARE_MATES.test(part) ? seatsIn(part) : [];
    return seats.length > 0 && seats.every((seat) => pack.includes(seat));
  });
}

/** What the table hears of a wolf's words: '' when nothing else is left. */
export const withoutPack = (text: string, pack: readonly number[]): string =>
  without(text, (sentence) => showsPack(sentence, pack));
