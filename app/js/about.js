// Shows how a word is used: labels, measure words and words that contain it. On answers and on each word's own page.
import { data, putEntry, removeEntry, isSaved, savedEntries } from "./store.js";
import * as usage from "./usage.js";
import * as dict from "./dict.js";
import { missingCharacters } from "./chars.js";
import { newEntry, readPlaces, twinOf } from "./list.js";
import { h, pinyinOf, toast } from "./ui.js";

const FEW = 4;
const traditionalFirst = () => data.settings.script === "traditional";
const lang = () => (traditionalFirst() ? "zh-Hant" : "zh-Hans");
const written = (word) => (traditionalFirst() ? word.traditional || word.simplified : word.simplified);
const hanzi = (word) => h("span.hanzi", { lang: lang() }, written(word));

/**
 * Returns two elements that fill in once the data has loaded: tags, the kinds of word that
 * the user's own meaning covers, and more, everything else. Both stay empty if nothing is known.
 */
export function about(entry) {
  const tags = h("span.kinds");
  const more = h("div.about");
  const fill = () => {
    const word = { simplified: entry.simplified, traditional: entry.traditional, pinyin: pinyinOf(entry), meaning: entry.meaning };
    const found = usage.usageOf(word);
    tags.replaceChildren(...(found?.own ?? []).map((kind) => h("span.kind", {}, kind)));
    const words = usage.wordsWith(word, data.lessons.values(), data.entries.values());
    more.replaceChildren(...[found?.uses.length > 0 && uses(found.uses), found?.counts.length > 0 && counts(entry, found.counts),
      words.length > 0 && examples(entry, words)].filter(Boolean));
  };
  if (usage.ready()) fill();
  else usage.load().then(fill, () => {}); // the card is still useful without this
  return { tags, more };
}

const section = (title, ...rest) => h("section", {}, h("h3", {}, title), ...rest);

function uses(list) {
  return section("How it's used", h("ul.uses", {}, list.map((use) =>
    h("li", {}, use.kind ? h("span.kind", {}, use.kind) : h("span", {}),
      h("div", {}, use.meanings.length > 0 && h("p", {}, use.meanings.join("; ")),
        use.measures.length > 0 && h("p.measure", {}, use.measures.length > 1 ? "Measure words: " : "Measure word: ",
          use.measures.flatMap((m, i) => [i > 0 && ", ", h("span", { lang: lang() }, written(m)), ` ${m.pinyin}`]),
          use.phrase && h("span.phrase", {}, h("span", { lang: lang() }, written(use.phrase)), ` ${use.phrase.pinyin}`)))))));
}

function counts(entry, list) {
  return section("Used to count", h("ul.examples", {}, list.map((c) => h("li", {}, hanzi(c), h("span.words", {}, h("b", {}, c.pinyin), h("span", {}, c.meaning))))));
}

function examples(entry, words) {
  const list = h("ul.examples", {}, words.slice(0, FEW).map(example));
  const rest = words.slice(FEW);
  const button = rest.length > 0 && h("button.plain", { type: "button", onclick: () => { list.append(...rest.map(example)); button.remove(); } }, `Show ${rest.length} more`);
  return section(`Words with ${written(entry)}`, list, button);
}

function example(word) {
  const state = h("span.add");
  const inList = () => state.replaceChildren(h("small", {}, "In your list"));
  const offer = () => state.replaceChildren(h("button.secondary", { type: "button", "aria-label": `Add ${word.simplified} to your list`, onclick: add }, "Add"));
  async function add(event) {
    event.currentTarget.disabled = true;
    const saved = await addWord(word);
    inList();
    toast(`Added ${saved.map((e) => e.simplified).join(", ")}`, { label: "Undo", run: () => { saved.forEach((e) => removeEntry(e.id).catch(() => {})); offer(); } });
  }
  const twin = word.have && twinOf(word.simplified, word.pinyin); // a textbook word can still be added to study it sooner
  twin && isSaved(twin) ? inList() : offer();
  const from = word.lesson?.unit && `Lesson ${[word.lesson.unit, word.lesson.part].filter(Boolean).join("-")}`;
  return h("li", {}, hanzi(word), h("span.words", {}, h("b", {}, word.pinyin), h("span", {}, word.meaning), from && h("small", {}, from)), state);
}

/** Saves an example word, with its missing characters if the user wants those. Returns the new entries. */
async function addWord(word) {
  let parts = [];
  if (data.settings.splitWords)
    try {
      await dict.load();
      [parts] = missingCharacters([word], savedEntries(), dict);
    } catch { /* the word can still be saved on its own */ }
  const { lesson } = word;
  const book = lesson && [...data.books.values()].find((b) => b.source === lesson.source);
  const places = lesson ? readPlaces([{ book: book?.id ?? "new", title: lesson.title, unit: lesson.unit ?? "", part: lesson.part ?? "" }]) : [];
  const began = Date.now();
  const saved = [...parts, word].map((w, i) => newEntry(w, "learning", places, new Date(began + i).toISOString(), "me"));
  for (const e of saved) putEntry(e).catch(() => {}); // the banner explains any problem
  return saved;
}
