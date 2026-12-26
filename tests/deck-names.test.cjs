const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");
test("duplicate imports get the first available numbered title without changing existing decks", () => {
  const decks = [
    { title: "Endless Punishment" },
    { title: "Endless Punishment (1)" },
  ];
  assert.equal(
    C.uniqueDeckTitle("Endless Punishment", decks),
    "Endless Punishment (2)",
  );
  assert.equal(
    C.uniqueDeckTitle("Endless Punishment (1)", decks),
    "Endless Punishment (2)",
  );
  assert.equal(
    C.uniqueDeckTitle("endless punishment", decks),
    "endless punishment (2)",
  );
  assert.equal(C.uniqueDeckTitle("New deck", decks), "New deck");
  assert.equal(
    C.uniqueDeckTitle("Endless Punishment", [
      decks[0],
      { title: "Endless Punishment (3)" },
    ]),
    "Endless Punishment (1)",
  );
  assert.deepEqual(decks, [
    { title: "Endless Punishment" },
    { title: "Endless Punishment (1)" },
  ]);
  const long = "a".repeat(200);
  assert.ok(C.uniqueDeckTitle(long, [{ title: long }]).length <= 200);
});
test("copy counts separate deck cards, individual cards and tokens without double-counting", () => {
  const card = (qty, section = "mainboard") => ({
    qty,
    section,
    faces: ["f"],
    english: { type_line: "Creature" },
  });
  const ds = [
    { id: "a", cards: [card(100), card(10, "tokens")] },
    { id: "b", isCustom: true, cards: [card(3), card(2, "tokens")] },
  ];
  assert.deepEqual(C.copyCounts(ds), {
    deckCards: 100,
    individualCards: 3,
    tokens: 12,
    total: 115,
  });
  assert.deepEqual(C.printingSummary(ds, { tokens: true }).counts, {
    deckCards: 100,
    individualCards: 3,
    tokens: 12,
    total: 115,
  });
});
