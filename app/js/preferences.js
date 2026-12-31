// Preferences, books and backup.
import { data, library, saveSettings, putBook, deleteBook, exportAll, readBackup, applyBackup, applySwap } from "./store.js";
import { textbookShelf, planSwap } from "./library.js";
import { fillCharacters } from "./split.js";
import { placesOf, isOwn } from "./topics.js";
import { h, writeScript, choice, field, toast, plural } from "./ui.js";

export function preferencesPage(render) {
  return h("div.page.prefs", {},
    h("h1", {}, "Preferences"),
    h("section", {}, h("h2", {}, "Cards"),
      choice("script", "Script shown large", { simplified: "Simplified", traditional: "Traditional" }, data.settings.script,
        (v) => { saveSettings({ script: v }).catch(() => {}); render(); }),
      h("div.row", {},
        perDay("own-per-day", "ownPerDay", "New cards a day: my words", render),
        perDay("new-per-day", "newPerDay", "New cards a day: book words", render)),
      h("p", { id: "per-day-sum" }, `That's up to ${plural(data.settings.ownPerDay + data.settings.newPerDay, "new card")} a day, plus every review that's due. Pinyin and character cards count separately.`)),
    h("section", {}, h("h2", {}, "Characters in words"),
      h("label.check", {}, h("input", { type: "checkbox", id: "split-words", checked: data.settings.splitWords,
        // Turning it on also covers the words saved while it was off.
        onchange: (e) => { saveSettings({ splitWords: e.target.checked, ...(e.target.checked ? { charsUpTo: "" } : {}) }).catch(() => {}); fillCharacters(); } }),
        h("span", {}, h("b", {}, "Add each new word's characters separately"), h("span", {}, "风味 also adds 风 and 味, each with its own cards. This happens by itself, including for words you've already saved.")))),
    h("section", {}, h("h2", {}, "Writing"),
      choice("writing", "When a card asks you to write", { check: "Check strokes", blank: "Blank canvas", paper: "Paper" }, data.settings.writing,
        (v) => saveSettings({ writing: v }).catch(() => {})),
      choice("write-script", "Script to write in", { simplified: "Simplified", traditional: "Traditional" }, writeScript(),
        (v) => saveSettings({ writeScript: v }).catch(() => {})),
      h("p", {}, "About 9,500 characters have stroke data. The rest always get a blank canvas.")),
    h("section", {}, h("h2", {}, "Books"), books(render)),
    h("section", {}, h("h2", {}, "Backup"), backup()),
    h("section", {}, h("h2", {}, "On your devices"), install()),
    h("section", {}, h("h2", {}, "Keyboard"),
      h("p", {}, "While studying: Space shows the answer. 1 is Forgot, 2 is Shaky, 3 is Got it.")),
    h("section.credits", {}, h("h2", {}, "Credits"), credits()));
}

function perDay(id, key, label, render) {
  return field(label, h("input.short", { id, type: "number", min: 0, max: 100, value: data.settings[key],
    onchange: (e) => {
      const n = Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0)));
      saveSettings({ [key]: n }).catch(() => {});
      render();
    } }));
}

const link = (label, href) => h("a", { href, target: "_blank", rel: "noopener" }, label);

/** Grouped by where each link goes: GitHub, other websites, then the books, which have no link. */
function credits() {
  const group = (title, ...items) => h("div.credit-group", {}, h("h3", {}, title),
    h("ul", {}, items.map(([name, ...about]) => h("li", {}, h("b", {}, name), h("span", {}, ...about)))));
  return [
    group("On GitHub",
      [link("jieba", "https://github.com/fxsjy/jieba"), "Word frequencies"],
      [link("complete-hsk-vocabulary", "https://github.com/drkameleon/complete-hsk-vocabulary"), "Kinds of word and levels"],
      [link("ts-fsrs", "https://github.com/open-spaced-repetition/ts-fsrs"), "Scheduling"],
      [link("Make Me a Hanzi", "https://github.com/skishore/makemeahanzi"), "Stroke data, with Arphic Technology, under the ",
        link("Arphic Public License", "https://github.com/chanind/hanzi-writer-data/blob/master/ARPHICPL.TXT")],
      [link("LXGW WenKai", "https://github.com/lxgw/LxgwWenKai"), "Handwritten style font"]),
    group("Other websites",
      [link("CC-CEDICT", "https://cc-cedict.org/wiki/"), "Dictionary, published by MDBG under ",
        link("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"), ", shortened and reformatted here"],
      [link("Hanzi Writer", "https://hanziwriter.org"), "Stroke checking"],
      [link("PDF.js", "https://mozilla.github.io/pdf.js/"), "PDF reading"],
      [link("Noto Serif", "https://fonts.google.com/noto"), "Print style font"]),
    group("Textbooks",
      ["Basic Mandarin Chinese: Reading & Writing", "Cornelius C. Kubler"],
      ["Intermediate Written Chinese", "Cornelius C. Kubler"])
  ].concat(h("p", {}, "The built-in words, their order and their meanings come from these two books. Where a book gives no meaning, the dictionary's is used."));
}

