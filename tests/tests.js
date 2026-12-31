// Open /tests/ on the local preview server to run these.
import { toMarks, joinWord, searchKey, samePinyin, splitPinyin } from "../app/js/pinyin.js";
import * as srs from "../app/js/srs.js";
import * as dict from "../app/js/dict.js";
import { parseLesson, resolve, otherReadings } from "../app/js/parse.js";
import { fixTones, readHanzi, lessonFinder, settle } from "../app/js/book.js";
import { short, charactersOf, missingCharacters, explain, withoutAnswer } from "../app/js/chars.js";
import * as usage from "../app/js/usage.js";
import { isLaterStroke, suggestGrade, isHan } from "../app/js/strokes.js";
import { readLibrary, blend, keyOfEntry, textbookShelf, planSwap } from "../app/js/library.js";
import * as topics from "../app/js/topics.js";
import { readBackup, mergeEntry, combine, freshen, data, watchAll } from "../app/js/store.js";

let passed = 0, failed = 0;
const out = document.getElementById("out");
function check(name, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? passed++ : failed++;
  const li = document.createElement("li");
  li.className = ok ? "" : "bad";
  li.textContent = ok ? `ok: ${name}` : `FAILED: ${name}. Got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`;
  out.append(li);
}

// Pinyin
for (const [typed, want] of [
  ["xue2sheng5", "xuésheng"], ["ni3 hao3", "nǐ hǎo"], ["xuesheng1", "xueshēng"], ["nv3", "nǚ"], ["lu:4", "lǜ"],
  ["liu2", "liú"], ["gui4", "guì"], ["dou1", "dōu"], ["Bei3jing1", "Běijīng"], ["zhuang1", "zhuāng"], ["er4", "èr"],
  ["wanr2", "wánr"], ["nüe4", "nüè"], ["xiong2", "xióng"], ["nǐ hǎo", "nǐ hǎo"], ["lve4", "lüè"], ["yi1hui3r5", "yīhuǐr"],
]) check(`${typed} becomes ${want}`, toMarks(typed), want);
check("dictionary word joined", joinWord("xue2 sheng5"), "xuésheng");
check("apostrophe before a vowel", joinWord("Xi1 an1"), "Xī'ān");
check("search key", searchKey("Xué sheng"), { letters: "xuesheng", tones: "2" });
check("same pinyin, different spacing", samePinyin("nǐ hǎo", "ni3hao3"));
check("different tones differ", samePinyin("shì", "shí"), false);

// Scheduling
const now = new Date("2026-03-02T10:00:00");
const later = (ms) => new Date(now.getTime() + ms);
const DAY = 86400000;
let card = srs.grade(null, "got", now);
check("cards store as plain JSON", JSON.parse(JSON.stringify(card)), card);
const gaps = srs.preview(null, now);
check("worse grades come back sooner", gaps.forgot < gaps.shaky && gaps.shaky < gaps.got);
let t = now;
for (let i = 0; i < 5; i++) { t = new Date(card.due); card = srs.grade(card, "got", t); }
const solid = new Date(card.due) - t;
check("repeated success gives long gaps", solid > 14 * DAY);
const missed = srs.grade(card, "forgot", new Date(card.due));
check("a miss comes back within the hour", new Date(missed.due) - new Date(card.due) < 3600000);
const shaky = srs.preview(card, new Date(card.due));
check("shaky comes back sooner than got it", shaky.shaky < shaky.got);
const known = srs.knownCard(null, now);
const knownGap = (new Date(known.due) - now) / DAY;
check("known starts weeks away", knownGap >= 21 && knownGap <= 35);
check("a missed known card returns soon", new Date(srs.grade(known, "forgot", new Date(known.due)).due) - new Date(known.due) < DAY);
check("a passed known card stays rare", new Date(srs.grade(known, "got", new Date(known.due)).due) - new Date(known.due) > 28 * DAY);
check("unknown again resets an assumed schedule", srs.learningCard(known), null);
check("unknown again keeps a real schedule", srs.learningCard(card), card);

