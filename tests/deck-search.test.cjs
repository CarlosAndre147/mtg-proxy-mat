/* The page of community decks runs the card search of the table with its own small set of
 * helpers (site/decks-words.js). One missing there only shows when somebody types. */
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const karlach = {
  id: "775480ed",
  name: "Karlach, Fury of Avernus",
  lang: "en",
  type_line: "Legendary Creature — Tiefling Barbarian",
  mana_cost: "{4}{R}",
  image_status: "highres_scan",
  image_uris: { small: "https://cards.scryfall.io/small/k.jpg" },
};
function decksPage(lang, answer) {
  const asked = [],
    errors = [];
  const page = vm.createContext({
    document: { getElementById: () => ({ textContent: JSON.stringify({ lang, tag: lang, text: {} }) }) },
    console: { error: (error) => errors.push(error) },
    performance,
    URLSearchParams,
    AbortSignal,
    AbortController,
    DOMException,
    setTimeout,
    Reconnect: { isLost: (error) => error.name === "TimeoutError" || /Failed to fetch/.test(error.message) },
    fetch: async (url) => {
      asked.push(url);
      return answer(url);
    },
  });
  vm.runInContext("globalThis.window = globalThis;", page);
  for (const file of ["site/decks-words.js", "src/core/card-suggestions.js", "src/app/card-search.js"])
    vm.runInContext(read(file), page, { filename: file });
  const suggest = async (typed) => {
    let rows = null;
    page.take = (next) => (rows = next);
    page.typed = typed;
    await vm.runInContext(
      "suggestCards(typed, { lang: currentLang, signal: new AbortController().signal, show: take })",
      page,
    );
    return rows;
  };
  return { page, asked, errors, suggest };
}
const json = (value) => ({ ok: true, status: 200, json: async () => value });

for (const lang of ["en", "pt"])
  test(`a card of the deck is found by name on the page of decks (${lang})`, async () => {
    const { suggest, asked } = decksPage(lang, () => json({ cards: [{ card: karlach, own: null }], tokens: [] }));
    const rows = await suggest("karlach");
    assert.deepEqual(
      Array.from(rows, (row) => row.english),
      ["Karlach, Fury of Avernus"],
    );
    assert.equal(asked.length, 1);
    assert.match(asked[0], /^\/api\/cards\/search\?q=karlach&kind=card/);
  });

test("only a lost connection is told as one on the page of decks", () => {
  const { page, errors } = decksPage("en", () => json({}));
  const told = (code) => vm.runInContext(`friendlyError(${code})`, page);
  assert.equal(told('new TypeError("Failed to fetch")'), "err.net");
  assert.equal(told('new DOMException("timed out", "TimeoutError")'), "err.net");
  assert.equal(errors.length, 0);
  assert.equal(told('new ReferenceError("uiLang is not defined")'), "err.unknown");
  assert.equal(errors.length, 1);
});