function books(render) {
  const uses = new Map();
  for (const e of data.entries.values()) for (const book of new Set(placesOf(e).map((p) => p.book))) uses.set(book, (uses.get(book) ?? 0) + 1);
  const shelves = textbookShelf(library(), data.saved.books, data.settings);
  const switches = shelves.flatMap((b) => [h("label.check", {},
    h("input", { type: "checkbox", id: `textbook-${b.code}`, checked: b.on, onchange: (e) => {
      saveSettings({ textbooks: { ...data.settings.textbooks, [b.code]: e.target.checked } }).catch(() => {});
      render();
    } }),
    h("span", {}, h("b", {}, `Include the built-in words of ${b.title}`),
      b.bookId !== b.id && h("span", {}, "You also have your own import of this book. Turn this on to add the words the import missed."))),
    b.bookId !== b.id && swapper(b, render)]).filter(Boolean);
  return h("div", {}, ...switches, h("ul.books", {}, [...data.books.values()].sort((a, b) => a.title.localeCompare(b.title)).map((book) =>
    h("li", {},
      h("input", { id: `book-${book.id}`, "aria-label": "Book title", value: book.title, onchange: (e) => {
        const title = e.target.value.trim();
        if (!title) return (e.target.value = book.title);
        putBook({ ...book, title }).then(() => toast("Book renamed"), () => {});
      } }),
      h("span", {}, plural(uses.get(book.id) ?? 0, "entry", "entries")),
      !book.builtin && !uses.get(book.id) && h("button.plain.danger", { onclick: () => deleteBook(book.id).then(render, () => {}) }, "Delete")))));
}

/** Replaces the person's own import of a textbook with the built-in copy, after asking. */
function swapper(b, render) {
  const box = h("div.swap");
  const start = () => box.replaceChildren(h("button.secondary", { type: "button", id: `swap-${b.code}`, onclick: ask }, `Replace my import with the built-in ${b.title}`));
  function ask() {
    const plan = planSwap(data.saved, library(), data.settings, b.code, isOwn);
    const go = h("button.primary", { type: "button", id: `swap-${b.code}-go`, onclick: () => {
      box.replaceChildren(h("p", { role: "status" }, "Replacing. Keep this page open until it's done."));
      applySwap(plan, b.code).then(() => { toast(`${b.title} now uses the built-in words`); render(); }, () => {});
    } }, "Replace them");
    box.replaceChildren(
      h("p", {}, `${plural(plan.remove.length, "word")} of your import will be replaced by the built-in ones, with the textbook's meanings. Your study progress and the words you added yourself are kept. To be able to go back, export a backup first.`),
      h("div.buttons", {}, go, h("button.plain", { type: "button", onclick: start }, "Cancel")));
    go.focus();
  }
  start();
  return box;
}

function install() {
  const spot = h("div.buttons");
  (async () => {
    const desktop = await globalThis.claude?.use("desktop");
    const state = await desktop?.install?.state?.();
    if (state === "available")
      spot.append(h("button.secondary", { onclick: () => desktop.install.request().catch(() => toast("The install didn't start. Try again.")) }, "Install on this computer"));
    else if (state === "installed") spot.append(h("p", {}, "Installed on this computer."));
  })().catch(() => {});
  return h("div", {},
    h("p", {}, "Sign in to the same Claude account on each device and your characters are already there."),
    h("p", {}, "On an iPad or phone, open this page in Safari and use Share, then Add to Home Screen, to get an icon for it."),
    h("p", {}, "Opening the app needs a connection. If it drops while you study, your grades are kept on the device and saved when you're back online."), spot);
}

function backup() {
  const status = h("div.import", { role: "status" });
  const last = data.settings.lastBackup;

  async function save(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const contents = JSON.stringify(await exportAll(), null, 1);
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const downloads = await globalThis.claude?.use("downloads");
      if (downloads) {
        await downloads.save({ filename: `hanzi-backup-${day}.json`, data: contents });
        await saveSettings({ lastBackup: now.toISOString() });
        toast("Backup exported");
      } else
        status.replaceChildren(h("p", {}, "This view can't save files. Copy this text into a file named hanzi-backup.json."),
          h("textarea", { id: "backup-text", readOnly: true, rows: 6, value: contents }));
    } catch {
      status.replaceChildren(h("p", {}, "The backup wasn't saved. Try the export again."));
    } finally {
      button.disabled = false;
    }
  }

  async function open(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    let plan;
    try {
      plan = readBackup(await file.text());
    } catch (error) {
      return status.replaceChildren(h("p.error", {}, error.message));
    }
    const total = plan.added.length + plan.changed.length;
    const facts = [
      `${plural(plan.added.length, "entry", "entries")} to add`,
      `${plan.changed.length} to update with newer details`,
      `${plan.same} already up to date`,
      plan.skipped && `${plan.skipped} unreadable, will be skipped`,
    ].filter(Boolean);
    const go = h("button.primary", { onclick: async () => {
      go.disabled = true;
      try {
        await applyBackup(plan, (done, all) => (go.textContent = `Importing ${done} of ${all}`));
        status.replaceChildren(h("p", {}, "Import finished."));
      } catch {
        status.replaceChildren(h("p.error", {}, "The import stopped partway. Nothing was lost: choose the file again to finish it."));
      }
    } }, total ? `Import ${plural(total, "entry", "entries")}` : "Import review history");
    status.replaceChildren(h("p", {}, facts.join(", "), ". Nothing in your list will be deleted."),
      h("div.buttons", {}, go, h("button.plain", { onclick: () => status.replaceChildren() }, "Cancel")));
  }

  return h("div", {},
    h("p", {}, "A backup is one file with your characters, schedule and review history. ",
      last ? `Last exported ${new Date(last).toLocaleDateString()}.` : "You haven't exported one yet."),
    h("div.buttons", {},
      h("button.secondary", { onclick: save }, "Export a backup"),
      h("label.secondary.file", {}, "Import a backup", h("input", { id: "import-file", type: "file", accept: ".json,application/json", onchange: open }))),
    status);
}
