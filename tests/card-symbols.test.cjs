const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  CardSymbols = require("../src/core/card-symbols.js"),
  CardText = require("../src/core/card-text.js");

test("a symbol is found however it was typed", () => {
  for (const [typed, code] of [
    ["t", "T"],
    ["W/u", "W/U"],
    ["u/w", "W/U"],
    ["gw", "G/W"],
    ["2/r", "2/R"],
    ["b/g/p", "B/G/P"],
    ["chaos", "CHAOS"],
  ])
    assert.equal(CardSymbols.named(typed), code);
  assert.equal(CardSymbols.named("foo"), null);
});

test("splitting a text keeps every letter of it", () => {
  const text = "{2}{W/U}, {T}: Draw {foo} {\nand {G}.",
    pieces = CardSymbols.split(text);
  assert.deepEqual(
    pieces.filter((piece) => piece.symbol).map((piece) => piece.symbol),
    ["2", "W/U", "T", "G"],
  );
  assert.equal(pieces.map((piece) => piece.text ?? `{${piece.symbol}}`).join(""), text);
});

test("the picker offers each symbol once", () => {
  const all = [...CardSymbols.USUAL, ...CardSymbols.GROUPS.flat()];
  assert.equal(new Set(all).size, all.length);
  for (const code of all) assert.equal(CardSymbols.named(code), code);
});

test("the tap symbol is the one of the year of the card", () => {
  const of = (released_at, lang, set) => CardSymbols.tapOf({ released_at, lang, set });
  assert.equal(of("1994-06-01", "en", "leg"), "letter");
  assert.equal(of("1994-04-11", "fr", "fbb"), "card");
  assert.equal(of("2001-04-11", "en", "7ed"), "card");
  assert.equal(of("2003-07-28", "en", "8ed"), "now");
  assert.equal(CardSymbols.tapOf(), "now");
  assert.match(CardSymbols.pictureOf("T", "card"), /^data:image/);
  assert.match(CardSymbols.pictureOf("W/U"), /\/WU\.svg$/);
});

test("on the card an unknown code stays as it was written", () => {
  assert.deepEqual(CardText.pieces("{t}: {foo}"), [
    { symbol: "T", italic: false },
    { text: ": ", italic: false },
    { text: "{foo}", italic: false },
  ]);
});
