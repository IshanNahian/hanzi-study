#!/bin/bash
# Runs tests/tests.js without a browser or Node.js, using the JavaScript built into macOS.
# Usage: bash tools/run_tests.sh
cd "$(dirname "$0")/.." || exit 1
python3 - > "${TMPDIR:-/tmp}/hanzi-tests.js" <<'PY'
import re, json
read = lambda p: open(p, encoding="utf-8").read()
def module(path, name):
    """Turn an ES module into a function that returns its exports."""
    s = read(path)
    s = re.sub(r'^import \{([^}]*)\} from "\./(\w+)\.js";$', r'const {\1} = M.\2;', s, flags=re.M)
    names = re.findall(r'^export (?:async )?(?:const|let|function) (\w+)', s, flags=re.M)
    for group in re.findall(r'^export \{([^}]*)\};$', s, flags=re.M):
        names += [n.strip() for n in group.split(",")]
    s = re.sub(r'^export \{[^}]*\};$', '', s, flags=re.M)
    s = re.sub(r'^export ', '', s, flags=re.M).replace("import.meta.url", '""')
    return "M.%s = (() => {%s\nreturn {%s};})();" % (name, s, ", ".join(names))
print('''var M = {}; var lines = [];
globalThis.location = {hostname: ""}; globalThis.crypto = {getRandomValues: a => a.map(() => Math.random() * 256)};
globalThis.performance = {now: () => Date.now()};
globalThis.setTimeout = f => f(); globalThis.clearTimeout = () => {};
globalThis.URL = function (p) { this.p = p.replace(/^\.\.\/(app\/)?data\//, "app/data/"); };
globalThis.fetch = async u => ({ok: true, text: async () => $.NSString.stringWithContentsOfFileEncodingError(u.p, 4, null).js});
globalThis.TextDecoder = function () { this.decode = b => { // only the few characters the tests use
  const at = b[0] * 256 + b[1]; return {[0xc0cf]: "老"}[at] ?? "\ufffd"; }; };
globalThis.document = {getElementById: () => ({append: li => lines.push(li.textContent), set textContent(t) { lines.push(t); }}), createElement: () => ({})};''')
print("(function(){" + read("app/vendor/ts-fsrs-6.0.1.umd.js") + "\n}).call(globalThis);")
for name in ("pinyin", "srs", "dict", "parse", "book", "strokes", "chars", "usage", "library", "store", "topics"):
    print(module("app/js/%s.js" % name, name))
t = read("tests/tests.js")
t = re.sub(r'^import \{([^}]*)\} from ".*?(\w+)\.js";$', r'const {\1} = M.\2;', t, flags=re.M)
t = re.sub(r'^import \* as (\w+) from ".*?(\w+)\.js";$', r'const \1 = M.\2;', t, flags=re.M)
print("(async () => {" + t + '})().catch(e => lines.push("CRASHED: " + e + " " + (e.stack || "")));')
print("function run() { delay(0.2); return lines.filter(l => !l.startsWith('ok')).join('\\n'); }")
PY
osascript -l JavaScript "${TMPDIR:-/tmp}/hanzi-tests.js"
