const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("index.html");
const scripts = [...html.matchAll(/<script src="([\w-]+\.js)"/g)].map((m) => m[1]);

function strings() {
  const base = read("i18n.js");
  const context = vm.createContext({ uiLang: "en", setUiLang() {} });
  // Only the tables: the rest of i18n.js needs a page.
  vm.runInContext(
    base.slice(0, base.indexOf("const UI_LANG_KEY")) + "\nthis.STRINGS = STRINGS;",
    context,
  );
  for (const file of scripts.filter((name) => /-i18n\.js$/.test(name)))
    vm.runInContext(read(file), context);
  return context.STRINGS;
}

test("every text the page asks for exists in Portuguese and English", () => {
  const { pt, en } = strings();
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
  for (const [lang, table] of Object.entries({ pt, en })) {
    const missing = [...singles].filter((key) => !(key in table));
    for (const key of plurals)
      for (const form of ["one", "other"])
        if (!(`${key}.${form}` in table)) missing.push(`${key}.${form}`);
    assert.deepEqual(missing, [], lang);
  }
});
