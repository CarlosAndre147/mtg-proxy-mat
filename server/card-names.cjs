/* Which cards have the typed text in their name. The names of a language are one text in
 * memory: looking for a piece of a name in the table itself takes a hundred times longer.
 * They are read out of cards.db before anybody types, a little at a time (`warm`), as all at
 * once would hold every other answer of the server for seconds. The container has little
 * memory, so what goes with each name is in flat arrays and not in objects. */
"use strict";
const { nameKey } = require("./cards-loader.cjs");

const LANGS = new Set(["en", "pt", "es", "fr", "de", "it", "ja", "ru", "ko", "zhs", "zht"]),
  // The languages of the site. The others are read when somebody has a deck in them.
  WARMED = ["en", "pt", "es", "fr", "de", "it", "ja", "ru"];
const TOKEN = 2, // the `extra` of a token, an emblem and the like
  ORACLE = 16, // bytes of an oracle id
  STEP = 1000; // rows read before the server answers whoever is waiting

function createCardNames(db) {
  const books = new Map(),
    grouped = db.prepare("SELECT oracle, COUNT(*) AS n FROM cards WHERE oracle IS NOT NULL GROUP BY oracle"),
    ofLang = db.prepare("SELECT name, kind, extra, oracle FROM names WHERE lang = ?");
  let printings = null; // oracle -> how many times it was printed

  // Both stop at each `yield`, for who reads a piece at a time.
  function* counting() {
    const counts = new Map();
    for (const { oracle, n } of grouped.iterate()) {
      counts.set(Buffer.from(oracle).toString("latin1"), n);
      if (counts.size % STEP === 0) yield;
    }
    return counts;
  }
  function* reading(lang) {
    const names = [],
      ranks = [],
      ids = [];
    for (const { name, kind, extra, oracle } of ofLang.iterate(lang)) {
      names.push(name);
      ranks.push(extra * 2 + (kind === 1 ? 1 : 0));
      ids.push(oracle);
      if (names.length % STEP === 0) yield;
    }
    const book = {
      text: names.join("\n") + "\n",
      starts: new Uint32Array(names.length),
      ranks: Uint8Array.from(ranks),
      oracles: Buffer.allocUnsafeSlow(names.length * ORACLE),
    };
    let at = 0;
    names.forEach((name, i) => {
      book.starts[i] = at;
      at += name.length + 1;
      book.oracles.set(ids[i], i * ORACLE);
    });
    return book;
  }
  function atOnce(read) {
    let step;
    do step = read.next();
    while (!step.done);
    return step.value;
  }
  function bookOf(lang) {
    printings ||= atOnce(counting());
    if (!books.has(lang)) books.set(lang, atOnce(reading(lang)));
    return books.get(lang);
  }
  // Who types in a language before its turn has it read at once.
  async function byPieces(read) {
    for (;;) {
      const { done, value } = read.next();
      if (done) return value;
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  async function warm() {
    printings ||= await byPieces(counting());
    for (const lang of WARMED) if (!books.has(lang)) books.set(lang, await byPieces(reading(lang)));
  }
  function lineAt({ starts }, position) {
    let low = 0,
      high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= position) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /* The cards that answer, closest first: the name itself, then the names that start with the
   * text, then the ones that have it further on, and among equals the most printed. `lang` is
   * the language of the name that answered. */
  function find(typed, langs, { tokens = false, limit }) {
    const wanted = nameKey(typed),
      found = new Map();
    if (!wanted) return [];
    for (const lang of new Set(["en", ...langs])) {
      if (!LANGS.has(lang)) continue;
      const book = bookOf(lang);
      let from = 0,
        at;
      while ((at = book.text.indexOf(wanted, from)) !== -1) {
        const i = lineAt(book, at),
          start = book.starts[i],
          end = i + 1 < book.starts.length ? book.starts[i + 1] : book.text.length;
        from = end;
        if (book.ranks[i] >= TOKEN * 2 !== tokens) continue;
        const closeness = at > start ? 2 : end - 1 - start === wanted.length ? 0 : 1,
          score = closeness * 8 + book.ranks[i],
          key = book.oracles.latin1Slice(i * ORACLE, (i + 1) * ORACLE),
          known = found.get(key);
        if (!known || score < known.score) found.set(key, { key, score, lang });
      }
    }
    return [...found.values()]
      .sort((a, b) => a.score - b.score || (printings.get(b.key) || 0) - (printings.get(a.key) || 0))
      .slice(0, limit)
      .map(({ key, lang }) => ({ oracle: Buffer.from(key, "latin1"), lang }));
  }
  return { find, warm };
}

module.exports = { createCardNames, LANGS };
