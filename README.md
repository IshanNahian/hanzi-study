This app is a tool to use alongside beginner textbooks and dialogue practice websites.

# Hanzi study

A browser app for storing and practising Chinese characters on an iPad, phone or laptop. It's plain HTML, CSS and JavaScript, with nothing to install or build.

## What it does

- **Flashcards with spaced repetition.** See the pinyin and write the character, or see the character and recall its sound and meaning. Words you find hard come back sooner.
- **Handwriting.** Draw with a finger or Apple Pencil. Stroke order is checked for about 9,500 characters; the rest get a blank canvas.
- **A word list.** Look words up by pinyin, English or character, and edit anything before saving. Simplified and traditional are both shown.
- **Two built-in textbooks.** The words of *Basic Mandarin Chinese: Reading & Writing* and *Intermediate Written Chinese* by Cornelius C. Kubler, lesson by lesson.
- **Topics.** Words grouped by theme, such as food or travel, and by kind, such as verbs or measure words.
- **Import.** Add lessons from pasted text, a CSV file or a textbook PDF. PDFs are read on your device and never uploaded.
- **Backup.** Save everything to one file and load it again.

## Run it

You need Python 3 and a browser. In this folder, run:

```bash
python3 -m http.server 5173 --bind 127.0.0.1
```

Then open <http://localhost:5173/app/>. Opening `app/index.html` directly doesn't work, because the browser won't load the data files that way.

To run the tests on a Mac:

```bash
bash tools/run_tests.sh
```

On other computers, start the server and open <http://localhost:5173/tests/>.

## Where your data is stored

| Where the app runs | Where data is saved |
|---|---|
| Live, as a Claude artifact | A private database in your Claude account, shared between your devices |
| On `localhost` or `127.0.0.1` | This browser's own storage, on this computer only. Meant for testing |
| Any other website | Nowhere. The app shows an error instead of loading |

To host it somewhere else, such as GitHub Pages, `app/js/store.js` needs a new backend. It's the only file that knows where data is saved.

## What's in here

- `app/`: the app itself
- `tests/`: checks for the scheduling, lookup, pinyin, import and other logic
- `tools/`: scripts that build the data files in `app/data/` from their sources
- `notes/`: the plan, the decisions behind the app and how to work on it

## What was left out, and why

- **Study data and backups:** the words, schedules and review history are private.
- **The textbook PDFs and the text read from them:** only the word lists the app needs are here.
- **The original working notes:** `notes/` has copies without links and personal details. Where they mention `docs/`, `CLAUDE.md` or `.claude/`, those files aren't in this repo.
- **The dictionary, word-list and stroke downloads** the data files were built from. Each script in `tools/` names its sources.

## Credits and licences

The code written for this app is under the [MIT licence](LICENSE). The libraries, dictionary, stroke data, fonts and textbook wording are not, and each has its own terms: see [THIRD_PARTY.md](THIRD_PARTY.md). The textbook wording isn't covered by any licence here, so this repo is kept private.

It's built with CC-CEDICT, jieba, complete-hsk-vocabulary, ts-fsrs, Hanzi Writer, Make Me a Hanzi, PDF.js, LXGW WenKai, Noto Serif and Alegreya Sans.
