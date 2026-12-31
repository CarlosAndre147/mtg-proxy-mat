/* Which cards have the typed text in their name. The names of a language are one text in
 * memory, read out of cards.db the first time somebody types in that language: looking for
 * a piece of a name in the table itself takes a hundred times longer. */
"use strict";
const { nameKey } = require("./cards-loader.cjs");

const LANGS = new Set(["en", "pt", "es", "fr", "de", "it", "ja", "ru", "ko", "zhs", "zht"]);
const TOKEN = 2; // the `extra` of a token, an emblem and the like

function createCardNames(db) {
  const books = new Map();
  let printings = null; // oracle -> how many times it was printed

  function bookOf(lang) {
    if (books.has(lang)) return books.get(lang);
    printings ||= new Map(
      db
        .prepare("SELECT oracle, COUNT(*) AS n FROM cards WHERE oracle IS NOT NULL GROUP BY oracle")
        .all()
        .map(({ oracle, n }) => [Buffer.from(oracle).toString("latin1"), n]),
    );
    const rows = db.prepare("SELECT name, kind, extra, oracle FROM names WHERE lang = ?").all(lang),
      starts = new Uint32Array(rows.length),
      ranks = new Uint8Array(rows.length),
      oracles = rows.map(({ oracle }) => Buffer.from(oracle).toString("latin1"));
    let at = 0;
    rows.forEach(({ name, kind, extra }, i) => {
      starts[i] = at;
      ranks[i] = extra * 2 + (kind === 1 ? 1 : 0);
      at += name.length + 1;
    });
    const book = { text: rows.map(({ name }) => name).join("\n") + "\n", starts, ranks, oracles };
    books.set(lang, book);
    return book;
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
          key = book.oracles[i],
          known = found.get(key);
        if (!known || score < known.score) found.set(key, { key, score, lang });
      }
    }
    return [...found.values()]
      .sort((a, b) => a.score - b.score || (printings.get(b.key) || 0) - (printings.get(a.key) || 0))
      .slice(0, limit)
      .map(({ key, lang }) => ({ oracle: Buffer.from(key, "latin1"), lang }));
  }
  return { find };
}

module.exports = { createCardNames, LANGS };
