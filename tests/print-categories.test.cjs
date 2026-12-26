const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");
const card = (name, qty, type = "Creature", section = "mainboard") => ({
  name,
  qty,
  section,
  english: { type_line: type },
  faces: ["f"],
});
test("print categories are disjoint and sum to the PDF total, including sideboard lands and tokens", () => {
  const d = {
    id: "a",
    cards: [
      card("Commander", 1, "Creature", "commander"),
      card("Spell", 59),
      card("Island", 25, "Basic Land"),
      card("Dual", 15, "Land"),
      card("Reserve land", 2, "Land", "sideboard"),
      card("Drake", 4, "Token Creature", "tokens"),
    ],
    originalEntries: [{ name: "Reserve land", qty: 2, section: "sideboard" }],
  };
  const result = C.printingSummary([d], { tokens: true });
  assert.deepEqual(
    result.categories.map((x) => [x.key, x.included, x.excluded]),
    [
      ["commander", 1, 0],
      ["main", 59, 0],
      ["basicLands", 25, 0],
      ["otherLands", 15, 0],
      ["sideboard", 2, 0],
      ["tokens", 4, 0],
    ],
  );
  assert.equal(
    result.categories.reduce((n, c) => n + c.included, 0),
    result.decks[0].cards,
  );
  assert.deepEqual(result.decks[0].categories, result.categories);
  const filtered = C.printingSummary([d], { lands: "no-basic", tokens: false });
  assert.equal(
    filtered.categories.find((c) => c.key === "basicLands").excluded,
    25,
  );
  assert.equal(filtered.categories.find((c) => c.key === "tokens").excluded, 4);
  assert.equal(
    filtered.categories.reduce((n, c) => n + c.included, 0),
    77,
  );
});
test("excluded source boards and deferred lands remain visible without double-counting failed boards", () => {
  const d = {
    id: "a",
    cards: [card("Spell", 64)],
    deferredEntries: [
      {
        name: "Island",
        qty: 36,
        section: "mainboard",
        card: { type_line: "Basic Land" },
      },
    ],
    originalEntries: [
      { name: "Reserve", qty: 46, section: "sideboard" },
      { name: "Maybe", qty: 2, section: "maybeboard" },
    ],
    failedEntries: [{ name: "Reserve", qty: 3, section: "sideboard" }],
  };
  const r = C.printingSummary([d], { lands: "none" });
  assert.deepEqual(
    r.categories.map((c) => [c.key, c.included, c.excluded]),
    [
      ["main", 64, 0],
      ["basicLands", 0, 36],
      ["sideboard", 0, 46],
      ["maybeboard", 0, 2],
    ],
  );
  assert.equal(
    C.printingSummary([{ ...d, selected: false }], {}).categories.length,
    0,
  );
});
test("A4 versus A3 compares rounded sheet totals in cents and honors filters and duplex", () => {
  const ds = [
    {
      id: "a",
      cards: [
        card("Spell", 100),
        card("Drake", 10, "Token Creature", "tokens"),
      ],
    },
  ];
  const a = C.printCostComparison(ds, { tokens: true }, { a4: 2, a3: 3 });
  assert.deepEqual(a.a4, { sheets: 13, unitCents: 200, totalCents: 2600 });
  assert.deepEqual(a.a3, { sheets: 7, unitCents: 300, totalCents: 2100 });
  assert.equal(a.best, "a3");
  assert.equal(a.savingsCents, 500);
  const b = C.printCostComparison(
    ds,
    { tokens: false, dfc: "duplex" },
    { a4: 1.5, a3: 3.1 },
  );
  assert.equal(b.a4.sheets, 12);
  assert.equal(b.a3.sheets, 6);
  assert.equal(b.best, "a4");
  const tie = C.printCostComparison(
    [{ id: "a", cards: [card("One", 1)] }],
    {},
    { a4: 0, a3: 0 },
  );
  assert.equal(tie.best, "tie");
  for (const prices of [
    {},
    { a4: 2 },
    { a4: -1, a3: 3 },
    { a4: NaN, a3: Infinity },
  ])
    assert.equal(C.printCostComparison(ds, {}, prices).best, null);
  assert.equal(C.printCostComparison([], {}, { a4: 2, a3: 3 }).best, null);
});
