// How a word is used: its kinds of use, the measure words it takes, and words that contain a character.
// Reads data/usage.txt (made by tools/build_usage.py). Nothing here touches the screen or saved data.
import { searchKey, splitPinyin, joinWord, samePinyin } from "./pinyin.js";
import { isHan } from "./strokes.js";

const KINDS = {
  n: "noun", v: "verb", a: "adjective", d: "adverb", q: "measure word", r: "pronoun", m: "number", p: "preposition", c: "conjunction",
  u: "particle", f: "place or time", e: "exclamation", i: "phrase", k: "suffix", h: "prefix", b: "only inside words",
};
const NOT_LISTED = 9; // level of words that aren't on the HSK list

let words = null; // simplified -> its rows, one per reading
let counted = null; // measure word -> [{row, use, place}] for the nouns that take it
let loading = null;

function read(text) {
  words = new Map();
  counted = new Map();
  for (const line of text.split("\n")) {
    if (!line) continue;
    const [simplified, traditional, pinyin, level, rank, ...rest] = line.split("\t");
    const uses = rest.map((cell) => {
      const from = cell.indexOf(":");
      const to = cell.lastIndexOf(":");
      const measures = cell.slice(to + 1).split(",").filter(Boolean).map((m) => {
        const gap = m.indexOf(" ");
        return { simplified: m.slice(0, gap), pinyin: m.slice(gap + 1) };
      });
      return { kind: cell.slice(0, from), meanings: cell.slice(from + 1, to).split("; "), measures };
    });
    const row = { simplified, traditional: traditional || simplified, pinyin, level: Number(level), rank: Number(rank), uses };
    words.has(simplified) ? words.get(simplified).push(row) : words.set(simplified, [row]);
    for (const use of uses)
      use.measures.forEach((m, place) => {
        if (!counted.has(m.simplified)) counted.set(m.simplified, []);
        counted.get(m.simplified).push({ row, use, place, pinyin: m.pinyin });
      });
  }
}

/** Resolves once usages can be looked up. */
export function load() {
  loading ??= (async () => {
    const response = await fetch(new URL("../data/usage.txt", import.meta.url));
    if (!response.ok) throw new Error(`Usage file: ${response.status}`);
    read(await response.text());
  })().catch((error) => {
    loading = null; // allow another try
    throw error;
  });
  return loading;
}
export const ready = () => !!words;

const letters = (pinyin) => searchKey(pinyin).letters;
const byLevel = (a, b) => a.level - b.level || a.rank - b.rank;

/** The row for a word as it is read and written here. */
function rowOf(simplified, traditional, pinyin, mine) {
  const sound = searchKey(pinyin);
  // 后 and 後 are both 后 in simplified, so the meaning helps to choose.
  const familiar = (row) => row.uses.some((u) => u.meanings.some((m) => wordings(m).some((w) => mine.has(w))));
  const score = (row) => (searchKey(row.pinyin).tones === sound.tones ? 0 : 4) + (!traditional || row.traditional === traditional ? 0 : 1) + (familiar(row) ? 0 : 2);
  return (words.get(simplified) ?? []).filter((r) => letters(r.pinyin) === sound.letters).sort((a, b) => score(a) - score(b) || byLevel(a, b))[0];
}

/** "to put; let go" -> ["put", "let go"], so the user's wording can be matched with the dictionary's. */
const wordings = (meaning) => {
  const low = meaning.toLowerCase();
  // "dish (of food)" counts as both "dish" and "dish of food".
  return [low.replace(/\([^()]*\)/g, " "), low.replace(/[()]/g, " ")].flatMap((text) => text.split(/[;,/]/))
    .map((s) => s.replace(/\s+/g, " ").trim().replace(/^(to be|to|be|a|an|the) /, "").replace(/[?!.…]+$/, "").replace(/wards$/, "ward")).filter(Boolean);
};

/** Is it "yí" or "yì" before this syllable? */
const one = (pinyin) => (/4/.test(pinyin.split(" ")[0]) ? "yí" : "yì");

/** "one book": the shortest phrase that shows a measure word at work. */
function phrase(measure, noun) {
  return {
    simplified: `一${measure.simplified}${noun.simplified}`, traditional: `一${measure.traditional}${noun.traditional}`,
    pinyin: `${one(measure.pinyin)} ${joinWord(measure.pinyin)} ${joinWord(noun.pinyin)}`,
  };
}

const fullMeasure = (m) => ({ ...m, traditional: (words.get(m.simplified) ?? []).find((r) => r.pinyin === m.pinyin && r.uses.some((u) => u.kind === "q"))?.traditional ?? m.simplified });

const MOST_USES = 4;
const MOST_MEANINGS = 3;

/**
 * How a word is used, for {simplified, traditional, pinyin, meaning}. Null if it isn't in the data.
 * own: kinds of use covered by the user's meaning. uses: the others, [{kind, meanings, measures, phrase}].
 * counts: for a measure word, phrases with nouns that take it.
 */
