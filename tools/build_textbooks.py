"""Build app/data/textbooks.txt: the words of both textbooks, lesson by lesson, that every new list starts with.

1. Put the two PDFs where the local server can reach them and open tools/extract_textbook.html (see that file).
   It saves basic.json and inter.json: what the app's own PDF reader finds in each book.
2. python3 tools/build_textbooks.py basic.json inter.json

After only adding a line under [clearer] in textbook_fixes.txt, run it with no files: it updates textbooks.txt in place.

The meanings are the books' own, as the user asked (2026-12-30): from the lesson lists, else from the glossary
at the back, else copied by hand under [book] in textbook_fixes.txt where the PDF reader misread them.
Only where a book gives no meaning does the entry use one written for this app, or CC-CEDICT's.
Left out of the books' wording: repeats, and examples in Chinese characters, which would give the answer away.

Output rows: simplified, traditional (blank if the same), pinyin, meaning, lessons ("b:3-1,i:12-4"), split by tabs.
Lines starting with # name the books: code, id, source (how the app recognises the PDF), title.
"""
import collections
import csv
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "app", "data")
BOOKS = [("b", "basic", "book-basic-mandarin", "Basic Mandarin Chinese"), ("i", "intermediate", "book-intermediate-written", "Intermediate Written Chinese")]
BASIC_START = ["A-1", "A-2", "A-3", "A-4", "B-1", "B-2", "B-3", "B-4"]  # the first units have letters

MARKS = {c: (v, i + 1) for v, s in {"a": "āáǎà", "e": "ēéěè", "i": "īíǐì", "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ"}.items() for i, c in enumerate(s)}
HAN = re.compile(r"[\u3400-\u9fff]")
# Everyday spoken readings that the dictionary files under another sound.
SPOKEN = {"zhei": "zhe", "nei": "na", "shei": "shui", "han": "he"}
WORD_AND_PATTERN = {"从来", "是的"}  # 从来 (always) isn't 从…来 (come from). Also in library.js.
ONE_WAY = {"后": "後", "里": "裡", "发": "發", "面": "面", "系": "系", "只": "只", "台": "台", "干": "乾", "着": "著", "几": "幾", "了": "了", "吃": "吃", "群": "群", "家": "家", "余": "餘"}


def han(text):
    return "".join(HAN.findall(text))


def sound(pinyin):
    """(letters, tones) of marked or numbered pinyin, as searchKey in pinyin.js."""
    letters = tones = ""
    for c in unicodedata.normalize("NFC", pinyin.replace("u:", "ü").replace("v", "ü").lower()):
        if c in MARKS:
            letters += MARKS[c][0]
            tones += str(MARKS[c][1])
        elif c == "ü" or ("a" <= c <= "z"):
            letters += c
        elif c in "1234":
            tones += c
    return letters, tones


def marked(numbered):
    """'xue2 sheng5' -> 'xuésheng'"""
    out = ""
    for syllable in numbered.replace("u:", "ü").replace("v", "ü").split():
        m = re.match(r"([A-Za-zü]+)([1-5])$", syllable)
        if not m:
            out += syllable
            continue
        s, tone = m.group(1), int(m.group(2))
        low = s.lower()
        at = next((low.index(v) for v in ("a", "e") if v in low), low.index("ou") if "ou" in low else max(low.rfind(v) for v in "iouü"))
        if tone < 5 and at >= 0:
            row = {"a": "āáǎà", "e": "ēéěè", "i": "īíǐì", "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ"}[low[at]]
            s = s[:at] + (row[tone - 1] if s[at] == low[at] else row[tone - 1].upper()) + s[at + 1:]
        out += ("'" if out and re.match("[aoeāáǎàōóǒòēéěè]", s, re.I) else "") + s
    return out


def load_dictionary():
    words = collections.defaultdict(list)
    for name in ("dict-common.csv", "dict-rare.csv"):
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            for simplified, traditional, pinyin, common, meaning in csv.reader(f):
                words[simplified].append({"traditional": traditional or simplified, "pinyin": pinyin, "common": float(common), "meaning": meaning})
    for rows in words.values():
        rows.sort(key=lambda r: -r["common"])
    return words


