// Import a lesson: paste or open a file, check the preview, then save.
import { data, putEntry, updateEntry, putBook, putLesson, deleteLesson } from "./store.js";
import * as dict from "./dict.js";
import { parseLesson, resolve } from "./parse.js";
import { toMarks, samePinyin } from "./pinyin.js";
import { missingCharacters } from "./chars.js";
import { lessonFinder, settle } from "./book.js";
import { newEntry, twinOf, splitChoice, placeFields, readPlaces, showLesson, lastPlace, STATUS } from "./list.js";
import { originOf } from "./topics.js";
import { h, choice, field, toast, plural, pinyinOf } from "./ui.js";

const MOST = 5000; // words in one go, enough for a few textbooks
const FLAGS = {
  reading: "This has more than one reading. Which one does your lesson use?",
  traditional: "This has more than one traditional form. Which one is right?",
  character: "Several words sound like this. Which one is it?",
  differs: "Your pinyin isn't in the dictionary for this word. Keep yours, or pick a reading.",
  guess: "This isn't in the dictionary, so parts were worked out piece by piece. Check them.",
  missing: "This isn't in the dictionary. Fill in what's missing.",
};

export let work = null; // {text, place, status, rows, unread, book}, kept while moving between screens
export const setWork = (value) => (work = value);
const start = () => ({ text: "", status: "learning", rows: null, unread: [], book: null,
  place: lastPlace ? { title: "", ...lastPlace } : { book: "", title: "", unit: "", part: "" } });

export function importPage() {
  work ??= start();
  const page = h("div.page.importer");
  const draw = () => page.replaceChildren(...(work.rows ? preview(draw) : work.book ? picker(draw) : paste(draw)));
  draw();
  return page;
}

// ---------- Step 1: paste ----------

function paste(draw) {
  const error = h("p.error", { role: "alert" });
  const progress = h("p.notice", { id: "pdf-progress", role: "status" });
  const box = h("textarea", { id: "import-text", rows: 12, value: work.text, spellcheck: false, autocapitalize: "off",
    placeholder: "学生  xuésheng  student\n老师  lǎoshī  teacher\nmíngtiān  tomorrow",
    oninput: () => (work.text = box.value) });
  const shelf = h("section.shelf");
  refill = () => shelf.replaceChildren(...shelfList(draw));
  refill();
  const where = h("div.places");
  const drawPlace = () => where.replaceChildren(placeFields(work.place, 0, drawPlace));
  drawPlace();

  async function open(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") return openBook(file, error, draw);
    box.value = work.text = await file.text();
    error.textContent = "";
    if (work.text.includes("\uFFFD")) error.textContent = "Some characters in that file couldn't be read. Save it again as CSV UTF-8, then choose it here.";
  }

  const go = h("button.primary", { type: "submit" }, "Preview");
  async function read(event) {
    event.preventDefault();
    const { rows, unread } = parseLesson(work.text);
    if (!rows.length) {
      error.textContent = work.text.trim() ? "No words found. Put each word on its own line, starting with the characters or the pinyin." : "Paste some words first, or open a file.";
      return box.focus();
    }
    if (rows.length > MOST) return (error.textContent = `That's ${rows.length.toLocaleString()} words. Import up to ${MOST.toLocaleString()} at a time.`);
    if (listIncomplete()) return;
    go.disabled = true;
    go.textContent = "Looking words up…";
    try {
      await dict.loadAll();
    } catch {
      go.disabled = false;
      go.textContent = "Preview";
      return (error.textContent = "The dictionary didn't load. Check your connection and try again.");
    }
    work.unread = unread;
    work.rows = rows.map((row) => ({ ...resolve(row, dict), notes: row.notes ?? "", unit: row.unit, part: row.part, on: true, edit: false }));
    markRepeats();
    draw();
    scrollTo(0, 0);
  }

  return [
    h("h1", {}, "Import a lesson"),
    shelf,
    data.books.size > 0 && h("p", {}, "The words of Basic Mandarin Chinese (Reading & Writing) and Intermediate Written Chinese come with the app: find them under Characters. Import here for other books and lessons."),
    h("p", {}, "Put one word on each line. Characters or pinyin alone are enough: the dictionary fills in the rest, and you check everything before it's saved."),
    h("form.fields", { onsubmit: read },
      field("Words", box),
      h("div.buttons", {}, h("label.secondary.file", {}, "Open a PDF, CSV or text file",
        h("input", { id: "lesson-file", type: "file", accept: ".pdf,.csv,.tsv,.txt,application/pdf,text/csv,text/plain", onchange: open }))),
      progress,
      h("fieldset.lesson", {}, h("legend", {}, "Where it's from"), where,
        h("small", {}, "A line like “Unit 3, Part 2” in your text changes the lesson for the words below it.")),
      choice("import-status", "Status", STATUS, work.status, (v) => (work.status = v)),
      error,
      h("div.buttons", {}, go, h("a.plain", { href: "#characters", onclick: () => (work = null) }, "Cancel"))),
  ].filter(Boolean);
}

