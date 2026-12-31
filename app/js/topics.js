// The groups in the lesson menu: words the person added, topics such as food, kinds of word, and textbook lessons.
// Topics are read from data/topics.txt (made by tools/build_topics.py).
import { data } from "./store.js";
import { searchKey } from "./pinyin.js";

let topics = new Map(); // id -> {name, group, words: Map(simplified -> readings that belong, or null for all)}
let loading = null;

function read(text) {
  topics = new Map(text.split("\n").filter(Boolean).map((line) => {
    const [id, group, name, list] = line.split("\t");
    const words = new Map();
    for (const item of list.split(" ")) {
      const [word, sound] = item.split(":");
      if (!sound) words.set(word, null);
      else if (words.get(word) !== null) words.set(word, [...(words.get(word) ?? []), sound]);
    }
    return [id, { name, group, words }];
  }));
}

/** Resolves once topics can be used. */
export function load() {
  loading ??= (async () => {
    const response = await fetch(new URL("../data/topics.txt", import.meta.url));
    if (!response.ok) throw new Error(`Topics file: ${response.status}`);
    read(await response.text());
  })().catch((error) => {
    loading = null; // allow another try
    throw error;
  });
  return loading;
}

/** Does an entry belong to a topic? */
export function inTopic(entry, id) {
  const words = topics.get(id)?.words;
  if (!words?.has(entry.simplified)) return false;
  const sounds = words.get(entry.simplified);
  if (!sounds) return true;
  const { letters, tones } = searchKey(entry.readings?.[0]?.text ?? "");
  return sounds.includes(letters) || sounds.includes(letters + tones);
}

/** Did the person add this word themselves, rather than get it from a textbook or an imported lesson? */
export function isOwn(entry) {
  if (entry.rank !== undefined) return false;
  if (entry.origin) return entry.origin === "me";
  // Saved before this was recorded: words from an imported book have it as their lesson.
  return !(entry.placements ?? []).some((p) => data.books.get(p.book)?.source);
}
/** The value to save, so the answer stays the same when the word gets another lesson. */
export const originOf = (entry) => (isOwn(entry) ? "me" : "book");

const natural = new Intl.Collator("en", { numeric: true });
/** Lessons in book order. Units named by a letter come before the numbered ones. */
export const byPlace = (a, b) => {
  const parts = (p) => [data.books.get(p.book)?.title ?? "", p.unit ? (/^[a-z]$/i.test(p.unit) ? "1" : "2") : "0", p.unit ?? "", p.part ?? ""];
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < x.length; i++) {
    const order = natural.compare(x[i], y[i]);
    if (order) return order;
  }
  return 0;
};
/** Every lesson an entry belongs to, including textbook lessons that teach a word the person added. */
export const placesOf = (entry) => [...(entry.placements ?? []), ...(entry.also ?? [])];

/** The groups that have entries, for a menu: [{label, options: [[key, name]]}] */
export function categories(entries) {
  const list = [...entries];
  const found = new Map(); // key -> [place, name]
  for (const entry of list)
    for (const place of placesOf(entry)) {
      const book = data.books.get(place.book)?.title;
      if (!book) continue;
      const add = (key, name, at) => found.has(key) || found.set(key, [at, name]);
      add(`${place.book}|`, `${book}, all`, { book: place.book });
      if (place.unit) add(`${place.book}|${place.unit}`, `${book}, unit ${place.unit}`, { book: place.book, unit: place.unit });
      if (place.unit && place.part) add(`${place.book}|${place.unit}|${place.part}`, `${book} ${place.unit}-${place.part}`, place);
    }
  const groups = [];
  if (list.some(isOwn)) groups.push({ label: "My words", options: [["own|", "Added by me"]] });
  for (const [id, { name, group }] of topics) {
    if (!list.some((e) => inTopic(e, id))) continue;
    let into = groups.find((g) => g.label === group);
    if (!into) groups.push((into = { label: group, options: [] }));
    into.options.push([`topic|${id}`, name]);
  }
  const lessons = [...found].sort((a, b) => byPlace(a[1][0], b[1][0]));
  for (const [key, [place, name]] of lessons) {
    const title = data.books.get(place.book).title;
    let into = groups.find((g) => g.book === place.book);
    if (!into) groups.push((into = { label: title, book: place.book, options: [] }));
    into.options.push([key, name]);
  }
  return groups;
}

/** Does an entry match a status and a key from categories()? */
export function matches(entry, status, key) {
  if (status !== "all" && entry.status !== status) return false;
  if (!key) return true;
  const [book, unit, part] = key.split("|");
  if (book === "own") return isOwn(entry);
  if (book === "topic") return inTopic(entry, unit);
  return placesOf(entry).some((p) => p.book === book && (!unit || p.unit === unit) && (!part || p.part === part));
}