const make = (id, cards = {}) => ({ id, cards, createdAt: `2026-01-01T00:00:${id.padStart(2, "0")}Z` });
const many = Array.from({ length: 15 }, (_, i) => make(String(i)));
const book = (n) => ({ own: 0, book: n });
const mine = (e) => e.origin === "me";
let q = srs.buildQueue(many, ["write"], book(10), mine, now);
check("new cards stop at the daily limit", [q.fresh.length, q.book.waiting], [10, 5]);
q = srs.buildQueue([make("1")], ["write", "read"], book(10), mine, now);
check("one direction of an entry per day", q.fresh.map((x) => x.direction), ["write"]);
const started = make("1", { write: srs.grade(null, "got", now) });
q = srs.buildQueue([started, ...many.slice(2)], ["write", "read"], book(10), mine, later(60000));
check("cards started today use up the limit", q.fresh.length, 9);
q = srs.buildQueue([make("1", { write: known })], ["write"], book(10), mine, now);
check("known cards are not due yet", [q.due.length, q.fresh.length], [0, 0]);
q = srs.buildQueue([make("1", { write: known })], ["write"], book(10), mine, later(36 * DAY));
check("known cards do come due", q.due.length, 1);
const line3 = srs.buildQueue([...many].reverse(), ["write"], book(4), mine, now);
check("new cards follow the order added", [line3.fresh.map((x) => x.id), line3.book.next, line3.book.days], [["0", "1", "2", "3"], "4", 3]);
check("both directions take twice as long", srs.buildQueue(many, ["write", "read"], book(10), mine, now).book.days, 2);
q = srs.buildQueue(many, ["write"], book(0), mine, now);
check("no new cards a day", [q.book.waiting, q.fresh.length], [15, 0]);
// Two lines: the person's words and book words
const own = Array.from({ length: 8 }, (_, i) => ({ ...make(String(40 + i)), origin: "me" }));
q = srs.buildQueue([...many, ...own], ["write"], { own: 5, book: 10 }, mine, now);
check("the day is the sum of both limits, the person's words first", [q.fresh.length, q.fresh.slice(0, 5).map((x) => x.id), q.own.waiting, q.book.waiting], [15, ["40", "41", "42", "43", "44"], 3, 5]);
q = srs.buildQueue([...many, ...own.slice(0, 2)], ["write"], { own: 5, book: 10 }, mine, now);
check("room left by one line isn't given to the other", q.fresh.length, 12);
q = srs.buildQueue([...many, { ...own[0], cards: { write: srs.grade(null, "got", now) } }, ...own.slice(1)], ["write"], { own: 5, book: 10 }, mine, later(60000));
check("a card started today counts only in its own line", [q.own.fresh.length, q.book.fresh.length], [4, 10]);
q = srs.buildQueue([{ ...make("9"), id: "r9", rank: 9 }, { ...make("1"), id: "r2", rank: 2, createdAt: "" }, make("5")], ["write"], book(3), mine, now);
check("imported lessons come first, then textbook words as taught", q.fresh.map((x) => x.id), ["5", "r2", "r9"]);
check("gap labels", [60000, 3 * 3600000, DAY, 70 * DAY, 730 * DAY].map(srs.gapLabel), ["1 min", "3 hours", "1 day", "2 months", "2 years"]);

// Long lists: a stand-in for a database that gives at most 1,000 rows and marks a cut-off list as unconfirmed
function fakeList(rows, { reads = false } = {}) {
  const watchers = [];
  const query = (keep = () => true, order = "id", limit = Infinity) => ({
    where: (f, op, v) => query((r) => r[f] >= v, order, limit), orderBy: (f) => query(keep, f, limit), limit: (n) => query(keep, order, n),
    onSnapshot(next) {
      const send = () => {
        const all = rows.filter(keep).sort((a, b) => (a[order] < b[order] ? -1 : 1));
        const cut = !reads && limit === Infinity && all.length > 1000;
        next({ docs: all.slice(0, Math.min(limit, cut ? 1000 : Infinity)).map((r) => ({ id: r.id, data: () => r })), metadata: { fromCache: cut } });
      };
      watchers.push(send);
      send();
      return () => watchers.splice(watchers.indexOf(send), 1);
    },
  });
  return { list: query(), change: () => [...watchers].forEach((w) => watchers.includes(w) && w()), watching: () => watchers.length };
}
const longList = Array.from({ length: 2500 }, (_, i) => ({ id: `x${(i * 7919) % 2500}`, createdAt: new Date(1.7e12 + i).toISOString() }));
let seen = [], sure = false;
const db = fakeList(longList);
watchAll(db.list, (docs, confirmed) => { seen = docs; sure = confirmed; }, () => {}, 0);
await null;
check("a list of 2,500 arrives whole", [seen.length, new Set(seen.map(([id]) => id)).size, sure], [2500, 2500, true]);
longList.splice(200, 300); db.change();
check("and stays whole after 300 are deleted", [seen.length, sure], [2200, true]);
longList.push(...Array.from({ length: 1200 }, (_, i) => ({ id: `y${i}`, createdAt: new Date(1.6e12 + i).toISOString() }))); db.change();
check("and after 1,200 older ones come back", [seen.length, sure], [3400, true]);
longList.splice(0, 3000); db.change();
check("and once it's short again, one watcher is left", [seen.length, sure, db.watching()], [400, true, 1]);
const plain = fakeList(longList, { reads: true });
watchAll(plain.list, () => {}, () => {}, 0);
check("a short list is read once", plain.watching(), 1);