// ---------- Step 1, from a PDF ----------

// Every lesson found is saved to the person's private area, so the PDF is only needed once, on one device.

/** A short name for a book that comes out the same each time its PDF is opened. */
function keyOf(title) {
  let n = 5381;
  for (const c of title.trim().toLowerCase()) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0;
  return n.toString(36);
}

function keepLessons(title, lessons) {
  const source = keyOf(title);
  const jobs = lessons.map(({ unit, part, rows }, order) => putLesson({ id: `${source}-${order}`, source, title, order, unit, part, rows }));
  return Promise.all(jobs);
}

/** The textbooks whose lessons are saved: [{source, title, lessons}] */
function shelves() {
  const found = new Map();
  for (const l of [...data.lessons.values()].sort((a, b) => a.order - b.order)) {
    if (!found.has(l.source)) found.set(l.source, { source: l.source, title: l.title, lessons: [] });
    found.get(l.source).lessons.push(l);
  }
  return [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
}

const OLD_SHELF = "hanzi-book"; // where an earlier version kept one book, on one device only
let refill = () => {};
/** Called whenever saved data changes. */
export function lessonsChanged() {
  refill();
  if (!data.lessonsReady) return;
  try {
    const old = JSON.parse(localStorage.getItem(OLD_SHELF));
    if (!old) return;
    localStorage.removeItem(OLD_SHELF);
    if (old.lessons && !shelves().some((s) => s.source === keyOf(old.title))) keepLessons(old.title, old.lessons).catch(() => {});
  } catch { /* nothing usable there */ }
}

/** Counts how many of a lesson's words are in the list. */
function counter() {
  const index = new Map();
  const note = (key, e) => index.set(key, [...(index.get(key) ?? []), e]);
  for (const e of data.entries.values()) {
    note(e.simplified, e);
    note(`=${e.meaning}`, e); // for words whose characters the PDF didn't give
  }
  return (lesson) => lesson.rows.filter((r) =>
    (index.get(r.simplified || `=${r.meaning}`) ?? []).some((e) => samePinyin(pinyinOf(e), r.pinyin))).length;
}

function shelfList(draw) {
  const books = shelves();
  const count = counter();
  return !books.length ? [] : [h("h2", {}, "Lessons from your textbooks"),
    h("ul.shelves", {}, books.map((book) => {
      const added = book.lessons.filter((l) => count(l) === l.rows.length).length;
      return h("li", {}, h("span", {}, h("b", {}, book.title), h("small", {}, `${added} of ${plural(book.lessons.length, "lesson")} in your list`)),
        h("button.primary", { type: "button", onclick: () => { useBook(book); draw(); scrollTo(0, 0); } }, "Choose lessons"));
    }))];
}

/** Start picking from a book, and fill in where its words will be saved. */
function useBook(book) {
  work.book = book;
  work.chosen = [];
  const all = [...data.books.values()];
  const mine = all.find((b) => b.source === book.source) ?? all.find((b) => b.title.toLowerCase() === book.title.toLowerCase());
  Object.assign(work.place, { unit: "", part: "" }, mine ? { book: mine.id } : { book: "new", title: book.title });
}

async function openBook(file, error, draw) {
  const say = (text) => { const el = document.getElementById("pdf-progress"); if (el) el.textContent = text; };
  const mine = work;
  error.textContent = "";
  say("Opening the PDF…");
  let pdf;
  try {
    const { openPdf } = await import("./pdf.js");
    [pdf] = await Promise.all([openPdf(file), dict.loadAll()]);
  } catch (problem) {
    say("");
    error.textContent = problem?.name === "PasswordException" ? "That PDF is locked with a password. Save an unlocked copy, then open it here."
      : "That PDF couldn't be opened. Check that it opens on this device, then try again.";
    return;
  }
  const finder = lessonFinder();
  const pages = [];
  try {
    for (let i = 1; i <= pdf.count; i++) {
      if (work !== mine || work.rows) return; // cancelled, or moved on
      if (i % 10 === 1) say(`Reading page ${i} of ${pdf.count}`);
      const lines = await pdf.page(i);
      pages.push(lines);
      finder.add(lines);
    }
  } catch {
    say("");
    error.textContent = `Reading stopped at page ${pages.length + 1}. The file may be damaged.`;
    return;
  } finally {
    pdf.close();
  }
  say("");
  const lessons = finder.lessons();
  for (const lesson of lessons) lesson.rows = settle(lesson.rows, dict);
  const title = pdf.title || file.name.replace(/\.pdf$/i, "");
  if (lessons.length) {
    useBook({ source: keyOf(title), title, lessons });
    keepLessons(title, lessons).catch(() => {}); // a failure shows at the top of the page
  } else if (pages.flat().join("").length < pages.length * 20) {
    error.textContent = "That PDF holds pictures of pages, with no text to read. Try a version whose text you can select.";
    return;
  } else work.book = { title, pages };
  if (location.hash === "#import") draw();
}

const codeOf = (lesson) => [lesson.unit, lesson.part].filter(Boolean).join("-");

function picker(draw) {
  return work.book.lessons ? lessonPicker(draw) : pagePicker(draw);
}

function lessonPicker(draw) {
  const { lessons, title } = work.book;
  const chosen = new Set(lessons.filter((l) => work.chosen?.includes(codeOf(l))));
  const where = h("div.places");
  const drawPlace = () => where.replaceChildren(placeFields(work.place, 0, drawPlace, true));
  drawPlace();
  const go = h("button.primary", { onclick: () => {
    if (listIncomplete()) return;
    work.chosen = [...chosen].map(codeOf);
    const rows = lessons.filter((l) => chosen.has(l)).flatMap((l) => l.rows.map((r) => ({ ...r, unit: l.unit, part: l.part })));
    work.unread = [];
    work.rows = rows.map(({ sure, kind, ...row }) => ({
      ...(sure ? { ...row, check: "", options: [] } : resolve({ ...row, simplified: "", traditional: "" }, dict)), notes: "", unit: row.unit, part: row.part, on: true, edit: false }));
    markRepeats();
    draw();
    scrollTo(0, 0);
  } });
  const refresh = () => {
    everything.textContent = chosen.size === lessons.length ? "Clear all" : `Select all ${plural(lessons.length, "lesson")}`;
    const count = lessons.filter((l) => chosen.has(l)).reduce((n, l) => n + l.rows.length, 0);
    go.disabled = !count || count > MOST;
    go.textContent = !count ? "Choose a lesson" : count > MOST ? `${count.toLocaleString()} words is too many. Choose up to ${MOST.toLocaleString()}` : `Preview ${plural(count, "word")}`;
  };
  const units = Map.groupBy ? Map.groupBy(lessons, (l) => l.unit) : lessons.reduce((m, l) => m.set(l.unit, [...(m.get(l.unit) ?? []), l]), new Map());
  const count = counter();
  const state = (l) => {
    const have = count(l);
    return have === l.rows.length ? "All in your list" : have ? `${have} in your list` : "";
  };
  const box = (l) => h("input", { type: "checkbox", id: `lesson-${codeOf(l)}`, checked: chosen.has(l),
    onchange: (e) => { e.target.checked ? chosen.add(l) : chosen.delete(l); refresh(); } });
  const wholeUnit = (unit, list) => h("button.plain", { type: "button", "aria-label": `Select or clear all of unit ${unit}`, onclick: () => {
    const on = !list.every((l) => chosen.has(l));
    for (const l of list) {
      on ? chosen.add(l) : chosen.delete(l);
      document.getElementById(`lesson-${codeOf(l)}`).checked = on;
    }
    refresh();
  } }, "All");
  const everything = h("button.secondary", { type: "button", id: "all-lessons", onclick: () => {
    const on = chosen.size < lessons.length;
    for (const l of lessons) {
      on ? chosen.add(l) : chosen.delete(l);
      document.getElementById(`lesson-${codeOf(l)}`).checked = on;
    }
    refresh();
  } });
  refresh();
  return [
    h("h1", {}, "Choose lessons"),
    h("p", {}, `${title} has ${plural(lessons.length, "lesson")}. Add some now and come back for the rest whenever you like: they stay under Import a lesson, on all your devices, and you won't need the PDF again.`),
    h("fieldset.lesson", {}, h("legend", {}, "Save them under"), where),
    choice("import-status", "Status", STATUS, work.status, (v) => (work.status = v)),
    h("div.buttons", {}, everything),
    h("div.units", {}, [...units].map(([unit, list]) => h("fieldset", {}, h("legend", {}, `Unit ${unit}`, wholeUnit(unit, list)),
      list.map((l) => h("label.check", {},
        box(l),
        h("span", {}, h("b", {}, codeOf(l)), h("span", {}, l.rows.slice(0, 40).filter((r) => r.kind === "character").map((r) => r.simplified).join("")),
          h("small", {}, [plural(l.rows.length, "word"), state(l)].filter(Boolean).join(", ")))))))),
    h("div.buttons.bottom", {}, go, h("button.plain", { onclick: () => { work.book = null; draw(); } }, "Back"),
      h("button.plain.danger", { onclick: () => {
        const gone = [...data.lessons.values()].filter((l) => l.source === work.book.source);
        work.book = null;
        Promise.all(gone.map((l) => deleteLesson(l.id))).catch(() => {});
        draw();
        toast(`Removed the lessons of ${title}. Words in your list stay.`, { label: "Undo", run: () => gone.forEach((l) => putLesson(l).catch(() => {})) });
      } }, "Remove this textbook")),
  ];
}

/** For PDFs with another layout: put the text of some pages in the box, to tidy up by hand. */
function pagePicker(draw) {
  const { pages, title } = work.book;
  const error = h("p.error", { role: "alert" });
  const from = h("input.short", { id: "page-from", type: "number", min: 1, max: pages.length, value: 1 });
  const to = h("input.short", { id: "page-to", type: "number", min: 1, max: pages.length, value: 1 });
  return [
    h("h1", {}, "Choose pages"),
    h("p", {}, `${title} isn't laid out like the Written Chinese books, so its lessons can't be found automatically. Choose the pages with the word list. Their text goes into the box, where you can delete what you don't need.`),
    h("form.fields", { onsubmit: (e) => {
      e.preventDefault();
      const [a, b] = [Number(from.value), Number(to.value)];
      if (!(a >= 1 && b >= a && b <= pages.length)) return (error.textContent = `Enter pages between 1 and ${pages.length}, with the first one before the last.`);
      work.text = pages.slice(a - 1, b).flat().map((l) => l.replace(/[\x00-\x08\x0b-\x1f]/g, " ").replace(/\t/g, "  ").normalize("NFKC").trim()).filter(Boolean).join("\n");
      work.book = null;
      draw();
    } },
      h("div.row", {}, field("From page", from), field("To page", to)),
      h("small", {}, `Count from the start of the PDF, which has ${pages.length} pages.`), error,
      h("div.buttons", {}, h("button.primary", { type: "submit" }, "Use these pages"), h("button.plain", { type: "button", onclick: () => { work.book = null; draw(); } }, "Back"))),
  ];
}

// ---------- Step 2: check ----------

const placeOf = (row) => ({ ...work.place, unit: row.unit ?? work.place.unit, part: row.unit ? row.part ?? "" : work.place.part });
const sameTitle = (book) => {
  const title = book.startsWith("add:") ? book.slice(4) : book === "new" ? work.place.title.trim() : "";
  return title ? [...data.books.values()].find((b) => b.title.toLowerCase() === title.toLowerCase())?.id : book;
};

/** Until a long list has fully arrived, words already in it would look new and be saved twice. */
function listIncomplete() {
  if (data.whole || data.entries.size < 400) return false;
  toast("Your list is still loading. Try again in a few seconds.");
  return true;
}

/** Notice words already in the list, and words that appear twice in the pasted text. */
function markRepeats() {
  const seen = new Set();
  for (const row of work.rows) {
    const key = keyOfRow(row);
    row.repeat = !!row.simplified && !row.check && seen.has(key);
    seen.add(key);
    const twin = twinOf(row.simplified, row.pinyin, null);
    row.twin = twin?.id ?? null;
    if (!twin) { row.adds = false; continue; }
    const place = placeOf(row);
    const book = sameTitle(place.book);
    row.adds = !!place.book && !(twin.placements ?? []).some((p) => p.book === book && p.unit === place.unit.trim() && p.part === place.part.trim());
  }
}

const keyOfRow = (row) => `${row.simplified}|${row.pinyin}`;
const samePlace = (a, b) => a.book === b.book && a.unit === b.unit && a.part === b.part;
const usable = (row) => row.on && !row.repeat && (!row.twin || row.adds);
const incomplete = (row) => !row.simplified.trim() || !row.pinyin.trim();

function preview(draw) {
  const summary = h("p.summary", { role: "status" });
  const save = h("button.primary", { onclick: saveAll });
  const accept = h("button.secondary", { onclick: () => {
    for (const row of work.rows) if (row.check && !incomplete(row)) row.check = "";
    markRepeats();
    draw();
  } }, "Accept all suggestions");
  const list = h("ul.preview");
  const also = h("div.also");
  const words = (rows) => rows.map((r) => ({ simplified: r.simplified.trim(), traditional: r.traditional.trim(), pinyin: r.pinyin }));
  const drawAlso = () => {
    const found = missingCharacters(words(work.rows.filter(usable)), data.entries.values(), dict).flat();
    also.hidden = !found.length;
    also.replaceChildren(splitChoice(found, drawAlso),
      data.settings.splitWords ? choice("extra-status", "Save these characters as", STATUS, work.extraStatus ?? work.status, (v) => (work.extraStatus = v)) : "");
  };
  const items = new Map();

  function refresh() {
    const ready = work.rows.filter(usable);
    const unsure = ready.filter((r) => r.check || incomplete(r));
    const repeats = work.rows.filter((r) => r.repeat || (r.twin && !r.adds)).length;
    summary.textContent = [`${plural(ready.length, "word")} to save`, unsure.length && `${unsure.length} to check first`, repeats && `${repeats} already in your list or repeated`]
      .filter(Boolean).join(", ") + ".";
    save.disabled = !ready.length || unsure.length > 0;
    save.textContent = unsure.length ? `Check ${plural(unsure.length, "word")} first` : `Save ${plural(ready.length, "word")}`;
    drawAlso();
    accept.hidden = !unsure.some((r) => r.check && !incomplete(r));
  }
  function redraw(row) {
    markRepeats();
    for (const [r, li] of items) if (r === row || r.simplified === row.simplified) fillItem(li, r);
    refresh();
  }

  function fillItem(li, row) {
    const active = document.activeElement?.id;
    const edit = (key, label, props = {}) => {
      const id = `row-${work.rows.indexOf(row)}-${key}`;
      const el = h("input", { id, value: row[key], autocomplete: "off", ...props, oninput: () => { row[key] = el.value; refresh(); },
        onchange: () => { if (key === "pinyin") row.pinyin = el.value = toMarks(el.value); redraw(row); } });
      return field(label, el);
    };
    const off = row.repeat || (row.twin && !row.adds);
    const flagged = !off && row.on && (row.check || incomplete(row));
    const open = row.edit || (flagged && ["guess", "missing", "differs", ""].includes(row.check));
    const name = row.simplified || row.pinyin;
    li.className = flagged ? "flagged" : off || !row.on ? "off" : "";
    li.replaceChildren(...[
      h("label.tick", {}, h("input", { type: "checkbox", checked: row.on && !off, disabled: off, "aria-label": `Save ${name}`,
        onchange: (e) => { row.on = e.target.checked; redraw(row); } })),
      h("span.hanzi", { lang: "zh-Hans" }, row.simplified || "?", row.traditional && row.traditional !== row.simplified && h("small", { lang: "zh-Hant" }, row.traditional)),
      h("span.words", {}, h("b", {}, row.pinyin || "No pinyin"), h("span", {}, row.meaning || "No meaning"),
        off && h("small", {}, row.repeat ? (row.unit ? "Repeated. Saved once, under each of its lessons" : "Repeated in this text") : "Already in your list"),
        !off && row.twin && h("small", {}, "Already in your list. This lesson will be added to it."),
        !off && row.unit && h("small", {}, `Lesson ${[row.unit, row.part].filter(Boolean).join("-")}`)),
      !off && !flagged && h("button.plain", { onclick: () => { row.edit = !row.edit; redraw(row); }, "aria-label": `${row.edit ? "Close" : "Edit"} ${name}` }, row.edit ? "Close" : "Edit"),
      flagged && h("p.flag", {}, FLAGS[row.check] ?? FLAGS.missing),
      flagged && row.options.length > 0 && h("div.options", {}, row.options.map((o) =>
        h("button", { onclick: () => { const { gloss, ...values } = o; Object.assign(row, values, { check: "", edit: false }); redraw(row); } },
          h("b", {}, row.check === "reading" || row.check === "differs" ? o.pinyin : `${o.simplified}${o.traditional !== o.simplified ? ` ${o.traditional}` : ""}`), h("span", {}, o.gloss)))),
      open && h("div.row.edit", {}, edit("simplified", "Simplified", { lang: "zh-Hans" }), edit("traditional", "Traditional", { lang: "zh-Hant" }),
        edit("pinyin", "Pinyin", { autocapitalize: "off", spellcheck: false }), edit("meaning", "Meaning")),
      flagged && row.check && open && h("button.secondary.confirm", { onclick: () => {
        if (incomplete(row)) return toast("Fill in the character and pinyin first.");
        row.check = "";
        row.edit = false;
        redraw(row);
      } }, row.check === "differs" ? "Keep mine" : "Looks right"),
    ].filter(Boolean));
    if (active && li.querySelector(`#${CSS.escape(active)}`)) document.getElementById(active)?.focus();
  }

  // Words to check come first; the rest keep the order of the lesson.
  const order = [...work.rows].sort((a, b) => (usable(b) && !!b.check) - (usable(a) && !!a.check));
  for (const row of order) {
    const li = h("li");
    items.set(row, li);
    list.append(li);
    fillItem(li, row);
  }
  refresh();

  function saveAll() {
    const rows = work.rows.filter(usable);
    const [base] = readPlaces([work.place]); // creates the book once, if it's new
    const saved = base && data.books.get(base.book);
    if (saved && work.book?.source && !saved.source) putBook({ ...saved, source: work.book.source }).catch(() => {}); // still recognised if renamed
    const began = Date.now();
    const extra = data.settings.splitWords ? missingCharacters(words(rows), data.entries.values(), dict) : rows.map(() => []);
    let tick = 0;
    const stamp = () => new Date(began + tick++).toISOString(); // keeps the lesson's order, characters before their word
    const placeFor = (row) => ({ ...base, ...(row.unit ? { unit: row.unit, part: row.part ?? "" } : {}) });
    const repeats = new Map(); // a word taught in two lessons is saved once, under both
    for (const row of work.rows) if (base && row.on && row.repeat) repeats.set(keyOfRow(row), [...(repeats.get(keyOfRow(row)) ?? []), placeFor(row)]);
    const jobs = rows.flatMap((row, i) => {
      const places = [];
      if (base) for (const p of [placeFor(row), ...(repeats.get(keyOfRow(row)) ?? [])]) if (!places.some((q) => samePlace(p, q))) places.push(p);
      const parts = extra[i].map((c) => putEntry(newEntry(c, work.extraStatus ?? work.status, places.slice(0, 1), stamp(), "book")));
      const twin = row.twin && data.entries.get(row.twin);
      if (twin) return [...parts, updateEntry(twin.id, { placements: [...(twin.placements ?? []), ...places.filter((p) => !(twin.placements ?? []).some((q) => samePlace(p, q)))], origin: originOf(twin), updatedAt: stamp() })];
      const simplified = row.simplified.trim();
      return [...parts, putEntry(newEntry({ simplified, traditional: row.traditional.trim(), pinyin: toMarks(row.pinyin.trim()),
        meaning: row.meaning.trim(), notes: row.notes.trim() }, work.status, places, stamp(), "book"))];
    });
    if (base) showLesson([base.book, base.unit, base.unit && base.part].filter(Boolean).join("|"));
    const units = new Set(rows.map((r) => (r.unit ? `${r.unit}|${r.part ?? ""}` : "")));
    if (base && !units.has("")) showLesson(`${base.book}|${units.size === 1 ? [...units][0] : ""}`.replace(/\|$/, units.size === 1 ? "" : "|"));
    work = null;
    location.hash = "#characters";
    const more = extra.flat().length;
    Promise.all(jobs).then(() => toast(`Saved ${plural(rows.length, "word")}${more ? ` and ${plural(more, "more character")}` : ""}`), () => {});
  }

  return [
    h("h1", {}, "Check the words"),
    summary,
    work.unread.length > 0 && h("details.unread", {}, h("summary", {}, `${plural(work.unread.length, "line")} left out`), h("ul", {}, work.unread.map((l) => h("li", {}, l)))),
    also,
    h("div.buttons.sticky", {}, save, accept, h("button.plain", { onclick: () => { work.rows = null; draw(); } }, work.book ? "Back to the lessons" : "Back to the text")),
    list,
  ].filter(Boolean);
}
