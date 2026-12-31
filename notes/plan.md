<!-- A copy of the working plan with links, account details and personal study data taken out. -->

# Plan

## Requirements (from the user)

- Runs in the browser on iPad, phone and laptop. Free to run, using free or open-source tools.
- Characters come from the user's textbook, plus ones added by hand.
- Main test: show the pinyin, hide the character, recall it and draw it by hand (finger or Apple Pencil on iPad).

### Stage 1: core, saved on one device
- Character list: add, edit, delete, mark as "know" or "want to learn"
- Each entry: traditional, simplified, pinyin with tone marks, English meaning, textbook lesson/section
- Flashcards: pinyin on the front; flip to see character and meaning, then self-grade
- Reverse mode: character on the front, recall pinyin and meaning
- Simple spaced repetition, so shaky characters come back more often
- Export/import of all data as a backup

### Stage 2: handwriting and import
- Hanzi Writer checks stroke order while drawing
- No stroke data for a character: blank canvas and self-grading
- Choose traditional or simplified for writing practice
- Bulk import of lessons from pasted text or CSV, with a preview before saving
- Flag characters with multiple readings so the user can confirm the pinyin

### Stage 3: sync and install
- Login and a small free database (Supabase or Firebase) to sync across devices
- Move existing local data over without losing it
- Installable to the home screen as a PWA

## Stack (approved 2026-12-24)

- A private Claude artifact (a web page hosted by Claude) in plain HTML, CSS and JavaScript modules. Chosen over React + Node.js because it needs no setup or hosting and syncs from Stage 1.
- Storage: the artifact's `db`, in the user's private area (`data/users/<id>/`)
- ts-fsrs 6.0.1 for spaced repetition, kept in `app/vendor/`
- CC-CEDICT dictionary, ranked by jieba word frequency, in `app/data/`
- Hanzi Writer in Stage 2. The page can't fetch from other sites, so stroke data must be packaged as the artifact's own files.

Trade-offs the user accepted: needs internet and a Claude sign-in, and installs as an app only on computers. On iPad it opens from a link.

## Data model (as built)

Under `data/users/<id>/`:

- `app/entries/<id>`: language, simplified, traditional, readings (list of type + text), meaning, status (`know` | `learning`), notes, placements (list of book, unit, part), cards (`write` and `read`, each an FSRS schedule or null), createdAt, updatedAt
- `app/books/<id>`: title, language, levels, source (which PDF it came from, so it is still recognised if renamed)
- `app/lessons/<source>-<order>`: one lesson found in a textbook PDF: source, title, order, unit, part, rows
- `app/reviews/<id>`: one log per study session, a list of entryId, direction, grade, at
- `settings`: script, writeScript, writing, splitWords, newPerDay (book words), ownPerDay (own words), textbooks (`{b, i}`: false leaves a built-in book out), charsUpTo and noSplit (see `split.js`), lastBackup
- Entry fields added 2026-12-29: `origin` ("me" or "book"; missing on older entries, see `isOwn` in `topics.js`) and `gone` (a built-in word the user deleted). `rank`, `also` and `builtin` exist only in memory

Limits: 25,000 documents and 100 MB. Keep entries to the low thousands for speed.
Japanese later: add a `japanese` form and `on`/`kun` reading types with language `ja`.
Backup file: JSON, `format: 1`. Importing only adds or updates, never deletes.

## Decisions (user, 2026-12-23)

1. Entries can be whole words or single characters. Words are drawn one character at a time.
2. Textbooks: Tuttle Basic Spoken Chinese and Intermediate Spoken Chinese. The app must support multiple textbooks.
3. Pinyin cards show pinyin only, with a hint button that reveals the meaning.
4. Simplified is the main script, with traditional smaller beside it and a setting to swap.
5. "Know" entries are still reviewed, starting with gaps of several weeks. The app never changes the label.
6. Three grades: Forgot, Shaky, Got it.
7. Online from Stage 1, as a private Claude artifact.
8. Dictionary lookup is added to Stage 1: type pinyin, English or a character, pick a match, edit before saving.
9. Later (after Stage 3, not scheduled): Japanese kanji. Allow for it in the data model, but build no Japanese features now.

## Assumptions (stated to the user, not objected to)

