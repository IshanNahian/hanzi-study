// The character list, and the form for adding and editing.
import { data, newId, putEntry, updateEntry, deleteEntry, putBook, saveSettings, isSaved, savedEntries } from "./store.js";
import { knownCard, learningCard, DIRECTIONS } from "./srs.js";
import { toMarks, joinWord, samePinyin, searchKey } from "./pinyin.js";
import * as dict from "./dict.js";
import { otherReadings } from "./parse.js";
import { missingCharacters } from "./chars.js";
import { about } from "./about.js";
import { h, scripts, pinyinOf, placeLabel, choice, select, field, toast, plural } from "./ui.js";
import { categories, matches, byPlace, placesOf, originOf, isOwn } from "./topics.js";
import { skipKey } from "./split.js";

export const STATUS = { learning: "Want to learn", know: "Know" };
const SUGGESTED_BOOKS = ["Basic Spoken Chinese", "Intermediate Spoken Chinese"];
const PAGE = 150;

const filter = { text: "", status: "all", lesson: "", sort: "newest" };
let shown = PAGE;

/** Open the list on one lesson, e.g. after importing it. */
export function showLesson(key) {
  Object.assign(filter, { text: "", status: "all", lesson: key });
}

// ---------- List ----------

// Textbook words that haven't been studied have no date: they follow, in the order they're taught.
const older = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
const taught = (a, b) => (a.rank ?? -1) - (b.rank ?? -1);
const SORTS = {
  newest: ["Newest first", (a, b) => older(b, a) || taught(a, b)],
  lesson: ["By lesson", (a, b) => {
    const [p, q] = [placesOf(a)[0], placesOf(b)[0]];
    return !p - !q || (p && byPlace(p, q)) || taught(a, b) || older(a, b);
  }],
  pinyin: ["By pinyin", (a, b) => searchKey(pinyinOf(a)).letters.localeCompare(searchKey(pinyinOf(b)).letters)],
};

function found() {
  const query = filter.text.trim().toLowerCase();
  const key = searchKey(query);
  return [...data.entries.values()]
    .filter((e) => matches(e, filter.status, filter.lesson))
    .filter((e) => {
      if (!query) return true;
      if (e.simplified.includes(query) || e.traditional.includes(query) || e.meaning.toLowerCase().includes(query)) return true;
      const own = searchKey(pinyinOf(e));
      return !!key.letters && own.letters.startsWith(key.letters) && own.tones.startsWith(key.tones);
    })
    .sort(SORTS[filter.sort][1]);
}

/** Returns the page once; its rows refresh separately so the search box keeps its focus. */
export function listPage() {
  shown = PAGE;
  const rows = h("ul.rows");
  const summary = h("p.summary", { role: "status" });
  const more = h("button.secondary", { onclick: () => { shown += PAGE; refresh(); } }, "Show more");
  const lessonBox = h("span");
  const update = () => { shown = PAGE; refresh(); };

  function refresh() {
    const list = found();
    const total = data.entries.size;
    summary.textContent = !total ? "" : list.length === total ? plural(total, "entry", "entries") : `${list.length} of ${plural(total, "entry", "entries")}`;
    more.hidden = list.length <= shown;
    rows.replaceChildren(...list.slice(0, shown).map(row));
    if (!list.length)
      rows.append(h("li.empty", {}, total ? "No entries match. Try a shorter search or another filter." : "Your list is empty. Add the first word from your current lesson."));
  }
  /** The menu only changes when the list does, not with every letter typed in the search box. */
  function refreshMenu() {
    const known = categories(data.entries.values());
    if (filter.lesson && !known.some((g) => g.options.some(([k]) => k === filter.lesson)) && known.some((g) => g.label === "Topics")) filter.lesson = "";
    const keys = JSON.stringify(known);
    if (lessonBox.dataset.keys === keys) return;
    lessonBox.dataset.keys = keys;
    lessonBox.replaceChildren(select([["", "All lessons and topics"], ...known], filter.lesson, (v) => { filter.lesson = v; update(); }, { id: "filter-lesson", "aria-label": "Lesson or topic" }));
  }
  const refreshAll = () => { refreshMenu(); refresh(); };

  const page = h("div.page", {},
    h("div.page-head", {}, h("h1", {}, "Characters"),
      h("div.buttons", {}, h("a.secondary", { href: "#import" }, "Import a lesson"), h("a.primary", { href: "#add" }, "Add a character"))),
    h("div.filters", {},
      h("input", { id: "filter-text", type: "search", placeholder: "Search your list", "aria-label": "Search your list", value: filter.text,
        autocapitalize: "off", autocomplete: "off", oninput: (e) => { filter.text = e.target.value; update(); } }),
      select([["all", "Any status"], ...Object.entries(STATUS)], filter.status, (v) => { filter.status = v; update(); }, { id: "filter-status", "aria-label": "Status" }),
      lessonBox,
      select(Object.entries(SORTS).map(([k, [label]]) => [k, label]), filter.sort, (v) => { filter.sort = v; update(); }, { id: "filter-sort", "aria-label": "Order" })),
    summary, rows, more);
  refreshAll();
  return { page, refresh: refreshAll };
}

