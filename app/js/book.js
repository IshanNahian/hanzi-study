// Finds the lessons in a textbook PDF, from the lines that pdf.js gives (tabs mark columns).
// Written for Cornelius Kubler's "Written Chinese" books: each lesson has a "New Characters and
// Words" section with numbered characters, the words that use them, and a "New Words in ... 11-2" list.
// Nothing here touches the screen or saved data.
import { searchKey, samePinyin, splitPinyin } from "./pinyin.js";

const HAN = "\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}";
const ONLY_HAN = new RegExp(`^[${HAN}]+$`, "u");
const PINYIN = /^[-a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü'’ .()/,…]+$/i;

/** The books print third tones with a rounded mark (jiŭ); the app uses the pointed one (jiǔ). */
export const fixTones = (text) =>
  text.normalize("NFC").replace(/[ăĕĭŏŭĂĔĬŎŬ]/g, (c) => "ǎěǐǒǔǍĚǏǑǓ"["ăĕĭŏŭĂĔĬŎŬ".indexOf(c)]);

let gb = null;
const FIRST = 947; // where 啊, the first character of the GB 2312 standard, sits in the books' display font
/**
 * The large coloured characters use a font without readable text: each comes out as an unrelated
 * letter whose number is the character's place in the GB 2312 list. "" if it isn't one.
 */
export function decodeGlyph(glyph) {
  let n = glyph.codePointAt(0) - FIRST;
  if (n < 0) return "";
  if (n >= 3755) n += 5; // the standard leaves five empty places here
  const row = Math.floor(n / 94);
  if (row > 71) return "";
  gb ??= new TextDecoder("gb18030");
  const char = gb.decode(new Uint8Array([0xb0 + row, 0xa1 + (n % 94)]));
  return ONLY_HAN.test(char) ? char : "";
}

/**
 * Read a cell like "对面 (對面)". The display font's characters can arrive in the wrong order, so
 * besides the plain reading this returns every character seen, for settle() to put in order.
 */
export function readHanzi(cell) {
  let inside = false;
  const out = { simplified: "", traditional: "", pool: [] };
  for (const c of cell.replace(/\.{2,}/g, "…")) {
    if (c === "(" || c === "（" || c === "\x10") inside = true;
    else if (c === ")" || c === "）" || c === "\x11") inside = false;
    else {
      const plain = c.normalize("NFC");
      const char = ONLY_HAN.test(plain) || /[A-Z…]/.test(c) ? plain
        : c > "\u02ff" && !/[\u2000-\u2bff\u3000-\u303f\uff00-\uffef]/.test(c) ? decodeGlyph(c) : "";
      if (!char) continue;
      out[inside ? "traditional" : "simplified"] += char;
      if (ONLY_HAN.test(char)) out.pool.push(char);
    }
  }
  return out;
}

const tidy = (meaning) =>
  meaning.normalize("NFKC").replace(/\s*\[[A-Z][A-Za-z+/, ]*\]\d*/g, "").replace(/[“”]/g, "").replace(/\s+/g, " ").replace(/^[\s;,]+|[\s;,]+$/g, "");
const open = (text) => (text.match(/\(/g)?.length ?? 0) > (text.match(/\)/g)?.length ?? 0);

/** "fēngwèi(r)" -> "fēngwèi", "fǎ/fá" -> "fǎ", "hàn (T)" -> "hàn" */
const tidyPinyin = (text) => fixTones(text).replace(/\s*\((r|T|B)\)/g, "").replace(/\/.*$/, "").replace(/\.{2,}/g, "…").replace(/^-|[-.]$/g, "").trim();

/** One table row: {number, simplified, traditional, pinyin, meaning}, or null for ordinary text. */
function readRow(line) {
  const cells = line.replace(/\x03/g, " ").split("\t").map((c) => c.trim()).filter((c) => /[^\x00-\x20]/.test(c));
  const number = /^(\d{1,4})(?:\s+|$)/.exec(cells[0] ?? "")?.[1] ?? "";
  if (number) cells[0] = cells[0].slice(number.length).trim();
  const at = cells.findIndex((c, i) => i > 0 && PINYIN.test(fixTones(c)) && /[a-zü]/i.test(c));
  if (at < 1 || at === cells.length - 1) return null;
  const hanzi = cells.slice(0, at).join(" ");
  if (/[A-Za-z]{2}/.test(hanzi)) return null;
  return { number, ...readHanzi(hanzi), pinyin: tidyPinyin(cells[at]), meaning: cells.slice(at + 1).join(" ") };
}

/**
 * Collects lessons page by page. Call add(lines) for each page in order, then lessons().
 * Each lesson is {unit, part, rows}; rows have kind "character" or "word".
 */
export function lessonFinder() {
  const found = [];
  let lesson = null; // the one being read
  let last = null; // the row that a wrapped meaning belongs to
  const finish = () => {
    if (lesson?.rows.length) found.push(lesson);
    lesson = last = null;
  };
  return {
    add(lines) {
      for (const line of lines) {
        if (/^New Characters and Words$/i.test(line)) {
          finish();
          lesson = { unit: "", part: "", rows: [] };
          continue;
        }
        if (!lesson) continue;
        const code = /^New Words in \S+ (\d+)-(\d+)/.exec(line);
        if (code) {
          [, lesson.unit, lesson.part] = code;
          last = null;
          continue;
        }
        if (/^Reading Exercises/.test(line)) {
          finish();
          continue;
        }
        const row = readRow(line);
        if (row) {
          const { number, ...rest } = row;
          last = { ...rest, kind: number ? "character" : "word" };
          lesson.rows.push(last);
        } else if (last && last.kind === "word" && (open(last.meaning) || /\[[A-Z/]+\]\d*$/.test(line)) && !line.includes("\t")) last.meaning += ` ${line}`;
        else last = null;
      }
    },
    lessons() {
      finish();
      let previous = null;
      for (const l of found) {
        // A lesson without a "New Words in 11-2" line follows on from the one before.
        if (!l.unit && previous) Object.assign(l, { unit: previous.unit, part: String(Number(previous.part) + 1) });
        previous = l;
        for (const row of l.rows) row.meaning = tidy(row.meaning);
      }
      return found;
    },
  };
}

// ---------- Checking rows against their pinyin ----------

const hanOnly = (text) => [...text].filter((c) => ONLY_HAN.test(c));

// Spoken readings the books use that the dictionary leaves out.
const ALSO = { 那: "nei", 哪: "nei", 这: "zhei", 這: "zhei", 和: "han", 谁: "shei", 誰: "shei" };
/** "A gēn B yíyàng" -> "gēn yíyàng": the letters stand for any word. */
const spoken = (pinyin) => pinyin.replace(/(?<![a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü])[A-Z]+(?![a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü])/g, " ").trim();

/** Could this character be read like this? Tones are ignored, since they shift inside words. */
function readsAs(char, syllable, dict) {
  const { letters } = searchKey(syllable);
  if (ALSO[char] === letters) return true;
  if (char === "儿" || char === "兒") if (letters === "r" || letters === "er") return true;
  return dict.exact(char).some((h) => [letters, letters.replace(/r$/, "")].includes(searchKey(h.pinyin).letters));
}
const fits = (chars, pinyin, dict) => {
  const parts = chars.length ? splitPinyin(pinyin, chars.length) : null;
  return !!parts && parts.every((p, i) => readsAs(chars[i], p, dict));
};

/** Put a jumbled set of characters into the order of the pinyin. Extra or repeated ones are left out. */
function inOrder(pool, pinyin, dict) {
  const set = [...new Set(pool)];
  for (let n = Math.min(12, pool.length); n > 0; n--) {
    const parts = splitPinyin(pinyin, n);
    if (!parts) continue;
    const left = [...pool];
    const picked = [];
    const place = (i) => {
      if (i === n) return true;
      for (const c of set) {
        const at = left.indexOf(c);
        if (at < 0 || !readsAs(c, parts[i], dict)) continue;
        left.splice(at, 1);
        picked.push(c);
        if (place(i + 1)) return true;
        picked.pop();
        left.splice(at, 0, c);
      }
      return false;
    };
    if (place(0)) return picked;
  }
  return null;
}

const simplify = (char, dict) => dict.exact(char).find((h) => h.traditional === char)?.simplified ?? char;

/** The traditional form of each character: as the book prints it elsewhere, or from the dictionary. */
function traditionalOf(chars, pinyin, dict, known) {
  const word = dict.exact(chars.join("")).find((h) => searchKey(h.pinyin).letters === searchKey(pinyin).letters);
  if (word && chars.length > 1) return word.traditional;
  const parts = splitPinyin(pinyin, chars.length) ?? [];
  return chars.map((c, i) => {
    if (known.has(c)) return known.get(c);
    const hits = dict.exact(c).filter((h) => h.simplified === c);
    const same = hits.filter((h) => !parts[i] || searchKey(h.pinyin).letters === searchKey(parts[i]).letters);
    const usable = same.length ? same : hits;
    return !usable.length || usable.some((h) => h.traditional === c && !/variant of|surname/.test(h.meaning)) ? c : usable[0].traditional;
  }).join("");
}

/**
 * Make sure a lesson's rows say what the page says. Sets row.sure when the characters agree with the
 * pinyin; otherwise clears the characters, so the person is asked to pick from the dictionary.
 */
export function settle(rows, dict) {
  const lessonChars = new Set();
  const known = new Map(); // simplified -> traditional, as printed in this lesson
  for (const row of rows) {
    let chars = hanOnly(row.simplified);
    const printed = hanOnly(row.traditional);
    const pinyin = spoken(row.pinyin);
    row.sure = fits(chars, pinyin, dict);
    if (!row.sure && fits(printed, pinyin, dict)) {
      // Only the traditional form came through whole.
      const word = dict.exact(printed.join("")).find((h) => h.traditional === printed.join(""));
      chars = word ? [...word.simplified] : printed.map((c) => simplify(c, dict));
      row.sure = true;
      row.simplified = chars.join("");
    }
    if (!row.sure) {
      chars = inOrder(row.pool.filter((c) => simplify(c, dict) === c || !row.pool.includes(simplify(c, dict))), pinyin, dict);
      if (chars) chars = chars.map((c) => simplify(c, dict));
      else {
        // A character is missing from the PDF's text: look for the one word that has the rest,
        // or, if nothing came through, the one that uses this lesson's characters.
        const same = dict.byPinyin(pinyin).filter((h) => searchKey(h.pinyin).tones === searchKey(pinyin).tones);
        const near = row.pool.length ? same.filter((h) => row.pool.every((c) => h.simplified.includes(c) || h.traditional.includes(c)))
          : same.filter((h) => [...h.simplified].some((c) => lessonChars.has(c)));
        if (new Set(near.map((h) => h.simplified)).size === 1) chars = [...near[0].simplified];
      }
      row.sure = !!chars;
      row.simplified = (chars ?? []).join("");
    }
    if (!row.sure) {
      row.traditional = "";
      continue;
    }
    const valid = printed.length === chars.length && printed.every((c, i) => c === chars[i] || simplify(c, dict) === chars[i] || dict.exact(c).some((h) => h.simplified === chars[i]));
    if (row.kind === "character") lessonChars.add(row.simplified);
    if (valid) printed.forEach((c, i) => known.set(chars[i], c));
    else row.traditional = "";
  }
  for (const row of rows)
    if (row.sure && !row.traditional) {
      const letters = [...traditionalOf(hanOnly(row.simplified), spoken(row.pinyin), dict, known)];
      row.traditional = [...row.simplified].map((c) => (ONLY_HAN.test(c) ? letters.shift() : c)).join("");
    }
  // A new character usually appears again as its own first word: keep one row with both meanings.
  const kept = [];
  for (const { pool, ...row } of rows) {
    const twin = row.sure && kept.find((k) => k.sure && k.simplified === row.simplified && samePinyin(k.pinyin, row.pinyin));
    if (!twin) kept.push(row);
    else {
      const senses = twin.meaning.split("; ");
      twin.meaning = [...senses, ...row.meaning.split("; ").filter((s) => !senses.includes(s))].join("; ");
    }
  }
  return kept;
}