def load_fixes():
    adds, drops, meanings, part = {"basic": [], "intermediate": []}, {"basic": set(), "intermediate": set()}, {}, ""
    by_hand, clearer = {}, {}
    with open(os.path.join(HERE, "textbook_fixes.txt"), encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            if line.startswith("["):
                part = line.strip("[]")
            elif part == "clearer":
                word, meaning = line.split("|")
                clearer[word] = meaning
            elif part in ("meanings", "book"):
                word, meaning = line.split("|")
                word, _, pinyin = word.partition("@")
                (meanings if part == "meanings" else by_hand)[(han(word), pinyin)] = meaning
            elif line.startswith("-"):
                drops[part].add(tuple(line[1:].split("|")))
            else:
                adds[part].append(line.split("|"))
    return adds, drops, meanings, by_hand, clearer


def add_clearer(lines, clearer):
    """Our clearer wording after the book's own, for the words the user agreed to (2026-12-30)."""
    missing, out = set(clearer), []
    for line in lines:
        cells = line.split("\t")
        extra = clearer.get(cells[0]) if len(cells) == 5 and cells[0] != "#" else None
        if extra:
            missing.discard(cells[0])
            if not cells[3].endswith(extra):
                cells[3] = f"{cells[3]}; {extra}"
        out.append("\t".join(cells))
    if missing:
        raise SystemExit(f"Under [clearer] but not in the books: {missing}")
    return out


def update_clearer():
    path = os.path.join(DATA, "textbooks.txt")
    with open(path, encoding="utf-8") as f:
        lines = add_clearer(f.read().splitlines(), load_fixes()[-1])
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def key_of(word, pinyin):
    """One entry per word and sound. Single characters with different tones are different (好 hǎo, hào)."""
    letters, tones = sound(pinyin)
    pattern = "…" in word + pinyin and han(word) in WORD_AND_PATTERN
    return (han(word), letters, tones if len(han(word)) == 1 else "", pattern)


PLACE = r"\((?:[AB1-9]|1\d|2[0-2])-[1-4][^)]*\)"
WITH_HANZI = re.compile(r"\s*\([^()]*(?:\([^()]*\)[^()]*)*[\u3400-\u9fff](?:[^()]|\([^()]*\))*\)")
EXAMPLE = re.compile(r",\s*e\.g\.,(?:[^()]|\([^()]*\))*\)")  # the end of "(marks manner, e.g., ...)"
GLOSSARY = re.compile(r"^(\S.*?) ([\u3400-\u9fff…/ ]+?)\s*(\([\u3400-\u9fff… ,/]+\))?\s+([^\u3400-\u9fff].*?)\s*((?:\[[^\]]*\][;,]?\s*)+)(.*)$")


def plain(text):
    text = unicodedata.normalize("NFC", text).replace("\x9e", "").replace("⋯", "…").replace("\t", " ")
    for a, b in {"’": "'", "‘": "'", "“": "", "”": "", "ă": "ǎ", "ĕ": "ě", "ĭ": "ǐ", "ŏ": "ǒ", "ŭ": "ǔ"}.items():
        text = text.replace(a, b)
    return text


def tidy_book(wordings):
    """The book's meanings from all its lessons, each once: ['be big', 'big; large'] -> 'be big; large'"""
    seen, out = set(), []
    for text in wordings:
        text = re.sub(r"(?<=[a-z])- (?=[a-z])", "", re.sub(r"\s+", " ", WITH_HANZI.sub("", EXAMPLE.sub(")", plain(text))))).strip()
        depth, senses = 0, [""]
        for c in text:
            depth += (c in "([") - (c in ")]")
            if c == ";" and depth <= 0:
                senses.append("")
            else:
                senses[-1] += c
        for sense in map(str.strip, senses):
            parts = {p.strip(" .").lower() for p in sense.split(",")}
            if sense and not parts <= seen:
                seen |= parts
                out.append(sense)
    return "; ".join(out)


def glossary(pages):
    """Meanings from the word list at the back of the Basic book: 'gāoxìng 高兴 (高興) be happy [SV] (2-3)'"""
    lines, found, i = [plain(l) for page in pages for l in page], collections.defaultdict(list), 0
    while i < len(lines):
        text, used = lines[i], 1
        while HAN.search(text) and not re.search(PLACE + r"\s*$", text) and used < 4 and i + used < len(lines):
            text += " " + lines[i + used]
            used += 1
        m = GLOSSARY.match(text)
        if m and len(text) < 260 and re.search(PLACE + r"\s*$", text):
            meaning = re.sub(r"\s*\[[^\]]*\]", "", re.sub(r"\s*" + PLACE, "", m[4] + " " + m[5] + m[6])).strip()
            found[key_of(m[2].strip(), m[1])].append(meaning)
            i += used
        else:
            i += 1
    return found


NOTES = re.compile(r"\s*\(CL:(?:[^()]|\([^()]*\))*\)")
LONG = re.compile(r"\s*\((?:[^()]|\([^()]*\)){36,}\)|\s*\([^()]*[\u3400-\u9fff](?:[^()]|\([^()]*\))*\)")  # long notes, and notes that cite other characters
WEAK = re.compile(r"^(surname |\(?(old|archaic|literary|dialect|slang|vulgar|coll\.\) \(neologism)|variant of|old variant|used in |see |also pr\.|abbr\.|erhua|same as |Taiwan pr\.|erhua variant|Kangxi|measure word:|\(bound form\)$)")
STOP = set("a an the to of or in on at for be is are and one s it with as by e g etc something someone somebody sth sb lit from that this used not".split())


def tokens(text):
    out = set()
    for w in re.findall(r"[a-z]+", text.lower()):
        if w not in STOP:
            out.add(re.sub(r"(ing|ed|es|s)$", "", w) if len(w) > 4 else w)
    return out


def choose(meaning, book):
    """The dictionary's meanings that the lesson is about: those sharing words with the book's, else the first ones."""
    senses = list(dict.fromkeys(LONG.sub("", s).strip() for s in NOTES.sub("", meaning).split("; ")))
    senses = [s for s in senses if s]
    want = tokens(book)
    scored = [(len(tokens(s) & want) / (len(tokens(s)) + 1), -i, s) for i, s in enumerate(senses)]
    close = [t for t in scored if t[0] > 0 and not (WEAK.match(t[2]) and any(u[0] > 0 and not WEAK.match(u[2]) for u in scored))]
    if close:
        best = sorted(close, reverse=True)[:3]
        return "; ".join(s for _, _, s in sorted(best, key=lambda t: -t[1]))
    plain = [s for s in senses if not WEAK.match(s)] or senses
    return "; ".join(plain[:2])


def same(dictionary, simplified, pinyin):
    """Dictionary rows for a word with this sound; those with the same tones first."""
    letters, tones = sound(pinyin)
    rows = [r for r in dictionary.get(simplified, []) if sound(r["pinyin"])[0] in (letters, SPOKEN.get(letters))]
    exact = [r for r in rows if sound(r["pinyin"])[1] == tones]
    proper = pinyin[:1].isupper()
    return sorted(exact or rows, key=lambda r: (r["pinyin"][:1].isupper() != proper, -r["common"]))


def main(files):
    dictionary = load_dictionary()
    adds, drops, meanings, by_hand, clearer = load_fixes()
    book_says, back = collections.defaultdict(list), {}  # the books' meanings, from the lessons and from the glossary
    found = []  # [code, lesson, simplified, traditional, pinyin, book's meaning, own meaning]
    pairs = collections.defaultdict(collections.Counter)  # how the books write each character in traditional
    sources = {}
    for (code, name, _, _), path in zip(BOOKS, files):
        with open(path, encoding="utf-8") as f:
            book = json.load(f)
        n = 5381
        for c in book["title"].strip().lower():
            n = ((n * 33) ^ ord(c)) & 0xFFFFFFFF
        digits, sources[code] = "0123456789abcdefghijklmnopqrstuvwxyz", ""
        while n:
            n, r = divmod(n, 36)
            sources[code] = digits[r] + sources[code]
        back.update(glossary(book["pages"]))
        waiting = collections.defaultdict(list)
        for lesson, *rest in adds[name]:
            waiting[lesson].append(rest)
        for i, l in enumerate(book["lessons"]):
            lesson = f"{l['unit']}-{l['part']}" if l["unit"] else BASIC_START[i]
            fixed = {(han(w), sound(p)[0]) for w, p, _ in waiting[lesson]}
            for row in l["rows"]:
                word = row["simplified"]
                if row["sure"]:
                    for w in {word, row["traditional"]}:
                        book_says[key_of(w, row["pinyin"])].append(row["meaning"])
                if not row["sure"] or (lesson, word) in drops[name] or (han(word), sound(row["pinyin"])[0]) in fixed:
                    drops[name].discard((lesson, word))
                    continue
                # Some traditional-only rows come out in traditional; the app shows both.
                if len(han(word)) == len(han(row["traditional"])):
                    for a, b in zip(han(word), han(row["traditional"])):
                        pairs[a][b] += 1
                found.append([code, lesson, word, row["traditional"], row["pinyin"], row["meaning"], ""])
            for word, pinyin, meaning in waiting.pop(lesson, []):
                found.append([code, lesson, word, "", pinyin, meaning, meaning])
        for lesson in waiting:
            print("No such lesson:", name, lesson)
        for left in drops[name]:
            print("Nothing to drop:", name, left)

    def traditional_of(word, pinyin):
        rows = same(dictionary, word, pinyin)
        if rows and len(word) > 1:
            return rows[0]["traditional"]
        return "".join(ONE_WAY.get(c) or (pairs[c].most_common(1)[0][0] if pairs[c] else c) for c in word)

    entries = collections.OrderedDict()
    singles = collections.defaultdict(set)
    unknown = []

    def put(code, lesson, word, traditional, pinyin, book, own):
        letters, key = sound(pinyin)[0], key_of(word, pinyin)
        rows = same(dictionary, word, pinyin)
        place = f"{code}:{lesson}"
        if key in entries:
            entry = entries[key]
            if place not in entry["places"]:
                entry["places"].append(place)
            entry["book"] += "; " + book
            entry["own"] = entry["own"] or own
            if entry["pinyin"][:1].isupper() and not pinyin[:1].isupper():
                entry["pinyin"] = pinyin
            return
        entries[key] = {"word": word, "traditional": traditional or traditional_of(word, pinyin), "pinyin": pinyin.replace("’", "'"),
                        "book": book, "own": own, "places": [place]}
        if len(han(word)) == 1:
            singles[han(word)].add(letters)

    # The characters taught as such, so that words don't bring them in a second time.
    taught = collections.defaultdict(set)
    for _, _, word, _, pinyin, _, _ in found:
        if len(han(word)) == 1:
            taught[han(word)].add(sound(pinyin)[0])
    extra = 0
    for item in found:
        code, lesson, word, traditional, pinyin, book, own = item
        rows = same(dictionary, word, pinyin)
        chars = han(word)
        if rows and len(chars) > 1 and len(rows[0]["pinyin"].split()) == len(word):
            for c, t, syllable in zip(word, rows[0]["traditional"], rows[0]["pinyin"].split()):
                letters, tones = sound(syllable)
                if letters in taught[c] or (c == "儿" and letters == "r"):
                    continue
                hits = [r for r in dictionary.get(c, []) if sound(r["pinyin"])[0] == letters and r["traditional"] == t]
                hits = [r for r in hits if not tones or sound(r["pinyin"])[1] == tones] or hits
                if hits:
                    taught[c].add(letters)
                    put(code, lesson, c, hits[0]["traditional"], marked(hits[0]["pinyin"]).lower(), "", "")
                    extra += 1
        put(*item)

    lines = []
    for (code, _, ident, title) in BOOKS:
        lines.append("\t".join(["#", code, ident, sources[code], title]))
    origin = collections.Counter()
    for key, entry in entries.items():
        rows = same(dictionary, entry["word"], entry["pinyin"])
        hand = next((by_hand[k] for k in ((key[0], entry["pinyin"]), (key[0], "")) if k in by_hand), None)
        said = tidy_book(book_says[key] or (book_says[(han(entry["traditional"]), *key[1:])] if entry["traditional"] else []) or back.get(key, []))
        said = said if hand is None else hand
        origin["book" if said else "own" if entry["own"] else "other"] += 1
        meaning = said or entry["own"] or meanings.get((han(entry["word"]), entry["pinyin"])) or meanings.get((han(entry["word"]), "")) or ""
        if not meaning and rows:
            meaning = choose("; ".join(r["meaning"] for r in rows[:2]), entry["book"])
        if not meaning:
            unknown.append((entry["word"], entry["pinyin"], entry["places"][0]))
        traditional = entry["traditional"] if entry["traditional"] != entry["word"] else ""
        lines.append("\t".join([entry["word"], traditional, entry["pinyin"], meaning, ",".join(entry["places"])]))
    lines = add_clearer(lines, clearer)
    with open(os.path.join(DATA, "textbooks.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("Meanings:", dict(origin))
    print(len(entries), "entries,", extra, "of them characters that only appear inside words;", len(unknown), "without a meaning:", unknown)


if __name__ == "__main__":
    main(sys.argv[1:3]) if sys.argv[1:] else update_clearer()
