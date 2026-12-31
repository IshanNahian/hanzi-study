// All saved data goes through this file. Nothing else knows where data lives,
// so moving to another database means rewriting only the two backends below.
//
// Layout, all inside the signed-in person's private area:
//   entries/<id>   a word or character, with its schedule for each direction
//   books/<id>     a textbook
//   reviews/<id>   one log per study session: a list of grades
//   lessons/<id>   one lesson found in a textbook PDF, kept so it can be added later
//   settings       one document

import { readLibrary, blend, keyOfEntry, EMPTY } from "./library.js";

const FORMAT = 1;
const SESSION = `${new Date().toISOString().slice(0, 10)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
const LOG_SIZE = 1000;

export const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(36).padStart(2, "0")).join("");

// splitWords: also add the characters of each new word.
// newPerDay: new cards a day from textbooks and imported lessons. ownPerDay: from words the person added.
// textbooks: {b: false} leaves a built-in textbook out. Also saved: charsUpTo and noSplit, see split.js.
// writing: "check" (strokes checked), "blank" (blank canvas) or "paper". writeScript: "" follows script.
export const DEFAULTS = { script: "simplified", writeScript: "", writing: "check", splitWords: true, newPerDay: 10, ownPerDay: 5, textbooks: {}, lastBackup: null };

/** Live copy of everything saved. Read it freely; change it only through the functions below. */
export const data = {
  saved: { entries: new Map(), books: new Map() }, // what is in the database
  get entries() { return (view ??= newView()).entries; }, // that, plus the built-in textbook words
  get books() { return (view ??= newView()).books; },
  lessons: new Map(),
  lessonsReady: false, // these arrive on their own; studying doesn't wait for them
  settings: { ...DEFAULTS },
  ready: false,
  problem: "", // shown to the person when saving or loading fails
  offline: false, // true while changes are waiting for a connection
  whole: false, // true once the full list of entries has arrived, not just part of it
  get unsaved() { return outbox.size; },
};

let words = EMPTY; // the built-in textbook words
export const library = () => words;
let seen = new Set(); // every entry the database has shown, so a list that arrives in pieces can't make a studied word look new
let view = null; // the blended list, made again when it's next needed
const newView = () => blend(data.saved, words, data.settings, { whole: data.whole, skip: seen });
/** Keep the blended list in step with one changed entry. Blending again for each word of a big import would be slow. */
function refreshView(name, id) {
  const value = data.saved[name].get(id);
  if (!view || name !== "entries" || !value || value.gone) return void (view = null);
  const entry = view.dress(id, value);
  const key = keyOfEntry(entry);
  const before = view.entries.get(id);
  if (before && keyOfEntry(before) !== key) return void (view = null);
  const twin = view.keys.get(key);
  if (twin && twin !== id && !data.saved.entries.has(twin)) view.entries.delete(twin); // the person's own copy takes over
  view.entries.set(id, entry);
  view.keys.set(key, id);
}

let backend = null;
let draw = () => {};
let drawing = null;
/** Tell the screens something changed. Many changes in a row, as in a big import, cost one redraw. */
function notify() {
  drawing ??= setTimeout(() => { drawing = null; draw(); }, outbox.size > 50 ? 400 : 0);
}

// ---------- Backends ----------

const PAGE = 1000; // the most the database gives in one answer

/**
 * Follow a whole collection, however long. The database marks a list that was too long to read at once as
 * unconfirmed. If a long list stays that way, it is read in overlapping pages, oldest first, and joined up.
 */
export function watchAll(collection, next, fail, patience = 2500) {
  const rows = (s) => s.docs.map((d) => [d.id, d.data()]);
  const pages = []; // [{from, last, rows, stop}]
  let full = false, joined = false, timer = null;

  const closeFrom = (i) => pages.splice(i).forEach((p) => p.stop());
  const giveUp = () => { closeFrom(0); joined = false; }; // the plain list below is still running
  function open(i, from) {
    const page = { from, last: "", rows: null, stop: () => {} };
    pages[i] = page;
    const base = from ? collection.where("createdAt", ">=", from) : collection;
    const stop = base.orderBy("createdAt").limit(PAGE).onSnapshot((s) => {
      if (full || pages[i] !== page || s.metadata.fromCache) return;
      page.rows = rows(s);
      page.last = page.rows.at(-1)?.[1].createdAt ?? "";
      const more = page.rows.length === PAGE && page.last > from;
      if (!more) closeFrom(i + 1);
      else if (!pages[i + 1] || page.last < pages[i + 1].from) {
        closeFrom(i + 1);
        open(i + 1, page.last);
      }
      if (pages.every((p) => p.rows)) {
        joined = true;
        next([...new Map(pages.flatMap((p) => p.rows))], true);
      }
    }, () => { if (pages[i] === page) giveUp(); });
    pages[i] === page ? (page.stop = stop) : stop();
  }

  return collection.onSnapshot((s) => {
    full = !s.metadata.fromCache;
    if (full) {
      clearTimeout(timer);
      timer = null;
      giveUp();
      return next(rows(s), true);
    }
    if (!joined) next(rows(s), false);
    if (s.docs.length >= PAGE / 2 && !pages.length)
      timer ??= setTimeout(() => { timer = null; if (!full && !pages.length) open(0, ""); }, patience);
  }, fail);
}

/** Claude's database: private to the signed-in person, live across their devices. */
async function claudeBackend() {
  const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
  const id = await user?.id();
  if (!db || !id) return null;
  const root = `data/users/${id}`;
  const collection = (name) => db.collection(`${root}/app/${name}`);
  const doc = (path) => (path === "settings" ? db.doc(`${root}/settings`) : db.doc(`${root}/app/${path}`));
  return {
    id,
    watch: (name, next, fail) => watchAll(collection(name), next, fail),
    watchDoc: (path, next, fail) => doc(path).onSnapshot((s) => next(s.exists ? s.data() : null), fail),
    list: async (name) => (await collection(name).get()).docs.map((d) => [d.id, d.data()]),
    set: (path, value) => doc(path).set(value),
    update: (path, value) => doc(path).update(value),
    remove: (path) => doc(path).delete(),
  };
}

/** Stand-in used only when the page runs on this computer for testing. */
function testBackend() {
  const KEY = "hanzi-test";
  const all = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  const watchers = [];
  const under = (name) =>
    Object.entries(all).filter(([p]) => p.startsWith(`${name}/`)).map(([p, v]) => [p.slice(name.length + 1), structuredClone(v)]);
  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from))
      if (v && typeof v === "object" && !Array.isArray(v) && into[k] && typeof into[k] === "object") merge(into[k], v);
      else into[k] = structuredClone(v);
  };
  const changed = async () => {
    localStorage.setItem(KEY, JSON.stringify(all));
    await null;
    watchers.forEach((w) => w());
  };
  const watch = (send) => {
    watchers.push(send);
    setTimeout(send, 50);
  };
  // Tests can set hanziOffline to act as if the connection dropped.
  const online = () => { if (globalThis.hanziOffline) throw { code: "unavailable" }; };
  return {
    id: "test",
    watch: (name, next) => watch(() => next(under(name), true)),
    watchDoc: (path, next) => watch(() => next(all[path] ? structuredClone(all[path]) : null)),
    list: async (name) => under(name),
    set: async (path, value) => (online(), (all[path] = structuredClone(value)), changed()),
    update: async (path, value) => {
      online();
      if (!all[path]) throw { code: "invalid_argument", message: "missing document" };
      merge(all[path], value);
      return changed();
    },
    remove: async (path) => (online(), delete all[path], changed()),
  };
}

const onThisComputer = ["localhost", "127.0.0.1"].includes(location.hostname);

// ---------- Loading ----------

export async function start(onChange) {
  draw = onChange;
  const slow = setTimeout(() => {
    if (!data.ready) report("Your saved characters are taking a while to load. Check your connection.");
  }, 10000);

  backend = globalThis.claude?.use ? await claudeBackend() : onThisComputer ? testBackend() : null;
  if (!backend) {
    clearTimeout(slow);
    return report("Can't reach your saved characters. Open this page while signed in to the Claude account that owns it.");
  }

  const keyStart = `hanzi-outbox-${backend.id}-`;
  outboxKey = keyStart + SESSION;

  const arrived = new Set();
  const got = (part) => {
    arrived.add(part);
    if (!data.ready && arrived.size === 4) {
      data.ready = true;
      data.problem = "";
      clearTimeout(slow);
      adoptOutbox(keyStart);
    }
    notify();
  };
  const fail = () => {
    clearTimeout(slow);
    report("Lost the connection to your saved characters. Reload the page to reconnect.");
  };
  // Without this file the app still works, with only the person's own words.
  fetch(new URL("../data/textbooks.txt", import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject()))
    .then((text) => { words = readLibrary(text); view = null; })
    .catch(() => {})
    .then(() => got("library"));
  for (const name of ["entries", "books"])
    backend.watch(name, (docs, confirmed) => {
      data.saved[name] = new Map(docs.map(([id, value]) => [id, { ...value, id }]));
      view = null;
      for (const [path, op] of outbox) if (path.startsWith(`${name}/`)) overlay(path, op);
      if (name === "entries") {
        const ids = docs.map(([id]) => id);
        seen = confirmed ? new Set(ids) : new Set([...seen, ...ids]);
        if (confirmed) data.whole = true;
      }
      // An unconfirmed empty list may only mean "not loaded yet".
      if (confirmed || docs.length) got(name);
    }, fail);
  backend.watch("lessons", (docs, confirmed) => {
    data.lessons = new Map(docs.map(([id, value]) => [id, { ...value, id }]));
    for (const [path, op] of outbox) if (path.startsWith("lessons/")) overlay(path, op);
    if (confirmed) data.lessonsReady = true;
    notify();
  }, () => {});
  backend.watchDoc("settings", (value) => {
    data.settings = { ...DEFAULTS, ...value };
    view = null;
    if (outbox.has("settings")) overlay("settings", outbox.get("settings"));
    got("settings");
  }, fail);
}

function report(message) {
  data.problem = message;
  notify();
}

// ---------- Saving ----------
//
// Every change goes into the outbox first and shows on screen at once. The outbox is kept in this
// browser until the database confirms it, so a lost connection or a closed page doesn't lose work.

const outbox = new Map(); // path -> {action, value, at, waiting}
const busy = new Set(); // paths being sent
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0; // in a row, for any path
let outboxKey = "";
let wake = []; // sends waiting for a retry

const isGroup = (v) => v && typeof v === "object" && !Array.isArray(v);
function mergeInto(into, from) {
  const out = { ...into };
  for (const [k, v] of Object.entries(from)) out[k] = isGroup(v) && isGroup(out[k]) ? mergeInto(out[k], v) : v;
  return out;
}

/** One change that does the work of two, in order. */
export function combine(before, action, value) {
  if (action !== "update" || !before) return { action, value };
  if (before.action === "remove") return { action: "remove" }; // it's gone; an edit can't bring it back
  return { action: before.action, value: mergeInto(before.value, value) };
}

/** What is still worth sending from an old change, given what the database has now. Null if nothing. */
export function freshen(path, op, current) {
  if (!path.startsWith("entries/") || op.action === "remove") return op;
  if (!current) return op.action === "set" ? op : null; // deleted on another device
  const { cards, ...words } = op.value;
  const value = (current.updatedAt ?? "") > op.at ? {} : { ...words };
  const kept = Object.entries(cards ?? {}).filter(([d]) => (current.cards?.[d]?.last_review ?? "") <= op.at);
  if (kept.length) value.cards = Object.fromEntries(kept);
  return Object.keys(value).length ? { ...op, action: "update", value } : null;
}

/** Show unsent changes on top of what the database last said. */
function overlay(path, op) {
  if (path === "settings") {
    data.settings = { ...DEFAULTS, ...op.value };
    return void (view = null);
  }
  const [name, id] = path.split("/");
  const map = data.saved[name] ?? data[name];
  if (!(map instanceof Map)) return;
  if (op.action === "remove") map.delete(id);
  else if (op.action === "set") map.set(id, { ...op.value, id });
  else if (map.has(id)) map.set(id, { ...mergeInto(map.get(id), op.value), id });
  if (data.saved[name]) refreshView(name, id);
}

let keepTimer = null;
function keepOutbox(now) {
  const keep = () => {
    clearTimeout(keepTimer);
    keepTimer = null;
    try {
      if (outbox.size) localStorage.setItem(outboxKey, JSON.stringify([...outbox].map(([path, { action, value, at }]) => [path, { action, value, at }])));
      else localStorage.removeItem(outboxKey);
    } catch { /* no browser storage here: changes are still sent, just not kept if the page closes */ }
  };
  if (now) keep();
  else keepTimer ??= setTimeout(keep, outbox.size > 50 ? 1000 : 50);
}

/** Pick up changes left behind by an earlier visit. Runs once everything has loaded. */
function adoptOutbox(prefix) {
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(prefix) && k !== outboxKey)) {
      for (const [path, old] of JSON.parse(localStorage.getItem(key)) ?? []) {
        const [name, id] = path.split("/");
        const op = freshen(path, old, name === "entries" ? data.saved.entries.get(id) : null);
        if (op && !outbox.has(path)) outbox.set(path, { ...op, waiting: [] });
      }
      localStorage.removeItem(key);
    }
  } catch { /* unreadable leftovers are ignored */ }
  if (!outbox.size) return;
  keepOutbox(true);
  for (const [path, op] of outbox) {
    overlay(path, op);
    send(path);
  }
}

function connectionNote() {
  const offline = failures >= 2 && outbox.size > 0;
  if (offline) {
    data.offline = true;
    report(`You're offline. ${outbox.size === 1 ? "1 change is" : `${outbox.size} changes are`} kept on this device and will be saved when you reconnect.`);
  } else if (data.offline) {
    data.offline = false;
    report("");
  }
}

