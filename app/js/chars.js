// Takes words apart into their characters, each with the reading and meaning it has in that word.
// Nothing here touches the screen or saved data.
import { searchKey, splitPinyin, joinWord } from "./pinyin.js";
import { mainReadings } from "./parse.js";
import { isHan } from "./strokes.js";

const lettersOf = (pinyin) => searchKey(pinyin).letters;
const firstReading = (entry) => entry.readings?.[0]?.text ?? "";

/** How each of n characters is pronounced in a word: from the dictionary if it has the word, else by cutting the pinyin. */
function syllablesOf(simplified, pinyin, n, dict) {
  const hit = dict.exact(simplified).find((h) => h.simplified === simplified && lettersOf(h.pinyin) === lettersOf(pinyin));
  const numbered = hit?.pinyin.split(" ");
  return numbered?.length === n ? numbered : splitPinyin(pinyin, n) ?? [];
}

/** The dictionary entry for a character as it is used in a word. */
function reading(char, traditional, syllable, dict) {
  let hits = dict.exact(char).filter((h) => h.simplified === char);
  const written = hits.filter((h) => h.traditional === traditional);
  if (written.length) hits = written;
  if (!syllable) return mainReadings(hits)[0];
  const { letters, tones } = searchKey(syllable);
  const sound = hits.filter((h) => lettersOf(h.pinyin) === letters || (char === "儿" && letters === "r"));
  // A light or shifted tone inside a word (the sheng of xuésheng) still belongs to the full reading, shēng.
  const exact = tones ? sound.filter((h) => searchKey(h.pinyin).tones === tones) : [];
  return mainReadings(exact.length ? exact : sound.length ? sound : hits)[0];
}

/** The first few senses, without the dictionary's notes on measure words: "greens (CL:棵 (kē))" -> "greens". */
export const short = (meaning) =>
  meaning.replace(/\s*\(CL:(?:[^()]|\([^()]*\))*\)/g, "").split("; ").map((s) => s.trim()).filter((s) => s && !/^measure word:/.test(s)).slice(0, 3).join("; ");

/** [{simplified, traditional, pinyin, meaning}] for each different character of a word. Empty for single characters. */
export function charactersOf({ simplified, traditional, pinyin }, dict) {
  const chars = [...simplified].filter(isHan);
  if (chars.length < 2) return [];
  const others = [...(traditional || simplified)].filter(isHan);
  const sounds = syllablesOf(simplified, pinyin, chars.length, dict);
  const seen = new Set();
  return chars.flatMap((char, i) => {
    if (seen.has(char)) return [];
    seen.add(char);
    const hit = reading(char, others.length === chars.length ? others[i] : "", sounds[i], dict);
    return hit ? [{ simplified: char, traditional: hit.traditional, pinyin: joinWord(hit.pinyin).toLowerCase(), meaning: short(hit.meaning) }] : [];
  });
}

const SPOKEN = { 这: "zhei", 哪: "nei", 那: "nei" }; // other ways to say zhè, nǎ and nà, not other meanings
/** Is this character, with this sound, among some entries? */
const has = (index, c) => (index.get(c.simplified) ?? []).some((letters) => letters === lettersOf(c.pinyin) || lettersOf(c.pinyin) === SPOKEN[c.simplified]);

/**
 * The characters of some words that aren't in the list yet. words: {simplified, traditional, pinyin}.
 * Returns one list per word, so each can be saved with the word that brings it in.
 */
export function missingCharacters(words, entries, dict) {
  const index = new Map();
  const note = (simplified, pinyin) => index.set(simplified, [...(index.get(simplified) ?? []), lettersOf(pinyin)]);
  for (const e of entries) if ([...e.simplified].length === 1) note(e.simplified, firstReading(e));
  for (const w of words) if ([...w.simplified].length === 1) note(w.simplified, w.pinyin);
  return words.map((word) => charactersOf(word, dict).filter((c) => {
    if (has(index, c)) return false;
    note(c.simplified, c.pinyin);
    return true;
  }));
}

/** For the back of a card: the user's own wording for a character where they have it, else the dictionary's. */
export function explain(word, entries, dict) {
  return charactersOf(word, dict).map((c) => {
    const own = entries.find((e) => e.simplified === c.simplified && lettersOf(firstReading(e)) === lettersOf(c.pinyin));
    return own ? { ...c, traditional: own.traditional, pinyin: firstReading(own), meaning: own.meaning || c.meaning } : c;
  });
}

/** The meaning with the word itself blanked out ("VERB + 起来" -> "VERB + __"), for a card that asks for the word. */
export const withoutAnswer = ({ meaning = "", simplified, traditional }) =>
  [simplified, traditional].filter(Boolean).reduce((text, word) => text.replaceAll(word, "__"), meaning);
