// The built-in dictionary (CC-CEDICT). Loads on first use: common words, then the rest.
import { searchKey } from "./pinyin.js";

let rows = [];
let loading = null;
let rest = null; // the rare words, still on their way
let index = null; // lookup tables, rebuilt when more words arrive
export let complete = false;

function parse(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const a = line.indexOf(",");
    const b = line.indexOf(",", a + 1);
    const c = line.indexOf(",", b + 1);
    const d = line.indexOf(",", c + 1);
    const pinyin = line.slice(b + 1, c);
    const simplified = line.slice(0, a);
    const meaning = line.slice(d + 2, -1).replace(/""/g, '"');
    out.push({
      simplified,
      traditional: line.slice(a + 1, b) || simplified,
      pinyin,
      common: Number(line.slice(c + 1, d)),
      meaning,
      low: meaning.toLowerCase(),
      letters: pinyin.toLowerCase().replace(/[^a-z]/g, "").replace(/v/g, "ü"),
      tones: pinyin.replace(/[^1-4]/g, ""),
    });
  }
  return out;
}

async function fetchRows(name) {
  const response = await fetch(new URL(`../data/${name}`, import.meta.url));
  if (!response.ok) throw new Error(`Dictionary file ${name}: ${response.status}`);
  return parse(await response.text());
}

/** Resolves once common words are searchable. Calls onComplete when the rest has arrived. */
export function load(onComplete) {
  loading ??= (async () => {
    rows = await fetchRows("dict-common.csv");
    rest = fetchRows("dict-rare.csv")
      .then((rare) => {
        rows = rows.concat(rare);
        index = null;
        complete = true;
        onComplete?.();
      })
      .catch(() => {}); // common words still work without the rare ones
  })().catch((error) => {
    loading = null; // allow another try
    throw error;
  });
  return loading;
}

/** Can the common words be looked up right now? */
export const ready = () => rows.length > 0;

/** Resolves once every word is available, or as many as could be loaded. */
export async function loadAll() {
  await load();
  await rest;
}

function tables() {
  if (index) return index;
  index = { words: new Map(), sounds: new Map() };
  const put = (map, key, row) => (map.has(key) ? map.get(key).push(row) : map.set(key, [row]));
  for (const row of rows) {
    put(index.words, row.simplified, row);
    if (row.traditional !== row.simplified) put(index.words, row.traditional, row);
    put(index.sounds, row.letters, row);
  }
  for (const map of [index.words, index.sounds]) for (const list of map.values()) list.sort((a, b) => b.common - a.common);
  return index;
}

/** Every entry written exactly like this, in either script. Commonest first. */
export const exact = (text) => tables().words.get(text) ?? [];
/** Every entry with these syllables, whatever the tones. Commonest first. */
export const byPinyin = (text) => tables().sounds.get(searchKey(text).letters) ?? [];

const HAN = /[\u3400-\u9fff\u{20000}-\u{3ffff}]/u;

function englishScore(low, query) {
  const at = low.indexOf(query);
  if (at < 0) return 0;
  const senses = low.split("; ").map((s) => s.replace(/^to |^\(.*?\) /, ""));
  const first = senses.indexOf(query.replace(/^to /, ""));
  if (first >= 0) return 460 - Math.min(first, 8) * 20;
  const before = at === 0 || !/[a-z]/.test(low[at - 1]);
  const after = !/[a-z]/.test(low[at + query.length] ?? " ");
  if (before && after) return 150;
  return before && query.length > 2 ? 60 : 0;
}

/** Search by character, pinyin (with or without tones) or English. Best matches first. */
export function search(text, limit = 40) {
  const query = text.trim();
  if (!query) return [];
  const hits = [];
  if (HAN.test(query)) {
    for (const row of rows) {
      let score = 0;
      if (row.simplified === query || row.traditional === query) score = 1000;
      else if (row.simplified.startsWith(query) || row.traditional.startsWith(query)) score = 500 - row.simplified.length * 10;
      else if (row.simplified.includes(query) || row.traditional.includes(query)) score = 300 - row.simplified.length * 10;
      if (score) hits.push([score + row.common, row]);
    }
  } else {
    const { letters, tones } = searchKey(query);
    const english = /^[a-z' -]+$/i.test(query) && query.length > 1 ? query.toLowerCase() : "";
    for (const row of rows) {
      let score = 0;
      if (letters && row.letters.startsWith(letters)) {
        const whole = row.letters.length === letters.length;
        const tonesFit = whole ? row.tones === tones : row.tones.startsWith(tones);
        if (!tones || tonesFit) score = whole ? 500 : 120 - Math.min(row.letters.length - letters.length, 20) * 3;
      }
      if (english) score = Math.max(score, englishScore(row.low, english));
      if (score) hits.push([score + row.common * 1.5, row]);
    }
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, limit).map((h) => h[1]);
}