// Backup
const entry = { id: "a1", simplified: "学", readings: [{ type: "pinyin", text: "xué" }], updatedAt: "2026-01-02", cards: { write: { last_review: "2026-01-05" } } };
data.saved.entries = new Map([["a1", entry]]);
const file = (entries, extra = {}) => JSON.stringify({ app: "hanzi-study", format: 1, entries, books: [], reviews: [], ...extra });
let plan = readBackup(file([entry, { ...entry, id: "b2" }, { id: "../x", simplified: "x", readings: [] }]));
check("backup sorts new, same and bad rows", [plan.added.length, plan.same, plan.changed.length, plan.skipped], [1, 1, 0, 1]);
const merged = mergeEntry(entry, { ...entry, meaning: "old", updatedAt: "2025-01-01", cards: { write: { last_review: "2026-02-01" } } });
check("merge keeps newer wording and newer reviews", [merged.meaning, merged.cards.write.last_review], [undefined, "2026-02-01"]);
const refuse = (raw) => { try { readBackup(raw); return false; } catch { return true; } };
check("wrong files are refused", [refuse("hello"), refuse("{}"), refuse(file([], { format: 9 }))], [true, true, true]);
data.saved.entries = new Map();

// Changes waiting for a connection
check("two edits become one", combine({ action: "update", value: { meaning: "a", cards: { write: { reps: 1 } } } }, "update", { cards: { read: null, write: { reps: 2 } } }),
  { action: "update", value: { meaning: "a", cards: { write: { reps: 2 }, read: null } } });
check("an edit joins an unsent new entry", combine({ action: "set", value: { meaning: "a", notes: "" } }, "update", { meaning: "b" }), { action: "set", value: { meaning: "b", notes: "" } });
check("an edit can't revive a deleted entry", combine({ action: "remove" }, "update", { meaning: "b" }), { action: "remove" });
const old = { action: "update", at: "2026-01-10", value: { meaning: "mine", cards: { write: { last_review: "2026-01-10" } } } };
check("an old grade doesn't replace a newer one", freshen("entries/a", old, { updatedAt: "2026-01-01", cards: { write: { last_review: "2026-01-12" } } }).value, { meaning: "mine" });
check("old wording doesn't replace newer wording", freshen("entries/a", old, { updatedAt: "2026-01-12", cards: {} }).value, { cards: { write: { last_review: "2026-01-10" } } });
check("edits to an entry deleted elsewhere are dropped", freshen("entries/a", old, undefined), null);


// Import: reading pasted text
const read = (text) => parseLesson(text).rows.map((r) => [r.simplified, r.traditional, r.pinyin, r.meaning, r.unit, r.part].map((x) => x ?? "").join("/").replace(/\/+$/, ""));
for (const [name, text, want] of [
  ["characters only", "学生\n老师", ["学生", "老师"]],
  ["spaces", "学生 xuésheng student, pupil", ["学生//xuésheng/student, pupil"]],
  ["split pinyin", "学生 xué sheng student", ["学生//xuésheng/student"].map((x) => x.replace("xuésheng", "xué sheng"))],
  ["he is not pinyin", "他 tā he, him", ["他//tā/he, him"]],
  ["numbers for tones", "1. 学生 xue2sheng5 student", ["学生//xuésheng/student"]],
  ["both scripts", "学生（學生） xuésheng - student", ["学生/學生/xuésheng/student"]],
  ["both scripts, slash", "学生/學生 xuésheng student", ["学生/學生/xuésheng/student"]],
  ["pinyin in brackets", "学生 (xuésheng) student (of a school)", ["学生//xuésheng/student (of a school)"]],
  ["er ending", "一点儿 yìdiǎnr a little", ["一点儿//yìdiǎnr/a little"]],
  ["brackets in the meaning", "猫 māo cat (animal)", ["猫//māo/cat (animal)"]],
  ["apostrophe", "西安 Xī'ān he city", ["西安//Xī'ān/he city"]],
  ["pinyin first", "míngtiān tomorrow", ["//míngtiān/tomorrow"]],
  ["tabs", "学生\txuésheng\tstudent\n他\ttā\the", ["学生//xuésheng/student", "他//tā/he"]],
  ["csv", '学生,xuésheng,"student, pupil"\n他,he', ["学生//xuésheng/student, pupil", "他///he"]],
  ["csv, toneless", "学生,xuesheng,student", ["学生//xuesheng/student"]],
  ["csv with headings", "English,Traditional,Simplified,Pinyin,Lesson\nstudent,學生,学生,xue2sheng5,3-2", ["学生/學生/xuésheng/student/3/2"]],
  ["lesson headings", "Unit 3, Part 2\n学生\n3-3\n老师", ["学生////3/2", "老师////3/3"]],
  ["windows line ends", "\uFEFF学生\r\n老师\r\n", ["学生", "老师"]],
  ["phrase", "你好吗？ nǐ hǎo ma? How are you?", ["你好吗？//nǐ hǎo ma?/How are you?"]],
]) check(`import: ${name}`, read(text), want);
check("import: lines that make no sense are listed", parseLesson("学生\nhello there").unread, ["hello there"]);

