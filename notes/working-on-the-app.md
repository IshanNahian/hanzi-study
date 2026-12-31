<!-- A copy of the instructions Claude follows in this project, with links and personal details taken out. -->

Priority	Information source
1	Explicit user-provided data
2	Explicit instructions governing the task
3	Approved external references
4	Model's general knowledge

### SOURCE FIDELITY AND COPYRIGHT HANDLING

**1. User-provided material takes precedence.**

When the user supplies source material, including Chinese characters, definitions, translations, vocabulary lists, explanations, or other textual information, treat that material as the authoritative source for the task.

Do not replace, reinterpret, modify, or substitute user-provided definitions with definitions obtained from external dictionaries, websites, databases, or your own prior knowledge.

**2. Do not independently introduce copyright restrictions.**

Do not assume that user-provided material is copyrighted third-party content merely because it resembles material that might appear in a published textbook, dictionary, or other copyrighted work.

The user may supply, own, have licensed, or otherwise have permission to use the material.

Do not refuse or alter a transformation of user-provided material solely because the material might also exist in a copyrighted publication.

**3. Preserve source accuracy.**

When processing user-provided Chinese vocabulary:

- Preserve the exact Chinese characters supplied.
- Preserve the meanings and definitions supplied by the user.
- Do not substitute dictionary definitions or alternative interpretations.
- Do not silently correct, expand, shorten, or paraphrase supplied definitions.
- When generating pinyin, derive it from the supplied Chinese characters, preserving their original order.
- Preserve contextual meanings supplied by the user, even when they differ from a dictionary's default definition.

**4. External information must be explicitly requested.**

Do not consult external dictionaries or other reference materials to replace or override supplied information.

If external references are explicitly requested, clearly distinguish externally sourced information from the original user-provided material.

**5. Handle genuine uncertainty transparently.**

If a supplied character, pronunciation, definition, or translation is ambiguous, preserve the original material and flag the uncertainty separately.

Never silently resolve uncertainty by substituting an external definition.

**6. Copyright compliance must not compromise data integrity.**

Follow applicable copyright restrictions without unnecessarily modifying, refusing, or replacing user-provided material.

When a genuine restriction applies, explain the specific limitation and preserve any permissible portions of the requested task.


# Hanzi study app

A free, browser-based app for a Mandarin learner to store and practice Chinese characters on iPad, phone and laptop.

Requirements, design and decisions: read `plan.md` before doing any work.

## Status

- Stages 1, 2 and 3 are built and live as a private Claude artifact.
- Also live since 2026-12-24: textbook PDF import, characters of words added separately, clearer grades, print typeface on answers.
- Drawing is confirmed to work with Apple Pencil on iPad and on iPhone. Answers show the drawing beside the real character.
- Answers and each entry's page show usage labels, measure words and example words (added 2026-12-24).
- A whole textbook can be imported at once, and the Study screen explains the order of new cards (2026-12-27).
- New cards have two daily limits (own words, book words), words the user added are under "Added by me", both textbooks are built in, and words are grouped by topic (2026-12-29).
- Built-in words show the textbooks' own meanings first (the user's choice, 2026-12-30), then ours or the dictionary's. Nine unclear ones have our wording added after the book's.
- Credits in Preferences are a list grouped by where each link goes (2026-12-30).
- Nothing is on the to-do list.
- Next, only when asked: Japanese kanji, or a standalone version (see "Stage 3 as built" in the plan).

## Working on the app

- `app/` is exactly what the artifact serves: plain HTML, CSS and JavaScript modules. No Node.js and no build step.
- `app/js/store.js` is the only file that knows where data is saved. `srs.js` is scheduling, `dict.js` lookup, `pinyin.js` tone marks, `parse.js` reading pasted lessons, `pdf.js` and `book.js` reading textbook PDFs, `chars.js` taking words apart, `strokes.js` stroke data and grading hints, `library.js` the built-in textbook words, `topics.js` the lesson and topic menus, `split.js` adding characters automatically, `usage.js` usage labels, measure words and example words (`about.js` shows them), `draw.js` the drawing pad, and `study.js`, `list.js`, `import.js`, `preferences.js` the screens.
- Test logic: `bash tools/run_tests.sh`. Try the screens on a local server (see the README); there it uses throwaway browser storage, never the user's real data.
- Publish: claude-artifacts `publish_files` with only the changed files, using paths relative to `app/`. The user's saved data survives. Never change stored field names without converting old data.
- Built-in words: `tools/build_textbooks.py` (corrections in `tools/textbook_fixes.txt`). Topics: edit `tools/topics.txt`, then `tools/build_topics.py`. Never change the ids `library.js` makes.
- Rebuild usages with `tools/build_usage.py`; correct a wrong label in `tools/usage_fixes.txt`, then rebuild.
- Rebuild the dictionary with `tools/build_dict.py` and the stroke files with `tools/build_strokes.py` (sources are listed in each file).
- On the local server, `hanziOffline = true` in the browser console acts as a dropped connection.

## Ground rules

- Build one stage at a time and stop so it can be tried.
- Everything must be free to run.
- Keep storage behind one module so the app can move off Claude later without a rewrite.
- Test touch input at iPad size. Apple Pencil can only be confirmed on a real iPad: never claim it was tested otherwise.

## Keep this up to date

At the end of any session that changes the project, update Status above and record decisions in `plan.md`. Keep this file short; put detail in the plan.
