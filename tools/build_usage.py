"""Build data/usage.txt: how each everyday word is used.

For each word: its kinds of use (noun, verb, measure word...) with their
meanings, the measure words a noun takes, and how early learners meet it.

Sources (all free to use):
  CC-CEDICT  https://www.mdbg.net/chinese/dictionary?page=cc-cedict       (CC BY-SA 4.0)
  complete-hsk-vocabulary  https://github.com/drkameleon/complete-hsk-vocabulary  (MIT)
  jieba word list, from the nodejieba package                              (MIT)

Usage: python3 tools/build_usage.py cedict.txt complete.min.json jieba.dict.utf8 app/data

The word list says which kinds of word something can be, but not which meaning
is which. That is worked out here, and left blank when unclear. Mistakes found
by eye are corrected in usage_fixes.txt.

Each output row is: simplified, traditional (blank if the same), numbered pinyin,
level (1-7, 9 if not on the list), rank (lower is commoner), then the uses, split by tabs.
A use is "kind:meanings:measure words" (the meanings may contain colons), e.g. "n:picture; painting:幅 fu2,张 zhang1".
"""
import collections
import json
import math
import os
import re
import sys

from build_dict import HAN, LINE, MAX_LENGTH, tidy_sense

# The word list's codes -> the kinds shown in the app (labels are in app/js/usage.js).
KINDS = {"n": "n", "ng": "n", "nz": "n", "ns": "n", "nt": "n", "s": "n", "t": "n", "tg": "n", "v": "v", "vg": "v", "vn": "v",
         "a": "a", "ag": "a", "b": "a", "z": "a", "an": "a", "d": "d", "dg": "d", "ad": "d", "p": "p", "c": "c", "cc": "c",
         "q": "q", "qv": "q", "qt": "q", "mq": "q", "r": "r", "rg": "r", "Rg": "r", "m": "m", "mg": "m", "Mg": "m",
         "u": "u", "y": "u", "f": "f", "e": "e", "o": "e", "i": "i", "l": "i"}

CLOSED = {
    "d": "only merely just very quite also too still again yet already almost always never often soon immediately even perhaps maybe "
         "then not both all once together suddenly finally originally initially usually really actually indeed especially more most "
         "sometimes everywhere afterwards later exactly probably certainly gradually rather extremely how why",
    "c": "and or but because if although though however therefore so unless whether since otherwise moreover furthermore",
    "p": "to for from at in on with by towards toward against per via about than through of",
    "r": "i me my we us you he she it they him her them who what which this that these those oneself self each every other others "
         "someone everyone anybody everybody everything one's",
    "f": "behind back front inside outside above below under beside left right middle between top bottom among within rear in before after",
}
CLOSED = {k: set(v.split()) for k, v in CLOSED.items()}
NUMBER = re.compile(r"^(zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|billion|half|several|\d[\d,]*)$")
SKIP = re.compile(r"^(surname |(\(coll\.\) )?\(since c\. (old |archaic |erroneous |Japanese |popular )*variant of|\((archaic|literary|old|dialect|vulgar|slang|Internet slang|Tw|math\.|computing|physics|chemistry|taxonomy|LGBT|Internet|legal|classical|calligraphy|Buddhism|music|bird species of China)\)"
                  r"|used in |see |also pr\.|also written|Taiwan pr\.|Kangxi radical|abbr\. for|\(archaic|\(old|\(literary|equivalent of|erhua variant|same as |one of the )")
CLASSIFIER = re.compile(r"\bclassifiers?\b(?! *[+}])|^measure word (to|for|used)")


def split_measures(sense):
    """'painting (CL:幅[fu2],張|张[zhang1])' -> 'painting', ['幅 fu2', '张 zhang1']"""
    found = []

    def take(match):
        for item in re.split(r"[,，]", match.group(1)):
            m = re.match(r"(?:\S+\|)?([\u3400-\u9fff]+)\s?\[([^\]]+)\]", item.strip())
            if m:
                found.append(m.group(1) + " " + m.group(2).replace("u:", "v"))
        return ""
    sense = re.sub(r"\s*\((?:[^()]*?, )?CL:([^()]*)\)", take, sense)
    sense = re.sub(r"^CL:(.*)$", take, sense)
    return sense.strip(), found


def glosses(sense):
    """The bare English of a meaning, one item per wording."""
    plain = re.sub(r"\([^()]*\)|\[[^\]]*\]", " ", sense)
    plain = re.sub(r"\([^()]*\)", " ", plain)
    return [re.sub(r"^(a|an|the) ", "", p.strip().lower()) for p in re.split(r"[;,]", plain) if p.strip()]