function row(entry) {
  const { main, other, mainLang, otherLang } = scripts(entry);
  const next = entry.status === "know" ? "learning" : "know";
  return h("li", {},
    h("a.entry", { href: `#edit-${entry.id}` },
      h("span.hanzi", { lang: mainLang }, main, other && h("small", { lang: otherLang }, other)),
      h("span.words", {}, h("b", {}, pinyinOf(entry)), h("span", {}, entry.meaning)),
      h("span.where", {}, placesOf(entry).map(placeLabel).join(", "))),
    h(`button.status.${entry.status}`, { onclick: () => setStatus(entry, next), "aria-label": `${main}: ${STATUS[entry.status]}. Change to ${STATUS[next]}` },
      STATUS[entry.status]));
}

export const cardsFor = (entry, status) =>
  Object.fromEntries(Object.keys(DIRECTIONS).map((d) => [d, status === "know" ? knownCard(entry.cards?.[d]) : learningCard(entry.cards?.[d])]));

/** A complete new entry, ready for putEntry. origin: "me" if the person added it, "book" if a lesson brought it in. */
export function newEntry({ simplified, traditional, pinyin, meaning, notes = "" }, status, placements, at, origin) {
  return { id: newId(), language: "zh", simplified, traditional: traditional || simplified, readings: [{ type: "pinyin", text: pinyin }],
    meaning, status, notes, placements, cards: cardsFor({}, status), origin, createdAt: at, updatedAt: at };
}

function setStatus(entry, status) {
  updateEntry(entry.id, { status, cards: cardsFor(entry, status), updatedAt: new Date().toISOString() }).catch(() => {});
}

// ---------- Add and edit ----------

export let lastPlace = null; // the lesson used last, offered again for the next word
export let draft = null; // what is typed in the open form, kept if the page reloads
export const setDraft = (value) => (draft = value);

const blank = () => ({
  id: null, simplified: "", traditional: "", pinyin: "", meaning: "", status: "learning", notes: "",
  placements: [lastPlace ? { ...lastPlace } : { book: "", title: "", unit: "", part: "" }],
});

function fromEntry(entry) {
  return {
    id: entry.id, simplified: entry.simplified, traditional: entry.traditional, pinyin: pinyinOf(entry), meaning: entry.meaning,
    status: entry.status, notes: entry.notes ?? "",
    placements: entry.placements?.length ? entry.placements.map((p) => ({ title: "", ...p })) : [{ book: "", title: "", unit: "", part: "" }],
  };
}

