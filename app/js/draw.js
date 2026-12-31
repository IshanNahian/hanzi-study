// The drawing pad: checks stroke order with Hanzi Writer, or gives a blank canvas
// for characters without stroke data. Also plays stroke-order animations.
import { h, plural } from "./ui.js";
import { isHan, strokeData, isLaterStroke } from "./strokes.js";

const PALM_GUARD = 60000; // after the Pencil is used, ignore fingers and palms this long
let penAt = -Infinity;

const svg = (tag, attributes = {}) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
};

/** Current value of a CSS colour variable, as rgb(). Hanzi Writer can't read light-dark(). */
function color(name) {
  const probe = h("i", { style: { color: `var(${name})` } });
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

/** Follow one finger, mouse or Pencil at a time, and prefer the Pencil over a resting palm. */
function follow(surface, { start, move, end, cancel }) {
  let active = null;
  const at = (event) => {
    const box = surface.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  surface.addEventListener("pointerdown", (event) => {
    const pen = event.pointerType === "pen";
    if (event.button > 0) return;
    if (pen) penAt = performance.now();
    else if (event.pointerType === "touch" && performance.now() - penAt < PALM_GUARD) return;
    if (active) {
      if (!pen || active.pen) return;
      cancel(); // a palm landed first
    }
    active = { id: event.pointerId, pen };
    event.preventDefault();
    surface.setPointerCapture?.(event.pointerId);
    start(at(event));
  });
  surface.addEventListener("pointermove", (event) => {
    if (event.pointerId !== active?.id) return;
    if (active.pen) penAt = performance.now();
    const steps = event.getCoalescedEvents?.() ?? [];
    for (const step of steps.length ? steps : [event]) move(at(step));
  });
  const finish = (done) => (event) => {
    if (event.pointerId !== active?.id) return;
    active = null;
    done();
  };
  surface.addEventListener("pointerup", finish(end));
  surface.addEventListener("pointercancel", finish(cancel));
  // Stops the iPad's magnifier, text selection and scrolling while drawing.
  surface.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false });
}

// ---------- One character ----------

const PEN = 5; // blank-canvas line width, on a 100-wide square

const inkPath = (points) => {
  const p = points.map(({ x, y }) => [x.toFixed(1), y.toFixed(1)].join(" "));
  return p.length === 1 ? `M${p[0]}l.1 0` : `M${p.join("L")}`;
};
const inkSheet = (strokes = []) => {
  const sheet = svg("svg", { viewBox: "0 0 100 100", class: "ink" });
  for (const s of strokes) sheet.append(svg("path", { d: inkPath(s), "stroke-width": PEN }));
  return sheet;
};

function blankCanvas(surface, onChange) {
  const strokes = [];
  const sheet = inkSheet();
  surface.append(sheet);
  let points, path;
  const scaled = ({ x, y }) => ({ x: (x / surface.clientWidth) * 100, y: (y / surface.clientHeight) * 100 });
  follow(surface, {
    start(p) {
      points = [scaled(p)];
      path = svg("path", { d: inkPath(points), "stroke-width": PEN });
      sheet.append(path);
    },
    move(p) {
      points.push(scaled(p));
      path.setAttribute("d", inkPath(points));
    },
    end() {
      strokes.push(points);
      onChange(strokes);
    },
    cancel: () => path.remove(),
  });
  return {
    strokes,
    undo() {
      strokes.pop();
      sheet.lastChild?.remove();
      onChange(strokes);
    },
    clear() {
      strokes.length = 0;
      sheet.replaceChildren();
      onChange(strokes);
    },
  };
}