class English:
    """Which kind of word an English gloss usually stands for, learned from words that are only ever one kind."""

    def __init__(self):
        self.whole = collections.defaultdict(collections.Counter)
        self.head = collections.defaultdict(collections.Counter)

    def learn(self, kind, sense):
        for g in glosses(sense):
            if g.startswith("to "):
                continue
            self.whole[g][kind] += 1
            self.head[g.split()[-1]][kind] += 1

    def judge(self, sense, allowed):
        """The best kind among those allowed, or '' if there is no clear winner."""
        score = collections.Counter()
        for g in glosses(sense):
            words = g.split()
            if not words:
                continue
            for kind, members in CLOSED.items():
                if g in members:
                    score[kind] += 4
            if NUMBER.match(g):
                score["m"] += 4
            for table, weight in ((self.whole[g], 3), (self.head[words[-1]], 1.5 if len(words) > 1 else 0)):
                total = sum(table.values())
                if total:
                    for kind, n in table.items():
                        score[kind] += weight * n / total * min(1, math.log2(1 + total) / 2)
            last = words[-1]
            if len(words) == 1 and last.endswith("ly") and last not in ("family", "friendly", "ugly", "lovely", "early", "lonely", "daily"):
                score["d"] += 2
            if re.search(r"(tion|ness|ment|ship|ity|ism|ist|ology|ance|ence)$", last):
                score["n"] += 1.5
            if len(words) == 1 and re.search(r"(ful|ous|ible|able|less|ic|ish)$", last):
                score["a"] += 1.5
        ranked = [(n, k) for k, n in score.most_common() if k in allowed]
        if not ranked or ranked[0][0] < 1 or (len(ranked) > 1 and ranked[0][0] < ranked[1][0] * 1.4):
            return ""
        return ranked[0][1]


def label(sense, kinds, english):
    """kinds: what the word list says this word can be, commonest first."""
    if CLASSIFIER.search(sense):
        return "q"
    if sense.startswith("(bound form)"):
        return "b"
    if re.match(r"\(?(suffix|noun suffix|.{0,20} suffix)\b", sense):
        return "k"
    if re.match(r"\(?prefix\b", sense):
        return "h"
    if re.match(r"\((adverb|used before (a|an) (verb|adj))", sense):
        return "d"
    if re.search(r"particle|marker|sentence intensifier", sense[:60]) or sense.startswith("(grammatical equivalent"):
        return "p" if "p" in kinds and "equivalent" in sense else "u"
    if sense.startswith("(in many expressions) a semantically light"):
        return "v"
    if re.match(r"\(?(interjection|interj|onom)", sense):
        return "e"
    if re.match(r"\((conjunction|joining)", sense):
        return "c"
    if re.match(r"\((preposition)", sense) or ("p" in kinds and sense.startswith("(used to put the object before")):
        return "p"
    bare = re.sub(r"^(\([^()]*\) )+", "", sense)
    if bare == "to" and "p" in kinds:
        return "p"
    if bare.startswith("to ") or re.match(r"(can|may|must|should|ought|cannot|is|be)\b", bare) and "v" in kinds:
        return "v"
    if sense.startswith("(used") and not glosses(sense):
        return next((k for k in "upcd" if k in kinds), "")
    rest = [k for k in kinds if k not in "vq"]
    if len(rest) == 1:
        # Trust the list for nouns and adjectives. The small, closed kinds must show in the English too.
        plain = english.judge(sense, "nadcprfm")
        if rest[0] in "na":
            return plain or rest[0]
        return rest[0] if rest[0] == plain or (not plain and rest[0] == "d") else plain
    return english.judge(sense, rest) or english.judge(sense, "nadcprfm")


def shorten(sense):
    sense = re.sub(r"^\((bound form|suffix|prefix|coll\.|adverb|preposition|conjunction|interjection|in many expressions)\) ", "", sense)
    sense = re.sub(r"\s*\((variant of|also pr\.|Taiwan pr\.|abbr\. for|Tw also|also written)[^()]*\)", "", sense)
    sense = re.sub(r",? (e\.g\.|as in) .*$", lambda m: ")" if m.string[:m.start()].count("(") > m.string[:m.start()].count(")") else "", sense)
    return tidy_sense(sense)