export function formPage(id) {
  const existing = id ? data.entries.get(id) : null;
  if (id && !existing)
    return h("div.page", {}, h("h1", {}, "That entry isn't in your list"), h("p", {}, "It may have been deleted on another device."), h("a.secondary", { href: "#characters" }, "Back to Characters"));
  if (!draft || draft.id !== (id ?? null)) draft = existing ? fromEntry(existing) : blank();

  const inputs = {};
  const input = (key, props = {}, tag = "input") =>
    (inputs[key] = h(tag, { id: `entry-${key}`, value: draft[key], autocomplete: "off", ...props,
      oninput: (e) => { draft[key] = e.target.value; props.oninput?.(e); warn(); } }));

  const error = h("p.error", { role: "alert" });
  const notice = h("p.notice", { role: "status" });

  // The word's characters that aren't in the list yet.
  const parts = h("div.also");
  const partsNow = () => {
    const simplified = draft.simplified.trim() || draft.traditional.trim();
    return simplified && dict.ready() ? missingCharacters([{ simplified, traditional: draft.traditional.trim(), pinyin: draft.pinyin }], existing && !isOwn(existing) ? data.entries.values() : savedEntries(), dict)[0] : [];
  };
  const drawParts = () => {
    const found = partsNow();
    parts.hidden = !found.length;
    parts.replaceChildren(splitChoice(found, drawParts));
  };
  function warn() {
    if (!draft) return; // the form was closed while the dictionary was loading
    const twin = twinOf(draft.simplified.trim() || draft.traditional.trim(), draft.pinyin, draft.id);
    const han = draft.simplified.trim() || draft.traditional.trim();
    const { known, others } = han && draft.pinyin.trim() ? otherReadings(han, draft.pinyin, dict) : { others: [] };
    drawParts();
    notice.textContent = twin && !isSaved(twin) ? `${twin.simplified} (${pinyinOf(twin)}) comes with the textbooks. Save it here to study it with the words you add.`
      : twin ? `${twin.simplified} (${pinyinOf(twin)}) is already in your list.`
      : !others.length ? ""
      : known ? `${han} can also be read ${others.join(" or ")}. Check that ${draft.pinyin.trim()} is the one you want.`
      : `The dictionary gives ${others.join(" or ")} for ${han}. Check the pinyin.`;
  }

  const pinyin = input("pinyin", {
    autocapitalize: "off", spellcheck: false, placeholder: "xue2sheng5 or xuésheng",
    oninput: (e) => {
      // Turn numbers into tone marks as they are typed, when typing at the end.
      const el = e.target;
      if (/[1-5]$/.test(el.value) && el.selectionStart === el.value.length && !e.isComposing) draft.pinyin = el.value = toMarks(el.value);
    },
    onblur: (e) => { draft.pinyin = e.target.value = toMarks(e.target.value); warn(); },
  });

  const places = h("div.places");
  const drawPlaces = () => places.replaceChildren(...draft.placements.map((p, i) => placeFields(p, i, drawPlaces)));
  drawPlaces();

  function fill(hit) {
    const senses = hit.meaning.split("; ");
    Object.assign(draft, {
      simplified: hit.simplified, traditional: hit.traditional, pinyin: joinWord(hit.pinyin), meaning: senses.slice(0, 4).join("; "),
    });
    for (const key of ["simplified", "traditional", "pinyin", "meaning"]) inputs[key].value = draft[key];
    error.textContent = "";
    warn();
    form.scrollIntoView({ block: "nearest" });
  }

  async function save(another) {
    draft.pinyin = toMarks(draft.pinyin);
    const simplified = draft.simplified.trim() || draft.traditional.trim();
    const problem = !simplified ? ["simplified", "Enter the character, or pick a match from the dictionary."]
      : !draft.pinyin.trim() ? ["pinyin", "Enter the pinyin. It's the front of your flashcard."] : null;
    if (problem) {
      error.textContent = problem[1];
      return inputs[problem[0]].focus();
    }
    const now = new Date().toISOString();
    const current = draft.id ? data.entries.get(draft.id) : null; // latest copy, in case another device changed it
    const placements = readPlaces(draft.placements);
    const fields = {
      language: "zh", simplified, traditional: draft.traditional.trim() || simplified,
      readings: [{ type: "pinyin", text: draft.pinyin.trim() }],
      meaning: draft.meaning.trim(), status: draft.status, notes: draft.notes.trim(), placements, updatedAt: now,
      origin: current ? originOf(current) : "me",
    };
    if (!current || current.status !== draft.status) fields.cards = cardsFor(current ?? {}, draft.status);
    const added = data.settings.splitWords ? partsNow() : []; // if the dictionary is still loading, split.js adds them in a moment
    if (placements.length) lastPlace = { title: "", ...placements[0] };
    const began = Date.parse(now) - added.length;
    const work = Promise.all([
      ...added.map((c, i) => putEntry(newEntry(c, draft.status, placements, new Date(began + i).toISOString(), fields.origin))),
      current ? updateEntry(current.id, fields) : putEntry({ id: newId(), createdAt: now, ...fields }),
    ]);
    draft = null;
    if (another) {
      document.getElementById("main").replaceChildren(formPage(null));
      document.getElementById("lookup").focus();
    } else location.hash = "#characters";
    try {
      await work;
      toast(added.length ? `Saved ${simplified}, and ${added.map((c) => c.simplified).join(", ")} separately` : `Saved ${simplified}`);
    } catch { /* the banner explains */ }
  }

  function remove() {
    const gone = data.entries.get(id);
    draft = null;
    location.hash = "#characters";
    if (!gone) return;
    const [key, before] = [skipKey(gone), data.settings.noSplit ?? []];
    deleteEntry(id).catch(() => {});
    if (key && !before.includes(key)) saveSettings({ noSplit: [...before, key] }).catch(() => {}); // words already saved won't bring it back
    toast(`Deleted ${gone.simplified}`, { label: "Undo", run: () => {
      putEntry(gone).catch(() => {});
      if (key) saveSettings({ noSplit: before }).catch(() => {});
    } });
  }

  const form = h("form.fields", { onsubmit: (e) => { e.preventDefault(); save(false); } },
    h("div.row", {},
      field("Simplified", input("simplified", { lang: "zh-Hans", className: "hanzi-input" })),
      field("Traditional", input("traditional", { lang: "zh-Hant", className: "hanzi-input" }), "Leave blank if it's the same")),
    field("Pinyin", pinyin, "Type tones as numbers. For ü, type v."),
    field("Meaning", input("meaning", { rows: 2 }, "textarea")),
    choice("status", "Status", STATUS, draft.status, (v) => (draft.status = v)),
    h("fieldset.lesson", {}, h("legend", {}, "Where it's from"), places,
      h("button.plain", { type: "button", onclick: () => { draft.placements.push({ book: "", title: "", unit: "", part: "" }); drawPlaces(); } }, "Add another book")),
    field("Notes", input("notes", { rows: 2, placeholder: "Memory aids, example sentences" }, "textarea")),
    parts, notice, error,
    h("div.buttons", {},
      h("button.primary", { type: "submit" }, "Save"),
      !id && h("button.secondary", { type: "button", onclick: () => save(true) }, "Save and add another"),
      h("a.plain", { href: "#characters", onclick: () => (draft = null) }, "Cancel"),
      id && h("button.plain.danger", { type: "button", onclick: remove }, "Delete")));

  warn();
  const facts = existing && about(existing);
  return h("div.page", {}, h("h1", {}, id ? "Edit entry" : "Add a character"),
    h("div.editor", {}, facts
      ? h("div.side", {}, h("div.facts", {}, h("p.meaning", {}, existing.meaning, facts.tags), facts.more), lookup(fill, warn))
      : lookup(fill, warn), form));
}