let restUntil = 0; // the database asked for a slower pace
const sending = { now: 0, queue: [] };
async function turn() {
  if (sending.now >= 4) await new Promise((r) => sending.queue.push(r));
  sending.now++;
  for (let wait; (wait = restUntil - Date.now()) > 0; ) await pause(wait);
}
function turnOver() {
  sending.now--;
  sending.queue.shift()?.();
}

const tooSlow = () => new Promise((_, no) => setTimeout(() => no({ code: "unavailable" }), 20000));
const passing = (error) => !error?.code || ["unavailable", "resource_exhausted"].includes(error.code);

async function send(path) {
  if (busy.has(path)) return;
  busy.add(path);
  for (let op, tries = 0; (op = outbox.get(path)); ) {
    await turn();
    let error = null;
    try {
      await Promise.race([op.action === "remove" ? backend.remove(path) : backend[op.action](path, op.value), tooSlow()]);
    } catch (e) {
      error = e ?? {};
    }
    turnOver();
    if (error && passing(error)) {
      if (error.code === "resource_exhausted") restUntil = Date.now() + Math.min(30000, 1000 * 2 ** tries);
      else failures++;
      connectionNote();
      const delay = Math.min(30000, 400 * 2 ** tries++) + Math.random() * 300;
      await Promise.race([pause(delay), new Promise((r) => wake.push(r))]);
      continue;
    }
    tries = 0;
    if (error) {
      const full = error.code === "quota_exceeded";
      outbox.delete(path);
      keepOutbox();
      data.offline = false;
      report(full ? "Couldn't save: your storage is full. Export a backup, then delete entries you no longer need."
        : "Couldn't save your last change. Reload the page and try again.");
      op.waiting.forEach((w) => w.no(error));
      continue;
    }
    failures = 0;
    if (outbox.get(path) === op) {
      outbox.delete(path);
      op.waiting.forEach((w) => w.yes());
    }
    keepOutbox();
    if (data.problem.startsWith("Couldn't save your")) report("");
    connectionNote();
    notify();
  }
  busy.delete(path);
}