export function usageOf({ simplified, traditional, pinyin, meaning }) {
  const mine = new Set(wordings(meaning ?? ""));
  const row = words && rowOf(simplified, traditional, pinyin, mine);
  if (!row) return null;
  const own = new Set();
  let uses = row.uses.map((use) => {
    const rest = use.meanings.filter((m) => !wordings(m).some((w) => mine.has(w)));
    if (rest.length < use.meanings.length && KINDS[use.kind]) own.add(KINDS[use.kind]);
    const short = rest.filter((m) => m.length <= 90);
    const measures = use.measures.slice(0, 3).map(fullMeasure);
    return {
      code: use.kind, kind: KINDS[use.kind] ?? "", meanings: (short.length ? short : rest).slice(0, MOST_MEANINGS),
      measures: measures.map((m) => ({ simplified: m.simplified, traditional: m.traditional, pinyin: joinWord(m.pinyin) })),
      phrase: measures.length && [...simplified].length <= 4 ? phrase(measures[0], row) : null,
    };
  }).filter((u) => u.meanings.length || u.measures.length);
  if (/\b(measure|classifier)\b/i.test(meaning ?? "") && row.uses.some((u) => u.kind === "q")) own.add(KINDS.q);
  // With no wording in common, the label is only safe if there is a single kind it could be.
  if (!own.size && mine.size) {
    const kinds = new Set(row.uses.map((u) => u.kind));
    if (kinds.size === 1 && "nvad".includes(row.uses[0].kind || "-")) own.add(KINDS[row.uses[0].kind]);
    else if (/^to /.test(meaning) && kinds.has("v")) own.add("verb");
  }
  // Uses with a measure word matter most, then the labelled ones; the dictionary's order is kept otherwise.
  const weight = (u) => (u.measures.length ? 0 : u.code === "b" ? 3 : u.code ? 1 : 2);
  const kept = new Set([...uses].sort((a, b) => weight(a) - weight(b)).slice(0, MOST_USES));
  uses = uses.filter((u) => kept.has(u));
  return { own: [...own], uses, counts: row.uses.some((u) => u.kind === "q") ? countedBy(row) : [] };
}

/** Everyday nouns that take this measure word. */
function countedBy(measure) {
  const seen = new Set();
  const nouns = (counted.get(measure.simplified) ?? [])
    .filter((c) => letters(c.pinyin) === letters(measure.pinyin) && c.row.level < NOT_LISTED && [...c.row.simplified].length <= 3 && !c.row.simplified.includes(measure.simplified))
    .sort((a, b) => (a.place > 0) - (b.place > 0) || byLevel(a.row, b.row))
    .filter((c) => !seen.has(c.row.simplified) && seen.add(c.row.simplified))
    .slice(0, 4);
  return nouns.length < 2 ? [] : nouns.map((c) => ({ ...phrase(measure, c.row), meaning: c.use.meanings[0] }));
}

/** The same syllable, allowing for a light tone (xuésheng) and the shifting tones of 一 and 不. */
function sameSound(a, b, char) {
  const [x, y] = [searchKey(a), searchKey(b)];
  return x.letters === y.letters && (!x.tones || !y.tones || x.tones === y.tones || "一不".includes(char));
}

/** Does the character keep this sound and this traditional form in the word? 银行 doesn't show how 行 xíng is used. */
function sameCharacter(char, word, syllables) {
  const chars = [...word.simplified];
  const others = [...(word.traditional || word.simplified)];
  return chars.some((c, i) => c === char.simplified
    && (others.length !== chars.length || !char.traditional || others[i] === char.traditional)
    && (!syllables?.[i] || sameSound(syllables[i], char.pinyin, c)));
}

const suits = (text) => {
  const chars = [...text];
  return chars.length >= 2 && chars.length <= 4 && chars.every(isHan);
};

/**
 * Words that use a character: from the user's textbook lessons, then their list, then everyday words, easiest first.
 * lessons and entries are the saved ones. Returns [{simplified, traditional, pinyin, meaning, lesson, have}].
 */
export function wordsWith(char, lessons, entries, limit = 16) {
  if ([...char.simplified].length !== 1 || !isHan(char.simplified)) return [];
  const own = [...entries].filter((e) => e.simplified.includes(char.simplified));
  const pinyinOf = (e) => e.readings?.[0]?.text ?? "";
  const found = new Map();
  const add = (word, syllables) => {
    if (found.has(word.simplified) || !word.pinyin || !word.meaning || !suits(word.simplified) || !sameCharacter(char, word, syllables)) return;
    found.set(word.simplified, { ...word, have: own.some((e) => e.simplified === word.simplified && samePinyin(pinyinOf(e), word.pinyin)) });
  };
  const cut = (word) => splitPinyin(word.pinyin, [...word.simplified].length);
  for (const lesson of [...lessons].sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : a.order - b.order)))
    for (const { simplified, traditional, pinyin, meaning } of lesson.rows ?? [])
      // Sentence patterns such as "lái VERB qù" aren't words.
      if (simplified?.includes(char.simplified) && !/…|\.\.|[A-Z]{2}/.test(pinyin ?? "")) add({ simplified, traditional, pinyin, meaning, lesson }, cut({ simplified, pinyin }));
  for (const e of own) add({ simplified: e.simplified, traditional: e.traditional, pinyin: pinyinOf(e), meaning: e.meaning }, cut({ simplified: e.simplified, pinyin: pinyinOf(e) }));
  if (words) {
    const listed = [];
    for (const [simplified, rows] of words)
      if (simplified.length > 1 && simplified.includes(char.simplified)) for (const row of rows) if (row.level < NOT_LISTED) listed.push(row);
    for (const row of listed.sort(byLevel))
      add({ simplified: row.simplified, traditional: row.traditional, pinyin: joinWord(row.pinyin), meaning: row.uses[0].meanings.slice(0, 2).join("; ") }, row.pinyin.split(" "));
  }
  return [...found.values()].slice(0, limit);
}
