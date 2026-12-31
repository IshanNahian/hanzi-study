// The words every list starts with: both textbooks, from data/textbooks.txt (made by tools/build_textbooks.py).
// They aren't copied into anyone's saved data. A word is only saved once it's studied, edited or deleted,
// and a word the person already has is never shown twice.
// Nothing here touches the screen or saved data.
import { searchKey } from "./pinyin.js";

const HAN = /[\u3007\u3400-\u9fff]/g;

/** Words that are also a pattern once "…" is ignored: 从来 (always) isn't 从…来 (come from). Also in build_textbooks.py. */
const WORD_AND_PATTERN = new Set(["从来|conglai", "是的|shide"]);

/** The same for two spellings of one word. Tones only count for single characters (好 hǎo, hào): inside words they shift. */
export function wordKey(simplified, pinyin) {
  const chars = simplified.match(HAN) ?? [simplified];
  const { letters, tones } = searchKey(pinyin);
  const key = `${chars.join("")}|${letters}${chars.length === 1 ? tones : ""}`;
  return simplified.includes("…") && WORD_AND_PATTERN.has(key) ? `${key}…` : key;
}
export const keyOfEntry = (entry) => wordKey(entry.simplified, entry.readings?.[0]?.text ?? "");

/** An id that stays the same when the word list is rebuilt. Saved schedules depend on it: never change this. */
function idOf(key) {
  const [chars, sound] = key.replace("…", "-p").split("|");
  if (chars.length <= 3) return `tb-${[...chars].map((c) => c.codePointAt(0).toString(36)).join("-")}-${sound.replace(/ü/g, "v")}`;
  let n = 5381;
  for (const c of key) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0;
  return `tb-${n.toString(36)}-${sound.replace(/ü/g, "v").slice(0, 40)}`;
}

export const EMPTY = { books: [], words: [], byId: new Map(), byKey: new Map() };

/** Read the file. words are in the order they are taught. */
export function readLibrary(text) {
  const library = { books: [], words: [], byId: new Map(), byKey: new Map() };
  for (const line of text.split("\n")) {
    if (!line) continue;
    const cells = line.split("\t");
    if (cells[0] === "#") {
      const [, code, id, source, title] = cells;
      library.books.push({ code, id, source, title, language: "zh", levels: ["unit", "part"] });
      continue;
    }
    const [simplified, traditional, pinyin, meaning, lessons] = cells;
    const key = wordKey(simplified, pinyin);
    const word = {
      id: idOf(key), key, rank: library.words.length, simplified, traditional: traditional || simplified, pinyin, meaning,
      places: lessons.split(",").map((l) => { const [code, unit, part] = l.split(/[:-]/); return { code, unit, part }; }),
    };
    library.words.push(word);
    library.byId.set(word.id, word);
    library.byKey.set(key, word);
  }
  return library;
}

const samePlace = (a, b) => a.book === b.book && a.unit === b.unit && a.part === b.part;

/** Which textbooks are on, and the id each one goes by: the person's own copy of a book if they imported one. */
export function textbookShelf(library, books, settings) {
  return library.books.map((b) => {
    const mine = [...books.values()].find((m) => m.id !== b.id && (m.source === b.source || m.title?.toLowerCase() === b.title.toLowerCase()));
    // Someone who imported the book themselves has the words they want from it already.
    return { ...b, bookId: mine?.id ?? b.id, title: mine?.title ?? books.get(b.id)?.title ?? b.title, on: settings.textbooks?.[b.code] ?? !mine };
  });
}

/**
 * The full list: saved entries, then the textbook words that aren't among them.
 * saved: {entries, books} from the database. skip: ids that must not be offered as new.
 * Entries gain fields that are never saved: rank (place in the textbooks) and also (textbook lessons that teach a word the person added).
 */