// Dictionary
const t0 = performance.now();
await dict.load();
const loadMs = performance.now() - t0;
const top = (text, n = 5) => dict.search(text).slice(0, n).map((r) => r.simplified);
check("xue2sheng5 finds 学生", top("xue2sheng5", 1), ["学生"]);
check("xuesheng finds 学生 first", top("xuesheng", 1), ["学生"]);
check("xuésheng finds 学生 first", top("xuésheng", 1), ["学生"]);
check("student finds 学生", top("student", 1), ["学生"]);
check("traditional 學生 finds 学生", top("學生", 1), ["学生"]);
check("shi4 offers 是 and 事", ["是", "事"].every((c) => top("shi4", 10).includes(c)));
check("shi4 leaves out 十 (shí)", top("shi4", 40).includes("十"), false);
check("nv3 finds 女", top("nv3", 1), ["女"]);
check("to eat finds 吃", top("to eat").includes("吃"));
check("得 lists each reading", new Set(dict.search("得").filter((r) => r.simplified === "得").map((r) => r.pinyin)).size, 4);
const s0 = performance.now(); dict.search("water"); const searchMs = performance.now() - s0;

// Import: matching with the dictionary
await dict.loadAll();
const match = (text) => { const r = resolve(parseLesson(text).rows[0], dict); return [r.check, r.simplified, r.traditional, r.pinyin]; };
check("a plain word needs no checking", match("学生"), ["", "学生", "學生", "xuésheng"]);
check("traditional input works", match("學生"), ["", "学生", "學生", "xuésheng"]);
check("得 alone must be checked", match("得")[0], "reading");
check("得 děi is settled", match("得 děi must").slice(0, 1).concat(match("得 děi must")[3]), ["", "děi"]);
check("行 offers xíng and háng", ["xíng", "háng"].every((p) => resolve({ simplified: "行", traditional: "", pinyin: "", meaning: "" }, dict).options.some((o) => o.pinyin === p)));
check("surnames don't cause a flag", match("张")[0], "");
check("后 hòu asks which traditional form", match("后 hòu")[0], "traditional");
check("后 suggests 後 first", match("后 hòu")[2], "後");
check("common characters aren't flagged for rare variants", ["你", "他", "年", "它", "是", "我", "人"].map((c) => match(c)[0]), ["", "", "", "", "", "", ""]);
check("wrong pinyin is flagged", match("学生 xuéshēn student")[0], "differs");
check("pinyin only finds the word", match("míngtiān tomorrow"), ["", "明天", "明天", "míngtiān"]);
check("pinyin only uses the meaning", match("tā she")[1], "她");
check("a phrase is pieced together", match("我是学生"), ["guess", "我是学生", "我是學生", "wǒ shì xuésheng"]);
check("made-up pinyin is flagged", match("bǎbēbī thing")[0], "missing");
check("add form names other readings", otherReadings("得", "děi", dict).known);
check("add form is quiet for one reading", otherReadings("学生", "xuésheng", dict).others, []);

