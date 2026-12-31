"""Build app/data/topics.txt: which words belong to each topic in the app's lesson menu.

Usage: python3 tools/build_topics.py      (after build_usage.py and build_textbooks.py)

Themes (food, travel...) are the lists in topics.txt beside this file. Kinds of word (verbs, measure words...)
come from the labels in app/data/usage.txt, with corrections from topics.txt.

Output rows: id, menu group, name, words split by spaces. A word with several readings is written
word:sound, such as 好:hao3 or 便宜:pianyi, when only that reading belongs.
"""
import collections
import os
import re
import sys

from build_textbooks import DATA, HERE, load_dictionary, sound

KINDS = [  # id, name, code in usage.txt, highest level (textbook words always count)
    ("verbs", "Verbs", "v", 7),
    ("descriptors", "Essential descriptors", "a", 4),
    ("adverbs", "Adverbs", "d", 7),
    ("measures", "Measure words", "q", 7),
]
BY_HAND = [("pronouns", "Pronouns"), ("questions", "Question words"), ("connectors", "Connecting words")]


def read_lists():
    lists, names, order, part = collections.defaultdict(list), {}, [], None
    with open(os.path.join(HERE, "topics.txt"), encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            head = re.match(r"\[(\w+)(?:\|(.+))?\]$", line)
            if head:
                part = head.group(1)
                if head.group(2):
                    names[part] = head.group(2)
                    order.append(part)
            else:
                lists[part] += line.split()
    return lists, names, order


def main():
    lists, names, order = read_lists()
    dictionary = load_dictionary()
    with open(os.path.join(DATA, "textbooks.txt"), encoding="utf-8") as f:
        taught = {line.split("\t")[0] for line in f if not line.startswith("#")}
    usage = collections.defaultdict(list)
    with open(os.path.join(DATA, "usage.txt"), encoding="utf-8") as f:
        for line in f:
            cells = line.rstrip("\n").split("\t")
            usage[cells[0]].append((cells[2], int(cells[3]), [c.split(":", 1)[0] for c in cells[5:]]))

    rows = []
    for ident in order:
        words = list(dict.fromkeys(lists[ident]))
        lost = [w for w in words if w.split(":")[0] not in taught and w.split(":")[0] not in dictionary and "…" not in w]
        if lost:
            print(f"{ident}: not in the dictionary or the textbooks, left out:", " ".join(lost))
        rows.append((ident, "Topics", names[ident], [w for w in words if w not in lost]))

    for ident, name, code, highest in KINDS:
        words = []
        for word, readings in usage.items():
            for pinyin, level, kinds in readings:
                real = [k for k in kinds if k]
                # The first kind is what the word mostly is; "research" is both a noun and a verb.
                fits = code in real if code == "q" else bool(real) and (real[0] == code or (len(real) > 1 and real[1] == code and real[0] in "nva" and code in "va"))
                if fits and (level <= highest or word in taught):
                    letters, tones = sound(pinyin)
                    if len(word) == 1:  # 好 hǎo and hào are different words
                        words.append(word if len(readings) == 1 else f"{word}:{letters}{tones}")
                    else:  # inside a word only the sound tells readings apart, since tones are often light
                        words.append(word if len({sound(r[0])[0] for r in readings}) == 1 else f"{word}:{letters}")
        changes = lists[ident]
        gone = {w[1:] for w in changes if w[0] == "-"}
        words = [w for w in words if w.split(":")[0] not in gone] + [w[1:] for w in changes if w[0] == "+"]
        rows.append((ident, "Kinds of word", name, list(dict.fromkeys(words))))
    for ident, name in BY_HAND:
        rows.append((ident, "Kinds of word", name, list(dict.fromkeys(lists[ident]))))

    with open(os.path.join(DATA, "topics.txt"), "w", encoding="utf-8") as f:
        for ident, group, name, words in rows:
            f.write("\t".join([ident, group, name, " ".join(words)]) + "\n")
            print(f"{name}: {len(words)} words, {len({w.split(':')[0] for w in words} & taught)} of them in the textbooks")
    themed = {w.split(":")[0] for _, group, _, words in rows for w in words}
    if "--rest" in sys.argv:
        print("In no topic:", " ".join(sorted(taught - themed, key=len)))


if __name__ == "__main__":
    main()
