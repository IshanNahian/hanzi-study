// Study home, scheduled reviews and free practice.
import { data, updateEntry, saveSettings, logReview, undoReviewLog } from "./store.js";
import * as srs from "./srs.js";
import { suggestGrade } from "./strokes.js";
import { drawingPad, comparison, drawingSummary, playStrokes } from "./draw.js";
import * as dict from "./dict.js";
import { explain, withoutAnswer } from "./chars.js";
import { about } from "./about.js";
import * as usage from "./usage.js";
import { isHan } from "./strokes.js";
import { h, squares, scripts, writeScript, pinyinOf, placeLabel, choice, select, field, toast, plural } from "./ui.js";
import { categories, matches, isOwn, placesOf } from "./topics.js";

const options = { direction: "write", practice: "write", status: "all", lesson: "" };
const directionLabels = { ...srs.DIRECTIONS, both: "Both" };
const directionsOf = (choiceId) => (choiceId === "both" ? ["write", "read"] : [choiceId]);
const SOON = 20 * 60000;

let session = null; // {mode, card, flipped, hint, drawing, done, queue, last, history}
export const studying = () => !!session;
export function stop() { session = null; }

const entries = () => [...data.entries.values()];

function today(direction) {
  const queue = srs.buildQueue(entries(), directionsOf(direction), { own: data.settings.ownPerDay, book: data.settings.newPerDay }, isOwn);
  // Cards seen minutes ago come back in this sitting, a little early if nothing else is left.
  const soon = [];
  const now = Date.now();
  for (const entry of data.entries.values())
    for (const d of directionsOf(direction)) {
      const card = entry.cards?.[d];
      if (card && !srs.isNew(card) && card.learning_steps !== undefined && [1, 3].includes(card.state)) {
        const wait = new Date(card.due) - now;
        if (wait > 0 && wait < SOON) soon.push({ id: entry.id, direction: d, due: card.due });
      }
    }
  soon.sort((a, b) => (a.due < b.due ? -1 : 1));
  return { ...queue, soon };
}

// ---------- Home ----------

export function home(render) {
  const all = entries();
  if (!all.length) return welcome();
  const { due, fresh, soon, own, book } = today(options.direction);
  const waiting = own.waiting + book.waiting;
  const count = due.length + fresh.length + soon.length;

  const reviews = due.length + soon.length;
  const title = count ? `${plural(count, "card")} to study today` : "Nothing left to study today";
  const detail = count
    ? listed([reviews && plural(reviews, "review"), own.fresh.length && `${own.fresh.length} new from your words`, book.fresh.length && `${book.fresh.length} new from the books`]) + "."
    : waiting ? "You've started today's new cards." : "Your next reviews aren't due yet. You can still practice any lesson.";

  return h("div.home", {},
    h("section.cover", {},
      h("div.cover-text", {},
        h("h1", {}, title), h("p", {}, detail), waiting > 0 && comingUp(own, book),
        choice("direction", "What you're shown", { write: "Pinyin", read: "Character", both: "Both" }, options.direction,
          (v) => { options.direction = v; render(); }),
        count > 0 && h("button.primary", { onclick: () => begin(render) }, "Start studying")),
      sheet(all)),
    backupNudge(all),
    practicePanel(all, render));
}

const listed = (parts) => parts.filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");

/** Which cards come after today's, and when. */
function comingUp(own, book) {
  const line = ({ waiting, days, perDay }, one, many, whose) => waiting > 0 && h("li", {}, `${plural(waiting, one, many)} waiting. `,
    perDay ? `Up to ${plural(perDay, "new card")} a day, so the last starts in about ${srs.gapLabel(days * 86400000)}.` : `${whose} set to 0 new cards a day.`);
  const place = placeLabel(data.entries.get(book.next)?.placements?.[0] ?? {});
  return h("div.coming", {},
    h("ul", {}, line(own, "word you added is", "words you added are", "Your words are"), line(book, "book word is", "book words are", "Book words are")),
    h("p", {}, "New cards come in order, oldest first. ", place && book.perDay > 0 && `Next from the books is ${place}. `, h("a", { href: "#preferences" }, "Change cards a day")));
}

function welcome() {
  return h("div.home", {}, h("section.cover", {},
    h("div.cover-text", {},
      h("h1", {}, "Add your first character"),
      h("p", {}, "Look up a word by pinyin, English or character, and save it with the lesson it comes from. Your flashcards will appear here."),
      h("a.primary", { href: "#add" }, "Add a character")),
    sheet([])));
}