export function blend(saved, library, settings, { whole = true, skip = new Set() } = {}) {
  const books = new Map(), entries = new Map(), keys = new Map();
  const shelves = textbookShelf(library, saved.books, settings);
  for (const s of shelves) if (s.bookId === s.id) books.set(s.id, { id: s.id, title: s.title, language: s.language, levels: s.levels, source: s.source, builtin: true });
  for (const [id, book] of saved.books) books.set(id, { ...books.get(id), ...book });

  const on = new Map(shelves.filter((s) => s.on).map((s) => [s.code, s.bookId]));
  const placesOf = (word) => word.places.filter((p) => on.has(p.code)).map(({ code, unit, part }) => ({ book: on.get(code), unit, part }));

  const dress = (id, value) => {
    const entry = { ...value, id };
    const own = library.byId.get(id);
    if (own) entry.rank = own.rank;
    const twin = library.byKey.get(keyOfEntry(entry));
    const also = twin ? placesOf(twin).filter((p) => !(entry.placements ?? []).some((q) => samePlace(p, q))) : [];
    if (also.length) entry.also = also;
    return entry;
  };
  for (const [id, value] of saved.entries) {
    if (value.gone) continue;
    const entry = dress(id, value);
    entries.set(id, entry);
    keys.set(keyOfEntry(entry), id);
  }
  if (whole)
    for (const word of library.words) {
      if (keys.has(word.key) || saved.entries.has(word.id) || skip.has(word.id)) continue;
      const placements = placesOf(word);
      if (!placements.length) continue;
      entries.set(word.id, {
        id: word.id, rank: word.rank, language: "zh", simplified: word.simplified, traditional: word.traditional,
        readings: [{ type: "pinyin", text: word.pinyin }], meaning: word.meaning, status: "learning", notes: "",
        placements, cards: { write: null, read: null }, origin: "book", createdAt: "", updatedAt: "",
      });
      keys.set(word.key, word.id);
    }
  return { entries, books, keys, dress };
}

/**
 * What it takes to replace someone's own import of a textbook with the built-in copy.
 * copies: built-in words to save, with the progress of the import. retag: [id, lessons] of words that stay
 * (added by the person, or not in the built-in list). remove: ids of the import's words.
 */
export function planSwap(saved, library, settings, code, isOwn) {
  const shelves = textbookShelf(library, saved.books, settings);
  const shelf = shelves.find((s) => s.code === code);
  const plan = { bookId: shelf.bookId, copies: [], retag: [], remove: [] };
  if (shelf.bookId === shelf.id) return plan;
  const on = new Map(shelves.filter((s) => s.on || s === shelf).map((s) => [s.code, s === shelf ? s.id : s.bookId]));
  const byTraditional = new Map(library.words.map((w) => [wordKey(w.traditional, w.pinyin), w])); // a row may have been read in traditional only
  const copies = new Map();
  for (const [id, entry] of saved.entries) {
    if (entry.gone || library.byId.has(id) || !(entry.placements ?? []).some((p) => p.book === shelf.bookId)) continue;
    const word = library.byKey.get(keyOfEntry(entry)) ?? byTraditional.get(keyOfEntry(entry));
    if (!word || isOwn(entry)) {
      plan.retag.push([id, entry.placements.map((p) => (p.book === shelf.bookId ? { ...p, book: shelf.id } : p))]);
      continue;
    }
    plan.remove.push(id);
    const known = Object.values(entry.cards ?? {}).some(Boolean);
    if (!known && !entry.notes && entry.status === "learning") continue; // nothing to keep: the built-in word appears by itself
    const twin = copies.get(word.id) ?? saved.entries.get(word.id);
    const cards = { write: null, read: null, ...(twin?.gone ? {} : twin?.cards) };
    for (const [d, card] of Object.entries(entry.cards ?? {})) if (card && (card.last_review ?? "") >= (cards[d]?.last_review ?? "")) cards[d] = card;
    copies.set(word.id, {
      id: word.id, language: "zh", simplified: word.simplified, traditional: word.traditional,
      readings: [{ type: "pinyin", text: word.pinyin }], meaning: word.meaning, status: entry.status,
      notes: [twin?.gone ? "" : twin?.notes, entry.notes].filter(Boolean).join("\n"),
      placements: word.places.filter((p) => on.has(p.code)).map(({ code, unit, part }) => ({ book: on.get(code), unit, part })),
      cards, origin: "book", createdAt: entry.createdAt, updatedAt: entry.updatedAt,
    });
  }
  plan.copies = [...copies.values()];
  return plan;
}