// Cutting pinyin into syllables
for (const [text, n, want] of [["xuésheng", 2, ["xué", "sheng"]], ["Xī'ān", 2, ["Xī", "ān"]], ["xiān", 1, ["xiān"]], ["yìdiǎnr", 3, ["yì", "diǎn", "r"]],
  ["hǎo jiǔ bú jiàn", 4, ["hǎo", "jiǔ", "bú", "jiàn"]], ["dōngxi", 2, ["dōng", "xi"]], ["fángàn", 2, ["fán", "gàn"]], ["nǚ'ér", 2, ["nǚ", "ér"]]])
  check(`cut ${text} in ${n}`, splitPinyin(text, n), want);

// Textbook PDF: made-up lines in the layout of the book
check("rounded third tones become pointed", fixTones("hăo jiŭ"), "hǎo jiǔ");
const finder = lessonFinder();
finder.add(["Contents", "New Characters and Words", "Study these.", "1 \u09c1\tlăo\told", "Radical is 老 lăo “old” (61).", "老\tlăo\tbe old [SV]",
  "老师 (老師)\tlăoshī\tteacher (at any", "school) [N]", "师老\t(老師)\tlăoshī\tteacher [N]", "New Words in ISC 3-2 Written with Characters You Already Know", "天\tmíngtiān\t tomorrow [TW]", "跟…一样 (跟…一樣)\tgēn...yíyàng\tthe same as [PT]", "Reading Exercises (Simplified Characters)", "学生\txuésheng\tnot part of the list"]);
finder.add(["New Characters and Words", "学生 (學生)\txuésheng\tstudent [N]", "Reading Exercises"]);
const bookLessons = finder.lessons();
for (const l of bookLessons) l.rows = settle(l.rows, dict);
check("lessons are found and numbered", bookLessons.map((l) => `${l.unit}-${l.part}`), ["3-2", "3-3"]);
check("textbook rows", bookLessons[0].rows.map((r) => [r.kind[0], r.simplified, r.traditional, r.pinyin, r.meaning, r.sure].join("/")), [
  "c/老/老/lǎo/old; be old/true", "w/老师/老師/lǎoshī/teacher (at any school); teacher/true", "w/明天/明天/míngtiān/tomorrow/true",
  "w/跟…一样/跟…一樣/gēn…yíyàng/the same as/true"]);
check("display font is decoded", readHanzi("\u09c1").simplified, "老");

// Characters inside words
const partsOf = (simplified, pinyin, traditional = "") => charactersOf({ simplified, traditional, pinyin }, dict).map((c) => `${c.simplified}${c.traditional} ${c.pinyin}`);
check("学生 comes apart, with the full tone", partsOf("学生", "xuésheng", "學生"), ["学學 xué", "生生 shēng"]);
check("银行 uses háng", partsOf("银行", "yínháng")[1], "行行 háng");
check("以后 uses 後", partsOf("以后", "yǐhòu", "以後")[1], "后後 hòu");
check("a phrase the dictionary lacks", partsOf("明天见", "míngtiān jiàn", "明天見"), ["明明 míng", "天天 tiān", "见見 jiàn"]);
check("measure words are left out", short("vegetable; greens (CL:棵 (kē)); dish (of food) (CL:样 (yàng),道 (dào))"), "vegetable; greens; dish (of food)");
check("measure words of their own are left out", short("cooked rice; measure word: 碗 (wǎn); meal"), "cooked rice; meal");
check("one character has no parts", partsOf("学", "xué"), []);
check("repeated characters count once", partsOf("谢谢", "xièxie").length, 1);
const inList = [{ simplified: "学", readings: [{ text: "xué" }], traditional: "學", meaning: "mine" }];
check("only missing characters are added", missingCharacters([{ simplified: "学生", traditional: "", pinyin: "xuésheng" }, { simplified: "先生", traditional: "", pinyin: "xiānsheng" }], inList, dict).map((l) => l.map((c) => c.simplified)), [["生"], ["先"]]);
check("your own wording is shown", explain({ simplified: "学生", traditional: "學生", pinyin: "xuésheng" }, inList, dict)[0].meaning, "mine");

