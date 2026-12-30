const test = require("node:test");
const assert = require("node:assert/strict");
const {
  detectImport,
  asCardLines,
  withoutLine,
} = require("../src/core/import-detect.js");

test("one or several deck links, with or without the scheme", () => {
  const one = detectImport("archidekt.com/decks/123/name");
  assert.equal(one.kind, "links");
  assert.deepEqual(one.links, ["https://archidekt.com/decks/123/name"]);
  const many = detectImport(
    " https://cubecobra.com/cube/list/abc \n\nhttps://www.mtgtop8.com/event?e=1&d=2 https://archidekt.com/decks/9",
  );
  assert.equal(many.links.length, 3);
});

test("Moxfield and unknown links are set apart", () => {
  const found = detectImport(
    "https://moxfield.com/decks/abc\nhttps://archidekt.com/decks/1\nhttps://example.com/x",
  );
  assert.equal(found.kind, "links");
  assert.deepEqual(found.moxfield, ["https://moxfield.com/decks/abc"]);
  assert.deepEqual(found.unsupported, ["https://example.com/x"]);
  assert.equal(found.links.length, 1);
});

test("a pasted list counts copies and reports lines without a quantity", () => {
  const found = detectImport(
    "Commander\n1 Valgavoth (DSC) 6\n\nDeck\n4x Island\nSol Ring\nSIDEBOARD:\nSB: 2 Opt",
  );
  assert.equal(found.kind, "list");
  assert.equal(found.cards, 7);
  assert.equal(found.ignored, 1);
  assert.deepEqual(
    found.entries.map((e) => e.section),
    ["commander", "mainboard", "sideboard"],
  );
});

test("a single line of text is a precon name, unless it starts with a quantity", () => {
  assert.equal(detectImport("Riders of Rohan").kind, "name");
  assert.equal(detectImport("1 Sol Ring").kind, "list");
  assert.equal(detectImport("Sol Ring\nArcane Signet").kind, "list");
  assert.equal(detectImport("  ").kind, "empty");
});

test("a link plus cards is one deck with extras, and share links are recognised", () => {
  const found = detectImport("https://archidekt.com/decks/1\n2 Sol Ring");
  assert.equal(found.kind, "list");
  assert.equal(found.links.length, 1);
  assert.equal(found.cards, 2);
  assert.equal(detectImport("https://site.test/#d=abcDEF1234").kind, "share");
  assert.equal(detectImport("https://site.test/#share=H4sI_x").kind, "share");
});

test("plain names can become card lines", () => {
  assert.equal(
    asCardLines("Sol Ring\n2 Opt\nDeck"),
    "1 Sol Ring\n2 Opt\nDeck\n",
  );
});

test("opening a shared link leaves the rest of the field", () => {
  const link = "https://site.test/#d=abcDEF1234";
  const field = "1 Sol Ring\n" + link + "\n1 Opt";
  assert.equal(detectImport(field).share, link);
  assert.equal(withoutLine(field, link), "1 Sol Ring\n1 Opt");
  assert.equal(withoutLine(link, link), "");
});
