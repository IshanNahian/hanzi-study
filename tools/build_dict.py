"""Build the dictionary the app searches.

Writes two files, so the common words can load first:
  dict-common.csv  single characters and words in everyday use
  dict-rare.csv    everything else

Sources (both free to use):
  CC-CEDICT  https://www.mdbg.net/chinese/dictionary?page=cc-cedict  (CC BY-SA 4.0)
  jieba word frequencies, from the nodejieba package                 (MIT)

Usage: python3 tools/build_dict.py cedict.txt jieba.dict.utf8 app/data

Each output row is: simplified, traditional (blank if the same), numbered
pinyin, how common the word is (0-99), meaning (senses separated by "; ").
"""
import math
import re
import sys

LINE = re.compile(r"^(\S+) (\S+) \[([^\]]+)\] /(.+)/$")
HAN = re.compile("^[\u3400-\u9fff\uf900-\ufaff\U00020000-\U0003ffff\u3007]+$")
MARKS = {"a": "āáǎà", "e": "ēéěè", "i": "īíǐì", "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ"}
MAX_LENGTH = 6


def tone_mark(syllable):
    """xue2 -> xué"""
    match = re.match(r"^([A-Za-z:ü]+)([1-5])$", syllable)
    if not match:
        return syllable
    letters, tone = match.group(1).replace("u:", "ü").replace("U:", "Ü"), int(match.group(2))
    if tone == 5:
        return letters
    low = letters.lower()
    if "a" in low:
        at = low.index("a")
    elif "e" in low:
        at = low.index("e")
    elif "ou" in low:
        at = low.index("ou")
    else:
        vowels = [i for i, c in enumerate(low) if c in "iouü"]
        if not vowels:
            return letters
        at = vowels[-1]
    mark = MARKS[low[at]][tone - 1]
    return letters[:at] + (mark.upper() if letters[at].isupper() else mark) + letters[at + 1:]


def tidy_sense(sense):
    """Show pinyin inside meanings with tone marks, and spell out CL:"""
    sense = re.sub(r"\[([^\]]+)\]",
                   lambda m: " (" + " ".join(tone_mark(s) for s in m.group(1).split()) + ")", sense)
    # CEDICT writes traditional|simplified; keep just the simplified form here.
    sense = re.sub("[\u3400-\u9fff]+\\|([\u3400-\u9fff]+)", r"\1", sense)
    if sense.startswith("CL:"):
        sense = "measure word: " + sense[3:].replace(",", ", ")
    return re.sub(r"\s+", " ", sense).strip()


def main(cedict_path, freq_path, out_dir):
    freq = {}
    with open(freq_path, encoding="utf-8") as f:
        for line in f:
            parts = line.split(" ")
            if len(parts) >= 2:
                freq[parts[0]] = int(parts[1])
    top = math.log(max(freq.values()))

    counts = [0, 0]
    with open(cedict_path, encoding="utf-8") as src, \
         open(out_dir + "/dict-common.csv", "w", encoding="utf-8") as common_file, \
         open(out_dir + "/dict-rare.csv", "w", encoding="utf-8") as rare_file:
        for line in src:
            match = LINE.match(line.strip())
            if not match:
                continue
            trad, simp, pinyin, senses = match.groups()
            if not HAN.match(simp) or len(simp) > MAX_LENGTH:
                continue
            common = round(99 * math.log(max(1, freq.get(simp, 1))) / top)
            if pinyin[0].isupper() and ("surname " in senses or common < 50):
                common //= 3
            if re.match(r"(old |archaic |erroneous |Japanese )?variant of|\(?(old|archaic)\b", senses):
                common //= 3
            meaning = "; ".join(tidy_sense(s) for s in senses.split("/") if s)
            is_rare = common < 18 and len(simp) > 1
            out = rare_file if is_rare else common_file
            out.write('%s,%s,%s,%d,"%s"\n' % (
                simp, "" if trad == simp else trad,
                pinyin.replace("u:", "v").replace("U:", "V").replace(",", ""),
                common, meaning.replace('"', '""')))
            counts[is_rare] += 1
    print("%d common and %d rare entries written to %s" % (counts[0], counts[1], out_dir))


if __name__ == "__main__":
    main(*sys.argv[1:4])
