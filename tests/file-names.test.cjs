const test = require("node:test");
const assert = require("node:assert/strict");
const { fileName } = require("../src/core/core.js");

test("a file keeps the name of the deck in any alphabet", () => {
  assert.equal(fileName("World Shaper - proxies A4", "pdf"), "World Shaper - proxies A4.pdf");
  assert.equal(fileName("Coração de Aço", "json"), "Coração de Aço.json");
  assert.equal(fileName("赤単アグロ - プロキシ A4", "pdf"), "赤単アグロ - プロキシ A4.pdf");
  assert.equal(fileName("Колода +2 - прокси A3", "pdf"), "Колода +2 - прокси A3.pdf");
});

test("what a system refuses in a name does not reach it", () => {
  assert.equal(fileName('A/B\\C: "D" <E>|F?*', "pdf"), "A B C D E F.pdf");
  assert.equal(fileName("../../etc", "json"), "etc.json");
  assert.equal(fileName("one\ntwo\u202Efdp", "json"), "one two fdp.json");
  assert.equal(fileName(" .  ", "json"), "deck.json");
  assert.equal(fileName("CON", "json"), "CON_.json");
  assert.equal(fileName("end. ", "pdf"), "end.pdf");
  assert.equal([...fileName("🐉".repeat(300), "pdf")].length, 114);
});