- One user; English interface.
- Typing `xue2` becomes `xué`.
- A Chinese character with two readings gets one entry per reading.
- Free practice of any lesson does not affect the review schedule.
- Stage 1 has no drawing; the user writes on paper.

## Facts checked 2026-12-23

- Safari deletes a site's stored data after 7 days of Safari use without the user interacting with that site. Home Screen web apps are treated separately, and persistent storage is more likely to be granted to them. Backups matter in Stage 1. (webkit.org)
- Browser data belongs to one web address. Changing the address means moving data by export/import.
- hanzi-writer-data 2.0.1 has about 9,500 characters. 26 of 27 sampled traditional and simplified characters were present; 喫 was missing.
- CC-CEDICT (free dictionary, CC BY-SA 4.0, needs attribution) can supply pinyin, meanings and the other script.
- Supabase's free plan pauses a project after 1 week of inactivity. Weigh this against Firebase in Stage 3.
- The Tuttle spoken books teach mainly in pinyin; companion written books and a separate download supply characters. Lessons are numbered unit-part, e.g. 11-2. (search results; not checked against the books)

## Stage 2 as built (2026-12-24)

- Pinyin cards show a drawing pad. Hanzi Writer 3.7.3 checks each stroke; the app says whether a stroke was out of order, backwards or the wrong shape, and shows the stroke after 3 misses.
- The app takes over Hanzi Writer's touch handling (`draw.js`) so a palm can't end or bend a Pencil stroke. Fingers are ignored for 60 seconds after the Pencil is used. This uses Hanzi Writer's private `_quiz`, so recheck it if the library is ever updated.
- After drawing, a grade is marked "Suggested". The user still picks.
- No stroke data (or it fails to load): blank canvas, then the drawing is shown beside the answer.
- Settings `writing` (`check`, `blank`, `paper`) and `writeScript` (`simplified`, `traditional`, or empty to follow the main script).
- Import: one word per line, or CSV/tab-separated with or without headings, up to 5,000 words at once (500 until 2026-12-27). Characters or pinyin alone are enough. "Unit 3, Part 2" lines set the lesson. Nothing is saved until every flagged word is checked.
- Flags: several readings, several traditional forms, several words with that pinyin, pinyin that differs from the dictionary, phrases pieced together, words not found. The add form also names other readings.
- A word already in the list gets the new lesson added to it instead of a second entry.
- Stroke data is 99 files grouped by code point in `app/data/strokes/`, with the Arphic licence beside them.

## Stage 3 as built (2026-12-24)

- Login and sync: already provided by the artifact since Stage 1. There was no local data to move.
- Changes are kept in the browser until the database confirms them, then sent. On reopening, leftovers are sent unless another device has since saved something newer.
- Preferences has an install button for computers and Home Screen instructions for iPad and phone.
- Not possible in an artifact: opening the app with no connection. That needs a standalone version: a free host (such as GitHub Pages on github.com), a free database account (Supabase or Firebase), both created by the user, plus a new backend in `store.js` and an offline cache. Export/import would move the data. Not started; the user accepted these trade-offs on 2026-12-24.

## Added after Stage 3 (2026-12-24, asked for by the user)