// How words are used
await usage.load();
const used = (simplified, traditional, pinyin, meaning = "") => usage.usageOf({ simplified, traditional, pinyin, meaning });
const kindsOf = (u) => u.uses.map((x) => x.kind);
check("verb and noun are told apart", kindsOf(used("画", "畫", "huà")).slice(0, 2), ["verb", "noun"]);
check("a noun's measure word, in a phrase", used("书", "書", "shū", "book").uses[0].phrase, { simplified: "一本书", traditional: "一本書", pinyin: "yì běn shū" });
check("yi before a falling tone", used("人", "人", "rén").uses[0].phrase.pinyin, "yí gè rén");
check("measure words in traditional", used("狗", "狗", "gǒu").uses[0].measures[0], { simplified: "只", traditional: "隻", pinyin: "zhī" });
check("each meaning of a noun keeps its own measure word", used("课", "課", "kè").uses.filter((u) => u.measures.length).map((u) => u.measures[0].simplified), ["门", "堂"]);
check("your meaning gets its label", used("坐", "坐", "zuò", "sit in/on; take").own, ["verb"]);
check("your meaning isn't repeated", used("决定", "決定", "juédìng", "decide, determine; decision").uses.flatMap((u) => u.meanings).some((m) => m === "decision" || m.startsWith("to deci")), false);
check("the reading decides the usage", [used("行", "行", "háng"), used("行", "行", "xíng")].map((u) => u.uses.some((x) => x.meanings.some((m) => m.startsWith("to walk")))), [false, true]);
check("a measure word shows what it counts", [used("本", "本", "běn").counts[0].simplified, used("本", "本", "běn").counts[0].pinyin], ["一本书", "yì běn shū"]);
check("a textbook's own note on a measure word", used("本", "本", "běn", "(measure for books)").own, ["measure word"]);
check("a word that isn't in the data", used("天地书房", "", "tiāndì shūfáng"), null);
const shelf = [{ source: "b", order: 1, unit: "2", part: "1", rows: [{ simplified: "画书", traditional: "畫書", pinyin: "huàshū", meaning: "later lesson" }] },
  { source: "b", order: 0, unit: "1", part: "1", rows: [{ simplified: "书包", traditional: "書包", pinyin: "shūbāo", meaning: "book bag" }] }];
const shu = usage.wordsWith({ simplified: "书", traditional: "書", pinyin: "shū" }, shelf, [{ simplified: "书包", traditional: "書包", readings: [{ text: "shūbāo" }], meaning: "bag" }]);
check("example words: textbook lessons first, in order", shu.slice(0, 2).map((w) => [w.simplified, w.meaning, w.have, w.lesson.unit]), [["书包", "book bag", true, "1"], ["画书", "later lesson", false, "2"]]);
check("then everyday words", shu.length > 5 && shu.slice(2).every((w) => w.simplified.includes("书") && !w.lesson));
const xing = usage.wordsWith({ simplified: "行", traditional: "行", pinyin: "xíng" }, [], []).map((w) => w.simplified);
check("example words keep the character's sound", [xing.includes("银行"), xing.length > 3], [false, true]);
check("including its tone", usage.wordsWith({ simplified: "切", traditional: "切", pinyin: "qiē" }, [], [], 99).some((w) => w.simplified === "一切"), false);
check("but not the shifting tone of 不", usage.wordsWith({ simplified: "不", traditional: "不", pinyin: "bù" }, [{ source: "b", order: 0, rows: [{ simplified: "不用", pinyin: "bú yòng", meaning: "don't need to" }] }], [])[0].simplified, "不用");
check("the meaning picks between two traditional forms", used("后", "", "hòu", "after").uses.flatMap((u) => u.meanings).includes("empress"), false);
check("and its traditional form", usage.wordsWith({ simplified: "后", traditional: "後", pinyin: "hòu" }, [], [], 99).some((w) => w.simplified === "皇后"), false);
check("no example words for a whole word", usage.wordsWith({ simplified: "学生", traditional: "學生", pinyin: "xuésheng" }, shelf, []), []);

// Drawing
const line = (x1, y1, x2, y2) => [{ x: x1, y: y1 }, { x: x2, y: y2 }];
const shapes = [line(100, 800, 900, 800), line(500, 900, 500, 100), line(100, 200, 900, 200)];
check("drawing stroke 3 first is spotted", isLaterStroke(line(120, 210, 880, 190), shapes, 0));
check("a messy stroke isn't called out of order", isLaterStroke(line(100, 700, 700, 850), shapes, 0), false);
const drew = (misses, hints, strokes = 8) => ({ checked: true, finished: true, strokes, misses, hints });
check("suggested grades", [suggestGrade([drew(0, 0)], false), suggestGrade([drew(3, 0)], false), suggestGrade([drew(1, 1)], false), suggestGrade([drew(9, 3)], false), suggestGrade([drew(0, 0)], true), suggestGrade([{ checked: false }], false)],
  ["got", "shaky", "shaky", "forgot", "forgot", null]);
