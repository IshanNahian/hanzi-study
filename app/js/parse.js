// Turns pasted lesson text or a CSV file into rows, and works out what needs checking.
// Nothing here touches the screen or saved data.
import { SYLLABLE, searchKey, samePinyin, toMarks, joinWord } from "./pinyin.js";

const HAN_TEXT = /^[\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}][\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}，。？！、…·,?!. ]*$/u;
const HAN_START = /^[\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]+/u;
const HAS_HAN = /[\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]/u;
/** Every number of syllables these bare letters could be, e.g. "xian" -> {1, 2}. */
function syllableCounts(letters) {
  const ways = Array.from({ length: letters.length + 1 }, () => new Set());
  ways[0].add(0);
  for (let end = 1; end <= letters.length; end++)
    for (let start = Math.max(0, end - 7); start < end; start++)
      if (ways[start].size && SYLLABLE.test(letters.slice(start, end))) for (const n of ways[start]) ways[end].add(n + 1);
  return ways[letters.length];
}

const PINYIN_ONLY = /^[a-zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü:1-5'’\- ,.?!]+$/i;
const hasTone = (text) => searchKey(text).tones.length > 0;
const looksPinyin = (text) => PINYIN_ONLY.test(text) && !!searchKey(text).letters && syllableCounts(searchKey(text).letters).size > 0;

/** Take pinyin off the front of "xué sheng student". count: how many characters it should cover, or 0 if unknown. */
function takePinyin(text, count) {
  const words = text.split(" ");
  let best = 0;
  for (let n = 1; n <= words.length; n++) {
    const part = words.slice(0, n).join(" ");
    if (!looksPinyin(part)) break;
    if (count) {
      const { letters, tones } = searchKey(part);
      const counts = syllableCounts(letters);
      // The likeliest number of syllables: xué is one, though x-u-e could be split; xī'ān is two.
      const likely = Math.max(Math.min(...counts), tones.length, part.split(/['’ -]/).filter(Boolean).length);
      if (likely === count) return [part, words.slice(n).join(" ")];
      if (likely > count) break;
      if (counts.has(count) || (likely === count - 1 && /r[1-5]?$/i.test(part))) best = n;
      if (best === n && /r[1-5]?$/i.test(part) && !hasTone(words[n] ?? "")) break; // 点儿 is one syllable, diǎnr
    } else if (hasTone(words[n - 1])) best = n;
    else break;
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/** Rows of cells, honouring "quoted, cells". */
function splitCells(text, delimiter) {
  const rows = [[]];
  let cell = "", quoted = false;
  const endCell = () => { rows.at(-1).push(cell.trim()); cell = ""; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === delimiter) endCell();
    else if (c === "\n") { endCell(); rows.push([]); }
    else cell += c;
  }
  endCell();
  return rows.filter((r) => r.some(Boolean));
}

const HEADINGS = {
  simplified: ["simplified", "hanzi", "character", "characters", "chinese", "word", "汉字", "漢字", "简体", "简体字", "生词"],
  traditional: ["traditional", "繁體", "繁体", "繁體字", "繁体字"],
  pinyin: ["pinyin", "pronunciation", "reading", "拼音"],
  meaning: ["meaning", "english", "definition", "translation", "gloss", "英文"],
  notes: ["notes", "note"],
  unit: ["unit"],
  part: ["part"],
  lesson: ["lesson", "section"],
};
const headingOf = (cell) => Object.keys(HEADINGS).find((k) => HEADINGS[k].includes(cell.toLowerCase()));

/** "Unit 3, Part 2", "Lesson 3-2" or "3-2" -> {unit, part} */
function lessonCode(text) {
  const m = /^(?:unit|lesson|chapter)?\s*(\d{1,3})(?:\s*(?:[-–.]|,?\s*part)\s*(\d{1,3}))?:?$/i.exec(text.trim());
  return m && (m[2] || /[a-z]/i.test(text)) ? { unit: m[1], part: m[2] ?? "" } : null;
}

const tidyMeaning = (text) => text.replace(/^[\s\-–—:：=,，;)）\]]+|\s+$/g, "");

function pickDelimiter(text) {
  if (text.includes("\t")) return "\t";
  const lines = text.split("\n").filter((l) => l.trim());
  for (const d of [",", ";", "|", "，"]) {
    const able = lines.filter((l) => l.includes(d));
    if (!able.length) continue;
    if ((splitCells(lines[0], d)[0] ?? []).filter(headingOf).length >= 2) return d;
    const firstCells = able.map((l) => splitCells(l, d)[0][0]);
    const good = firstCells.filter((c) => HAN_TEXT.test(c) || (looksPinyin(c) && hasTone(c)) || lessonCode(c));
    if (able.length >= lines.length * 0.6 && good.length >= able.length * 0.8) return d;
  }
  return null;
}

function fromCells(cells) {
  const row = { simplified: "", traditional: "", pinyin: "", meaning: "" };
  const rest = [];
  for (const cell of cells) {
    if (!cell) continue;
    const both = HAN_TEXT.test(cell) ? null : /^(\S+?)\s*[(（[/]\s*([^\s)）\]]+)\s*[)）\]]?$/u.exec(cell);
    if (HAN_TEXT.test(cell) && !row.simplified) row.simplified = cell;
    else if (HAN_TEXT.test(cell) && !row.traditional) row.traditional = cell;
    else if (both && !row.simplified && HAN_TEXT.test(both[1]) && HAN_TEXT.test(both[2])) [, row.simplified, row.traditional] = both;
    else if (lessonCode(cell) && !row.unit) Object.assign(row, lessonCode(cell));
    else rest.push(cell);
  }
  const length = [...row.simplified].filter((c) => HAS_HAN.test(c)).length;
  let at = rest.findIndex((c) => looksPinyin(c) && hasTone(c));
  // Pinyin without tones only counts when it fits the characters and something else gives the meaning.
  if (at < 0 && length && rest.length > 1) at = rest.findIndex((c) => looksPinyin(c) && syllableCounts(searchKey(c).letters).has(length));
  if (at >= 0) [row.pinyin] = rest.splice(at, 1);
  row.meaning = rest.join("; ");
  return row;
}

function fromLine(line) {
  const text = line.replace(/^\s*(?:\d+\s*[.)、]|[•*·\-–])\s*/, "").replace(/\s+/g, " ").trim();
  let simplified = "", traditional = "", rest = text;
  const han = HAN_START.exec(text);
  if (han) {
    simplified = han[0];
    rest = text.slice(simplified.length);
    const second = /^\s*[(（[/|]?\s*([\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]+)\s*[)）\]]?/u.exec(rest);
    if (second && [...second[1]].length === [...simplified].length) {
      traditional = second[1];
      rest = rest.slice(second[0].length);
    } else if (second && second[1]) {
      // More characters after a space or comma: a phrase, kept whole.
      const phrase = /^[\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}，。？！、…· ]+/u.exec(rest)?.[0] ?? "";
      simplified += phrase.trimEnd();
      rest = rest.slice(phrase.length);
    }
    rest = rest.replace(/^[，。？！、…]+/, (m) => ((simplified += m), ""));
  }
  const lead = /^[\s\-–—:：=,，|(（[/]+/.exec(rest)?.[0] ?? "";
  rest = rest.slice(lead.length);
  if (/[(（[/]/.test(lead)) rest = rest.replace(/[)）\]/]/, " ").replace(/\s+/g, " "); // "(xuésheng)"
  const length = [...simplified].filter((c) => HAS_HAN.test(c)).length;
  const [pinyin, meaning] = takePinyin(rest, length);
  return { simplified, traditional, pinyin: pinyin.replace(/[,:]+$/, ""), meaning: tidyMeaning(meaning) };
}

/** Read pasted text or CSV. Returns {rows, unread}: unread lists lines that made no sense. */
export function parseLesson(raw) {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").normalize("NFC");
  const delimiter = pickDelimiter(text);
  const lines = delimiter ? splitCells(text, delimiter) : text.split("\n").map((l) => l.trim()).filter(Boolean);
  let columns = null;
  let place = {};
  const rows = [], unread = [];
  lines.forEach((line, i) => {
    const cells = delimiter ? line : [line];
    const whole = cells.filter(Boolean).join(" ");
    if (i === 0) {
      const names = cells.map(headingOf);
      if (names.filter(Boolean).length >= 2 || (names[0] && cells.length === 1)) return (columns = names);
    }
    const heading = cells.filter(Boolean).length <= 2 && !HAS_HAN.test(whole) && lessonCode(whole);
    if (heading && !columns) return (place = heading);
    let row;
    if (columns?.length > 1) {
      row = { simplified: "", traditional: "", pinyin: "", meaning: "" };
      columns.forEach((name, c) => { if (name && cells[c]) row[name] = cells[c]; });
      if (row.lesson) Object.assign(row, lessonCode(row.lesson) ?? {});
      if (!row.simplified && row.traditional) row.simplified = row.traditional;
      delete row.lesson;
    } else row = delimiter ? fromCells(cells) : fromLine(line);
    if (!row.simplified && !(row.pinyin && looksPinyin(row.pinyin))) return unread.push(whole);
    row.pinyin = toMarks(row.pinyin);
    rows.push({ ...place, ...row });
  });
  return { rows, unread };
}

// ---------- Matching rows with the dictionary ----------

const MINOR = /^(\(?(old|archaic)\b|(old |unofficial |archaic |erroneous |Japanese )*variant of|used in |surname |see )/;
const SELDOM = "妳牠朢醣瞭"; // traditional forms that are rarely the one wanted
const USUAL = "后于里干余几愿云准松筑采"; // simplified characters whose everyday meaning has a different traditional form
const minor = (h) => MINOR.test(h.meaning) || (h.traditional !== h.simplified && h.traditional !== "週"
  && (SELDOM.includes(h.traditional) || h.meaning.includes("variant of")));
const PUNCTUATION = /[，。？！、…·,?!. ]/gu;

/** Drop rare readings (surnames, variants) when an everyday one exists, and repeats. */
export function mainReadings(hits) {
  const everyday = hits.filter((h) => !minor(h));
  const seen = new Set();
  const kept = (everyday.length ? everyday : hits).filter((h) => {
    const key = `${h.simplified}|${h.traditional}|${h.pinyin.toLowerCase()}`;
    return !seen.has(key) && seen.add(key);
  });
  // Equally common: put the usual traditional form first.
  const usual = (h) => (h.traditional !== h.simplified) === USUAL.includes(h.simplified);
  return kept.sort((a, b) => b.common - a.common || (a.simplified === b.simplified ? usual(b) - usual(a) : 0));
}

const option = (hit) => ({
  simplified: hit.simplified, traditional: hit.traditional, pinyin: joinWord(hit.pinyin),
  meaning: hit.meaning.split("; ").slice(0, 4).join("; "),
});
const distinct = (items, key) => new Set(items.map(key)).size;
const sound = (hit) => { const k = searchKey(hit.pinyin); return `${k.letters}${k.tones}`; };

/** Same syllables, ignoring tones that one side leaves out. */
function soundsLike(typed, hit) {
  const a = searchKey(typed), b = searchKey(hit.pinyin);
  return a.letters === b.letters && (!a.tones || a.tones === b.tones);
}

/** Spell out a phrase the dictionary doesn't have, from the longest words it does have. */
function piecedTogether(text, dict) {
  const chars = [...text];
  let simplified = "", traditional = "";
  const pinyin = [];
  for (let i = 0; i < chars.length; ) {
    let hit = null, size = 0;
    for (size = Math.min(6, chars.length - i); size > 0 && !hit; size--)
      hit = mainReadings(dict.exact(chars.slice(i, i + size).join("")))[0] ?? null;
    if (hit) {
      size++;
      simplified += hit.simplified;
      traditional += hit.traditional;
      pinyin.push(joinWord(hit.pinyin));
      i += size;
    } else {
      if (HAS_HAN.test(chars[i])) return null;
      simplified += chars[i];
      traditional += chars[i++];
    }
  }
  return { simplified, traditional, pinyin: pinyin.join(" ") };
}

/**
 * Fill in a row from the dictionary and say what, if anything, the person must confirm.
 * dict: {exact(text), byPinyin(text)}. Returns the row plus {check, options}.
 * check is "" or one of: reading, traditional, character, differs, guess, missing.
 */
export function resolve(row, dict) {
  const filled = { ...row, check: "", options: [] };
  const take = (hit) => {
    const o = option(hit);
    return { ...filled, simplified: o.simplified, traditional: row.traditional || o.traditional,
      pinyin: hasTone(row.pinyin) ? row.pinyin : o.pinyin, meaning: row.meaning || o.meaning };
  };

  if (!row.simplified) {
    const wanted = row.meaning.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
    const score = (h) => wanted.filter((w) => new RegExp(`\\b${w}`).test(h.meaning.toLowerCase())).length * 100 + h.common;
    const hits = mainReadings(dict.byPinyin(row.pinyin).filter((h) => soundsLike(row.pinyin, h))).sort((a, b) => score(b) - score(a));
    if (!hits.length) return { ...filled, check: "missing" };
    if (hits.length === 1) return { ...take(hits[0]), check: "" };
    return { ...take(hits[0]), check: "character", options: hits.slice(0, 6).map(option).map((o) => ({ ...o, gloss: o.meaning, meaning: row.meaning || o.meaning })) };
  }

  const bare = row.simplified.replace(PUNCTUATION, "");
  let all = dict.exact(row.simplified);
  if (!all.length && bare !== row.simplified) all = dict.exact(bare);
  if (row.traditional) {
    const same = all.filter((h) => h.traditional === row.traditional || h.simplified === row.traditional);
    if (same.length) all = same;
  }
  const hits = mainReadings(all);

  if (!hits.length) {
    const guess = piecedTogether(row.simplified, dict);
    if (!guess) return { ...filled, traditional: row.traditional || row.simplified, check: row.pinyin ? "" : "missing" };
    const settled = hasTone(row.pinyin) && (row.traditional || guess.traditional === guess.simplified);
    return { ...filled, simplified: row.traditional ? row.simplified : guess.simplified, traditional: row.traditional || guess.traditional,
      pinyin: row.pinyin || guess.pinyin, check: settled ? "" : "guess" };
  }

  let fits = hits;
  if (row.pinyin) {
    fits = mainReadings(all.filter((h) => soundsLike(row.pinyin, h)));
    if (!fits.length) return { ...take(hits[0]), pinyin: row.pinyin, check: "differs", options: hits.slice(0, 6).map(option).map((o) => ({ ...o, gloss: o.meaning, meaning: row.meaning || o.meaning })) };
  }
  const options = fits.slice(0, 6).map(option).map((o) => ({ ...o, gloss: o.meaning, meaning: row.meaning || o.meaning }));
  if (distinct(fits, sound) > 1) return { ...take(fits[0]), check: "reading", options };
  if (distinct(fits, (h) => h.traditional) > 1) return { ...take(fits[0]), check: "traditional", options };
  return take(fits[0]);
}

/** Other everyday readings of an entry, as marked pinyin. Used to warn in the add form. */
export function otherReadings(simplified, pinyin, dict) {
  const hits = mainReadings(dict.exact(simplified));
  const readings = [...new Set(hits.map((h) => joinWord(h.pinyin)))];
  return { known: readings.some((r) => samePinyin(r, pinyin)), others: readings.filter((r) => !samePinyin(r, pinyin)) };
}
