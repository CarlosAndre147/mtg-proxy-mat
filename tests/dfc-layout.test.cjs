const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../src/core/core.js");
const dfc = (qty = 1) => ({
  name: "Joshua",
  qty,
  section: "mainboard",
  faces: ["front", "back"],
  english: { type_line: "Creature" },
});
const deck = (cards) => ({ id: "d", title: "D", selected: true, cards });
test("DFC faces stay beside each other on every A4 row and page", () => {
  const pages = C.buildPages([deck([dfc(4)])], { paper: "a4" });
  assert.equal(pages.length, 2);
  for (const page of pages)
    for (let i = 0; i < page.length; i += 2) {
      const a = page[i],
        b = page[i + 1];
      assert.equal(a.url, "front");
      assert.equal(b.url, "back");
      assert.equal(b.position, a.position + 1);
      assert.equal(Math.floor(a.position / 3), Math.floor(b.position / 3));
    }
  const summary = C.printingSummary([deck([dfc(4)])], { paper: "a4" });
  assert.equal(summary.sheets, 2);
  assert.equal(summary.decks[0].standaloneSheets, 2);
  assert.equal(summary.decks[0].slots, 8);
  const cost = C.printCostComparison([deck([dfc(4)])], {}, { a4: 2, a3: 3 });
  assert.equal(cost.a4.sheets, 2);
  assert.equal(cost.a3.sheets, 1);
  assert.equal(cost.a4.totalCents, 400);
  assert.equal(cost.best, "a3");
});
test("later single-face cards in the same deck fill gaps without splitting DFC pairs", () => {
  const single = {
    name: "Single",
    qty: 3,
    section: "mainboard",
    faces: ["single"],
    english: { type_line: "Artifact" },
  };
  const pages = C.buildPages([deck([dfc(3), single])]);
  assert.equal(pages.length, 1);
  assert.deepEqual(
    pages[0].map((s) => s.position),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    pages[0].map((s) => s.url),
    [
      "front",
      "back",
      "single",
      "front",
      "back",
      "single",
      "front",
      "back",
      "single",
    ],
  );
});
test("front-only remains explicit and preserves copy counts", () => {
  const decks = [deck([dfc(4)])];
  assert.equal(C.buildPages(decks, { dfc: "front" }).flat().length, 4);
  assert.equal(C.printingSummary(decks, { dfc: "front" }).sheets, 1);
  assert.equal(C.printingSummary(decks).counts.total, 4);
});