check("knows a character from punctuation", [isHan("学"), isHan("，"), isHan("A")], [true, false, false]);

// Built-in textbook words
const textbooks = await (await fetch(new URL("../app/data/textbooks.txt", location.href))).text();
const lib = readLibrary(textbooks);
check("both textbooks are built in", [lib.books.map((b) => b.code), lib.words.length > 2000], [["b", "i"], true]);
check("every built-in word has its own id and meaning", [lib.byId.size, lib.byKey.size, lib.words.filter((w) => !w.meaning || !w.pinyin).length], [lib.words.length, lib.words.length, 0]);
check("ids can be saved and backed up", lib.words.filter((w) => !/^[\w-]{1,80}$/.test(w.id)).map((w) => w.id), []);
const lessonsOf = (code) => new Set(lib.words.flatMap((w) => w.places).filter((p) => p.code === code).map((p) => `${p.unit}-${p.part}`));
check("48 lessons in each book", [lessonsOf("b").size, lessonsOf("i").size], [48, 48]);
// Ids must never change: saved schedules hang on them.
check("ids stay as they are", ["学|xue2", "学生|xuesheng", "香港中文大学|xianggangzhongwendaxue"].map((k) => lib.byKey.get(k)?.id), ["tb-i1y-xue2", "tb-i1y-n4v-xuesheng", "tb-fpvwtz-xianggangzhongwendaxue"]);
const builtIn = lib.words.map((w) => ({ simplified: w.simplified, traditional: w.traditional, pinyin: w.pinyin }));
check("built-in words come with their characters", missingCharacters(builtIn, builtIn.map((w) => ({ simplified: w.simplified, readings: [{ text: w.pinyin }] })), dict).flat().map((c) => c.simplified + c.pinyin), []);

check("a word isn't mixed up with a pattern", ["从来|conglai", "从来|conglai…", "是的|shide", "是的|shide…"].map((k) => lib.byKey.get(k)?.simplified), ["从来", "从…来", "是的", "是…的"]);

check("the textbook's meaning comes first", ["或|huo4", "合|he2", "还是|haishi", "系|xi4", "从来|conglai"].map((k) => lib.byKey.get(k)?.meaning), ["or", "be in accord with", "still is; it would be better if...; or", "relate to", "all along, always; never (in negative sentences)"]);
check("our clearer wording follows the book's", lib.byKey.get("客房|kefang")?.meaning, "living room; guest room, hotel room");
check("a writing card's hint blanks out the word", withoutAnswer({ simplified: "起来", traditional: "起來", meaning: "get up; VERB + 起来: start to VERB" }), "get up; VERB + __: start to VERB");
check("a hint without the word stays as it is", withoutAnswer({ simplified: "或", traditional: "", meaning: "or" }), "or");

const nothing = { entries: new Map(), books: new Map() };
let all = blend(nothing, lib, {});
check("a new person starts with both books", [all.entries.size, all.books.size], [lib.words.length, 2]);
const word = lib.byKey.get("学生|xuesheng");
const mineToo = { simplified: "学生", readings: [{ type: "pinyin", text: "xuéshēng" }], placements: [], createdAt: "2026-01-01", cards: {} };
all = blend({ entries: new Map([["x1", mineToo]]), books: new Map() }, lib, {});
check("a word the person has isn't shown twice, and shows its lesson", [all.entries.has(word.id), all.entries.size, all.entries.get("x1").also.length > 0], [false, lib.words.length, true]);
all = blend({ entries: new Map([[word.id, { ...mineToo, gone: true }]]), books: new Map() }, lib, {});
check("a deleted built-in word stays away", [all.entries.has(word.id), all.entries.size], [false, lib.words.length - 1]);
all = blend(nothing, lib, {}, { whole: false });
check("built-in words wait until saved ones have arrived", all.entries.size, 0);
all = blend(nothing, lib, {}, { skip: new Set([word.id]) });
check("a word seen in the database isn't offered as new", all.entries.has(word.id), false);
const imported = new Map([["zz", { id: "zz", title: "My copy", source: lib.books[1].source }]]);
all = blend({ entries: new Map(), books: imported }, lib, {});
check("someone who imported a book keeps their own choice of it", [[...all.entries.values()].some((e) => e.placements.some((p) => p.book === "zz")), all.books.size, textbookShelf(lib, imported, {}).map((s) => s.on)], [false, 2, [true, false]]);
all = blend({ entries: new Map(), books: imported }, lib, { textbooks: { i: true } });
check("and can turn the rest on, under their own copy", [all.entries.size, all.books.size], [lib.words.length, 2]);
// Replacing an import with the built-in copy
const from = (simplified, pinyin, more = {}) => ({ simplified, traditional: simplified, readings: [{ type: "pinyin", text: pinyin }], meaning: "the book's", notes: "", status: "learning", placements: [{ book: "zz", unit: "11", part: "1" }], cards: { write: null, read: null }, createdAt: "2026-01-01", updatedAt: "2026-01-01", ...more });
const older = { due: "2026-02-01", last_review: "2026-01-05" }, newer = { due: "2026-03-01", last_review: "2026-01-09" };
const before = { books: imported, entries: new Map([
  ["a", from("快", "kuài", { cards: { write: older, read: null } })], ["a2", from("快", "kuài", { cards: { write: newer, read: null } })],
  ["b", from("慢", "màn")], ["c", from("力氣", "lìqi")], ["d", from("不在书里", "bú zài shūlǐ")], ["e", from("放", "fàng", { origin: "me" })], ["f", from("爱心", "àixīn", { placements: [] })]]) };