async function checkedCanvas(surface, char, data, on) {
  const size = () => ({ width: surface.clientWidth, height: surface.clientHeight, padding: surface.clientWidth * 0.06 });
  const writer = globalThis.HanziWriter.create(surface, char, {
    ...size(),
    charDataLoader: () => data,
    showCharacter: false,
    showOutline: false,
    showHintAfterMisses: 3,
    highlightOnComplete: false,
    strokeFadeDuration: 150,
    strokeHighlightSpeed: 1.4,
    drawingFadeDuration: 250,
    drawingWidth: 34,
    strokeColor: color("--ink"),
    drawingColor: color("--ink"),
    highlightColor: color("--red"),
  });
  const { strokes } = await writer.getCharacterData();
  const shapes = strokes.map((s) => s.points);
  const count = shapes.length;
  let current = 0;
  let drawn = [];
  const scaled = ({ x, y }) => ({ x: (x / surface.clientWidth) * 100, y: (y / surface.clientHeight) * 100 });
  await writer.quiz({
    onCorrectStroke: ({ strokeNum }) => {
      current = strokeNum + 1;
      on.right(count - current, drawn.map(scaled));
    },
    onMistake: ({ mistakesOnStroke, isBackwards }) => {
      const points = drawn.map((p) => writer._positioner.convertExternalPoint(p));
      on.wrong(mistakesOnStroke >= 3 ? "hint" : isBackwards ? "backwards" : isLaterStroke(points, shapes, current) ? "order" : "shape");
    },
    onComplete: () => on.complete(),
  });
  // Take the quiz over from Hanzi Writer's own mouse and touch handling, so that
  // a palm on the screen can't end or bend a Pencil stroke.
  const quiz = writer._quiz;
  writer._quiz = undefined;
  follow(surface, {
    start(p) { drawn = [p]; quiz.startUserStroke(p); },
    move(p) { drawn.push(p); quiz.continueUserStroke(p); },
    end: () => quiz.endUserStroke(),
    cancel() {
      if (quiz._userStroke) quiz._userStroke.points.length = 1; // a single point is never judged
      quiz.endUserStroke();
    },
  });
  const resize = new ResizeObserver(() => {
    if (!surface.isConnected) return resize.disconnect();
    if (surface.clientWidth === writer._options.width || !surface.clientWidth) return;
    writer.updateDimensions(size());
    quiz.setPositioner(writer._positioner);
  });
  resize.observe(surface);
  return { count, hint: () => writer.highlightStroke(current) };
}

// ---------- The whole word ----------

const SAY = {
  shape: "Not quite. Try that stroke again.",
  order: "That stroke comes later. Which one is next?",
  backwards: "Right stroke, but draw it from the other end.",
  hint: "Watch the red stroke, then draw it.",
};

/**
 * A pad for writing a word one character at a time.
 * onDone(results) runs once every character is finished. results is also readable at any time.
 */
export function drawingPad(word, { lang, check, onDone }) {
  const chars = [...word];
  const results = chars.map((char) => ({ char, checked: false, finished: !isHan(char), strokes: 0, misses: 0, hints: 0, ink: null }));
  const status = h("p.state", { role: "status" });
  const tools = h("div.buttons");
  const surface = h("div.surface");
  const pad = h("div.square.pad", { role: "img", "aria-label": "Drawing area" }, surface);
  const tray = chars.length > 1 && h("div.tray", { "aria-hidden": "true" });
  let index = -1;
  let turn = 0; // goes up whenever the pad is reused, so late loads are ignored

  const drawTray = () => tray && tray.replaceChildren(...results.map((r, i) =>
    h("span.square", { class: i === index ? "square now" : "square" },
      r.ink?.length ? inkSheet(r.ink) : h("span", { lang }, r.finished ? r.char : ""))));

  function next() {
    index = results.findIndex((r) => !r.finished);
    drawTray();
    if (index < 0) return onDone(results);
    open();
  }

  async function open() {
    const mine = ++turn;
    const result = results[index];
    const which = chars.filter(isHan).length > 1 ? `Character ${index + 1} of ${chars.length}. ` : "";
    Object.assign(result, { misses: 0, hints: result.hints, ink: null });
    surface.remove();
    const fresh = h("div.surface");
    pad.replaceChildren(fresh);
    tools.replaceChildren();
    status.textContent = which + "Draw it from memory.";

    let data = null;
    let excuse = "";
    if (check) {
      const slow = setTimeout(() => mine === turn && (status.textContent = "Loading strokes…"), 400);
      try {
        data = await strokeData(result.char);
        if (!data) excuse = "There's no stroke data for this one, so check it yourself. ";
      } catch {
        excuse = "The stroke data didn't load, so check this one yourself. ";
      }
      clearTimeout(slow);
      if (mine !== turn || !fresh.isConnected) return;
      status.textContent = which + "Draw it from memory.";
    }

    if (data) {
      result.checked = true;
      const canvas = await checkedCanvas(fresh, result.char, data, {
        right(left, stroke) {
          (result.ink ??= []).push(stroke);
          status.textContent = left ? `Good. ${plural(left, "stroke")} left.` : "";
        },
        wrong(kind) {
          result.misses++;
          if (kind === "hint") result.hints++;
          status.textContent = SAY[kind];
        },
        complete() {
          result.finished = true;
          setTimeout(() => mine === turn && next(), 650);
        },
      });
      if (mine !== turn) return;
      result.strokes = canvas.count;
      tools.replaceChildren(
        h("button.plain", { onclick: () => { result.hints++; status.textContent = SAY.hint; canvas.hint(); } }, "Show next stroke"),
        h("button.plain", { onclick: open }, "Start over"));
      return;
    }

    result.checked = false;
    status.textContent = excuse || which + "Draw it from memory.";
    const isLast = results.filter((r) => !r.finished).length === 1;
    const back = h("button.plain", { disabled: true, onclick: () => canvas.undo() }, "Undo stroke");
    const clear = h("button.plain", { disabled: true, onclick: () => canvas.clear() }, "Clear");
    const done = h("button.secondary", { disabled: true, onclick: () => { result.finished = true; next(); } }, isLast ? "Compare" : "Next character");
    const canvas = blankCanvas(fresh, (strokes) => {
      result.ink = strokes.length ? strokes : null;
      back.disabled = clear.disabled = done.disabled = !strokes.length;
    });
    tools.replaceChildren(back, clear, done);
  }

  next();
  return { node: h("div.writing", {}, tray, pad, status, tools), results };
}