// The practice sheet: your most recently added characters, one per square.
function sheet(all) {
  const chars = [];
  const newest = [...all].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : (a.rank ?? 0) - (b.rank ?? 0)));
  for (const entry of newest) for (const c of scripts(entry).main) if (chars.length < 20 && !chars.includes(c)) chars.push(c);
  return h("div.sheet", { "aria-hidden": "true" },
    Array.from({ length: 20 }, (_, i) => h("span.square", {}, h("span", { lang: "zh-Hans" }, chars[i] ?? ""))));
}

function backupNudge(all) {
  const last = data.settings.lastBackup;
  const days = last ? (Date.now() - new Date(last)) / 86400000 : Infinity;
  if (all.length < 20 || days < 30) return null;
  return h("p.nudge", {}, last ? "Your last backup is over a month old. " : "You haven't saved a backup yet. ",
    h("a", { href: "#preferences" }, "Export a backup"));
}

function practicePanel(all, render) {
  const picked = all.filter((e) => matches(e, options.status, options.lesson));
  return h("section.panel", {},
    h("h2", {}, "Practice any lesson or topic"),
    h("p", {}, "Go through cards whenever you like. This doesn't change your review schedule."),
    h("div.row", {},
      field("Lesson or topic", select([["", "All words"], ...categories(all)], options.lesson, (v) => { options.lesson = v; render(); }, { id: "practice-lesson" })),
      field("Status", select([["all", "Know and want to learn"], ["learning", "Want to learn"], ["know", "Know"]], options.status,
        (v) => { options.status = v; render(); }, { id: "practice-status" })),
      field("Shown first", select([["write", "Pinyin"], ["read", "Character"], ["both", "Both"]], options.practice,
        (v) => { options.practice = v; render(); }, { id: "practice-direction" })),
      options.practice !== "read" && field("Write in", select([["simplified", "Simplified"], ["traditional", "Traditional"]], writeScript(),
        (v) => saveSettings({ writeScript: v }).catch(() => {}), { id: "practice-script" }))),
    h("button.secondary", { disabled: !picked.length, onclick: () => beginPractice(picked, render) },
      picked.length ? `Practice ${plural(picked.length, "entry", "entries")}` : "No entries match"));
}

// ---------- Sessions ----------

