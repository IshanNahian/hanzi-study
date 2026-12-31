// Pinyin helpers: numbered input (xue2) to tone marks (xué), and search keys.

const MARKS = { a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", ü: "ǖǘǚǜ" };
const PLAIN = {};
for (const [vowel, marked] of Object.entries(MARKS))
  [...marked].forEach((m, i) => (PLAIN[m] = [vowel, i + 1]));

const FINAL =
  "iang|iong|uang|ueng|iao|ian|ing|uai|uan|üan|ang|eng|ong|ai|ei|ao|ou|an|en|er|ia|ie|iu|in|ua|uo|ui|un|ue|üe|ün|a|o|e|i|u|ü";
export const SYLLABLE = new RegExp(`^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(${FINAL})r?$`);

function markSyllable(letters, tone) {
  if (tone === 5) return letters;
  const low = letters.toLowerCase();
  let at = low.indexOf("a");
  if (at < 0) at = low.indexOf("e");
  if (at < 0) at = low.indexOf("ou");
  if (at < 0) at = Math.max(...[..."iouü"].map((v) => low.lastIndexOf(v)));
  if (at < 0) return letters;
  const mark = MARKS[low[at]][tone - 1];
  return letters.slice(0, at) + (letters[at] === low[at] ? mark : mark.toUpperCase()) + letters.slice(at + 1);
}

// In a run like "xuesheng" typed before a digit, the digit belongs to the last syllable.
function lastSyllableStart(run) {
  const low = run.toLowerCase();
  for (let i = 0; i < low.length; i++) if (SYLLABLE.test(low.slice(i))) return i;
  return 0;
}

const fixU = (s) => s.replace(/u:/g, "ü").replace(/U:/g, "Ü").replace(/v/g, "ü").replace(/V/g, "Ü");

/** "ni3 hao3" -> "nǐ hǎo", "xue2sheng5" -> "xuésheng". Text that already has marks is kept. */
export function toMarks(text) {
  return fixU(text).replace(/([A-Za-züÜ]+)([1-5])/g, (_, run, digit) => {
    const at = lastSyllableStart(run);
    return run.slice(0, at) + markSyllable(run.slice(at), Number(digit));
  });
}

/** Dictionary pinyin "xi1 an1" -> one word, "xī'ān". */
export function joinWord(numbered) {
  return numbered
    .split(" ")
    .map((s) => toMarks(s))
    .reduce((word, s) => word + (word && /^[aoeāáǎàōóǒòēéěè]/i.test(s) ? "'" : "") + s, "");
}

/** Search key: bare letters plus the tones in order, leaving out neutral tones. */
export function searchKey(text) {
  let letters = "";
  let tones = "";
  for (const c of fixU(text).toLowerCase().normalize("NFC")) {
    if (PLAIN[c]) {
      letters += PLAIN[c][0];
      tones += PLAIN[c][1];
    } else if (/[a-zü]/.test(c)) letters += c;
    else if (/[1-4]/.test(c)) tones += c;
  }
  return { letters, tones };
}

/** True when two spellings mean the same pinyin, ignoring spaces and case. */
export function samePinyin(a, b) {
  const x = searchKey(a);
  const y = searchKey(b);
  return x.letters === y.letters && x.tones === y.tones;
}

/**
 * Cut marked pinyin into one piece per character: ("xuésheng", 2) -> ["xué", "sheng"].
 * A final r can stand for 儿: ("yìdiǎnr", 3) -> ["yì", "diǎn", "r"]. Null if it can't be cut that way.
 */
export function splitPinyin(text, count) {
  const words = toMarks(text).normalize("NFC").split(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+/i).filter(Boolean);
  const joined = words.join("");
  const edges = new Set();
  words.reduce((at, w) => (edges.add(at), at + w.length), 0);
  const memo = new Map();
  // Best way to cut the text from `at` into `left` pieces: [cost, pieces]. Lower cost is likelier.
  const best = (at, left) => {
    if (at === joined.length) return left === 0 ? [0, []] : null;
    if (left === 0) return null;
    const key = `${at} ${left}`;
    if (memo.has(key)) return memo.get(key);
    let found = null;
    for (let end = Math.min(joined.length, at + 7); end > at; end--) {
      if ([...edges].some((e) => e > at && e < end)) continue;
      const piece = joined.slice(at, end);
      const { letters, tones } = searchKey(piece);
      const lone = letters === "r" && at > 0;
      if (tones.length > 1 || !(lone || SYLLABLE.test(letters))) continue;
      const rest = best(end, left - 1);
      if (!rest) continue;
      // Without an apostrophe, a syllable inside a word starts with a consonant.
      const cost = rest[0] + (lone ? 1 : 0) + (!edges.has(at) && /^[aeoiuü]/.test(letters) ? 3 : 0);
      if (!found || cost < found[0]) found = [cost, [piece, ...rest[1]]];
    }
    memo.set(key, found);
    return found;
  };
  return best(0, count)?.[1] ?? null;
}