const retryNow = () => {
  const waiting = wake;
  wake = [];
  waiting.forEach((r) => r());
};
globalThis.addEventListener?.("online", retryNow);
globalThis.addEventListener?.("pagehide", () => outboxKey && keepOutbox(true));

/** Save a change. Resolves when the database has it. */
function write(action, path, value) {
  if (!backend) return Promise.reject(new Error("no storage"));
  return new Promise((yes, no) => {
    const before = outbox.get(path);
    const op = { ...combine(before, action, value), at: new Date().toISOString(), waiting: [...(before?.waiting ?? []), { yes, no }] };
    outbox.set(path, op);
    overlay(path, op);
    keepOutbox();
    send(path);
    notify();
  });
}

/** Leaves out the fields that library.js and this file add for the screens. */
const strip = ({ id, rank, also, builtin, ...rest }) => rest;

/** Create an entry, or replace one that was deleted by mistake. */
export function putEntry(entry) {
  if (words.byId.has(entry.id) && !entry.createdAt) return write("remove", `entries/${entry.id}`); // undoing: back to the built-in copy
  // A textbook word that was deleted earlier may show its lessons on this one again.
  const twin = words.byKey.get(keyOfEntry(entry));
  if (twin && twin.id !== entry.id && data.saved.entries.get(twin.id)?.gone) write("remove", `entries/${twin.id}`).catch(() => {});
  return write("set", `entries/${entry.id}`, strip(entry));
}
/** Change some fields. Other devices' changes to the remaining fields are kept. */
export function updateEntry(id, fields) {
  const entry = data.saved.entries.has(id) ? null : data.entries.get(id);
  if (!entry) return write("update", `entries/${id}`, fields);
  const now = new Date().toISOString(); // a textbook word is saved the first time it changes
  return write("set", `entries/${id}`, mergeInto({ ...strip(entry), createdAt: now, updatedAt: now }, fields));
}
/** Textbook words come with the app, so deleting one is remembered instead. */
const markGone = (entry) => {
  const now = new Date().toISOString();
  return write("set", `entries/${entry.id}`, { ...strip(entry), createdAt: entry.createdAt || now, updatedAt: now, gone: true });
};
/** Takes back an entry that was only just added. */
export const removeEntry = (id) => write("remove", `entries/${id}`);
/** Is this in the person's own saved data? A built-in textbook word they haven't touched is not. */
export const isSaved = (entry) => data.saved.entries.has(entry.id);
/** Characters of a word the person adds join their own line, even if a textbook gets to them later. */
export const savedEntries = () => [...data.entries.values()].filter(isSaved);
export function deleteEntry(id) {
  const entry = data.entries.get(id);
  if (!entry) return write("remove", `entries/${id}`);
  if (words.byId.has(id)) return markGone(entry);
  const done = write("remove", `entries/${id}`);
  // The textbooks' copy of the word was hidden behind this one: it shouldn't pop up in its place.
  const twin = data.entries.get(words.byKey.get(keyOfEntry(entry))?.id);
  return twin && !data.saved.entries.has(twin.id) ? Promise.all([done, markGone(twin)]) : done;
}
export const putBook = (book) => write("set", `books/${book.id}`, strip(book));
export const deleteBook = (id) => write("remove", `books/${id}`);
export const putLesson = (lesson) => write("set", `lessons/${lesson.id}`, strip(lesson));
export const deleteLesson = (id) => write("remove", `lessons/${id}`);
export const saveSettings = (fields) => {
  data.settings = { ...data.settings, ...fields };
  view = null;
  return write("set", "settings", data.settings);
};