/**
 * Each character as it was drawn, beside the real one. A character that was skipped
 * part-way shows the strokes made so far, and an untouched one is an empty square.
 * Returns the element, and the squares holding the real characters.
 */
export function comparison(results, lang) {
  const answers = results.map((r) => h("span.square", { role: "img", lang, "aria-label": r.char }, h("span", { "aria-hidden": "true" }, r.char)));
  const node = h("div.compare", { class: ["compare", results.length > 1 && "several", results.length === 2 && "two"].filter(Boolean).join(" ") }, results.map((r, i) =>
    h("div.pair", {},
      h("figure", {}, h("span.square", { role: "img", "aria-label": r.ink?.length ? `Your drawing of ${r.char}` : "Nothing drawn" },
        r.ink?.length ? inkSheet(r.ink) : !isHan(r.char) && h("span", {}, r.char)), h("figcaption", {}, "Yours")),
      h("figure", {}, answers[i], h("figcaption", {}, "Correct")))));
  return { node, answers };
}

/** "No mistakes" or "2 slips, 1 hint" for characters that were checked. */
export function drawingSummary(results) {
  const checked = results.filter((r) => r.checked && r.finished);
  if (!checked.length) return "";
  const hints = checked.reduce((n, r) => n + r.hints, 0);
  const slips = checked.reduce((n, r) => n + r.misses, 0);
  if (!hints && !slips) return checked.length === results.filter((r) => isHan(r.char)).length ? "Every stroke right the first time." : "";
  return `${[slips && plural(slips, "wrong stroke"), hints && plural(hints, "hint")].filter(Boolean).join(", ")}.`;
}

/** Play the stroke order inside a list of answer squares, one character after another. */
export async function playStrokes(squares, word) {
  const chars = [...word];
  let played = 0;
  for (const [i, box] of squares.entries()) {
    const data = isHan(chars[i]) ? await strokeData(chars[i]) : null;
    if (!data || !box.isConnected) continue;
    const before = [...box.childNodes];
    const surface = h("div.surface");
    box.replaceChildren(surface);
    const size = surface.clientWidth;
    const writer = globalThis.HanziWriter.create(surface, chars[i], {
      width: size, height: size, padding: size * 0.06, charDataLoader: () => data, showCharacter: false, showOutline: true,
      strokeColor: color("--ink"), outlineColor: color("--edge"), strokeAnimationSpeed: 1.3, delayBetweenStrokes: 220,
    });
    await writer.animateCharacter();
    played++;
    if (box.isConnected) box.replaceChildren(...before);
  }
  return played;
}
