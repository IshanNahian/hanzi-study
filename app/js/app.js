// Starts the app, picks the screen from the address, and redraws when saved data changes.
import { data, start } from "./store.js";
import { h } from "./ui.js";
import * as study from "./study.js";
import * as list from "./list.js";
import * as lesson from "./import.js";
import { preferencesPage } from "./preferences.js";
import * as topics from "./topics.js";
import { fillCharacters } from "./split.js";

const main = document.getElementById("main");
const problem = document.getElementById("problem");
let current = ""; // address of the screen on show
let refreshList = null;

const route = () => location.hash.slice(1) || "study";

function show(...nodes) {
  // Keep the keyboard focus on the same control when a screen is redrawn.
  const focused = document.activeElement?.id;
  main.replaceChildren(...nodes);
  if (focused && focused !== "main") document.getElementById(focused)?.focus({ preventScroll: true });
}

function draw() {
  const page = route();
  const moved = page !== current;
  current = page;
  refreshList = null;
  const section = page === "add" || page === "import" || page.startsWith("edit-") ? "characters" : page;
  for (const link of document.querySelectorAll("nav a"))
    link.hash === `#${section}` ? link.setAttribute("aria-current", "page") : link.removeAttribute("aria-current");
  if (moved && page !== "study") study.stop();
  document.body.classList.toggle("in-session", page === "study" && study.studying());
  if (!data.ready) return;

  if (page === "characters") {
    const { page: node, refresh } = list.listPage();
    show(node);
    refreshList = refresh;
  } else if (page === "add") show(list.formPage(null));
  else if (page === "import") show(lesson.importPage());
  else if (page.startsWith("edit-")) show(list.formPage(page.slice(5)));
  else if (page === "preferences") show(preferencesPage(draw));
  else show(study.studying() ? study.card(draw) : study.home(draw));
  if (moved) window.scrollTo(0, 0);
}

let wasReady = false;
function onData() {
  // A big import takes a minute or two to reach the database.
  const saving = data.ready && data.unsaved > 25 ? `Saving. ${data.unsaved.toLocaleString()} left. Keep this page open until it's done.` : "";
  problem.textContent = data.problem || saving;
  problem.hidden = !problem.textContent;
  problem.classList.toggle("calm", data.offline || !data.problem);
  if (!data.ready) {
    if (data.problem) main.replaceChildren();
    return;
  }
  fillCharacters();
  if (!wasReady) {
    wasReady = true;
    draw();
    return lesson.lessonsChanged();
  }
  lesson.lessonsChanged();
  // Leave forms, open cards and preferences alone while someone is using them.
  if (current === "characters") refreshList?.();
  else if ((current === "study" || current === "") && !study.studying()) draw();
}

addEventListener("hashchange", draw);
addEventListener("keydown", (event) => study.onKey(event, draw));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && data.ready && route() === "study" && !study.studying()) draw();
});

// If a new version of the page loads while a form is open, put back what was typed.
const hot = globalThis.claude?.hot;
hot?.snapshot?.(() => ({ draft: list.draft, lesson: lesson.work?.book?.pages ? null : lesson.work })); // a whole PDF is too big to carry over
const boot = (saved) => {
  if (saved?.draft) list.setDraft(saved.draft);
  if (saved?.lesson) lesson.setWork(saved.lesson);
  draw();
  topics.load().then(() => data.ready && onData(), () => {}); // the menu shows only lessons until this arrives
  start(onData).catch(() => {
    problem.hidden = false;
    problem.textContent = "Can't reach your saved characters. Reload the page to try again.";
  });
};
hot?.ready ? hot.ready(boot) : boot(hot?.data);