def uses(senses, kinds, english, fixes=()):
    """[kind, [meanings], [measure words]], keeping the dictionary's order."""
    out, open_nouns = [], []
    for raw in senses:
        sense, measures = split_measures(raw)
        if sense and not SKIP.match(re.sub(r"^\((literary|old),? or bound form\) ", "", sense)) and not re.search(r"\((old|archaic|literary|classical|vulgar|slang)\)$", sense):
            sense = re.sub(r"^\((literary|old),? or bound form\)", "(bound form)", sense)
            if re.search(r"\bfuck|\berotic", sense):
                continue
            kind = next((k for k, start in fixes if sense.startswith(start)), None) or label(sense, kinds, english)
            if kind == "-":
                continue
            kind = kind.replace(".", "")
            text = shorten(sense)
            same = next((u for u in out if u[0] == kind and not u[2]), None)
            if same:
                same[1].append(text)
            else:
                same = [kind, [text], []]
                out.append(same)
            if kind in ("n", ""):
                open_nouns.append(same)
        if measures and out:
            # A measure word belongs to the nouns listed before it, so an unclear meaning there is a noun.
            nouns = list({id(u): u for u in open_nouns if not u[2]}.values()) or ([out[-1]] if out[-1][0] != "q" else [])
            if nouns:
                nouns[0][0] = "n"
                nouns[0][1] = [m for u in nouns for m in u[1]]
                nouns[0][2] = measures
                out = [u for u in out if not any(u is n for n in nouns[1:])]
            open_nouns = []
    return out


def read_fixes():
    """usage_fixes.txt: corrections made after reading the results. {word: [(kind, how the meaning starts)]}"""
    out = {}
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "usage_fixes.txt"), encoding="utf-8") as src:
        for line in src:
            if line.strip() and not line.startswith("#"):
                word, items = line.rstrip("\n").split(" ", 1)
                out[word] = [tuple(item.strip().split(" ", 1)) for item in items.split("|")]
    return out


def read(cedict_path):
    with open(cedict_path, encoding="utf-8") as src:
        for line in src:
            match = LINE.match(line.strip())
            if match and HAN.match(match.group(2)) and len(match.group(2)) <= MAX_LENGTH:
                trad, simp, pinyin, senses = match.groups()
                yield trad, simp, pinyin, [re.sub(r"([uU]) : (\d)", r"\1:\2", s) for s in senses.split("/") if s]


def build(cedict_path, hsk_path, jieba_path):
    hsk = {w["s"]: w for w in json.load(open(hsk_path, encoding="utf-8"))}
    jieba = {}
    for line in open(jieba_path, encoding="utf-8"):
        parts = line.split()
        if len(parts) == 3:
            jieba[parts[0]] = (int(parts[1]), parts[2])

    def kinds_of(word):
        tags = hsk[word].get("p", []) if word in hsk else []
        if not tags and word in jieba:
            tags = [jieba[word][1]]
        return list(dict.fromkeys(KINDS[t] for t in tags if t in KINDS))

    entries = list(read(cedict_path))
    english = English()
    for _, simp, pinyin, senses in entries:
        kinds = kinds_of(simp)
        if len(kinds) == 1 and kinds[0] in "nadcprfm" and pinyin[0].islower():
            for s in senses:
                s, _ = split_measures(s)
                if s and not SKIP.match(s):
                    english.learn(kinds[0], s)

    rows, fixes = [], read_fixes()
    for trad, simp, pinyin, senses in entries:
        word = hsk.get(simp)
        common = jieba.get(simp, (0, ""))[0]
        if not (word or common >= 300 or (len(simp) == 1 and common >= 5) or (common >= 20 and any("CL:" in s for s in senses))):
            continue
        if pinyin[0].isupper() and len(simp) == 1:  # surnames and place names
            continue
        found = uses(senses, kinds_of(simp), english, fixes.get(simp, ()))
        if not found:
            continue
        levels = [int(l[1:]) for l in word["l"] if l[0] == "n"] or [min(7, int(l[1:]) + 1) for l in word["l"]] if word else [9]
        # A second reading or spelling of a listed word isn't itself on the list.
        listed = word and any(f["i"]["n"].replace("u:", "v").lower() == pinyin.replace("u:", "v").lower() for f in word["f"])
        rows.append((simp, "" if trad == simp else trad, pinyin.replace("u:", "v").replace("U:", "V").replace(",", ""),
                     min(levels) if listed else 9, min(word["q"], 99999) if word else 99999, found))
    return rows


def main(cedict_path, hsk_path, jieba_path, out_dir):
    rows = build(cedict_path, hsk_path, jieba_path)
    with open(out_dir + "/usage.txt", "w", encoding="utf-8") as out:
        for simp, trad, pinyin, level, rank, found in rows:
            out.write("\t".join([simp, trad, pinyin, str(level), str(rank)] + [
                "%s:%s:%s" % (kind, "; ".join(meanings), ",".join(measures)) for kind, meanings, measures in found]) + "\n")
    print("%d words written" % len(rows))


if __name__ == "__main__":
    main(*sys.argv[1:5])
