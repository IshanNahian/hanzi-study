// Small building blocks shared by the screens. Text is always set as text, never as HTML.
import { data } from "./store.js";

/** h("button.big", {onclick}, "Label") builds an element. */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "style") for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key in el && !["list", "lang"].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** The form to show large, and the other script if it differs. */
export function scripts(entry, script = data.settings.script) {
  const simplifiedFirst = script !== "traditional";
  const [main, other] = simplifiedFirst ? [entry.simplified, entry.traditional] : [entry.traditional, entry.simplified];
  const langs = simplifiedFirst ? ["zh-Hans", "zh-Hant"] : ["zh-Hant", "zh-Hans"];
  return { main: main || other, other: other && other !== main ? other : "", mainLang: langs[0], otherLang: langs[1] };
}

/** The script used for writing practice. Follows the main script until it's chosen separately. */
export const writeScript = () => data.settings.writeScript || data.settings.script;

export const pinyinOf = (entry) => entry.readings?.map((r) => r.text).join(", ") ?? "";

/** Practice squares, one per character. Empty when hidden. */
export function squares(text, { lang, hidden = false } = {}) {
  const chars = [...text];
  return h("div.squares", { style: { "--n": chars.length }, role: "img", lang,
    "aria-label": hidden ? `${chars.length} empty practice ${chars.length === 1 ? "square" : "squares"}` : text },
    chars.map((c) => h("span.square", {}, h("span", { "aria-hidden": "true" }, hidden ? "" : c))));
}

/** "Basic Spoken Chinese 3-2" */
export function placeLabel(place) {
  const book = data.books.get(place.book)?.title ?? "";
  const lesson = [place.unit, place.part].filter(Boolean).join("-");
  return [book, lesson].filter(Boolean).join(" ");
}

/** One-of-several control, built on radio buttons so keyboard and touch both work. */
export function choice(name, legend, options, value, onchange) {
  return h("fieldset.choice", {}, h("legend", {}, legend),
    h("div", {}, Object.entries(options).map(([id, label]) =>
      h("label", {}, h("input", { id: `${name}-${id}`, type: "radio", name, value: id, checked: id === value, onchange: () => onchange(id) }),
        h("span", {}, label)))));
}

export function field(label, control, note) {
  return h("label.field", {}, h("span", {}, label), control, note && h("small", {}, note));
}

/** options: [value, label], or {label, options} for a group. */
export function select(options, value, onchange, props = {}) {
  const el = h("select", { ...props, onchange: () => onchange(el.value) },
    options.map((o) => (Array.isArray(o) ? h("option", { value: o[0] }, o[1])
      : h("optgroup", { label: o.label }, o.options.map(([id, label]) => h("option", { value: id }, label))))));
  el.value = value;
  return el;
}

let toastTimer;
export function toast(message, action) {
  const el = document.getElementById("toast");
  clearTimeout(toastTimer);
  const hide = () => el.replaceChildren();
  el.replaceChildren(h("div", {}, h("span", {}, message),
    action && h("button", { onclick: () => { hide(); action.run(); } }, action.label)));
  toastTimer = setTimeout(hide, action ? 8000 : 3500);
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