/** The print typeface and the usage data are only needed on answers, so they load with the first session. */
let printFonts = false;
function loadPrintFonts() {
  if (printFonts) return;
  printFonts = true;
  usage.load().catch(() => {}); // so it's there by the first answer
  document.head.append(h("link", { rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400&family=Noto+Serif+TC:wght@400&display=swap" }));
}

function begin(render) {
  loadPrintFonts();
  session = { mode: "review", done: 0, history: [] };
  advance();
  render();
}

function beginPractice(picked, render) {
  loadPrintFonts();
  const queue = picked.flatMap((e) => directionsOf(options.practice).map((direction) => ({ id: e.id, direction })));
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  session = { mode: "practice", done: 0, history: [], queue };
  advance();
  render();
}

const countLeft = () => {
  const { due, fresh, soon } = today(options.direction);
  return due.length + fresh.length + soon.length;
};

function advance() {
  session.flipped = session.hint = false;
  session.drawing = null;
  if (session.mode === "practice") {
    session.queue = session.queue.filter((c) => data.entries.has(c.id));
    session.card = session.queue[0] ?? null;
    session.left = session.queue.length;
    return;
  }
  const { due, fresh, soon } = today(options.direction);
  const line = [...due, ...fresh, ...soon];
  session.left = countLeft();
  // Avoid showing the same entry twice in a row when there is another choice.
  session.card = line.find((c) => c.id !== session.last) ?? line[0] ?? null;
}

function giveGrade(id, render) {
  if (!session?.card || !session.flipped) return;
  const { card: shown } = session;
  const entry = data.entries.get(shown.id);
  if (session.mode === "practice") {
    session.history.push({ ...shown, queue: [...session.queue], done: session.done, last: session.last, drawing: session.drawing });
    session.queue.shift();
    if (id === "forgot") session.queue.splice(Math.min(3, session.queue.length), 0, shown);
    else if (id === "shaky") session.queue.push(shown);
    else session.done++;
  } else if (entry) {
    const before = entry.cards?.[shown.direction] ?? null;
    session.history.push({ ...shown, before, done: session.done, last: session.last, drawing: session.drawing });
    setCard(entry, shown.direction, srs.grade(before, id));
    logReview(shown.id, shown.direction, id).catch(() => {});
    session.done++;
  }
  session.last = shown.id;
  advance();
  render();
}

function setCard(entry, direction, card) {
  updateEntry(entry.id, { cards: { [direction]: card } }).catch(() => {});
}

/** Goes back one screen: from an answer to its question, or from a question to the answer graded before it. */
function undo(render) {
  if (session?.card && session.flipped) {
    session.flipped = session.hint = false;
    session.drawing = null;
    return render();
  }
  const step = session?.history.pop();
  if (!step) return;
  if (session.mode === "practice") {
    session.queue = step.queue;
    advance();
    session.flipped = session.card?.id === step.id && session.card.direction === step.direction; // false if it was deleted meanwhile
  } else {
    const entry = data.entries.get(step.id);
    if (entry) setCard(entry, step.direction, step.before);
    undoReviewLog().catch(() => {});
    session.card = { id: step.id, direction: step.direction };
    session.left = countLeft();
    session.flipped = true;
    session.hint = false;
  }
  session.drawing = session.flipped ? step.drawing : null;
  session.last = step.last;
  session.done = step.done;
  render();
}

function flip(render) {
  if (!session?.card || session.flipped) return;
  session.flipped = true;
  render();
}

export function card(render) {
  const entry = session.card && data.entries.get(session.card.id);
  if (session.card && !entry) { advance(); return card(render); }
  const finish = () => { stop(); render(); };
  if (!entry) return finished(finish, render);

  const { direction } = session.card;
  const write = direction === "write";
  const { main, other, mainLang, otherLang } = scripts(entry, write ? writeScript() : undefined);
  const open = session.flipped;
  const onScreen = write && data.settings.writing !== "paper";
  if (onScreen && !open) return drawCard(entry, main, mainLang, finish, render);
  const results = onScreen ? session.drawing?.results ?? [] : [];
  const suggested = open && onScreen ? suggestGrade(results, results.some((r) => r.checked && !r.finished)) : null;
  const gaps = open && session.mode === "review" ? srs.preview(entry.cards?.[direction]) : null;
  const pinyin = h("p.pinyin", {}, pinyinOf(entry));
  const facts = open ? about(entry) : null;
  const meaning = h("p.meaning", {}, (open ? entry.meaning : withoutAnswer(entry)) || "No meaning saved", facts?.tags);

  // Only compare with a drawing of this same word: the script can be changed part-way through a session.
  const compared = open && results.length && results.map((r) => r.char).join("") === main ? comparison(results, mainLang) : null;
  const answer = compared?.node ?? squares(main, { lang: mainLang, hidden: write && !open });
  if (!open)
    return h("div.session", {}, bar(finish, render),
      h("article.card", {}, write && pinyin, answer, session.hint && meaning,
        write && !session.hint && h("button.plain", { onclick: () => { session.hint = true; render(); } }, "Show meaning")),
      h("div.actions", {},
        h("p.task", {}, write ? "Write it from memory on paper, then check." : "Recall how it sounds and what it means."),
        h("button.primary", { id: "show-answer", onclick: () => flip(render) }, "Show answer")));

  return h("div.session.wide", {}, bar(finish, render),
    h("article.card.open", {},
      h("div.look", {}, answer, strokeOrderButton(compared?.answers ?? [...answer.children], main), forms(main, other, mainLang, otherLang),
        drawingSummary(results) && h("p", {}, drawingSummary(results))),
      h("div.tell", {}, pinyin, meaning, characterMeanings(entry), facts.more,
        entry.notes && h("p.notes", {}, entry.notes),
        placesOf(entry).length > 0 && h("p.place", {}, placesOf(entry).map(placeLabel).join(", ")))),
    h("div.actions", {},
      h("p.task", {}, session.mode === "review" ? "How well did you know it? This decides when the card comes back." : "How well did you know it? Your review schedule won't change."),
      h("div.grades", {}, srs.GRADES.map((g, i) =>
        h(`button.${g.id}`, { id: `grade-${g.id}`, onclick: () => giveGrade(g.id, render), "aria-keyshortcuts": String(i + 1) },
          h("b", {}, g.label), h("span", {}, g[direction]),
          h("small", {}, gaps ? `Back in ${srs.gapLabel(gaps[g.id])}` : AGAIN[g.id]),
          g.id === suggested && h("small.suggested", {}, "Suggested by your drawing"))))));
}

const AGAIN = { forgot: "Back in a few cards", shaky: "Back at the end", got: "Done for this round" };

/** The same word in a print typeface, and in the other script. */
function forms(main, other, mainLang, otherLang) {
  const name = otherLang === "zh-Hant" ? "Traditional" : "Simplified";
  const print = (text, lang) => h("span.print", { lang }, text);
  return h("dl.forms", {},
    h("div", {}, h("dt", {}, "In print"), h("dd", {}, print(main, mainLang))),
    other
      ? [h("div", {}, h("dt", {}, name), h("dd", {}, h("span", { lang: otherLang }, other))),
        h("div", {}, h("dt", {}, `${name}, in print`), h("dd", {}, print(other, otherLang)))]
      : h("div.same", {}, h("dt", {}, "Traditional and simplified"), h("dd", {}, "The same")));
}

/** What each character of a word means. Fills in a moment later if the dictionary is still loading. */
function characterMeanings(entry) {
  if ([...entry.simplified].filter(isHan).length < 2) return null;
  const list = h("ul.parts", { "aria-label": "Meaning of each character" });
  const traditional = data.settings.script === "traditional";
  const fill = () => list.replaceChildren(...explain({ ...entry, pinyin: entry.readings?.[0]?.text ?? "" }, entries(), dict).map((c) =>
    h("li", {}, h("span.hanzi", { lang: traditional ? "zh-Hant" : "zh-Hans" }, traditional ? c.traditional : c.simplified), h("b", {}, c.pinyin), h("span", {}, c.meaning))));
  if (dict.ready()) fill();
  else dict.load().then(fill, () => {});
  return list;
}

const bar = (finish, render) => h("div.session-bar", {},
  h("button.plain", { onclick: finish }, "Stop"),
  h("span", {}, `${session.left} left`),
  h("button.plain", { disabled: !session.flipped && !session.history.length, onclick: () => undo(render) }, "Undo"));

/** Pinyin on show, and a pad to write the word on. */
function drawCard(entry, word, lang, finish, render) {
  const shown = session.card;
  const pad = drawingPad(word, {
    lang, check: data.settings.writing === "check",
    onDone: () => session?.card === shown && flip(render),
  });
  session.drawing = pad;
  const hint = h("button.plain", { onclick: () => {
    session.hint = true;
    hint.replaceWith(h("p.meaning", {}, withoutAnswer(entry) || "No meaning saved"));
  } }, "Show meaning");
  return h("div.session.wide", {}, bar(finish, render),
    h("article.card.drawing", {},
      h("div.prompt", {}, h("p.pinyin", {}, pinyinOf(entry)), hint),
      pad.node),
    h("div.actions.slim", {}, h("button.secondary", { id: "show-answer", onclick: () => flip(render) }, "Show answer")));
}

function strokeOrderButton(boxes, word) {
  const button = h("button.plain", { onclick: async () => {
    button.disabled = true;
    try {
      if (!(await playStrokes(boxes, word))) toast("There's no stroke data for this one.");
    } catch {
      toast("The stroke data didn't load. Check your connection and try again.");
    }
    button.disabled = false;
  } }, "Show stroke order");
  return button;
}

function finished(finish, render) {
  const practice = session.mode === "practice";
  return h("div.session", {},
    h("article.card.finished", {},
      squares("好", { lang: "zh-Hans" }),
      h("h1", {}, practice ? "Practice finished" : "Done for today"),
      h("p", {}, practice ? `You got ${plural(session.done, "card")} right.` : `You graded ${plural(session.done, "card")}. Shaky ones will come back first.`)),
    h("div.actions", {},
      h("button.primary", { onclick: finish }, "Back to Study"),
      session.history.length > 0 && h("button.plain", { onclick: () => undo(render) }, "Undo last grade")));
}

/** Space or Enter shows the answer; 1, 2, 3 grade it. */
export function onKey(event, render) {
  if (!session || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const onButton = event.target.closest?.("button, a");
  if ((event.key === " " || event.key === "Enter") && !onButton && !session.flipped) {
    event.preventDefault();
    flip(render);
  } else if (session.flipped && ["1", "2", "3"].includes(event.key)) giveGrade(srs.GRADES[event.key - 1].id, render);
}
