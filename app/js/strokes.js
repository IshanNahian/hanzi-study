// Stroke-order data (data/strokes/), and judging how a drawing went.

const HAN = /[\u3007\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]/u;
export const isHan = (char) => HAN.test(char);

const files = new Map(); // file name -> promise of its characters

/** Stroke data for one character, or null if there is none. Throws if the file can't be loaded. */
export async function strokeData(char) {
  const name = (char.codePointAt(0) >> 8).toString(16);
  if (!files.has(name)) {
    const file = fetch(new URL(`../data/strokes/${name}.json`, import.meta.url)).then((response) => {
      if (response.status === 404) return {};
      if (!response.ok) throw new Error(`Stroke file ${name}: ${response.status}`);
      return response.json();
    });
    files.set(name, file);
    file.catch(() => files.delete(name)); // allow another try
  }
  const found = await files.get(name);
  return Object.hasOwn(found, char) ? found[char] : null;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const travel = (points) => points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);

/**
 * After a stroke is marked wrong: was it really one that comes later?
 * points and strokes use the same units (a character is about 1000 wide).
 */
export function isLaterStroke(points, strokes, current) {
  if (points.length < 2) return false;
  const misfit = (stroke) => {
    const ends = distance(points[0], stroke[0]) + distance(points.at(-1), stroke.at(-1));
    return ends + Math.abs(travel(points) - travel(stroke)) / 2;
  };
  const now = misfit(strokes[current]);
  return strokes.slice(current + 1).some((s) => misfit(s) < 260 && misfit(s) < now * 0.6);
}

/**
 * The grade to suggest after drawing, from one result per character:
 * {strokes, misses, hints}. Characters drawn without checking have no opinion (null).
 */
export function suggestGrade(results, gaveUp) {
  if (gaveUp) return "forgot";
  if (!results.length || results.some((r) => !r.checked)) return null;
  const sum = (key) => results.reduce((n, r) => n + r[key], 0);
  const strokes = sum("strokes");
  if (sum("hints") > Math.max(1, strokes / 4)) return "forgot";
  if (sum("hints") > 0 || sum("misses") > Math.max(2, strokes / 5)) return "shaky";
  return "got";
}
