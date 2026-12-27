/* The symbols a card text can have: which ones there are, where the picture of
 * each comes from, and how the tap symbol looked when a card was printed. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardSymbols = factory();
})(globalThis, function () {
  "use strict";
  const COLORS = ["W", "U", "B", "R", "G"],
    // As the halves are printed, not in alphabetical order.
    PAIRS = "W/U W/B U/B U/R B/R B/G R/G R/W G/W G/U".split(" ");
  const upTo = (last) => Array.from({ length: last + 1 }, (_, n) => String(n));

  // What the picker offers: the usual ones first, then the rest in groups.
  const USUAL = ["T", ...COLORS, "C", "1", "2", "3", "X"];
  const GROUPS = [
    [...upTo(16).filter((n) => !USUAL.includes(n)), "20"],
    PAIRS,
    COLORS.map((color) => `2/${color}`),
    COLORS.map((color) => `C/${color}`),
    ["H", ...COLORS.map((color) => `${color}/P`), ...PAIRS.map((pair) => `${pair}/P`)],
    ["Q", "S", "E", "P", "PW", "CHAOS", "TK", "A"],
  ];
  // These only show when they are already in a text.
  const RARE = "17 18 19 100 1000000 Y Z ½ ∞ HW HR C/P L D".split(" ");

  // Black drawings without a disc behind them.
  const BARE = new Set(["H", "P", "PW", "CHAOS", "TK"]);

  const keyOf = (code) => code.toUpperCase().replaceAll("/", "");
  const known = new Map([...USUAL, ...GROUPS.flat(), ...RARE].map((code) => [keyOf(code), code]));
  // The way a symbol is written, also when typed as {t} or {gw}; null when
  // there is no such thing.
  const named = (code) =>
    known.get(keyOf(code)) || known.get(keyOf(code.split("/").reverse().join("/"))) || null;

  // A text as pieces of { text } and { symbol }.
  function split(text) {
    const found = [];
    for (const part of text.split(/(\{[^{}\s]{1,8}\})/)) {
      const code = part.startsWith("{") && part.endsWith("}") ? named(part.slice(1, -1)) : null;
      if (code) found.push({ symbol: code });
      else if (part) found.push({ text: part });
    }
    return found;
  }

  /* ---- The tap symbol ---- */

  const drawn = (inside) =>
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#cac5c0"/>${inside}</svg>`,
    );
  const OLD_TAP = {
    // A letter lying down.
    letter: drawn(
      '<path transform="rotate(40 50 50)" fill="#0d0f0f" d="M25 18h50l2 17h-4q-2-11-11-11h-7v48q0 6 8 6v4H37v-4q8 0 8-6V24h-7q-9 0-11 11h-4z"/>',
    ),
    // A turned card with an arrow on it.
    card: drawn(
      '<rect x="21" y="13" width="58" height="74" rx="5" transform="rotate(42 50 50)" fill="#0d0f0f"/><path transform="translate(10.7 9.5) scale(.74)" fill="#fff" d="M85.332 58.918h-36.004l13.185-9.383c-4.898-3.887-10.566-5.828-16.984-5.828-3.211 0-5.414.613-6.59 1.836-1.184 1.227-1.777 3.445-1.777 6.654 0 8.873 4.563 18.34 13.691 28.396l-10.391 10.521c-12.09-14.705-18.129-27.844-18.129-39.424 0-6.928 2.086-12.447 6.27-16.545 4.18-4.098 9.746-6.148 16.668-6.148 8.453 0 17.664 3.215 27.641 9.635l7.728-13.182z"/>',
    ),
  };
  // Until early 1995 it was a T, in English; until the middle of 2003 a card.
  const tapOf = ({ released_at: released, lang = "en", set } = {}) =>
    !released || released >= "2003-07-28"
      ? "now"
      : released < "1995-04-01" && lang === "en" && set !== "fbb"
        ? "letter"
        : "card";

  const pictureOf = (code, tap = "now") =>
    (code === "T" && OLD_TAP[tap]) ||
    `https://svgs.scryfall.io/card-symbols/${encodeURIComponent(keyOf(code))}.svg`;

  return { USUAL, GROUPS, BARE, keyOf, named, split, tapOf, pictureOf };
});
