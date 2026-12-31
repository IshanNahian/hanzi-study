// Adds the characters of saved words that aren't in the list yet, on its own, whenever the setting is on.
import { data, putEntry, saveSettings, savedEntries } from "./store.js";
import * as dict from "./dict.js";
import { missingCharacters } from "./chars.js";
import { searchKey } from "./pinyin.js";
import { newEntry } from "./list.js";
import { isOwn, originOf } from "./topics.js";
import { toast } from "./ui.js";

/** Two devices that add the same character at once write the same entry, not two. */
const idFor = (c) => `ch-${c.simplified.codePointAt(0).toString(36)}-${searchKey(c.pinyin).letters.replace(/ü/g, "v")}`;
export const skipKey = (entry) => ([...entry.simplified].length === 1 ? idFor({ simplified: entry.simplified, pinyin: entry.readings?.[0]?.text ?? "" }) : "");

let running = false;
/** Looks at words added since the last time. Cheap when there are none, so it can run after every change. */
export async function fillCharacters() {
  if (running || !data.ready || !data.whole || !data.settings.splitWords) return;
  const since = data.settings.charsUpTo ?? "";
  const words = [...data.saved.entries].map(([id]) => data.entries.get(id))
    .filter((e) => e && e.rank === undefined && e.createdAt > since && [...e.simplified].length > 1)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  if (!words.length) return;
  running = true;
  try {
    await dict.loadAll();
    if (!data.settings.splitWords) return;
    // Characters of words the person adds join those words, even if a textbook has them too.
    // Imported lessons, and the first look through an existing list, leave textbook characters where they are.
    const missing = (list, among) => new Map(missingCharacters(list.map((e) => ({ ...e, pinyin: e.readings?.[0]?.text ?? "" })), among, dict).map((found, i) => [list[i], found]));
    const mine = (e) => since && isOwn(e);
    const lists = new Map([...missing(words.filter(mine), savedEntries()), ...missing(words.filter((e) => !mine(e)), [...data.entries.values()])]);
    const skip = new Set(data.settings.noSplit ?? []); // characters the person deleted
    const added = [];
    words.forEach((word) => {
      const list = lists.get(word).filter((c) => !skip.has(idFor(c)) && !data.entries.has(idFor(c)));
      list.forEach((c, i) => {
        // Just before the word that brings it in, so they are studied together.
        const at = new Date(Date.parse(word.createdAt) - (list.length - i)).toISOString();
        putEntry({ ...newEntry(c, word.status, word.placements ?? [], at, originOf(word)), id: idFor(c) }).catch(() => {}); // the banner explains any problem
        added.push(c.simplified);
      });
    });
    saveSettings({ charsUpTo: words.at(-1).createdAt }).catch(() => {});
    if (added.length) toast(`Added ${added.length === 1 ? "the character" : `${added.length} characters`} from your words: ${added.slice(0, 12).join(" ")}${added.length > 12 ? " and more" : ""}`);
  } catch { /* no dictionary right now: tried again after the next change */ } finally {
    running = false;
  }
}