/** Replace the person's own import of a textbook with the built-in copy. plan: from planSwap in library.js. */
export async function applySwap(plan, code) {
  const now = new Date().toISOString();
  // Progress is saved under the built-in words before anything is deleted.
  await Promise.all(plan.copies.map((entry) => write("set", `entries/${entry.id}`, strip(entry))));
  const { [code]: _, ...textbooks } = data.settings.textbooks ?? {};
  await Promise.all([
    ...plan.retag.map(([id, placements]) => write("update", `entries/${id}`, { placements, updatedAt: now })),
    ...plan.remove.map(removeEntry),
    deleteBook(plan.bookId),
    saveSettings({ textbooks }),
  ]);
}

let log = { id: SESSION, items: [] };
const saveLog = () => write("set", `reviews/${log.id}`, { items: [...log.items] });

export function logReview(entryId, direction, grade) {
  if (log.items.length >= LOG_SIZE) log = { id: `${SESSION}-${newId().slice(0, 4)}`, items: [] };
  log.items.push({ entryId, direction, grade, at: new Date().toISOString() });
  return saveLog();
}
export function undoReviewLog() {
  log.items.pop();
  return saveLog();
}

// ---------- Backup ----------

export async function exportAll() {
  const reviews = await backend.list("reviews");
  return {
    app: "hanzi-study",
    format: FORMAT,
    exportedAt: new Date().toISOString(),
    settings: data.settings,
    books: [...data.saved.books.values()],
    entries: [...data.saved.entries.values()],
    reviews: reviews.map(([id, value]) => ({ id, ...value })),
  };
}