- **Characters of words** (`chars.js`): saving a word also adds its characters that aren't in the list, just before the word, each with the reading it has in that word (银行 adds 行 háng). On by default, with a tick box in the add form and import, and a setting `splitWords`. When importing, those characters can be given their own status, since a later lesson's extra characters are often already known. Since 2026-12-29 this needs no button, see below.
- **Answers** list each character of a word with its pinyin and meaning (the user's own wording first, else the dictionary), show the word in a print typeface (Noto Serif SC/TC), and say when traditional and simplified are the same.
- **Grades**: each button says what it means and when the card comes back. Practice says what happens in this round instead.
- **PDF import** (`pdf.js` reads the text, `book.js` finds the lessons): the PDF is read on the device by ordinary code, with no AI involved, and never uploaded or kept. Every lesson's word list is saved to the user's private data, one document per lesson, so lessons can be added later on any device (Import a lesson > Lessons from your textbooks). They are not part of the backup file; opening the PDF again restores them.
  - Built around *Intermediate Written Chinese* (Kubler): 48 lessons (units 11 to 22, four parts each), six new characters in each, 1,553 rows, 5 of which couldn't be read and must be filled in.
  - The book's large coloured font has no readable text. Its glyph numbers follow the GB 2312 order (`decodeGlyph`), and they can arrive in the wrong order, so `settle` puts them in order by the pinyin and leaves a row blank if they don't agree.
  - Other PDFs: the user picks pages and their text goes in the paste box. *Intermediate Spoken Chinese* lands here; it has pinyin only, and its tone letters come out garbled.
  - Scanned PDFs without text are refused with a message.
  - Never put a textbook's own text in the project. Changed 2026-12-29 at the user's request: which words each lesson teaches, with their pinyin, are built in. Meanings, example sentences and notes from the books still never are. The tests use made-up lines.

- **Undo** goes back one screen: from an answer to its question, then to the previous card's answer (with its drawing), ready to grade again.

- **Your drawing beside the real character** (`comparison` in `draw.js`): each character of an answer is a pair, "Yours" and "Correct". "Yours" is the pen's own path. Skipping part-way shows the strokes made so far; drawing nothing leaves the square empty. While strokes are being checked, only accepted strokes are kept; rejected ones are counted in the summary line instead.

- **Usages, measure words and example words** (`usage.js`, shown by `about.js` on answers and on each entry's page; the user accepted all six recommendations on 2026-12-24):
  - The user's saved meaning stays on top, tagged with the kinds of word it covers. Up to four uses follow, each labelled, with meanings already in the user's wording left out. Nothing here is saved with the entry.
  - A noun shows its measure words and a phrase (一本书 yì běn shū); a measure word shows up to four nouns it counts.
  - Characters show words that use them with the same sound, tone and traditional form: textbook lessons first (in lesson order), then the user's list, then HSK words, easiest first. Four are shown, up to 16 with "Show more". Whole words don't get example words.
  - "Add" saves a word as "Want to learn", in its lesson if it came from one, with its missing characters if `splitWords` is on. It can be undone. Nothing is added on its own.
  - Data: `data/usage.txt` (24,036 rows, 1.7 MB), made by `tools/build_usage.py` from CC-CEDICT, complete-hsk-vocabulary (MIT) and jieba. The word list gives kinds per word, not per meaning, so the script works out which meaning is which. Common characters were read through and corrected in `tools/usage_fixes.txt`. About 8% of uses of everyday words have no label, and some labels may still be wrong.
  - Every single character in the textbook lessons is covered. Rarer textbook words and phrases simply show no usages.
- **Whole-book import and daily cards** (2026-12-27):
  - "Select all lessons" on the lesson picker. A word taught in two lessons is saved once, under both.
  - New cards come in the order entries were added, never at random. Reviews come first and aren't limited. The daily limit (`newPerDay`, 10; split in two on 2026-12-29) counts both directions together. The Study screen says how many are waiting, which lesson is next and about when the last one starts.
  - Large lists: `watchAll` in `store.js` falls back to reading pages of 1,000 when the database marks a long list as unconfirmed. Redraws are grouped, a "Saving. N left" bar shows, and saving pauses when the database asks for a slower pace.
  - Tested with a made-up 48-lesson book (1,848 entries) in the local copy, including closing the page with everything unsent.
  - Words added by hand waited behind the whole book; fixed 2026-12-29.
- **Own words, built-in textbooks and topics** (2026-12-29, all asked for by the user):
  - **Two daily limits** (`buildQueue` in `srs.js`): `ownPerDay` (5) for words the user added, `newPerDay` for book words. The day is the sum of both, and room left by one is not given to the other. Reviews stay unlimited. Own words are shown first.
  - **Added by me**: a group in the Characters and practice menus. Counts words from the add form or an example word's Add button, and their characters. Imports don't count.
  - **Characters are added automatically** (`split.js`). The fault was that a word saved before the dictionary had loaded silently skipped its characters. Now anything missed is added once it loads, and the Preferences button is gone. A character the user deletes is not brought back by words already saved. Characters of the user's own words join the user's line even if a textbook has them.
  - **Built-in words** (`library.js`, `data/textbooks.txt`, 2,134 entries): *Basic Mandarin Chinese: Reading & Writing* and *Intermediate Written Chinese* (Kubler), 48 lessons each. They are not copied into saved data: a word is saved when it's first studied, edited or deleted. A word the user already has is never shown twice, but shows the textbook's lessons. Someone who imported a book themselves doesn't get its built-in copy unless they turn it on in Preferences. Built-in words queue after everything already saved, in the order the books teach them. Ids (`tb-...`) must never change, since saved schedules depend on them.
  - The importer misses about 120 rows of the Basic book (narrow columns) and 35 of the Intermediate. `tools/textbook_fixes.txt` corrects them for the built-in list only.
  - **Topics** (`topics.js`, `data/topics.txt`): 22 themes such as Household items, from lists in `tools/topics.txt`, and 7 kinds of word such as Verbs and Essential descriptors, from the labels in `usage.txt`. They also cover common words outside the books, so words the user adds are sorted too. A word can be in several. Some phrases are in none.
  - The app still has to be shared for anyone else to use it: it is private to the user, and each person's saved data is separate.
  - Tested with empty storage (a new user) and with existing saved data: no saved record changed.

- **Replacing an import with the built-in copy** (2026-12-30, asked for by the user):
  - Preferences shows "Replace my import with the built-in ..." for a book the person imported. `planSwap` (`library.js`) works out the changes and `applySwap` (`store.js`) saves progress under the built-in ids before deleting anything. Words with `origin: "me"` and words the built-in list lacks stay, moved to the built-in lessons.
  - After the swap all book words follow textbook order, so Basic A-1 comes before Intermediate 11-1. Not decided: whether to let the user choose which book new cards start from.
  - 从来 and 是的 had been merged into the patterns 从…来 and 是…的. They are separate now (`WORD_AND_PATTERN` in `library.js` and `build_textbooks.py`), and …来…去 was added.
- **Textbook meanings come first** (2026-12-30, the user's decision; replaces the earlier rule that no book wording is in the app):
  - `build_textbooks.py` takes each meaning from the lesson lists, else the Basic book's glossary, else `[book]` in `textbook_fixes.txt` (copied by hand where the PDF reader missed or misread it). 2,129 of 2,137 entries have the book's meaning. The other 8 use our wording or CC-CEDICT: 我的, 她的, 最高, 的 dī, 行 háng, 乐 yuè, 调 diào, 大 dài.
  - Left out: repeats, and examples in Chinese characters, which would give the answer away.
  - Earlier meanings were poor mostly because our script kept only the first two or three dictionary senses.
  - If the app is ever shared, the books' wording is shared with it: raise this with the user first.
  - For nine words our clearer wording follows the book's (the user's decision, 2026-12-30): 还不是…, 学起来, 一言为定, 第几次, 客房, 看起来, 起来, 从来, 斤. They are under `[clearer]` in `textbook_fixes.txt`; to add one, add a line and run `build_textbooks.py` with no files.
  - 起来 is explained as "VERB + 起来", as the user asked. A writing card's hint blanks out the word itself (`withoutAnswer` in `chars.js`), so a meaning can contain it. Its wrong "noun" label was removed.
- **Credits** (Preferences, 2026-12-30, asked for by the user): a spaced list grouped by where each link goes: GitHub, other websites, then the textbooks (no links). A new credit goes in the group of its link, so LXGW WenKai, a font, is under GitHub. The jieba link was wrong and is now https://github.com/fxsjy/jieba, also in `usage-LICENSE.txt`.
- **GitHub copy** (2026-12-31, the user's decision): the code is kept in a private repo named `hanzi-study`. It includes the textbooks' wording, so it must never be made public; a public version would need a new repo without `textbooks.txt` and `textbook_fixes.txt`, since git keeps old versions. Study data and backups never go there. `notes/` holds cleaned-up copies of `docs/plan.md` and `CLAUDE.md`, which stay on the user's computer.

## Not yet confirmed

- Opening a PDF on a real iPad

- The 2026-12-29 changes by hand on a real iPad or iPhone (tested at those sizes on the local server)

- Usages and example words on the real iPad or iPhone (tested at those sizes in a desktop browser)
- The backup file download, desktop install and Home Screen icon

Confirmed by the user on 2026-12-24: drawing with Apple Pencil on an iPad, and drawing on an iPhone.

Confirmed: adding words and grading cards in the live app save correctly.
