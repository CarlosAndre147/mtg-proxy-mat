const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("index.html");
const scripts = [...html.matchAll(/<script src="([\w/-]+\.js)"/g)].map((m) => m[1]);

function strings() {
  const base = read("src/i18n/i18n.js");
  const context = vm.createContext({ wantedLang: "en", setUiLang() {} });
  // Only the tables: the rest of i18n.js needs a page.
  vm.runInContext(
    base.slice(0, base.indexOf("const UI_LANG_KEY")) +
      "\nthis.STRINGS = STRINGS; this.UI_LANGS = UI_LANGS;",
    context,
  );
  const tables = scripts.filter((name) => /-i18n\.js$/.test(name)),
    // The words of the game, and of the ways to play it, come later than the page and join
    // what is already there.
    late = ["play", "modes", "horde", "race", "ghost"].map((name) => `src/i18n/${name}-i18n.js`);
  for (const file of tables.filter((name) => !late.includes(name)))
    vm.runInContext(read(file), context);
  for (const { file } of context.UI_LANGS)
    if (file) vm.runInContext(read(file), context);
  for (const file of late) vm.runInContext(read(file), context);
  return {
    langs: context.UI_LANGS,
    tables: { ...context.STRINGS, ...context.LOCALES },
  };
}
const { langs, tables } = strings();
const base = (key) => key.replace(/\.(?:zero|one|two|few|many|other)$/, "");

test("every text the page asks for exists", () => {
  const singles = new Set(),
    plurals = new Set();
  for (const [, key] of html.matchAll(/data-i18n(?:-[\w-]+)?="([\w.-]+)"/g))
    singles.add(key);
  for (const file of scripts.filter((name) => !/i18n\.js$/.test(name))) {
    const code = read(file);
    for (const [, key] of code.matchAll(/\bt\(\s*"([\w.-]+\w)"/g)) singles.add(key);
    for (const [, key] of code.matchAll(/\bplural\(\s*"([\w.-]+)"/g))
      plurals.add(key);
  }
  assert.ok(singles.size > 100, "the scan found the keys");
  const missing = [...singles].filter((key) => !(key in tables.en));
  for (const key of plurals)
    for (const form of ["one", "other"])
      if (!(`${key}.${form}` in tables.en)) missing.push(`${key}.${form}`);
  assert.deepEqual(missing, []);
});

test("each language offered has every text, with the same blanks", () => {
  assert.equal(langs.map((l) => l.code).sort().join(), Object.keys(tables).sort().join());
  const holes = (text) =>
    [...new Set(text.match(/\{[a-zA-Z]\w*\}/g) || [])].sort().join();
  const tags = (text) => (text.match(/<\/?[a-z]+/g) || []).sort().join();
  for (const { code, tag } of langs) {
    const table = tables[code];
    const wrong = [];
    for (const [key, en] of Object.entries(tables.en)) {
      if (!en) continue;
      const own = table[key];
      if (typeof own !== "string" || !own.trim()) {
        // A language with one plural form only has "other".
        if (!/\.one$/.test(key) || !table[`${base(key)}.other`]) wrong.push(`${key}: missing`);
        continue;
      }
      // "one" may say "1 card" without the blank.
      const free = /\.one$/.test(key);
      if (!free && holes(own) !== holes(en)) wrong.push(`${key}: ${holes(own)} / ${holes(en)}`);
      if (tags(own) !== tags(en)) wrong.push(`${key}: tags`);
    }
    const forms = new Intl.PluralRules(tag).resolvedOptions().pluralCategories;
    for (const key of Object.keys(table)) {
      const form = key.match(/\.(zero|one|two|few|many|other)$/)?.[1];
      if (key in tables.en) continue;
      if (!form || !(`${base(key)}.other` in tables.en) || !forms.includes(form))
        wrong.push(`${key}: unknown`);
    }
    // Numbers ending in 1, 2–4 and the rest: in Russian "one" serves 21 too.
    if (code === "ru")
      for (const key of Object.keys(tables.en).filter((k) => /\.other$/.test(k) && k.replace(/other$/, "one") in tables.en))
        for (const need of ["one", "few", "many"])
          if (!table[`${base(key)}.${need}`]) wrong.push(`${base(key)}.${need}: missing`);
    assert.deepEqual(wrong, [], code);
  }
});

// The second one would take the place of the first, and nothing else tells it.
test("no text is written twice in a language", () => {
  const file = path.join(__dirname, "../src/i18n/play-i18n.js"),
    again = [];
  let seen = new Set();
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (/^ {2,4}"?[a-z]{2}"?: \{/.test(line)) seen = new Set();
    const key = /^\s+"([\w.+/-]+)":/.exec(line)?.[1];
    if (key && seen.has(key)) again.push(key);
    seen.add(key);
  }
  assert.deepEqual(again, []);
});