const okId = (id) => typeof id === "string" && /^[\w-]{1,80}$/.test(id);
const text = (value) => (typeof value === "string" ? value : "");

/** Check a backup file and work out what importing it would do. Throws a readable Error. */
export function readBackup(raw) {
  let file;
  try {
    file = JSON.parse(raw);
  } catch {
    throw new Error("That file isn't a backup from this app. Choose a file whose name starts with hanzi-backup.");
  }
  if (file?.app !== "hanzi-study" || !Array.isArray(file.entries))
    throw new Error("That file isn't a backup from this app. Choose a file whose name starts with hanzi-backup.");
  if (file.format > FORMAT) throw new Error("That backup came from a newer version of this app. Reload the page and try again.");

  const plan = { books: [], added: [], changed: [], same: 0, skipped: 0, reviews: [], settings: file.settings ?? null };
  for (const book of file.books ?? [])
    if (okId(book?.id) && text(book.title) && !data.saved.books.has(book.id)) plan.books.push(book);
  for (const entry of file.entries) {
    if (!okId(entry?.id) || !text(entry.simplified) || !Array.isArray(entry.readings)) {
      plan.skipped++;
      continue;
    }
    const mine = data.saved.entries.get(entry.id);
    if (!mine) plan.added.push(entry);
    else {
      const merged = mergeEntry(mine, entry);
      if (merged === mine) plan.same++;
      else plan.changed.push(merged);
    }
  }
  plan.reviews = (file.reviews ?? []).filter((r) => okId(r?.id) && Array.isArray(r.items));
  return plan;
}

/** Keep the newer wording, and for each direction the more recently reviewed schedule. */
export function mergeEntry(mine, theirs) {
  const base = text(theirs.updatedAt) > text(mine.updatedAt) ? theirs : mine;
  const cards = { ...mine.cards };
  let cardsChanged = false;
  for (const [direction, card] of Object.entries(theirs.cards ?? {}))
    if (card && text(card.last_review) > text(cards[direction]?.last_review)) {
      cards[direction] = card;
      cardsChanged = true;
    }
  return base === mine && !cardsChanged ? mine : { ...base, cards };
}

export async function applyBackup(plan, onProgress) {
  const jobs = [
    ...plan.books.map((b) => () => putBook(b)),
    ...[...plan.added, ...plan.changed].map((e) => () => putEntry(e)),
  ];
  const have = new Set((await backend.list("reviews")).map(([id]) => id));
  for (const review of plan.reviews)
    if (!have.has(review.id)) jobs.push(() => write("set", `reviews/${review.id}`, strip(review)));
  let done = 0;
  const worker = async () => {
    for (let job; (job = jobs.shift()); ) {
      await job();
      onProgress(++done, done + jobs.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