/** "Also add its characters", with the list of what would be added. */
export function splitChoice(found, onchange) {
  return h("label.check", {},
    h("input", { type: "checkbox", id: "split-words", checked: data.settings.splitWords,
      // Turned back on here, it's about this word: words saved without their characters are left alone.
      onchange: (e) => { saveSettings({ splitWords: e.target.checked, ...(e.target.checked ? { charsUpTo: new Date().toISOString() } : {}) }).catch(() => {}); onchange(); } }),
    h("span", {}, h("b", {}, found.length === 1 ? "Also add this character" : `Also add these ${found.length} characters`),
      h("span", {}, found.slice(0, 60).map((c) => `${c.simplified} ${c.pinyin}`).join(", ") + (found.length > 60 ? " and more" : ""))));
}

export const twinOf = (simplified, pinyin, exceptId) =>
  simplified && pinyin
    ? [...data.entries.values()].find((e) => e.id !== exceptId && e.simplified === simplified && samePinyin(pinyinOf(e), pinyin))
    : null;

export function placeFields(place, index, redraw, bookOnly = false) {
  const titles = new Map([...data.books.values()].sort((a, b) => a.title.localeCompare(b.title)).map((b) => [b.id, b.title]));
  const suggestions = SUGGESTED_BOOKS.filter((t) => ![...titles.values()].includes(t));
  const custom = place.book === "new";
  const picker = select(
    [["", "No book"], ...titles, ...suggestions.map((t) => [`add:${t}`, t]), ["new", "Another book…"]],
    place.book, (v) => { place.book = v; redraw(); }, { id: `place-book-${index}` });
  return h("div.place-row", {},
    field("Book", picker),
    custom && field("Book title", h("input", { id: `place-title-${index}`, value: place.title, oninput: (e) => (place.title = e.target.value) })),
    place.book && !bookOnly && field("Unit", h("input.short", { id: `place-unit-${index}`, inputMode: "numeric", value: place.unit, oninput: (e) => (place.unit = e.target.value) })),
    place.book && !bookOnly && field("Part", h("input.short", { id: `place-part-${index}`, inputMode: "numeric", value: place.part, oninput: (e) => (place.part = e.target.value) })));
}

