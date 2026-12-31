# Third-party code, data and fonts

The [MIT licence](LICENSE) covers only the code and text written for this app. Everything below keeps its own terms.

## Libraries

All three are unchanged copies of the official npm files, checked by hash on 2026-12-31.

| Library | File | Source | Licence | Changes |
|---|---|---|---|---|
| Hanzi Writer 3.7.3 | `app/vendor/hanzi-writer-3.7.3.js` | https://github.com/chanind/hanzi-writer | [MIT](app/vendor/hanzi-writer-LICENSE.txt) | Renamed only |
| ts-fsrs 6.0.1 | `app/vendor/ts-fsrs-6.0.1.umd.js` | https://github.com/open-spaced-repetition/ts-fsrs | [MIT](app/vendor/ts-fsrs-LICENSE.txt) | Renamed only |
| PDF.js 4.10.38, legacy build | `app/vendor/pdfjs/` | https://github.com/mozilla/pdf.js | [Apache 2.0](app/vendor/pdfjs/LICENSE.txt) | Renamed only (`.mjs` to `.js`) |

## Dictionary and word data

**`dict-common.csv`, `dict-rare.csv`, `usage.txt` and `topics.txt` in `app/data/` are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).** They contain or are built from CC-CEDICT, so adapted versions must be shared under the same licence, with credit.

| File | Built from | What we changed |
|---|---|---|
| `dict-common.csv`, `dict-rare.csv` | CC-CEDICT, jieba | Left out entries over six characters or not wholly in Chinese characters, split common from rare words, added tone marks inside meanings and a score for how common each word is |
| `usage.txt` | CC-CEDICT, complete-hsk-vocabulary, jieba | Kept everyday words, worked out the kind of word for each meaning, shortened meanings, added measure words and levels, corrected by hand (`tools/usage_fixes.txt`) |
| `topics.txt` | Our own topic lists, `usage.txt`, `textbooks.txt` | Themes come from `tools/topics.txt`; verbs, measure words and other kinds come from the labels in `usage.txt` |

| Source | Link | Licence |
|---|---|---|
| CC-CEDICT, published by MDBG | https://cc-cedict.org/wiki/ | CC BY-SA 4.0 |
| jieba, by Sun Junyi | https://github.com/fxsjy/jieba | MIT |
| nodejieba, by Yanyi Wu (the package the jieba data was taken from) | https://github.com/yanyiwu/nodejieba | MIT |
| complete-hsk-vocabulary, by Yanis Zafirópulos | https://github.com/drkameleon/complete-hsk-vocabulary | MIT |

Full notices: [dict-LICENSE.txt](app/data/dict-LICENSE.txt) and [usage-LICENSE.txt](app/data/usage-LICENSE.txt).

## Stroke data

**The files in `app/data/strokes/` are under the [Arphic Public License](app/data/strokes/ARPHICPL.TXT).** That file must stay beside them, unaltered, and modified versions must be shared under the same licence.

- **Source:** hanzi-writer-data 2.0.1, https://github.com/chanind/hanzi-writer-data, which comes from Make Me a Hanzi, https://github.com/skishore/makemeahanzi, and fonts by Arphic Technology.
- **What we changed (2026-12-24):** `tools/build_strokes.py` grouped the one-file-per-character data into 99 files and kept only the `strokes` and `medians` fields. The shapes are unchanged.

## Textbook wording

`app/data/textbooks.txt` and `tools/textbook_fixes.txt` hold words, meanings and lesson orders from two books by Cornelius C. Kubler: *Basic Mandarin Chinese: Reading & Writing* and *Intermediate Written Chinese*. `tests/tests.js` quotes six of the meanings to check them. **The books' wording belongs to its publisher and isn't covered by any licence here.** Do not share this wording or make this repo public.

What we changed: the words were read from the PDFs with misread rows corrected, repeats and examples in Chinese characters were removed, and some traditional forms, missing characters and missing meanings were filled in from CC-CEDICT or our own wording.

## Web fonts

These are loaded from the web when the app runs. No font files are in this repo.

| Font | Loaded from | Licence |
|---|---|---|
| Alegreya Sans | Google Fonts | SIL Open Font License 1.1 |
| Noto Serif SC and TC | Google Fonts | SIL Open Font License 1.1 |
| LXGW WenKai, https://github.com/lxgw/LxgwWenKai | jsDelivr, lxgw-wenkai-webfont 1.7.0 (packaging under MIT, https://github.com/chawyehsu/lxgw-wenkai-webfont) | SIL Open Font License 1.1 |

## Not certain

- **Notices in the stroke files.** The Arphic licence asks for a notice inside each modified file saying how and when it was changed. The JSON format has no room for comments, so the notice is here instead. Whether that is enough isn't settled.
- **`textbooks.txt` mixes sources.** A few of its meanings and many traditional forms come from CC-CEDICT (CC BY-SA 4.0), next to the publisher's wording, which can't be shared under that licence. This is one more reason to keep the repo private.
- **`topics.txt`** has word lists and labels but no dictionary meanings. It's treated as CC BY-SA 4.0 to be safe.
- **Versions.** The exact CC-CEDICT, jieba, nodejieba and complete-hsk-vocabulary versions used weren't recorded.