const swap = planSwap(before, lib, { textbooks: { i: false } }, "i", (e) => e.origin === "me");
check("swap removes only the import's words", swap.remove, ["a", "a2", "b", "c"]);
check("swap keeps the latest progress, under the built-in word", swap.copies.map((e) => [e.id, e.cards.write, e.cards.read, e.meaning !== "the book's", e.placements.some((p) => p.book === "zz")]), [[lib.byKey.get("快|kuai4").id, newer, null, true, false]]);
check("swap keeps other words, under the built-in lessons", swap.retag, ["d", "e"].map((id) => [id, [{ book: lib.books[1].id, unit: "11", part: "1" }]]));
check("nothing to swap for a book that wasn't imported", planSwap(before, lib, {}, "b", () => false).remove, []);
check("tones tell characters apart, not words", [keyOfEntry({ simplified: "好", readings: [{ text: "hào" }] }) === keyOfEntry({ simplified: "好", readings: [{ text: "hǎo" }] }), keyOfEntry(mineToo) === word.key], [false, true]);

// Topics
await topics.load();
const say = (simplified, pinyin, more = {}) => ({ simplified, readings: [{ type: "pinyin", text: pinyin }], placements: [], ...more });
check("topics", [topics.inTopic(say("桌子", "zhuōzi"), "home"), topics.inTopic(say("跑", "pǎo"), "verbs"), topics.inTopic(say("高兴", "gāoxìng"), "descriptors"), topics.inTopic(say("桌子", "zhuōzi"), "verbs")], [true, true, true, false]);
check("topics go by reading", [topics.inTopic(say("好", "hǎo"), "descriptors"), topics.inTopic(say("好", "hào"), "descriptors")], [true, false]);
data.saved.books = new Map([["zz", { id: "zz", title: "My copy", source: "s1" }], ["yy", { id: "yy", title: "Class notes" }]]);
data.settings = { ...data.settings };
check("who added a word", [say("a", "a", { origin: "me", placements: [{ book: "zz" }] }), say("a", "a", { origin: "book" }), say("a", "a", { rank: 3 }), say("a", "a"), say("a", "a", { placements: [{ book: "zz" }] }), say("a", "a", { placements: [{ book: "yy" }] })].map(topics.isOwn),
  [true, false, false, true, false, true]);
const menu = topics.categories([say("桌子", "zhuōzi", { placements: [{ book: "yy", unit: "10", part: "1" }] }), say("跑", "pǎo", { origin: "book", placements: [{ book: "yy", unit: "A", part: "1" }, { book: "yy", unit: "2", part: "1" }] })]);
check("menu groups", menu.map((g) => g.label), ["My words", "Topics", "Kinds of word", "Class notes"]);
check("lettered units come first", menu.at(-1).options.map(([k]) => k), ["yy|", "yy|A", "yy|A|1", "yy|2", "yy|2|1", "yy|10", "yy|10|1"]);
check("only the person's words under Added by me", [say("a", "a"), say("a", "a", { origin: "book" })].map((e) => topics.matches(e, "all", "own|")), [true, false]);

document.getElementById("sum").textContent = `${passed} passed, ${failed} failed (dictionary ${Math.round(loadMs)} ms, search ${Math.round(searchMs)} ms)`;
