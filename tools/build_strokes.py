"""Pack the stroke-order data into files the app can load.

The app can only load its own files, and 9,574 separate files is too many, so
characters are grouped by code point: character c is in strokes/<c >> 8 in hex>.json.

Source: the hanzi-writer-data 2.0.1 package from npm. It comes from Make Me a
Hanzi and Arphic Technology fonts, under the Arphic Public License. The licence
file is copied beside the data and must stay there.

Usage: python3 tools/build_strokes.py path/to/hanzi-writer-data app/data/strokes
"""
import json
import os
import shutil
import sys


def main(source, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    groups = {}
    for name in sorted(os.listdir(source)):
        char, extension = os.path.splitext(name)
        if extension != ".json" or len(char) != 1:
            continue
        with open(os.path.join(source, name), encoding="utf-8") as f:
            data = json.load(f)
        groups.setdefault(ord(char) >> 8, {})[char] = {"strokes": data["strokes"], "medians": data["medians"]}
    for key, chars in groups.items():
        rows = [json.dumps(c, ensure_ascii=False) + ":" + json.dumps(d, separators=(",", ":")) for c, d in chars.items()]
        with open(os.path.join(out_dir, "%x.json" % key), "w", encoding="utf-8") as f:
            f.write("{" + ",\n".join(rows) + "}\n")
    shutil.copy(os.path.join(source, "ARPHICPL.TXT"), os.path.join(out_dir, "ARPHICPL.TXT"))
    print("%d characters in %d files" % (sum(map(len, groups.values())), len(groups)))


if __name__ == "__main__":
    main(*sys.argv[1:3])