/** Turn the form's lesson fields into saved placements, creating books when needed. */
export function readPlaces(places) {
  const out = [];
  for (const place of places) {
    let { book } = place;
    const title = book === "new" ? place.title.trim() : book.startsWith("add:") ? book.slice(4) : "";
    if (book === "new" && !title) continue;
    if (title) {
      const same = [...data.books.values()].find((b) => b.title.toLowerCase() === title.toLowerCase());
      book = same?.id ?? newId();
      if (!same) {
        const made = { id: book, title, language: "zh", levels: ["unit", "part"] };
        data.books.set(book, made);
        putBook(made).catch(() => {});
      }
    }
    if (book) out.push({ book, unit: place.unit.trim(), part: place.part.trim() });
  }
  return out;
}

function lookup(fill, onReady) {
  const results = h("ul.results");
  const state = h("p.state", { role: "status" });
  let timer;
  const show = () => {
    const query = box.value;
    const hits = dict.search(query);
    results.replaceChildren(...hits.map((hit) => {
      const have = twinOf(hit.simplified, joinWord(hit.pinyin));
      return h("li", {}, h("button", { type: "button", onclick: () => fill(hit) },
        h("span.hanzi", { lang: "zh-Hans" }, hit.simplified, hit.traditional !== hit.simplified && h("small", { lang: "zh-Hant" }, hit.traditional)),
        h("span.words", {}, h("b", {}, joinWord(hit.pinyin)), h("span", {}, hit.meaning)),
        have && h("span.have", {}, isSaved(have) ? "In your list" : "In a textbook")));
    }));
    state.textContent = query.trim() && !hits.length ? "No match. Check the spelling, or fill in the fields yourself." : "";
  };
  const box = h("input", { id: "lookup", type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: false,
    placeholder: "xuesheng, student or 学生",
    oninput: () => { clearTimeout(timer); timer = setTimeout(show, 120); } });
  state.textContent = "Loading the dictionary…";
  dict.load(() => box.value && show()).then(() => { show(); onReady(); }, () => (state.textContent = "The dictionary didn't load. You can still fill in the fields yourself, or reload the page."));
  return h("section.lookup", {}, field("Look it up", box, "Pinyin, English or a character"), state, results);
}
