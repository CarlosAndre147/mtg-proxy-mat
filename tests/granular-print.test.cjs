const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");
const card = (name, qty, section = "mainboard", type = "Creature") => ({
  name,
  qty,
  section,
  english: { type_line: type },
  faces: ["front"],
  prints: [{ id: name, set: "abc", collector_number: "1", lang: "en" }],
  printIndex: 0,
});
const decks = () => [
  {
    id: "a",
    title: "A",
    printOptions: {
      lands: "none",
      tokens: true,
      sideboard: false,
      maybeboard: false,
    },
    cards: [
      card("A spell", 7),
      card("A basic", 4, "mainboard", "Basic Land"),
      card("A token", 2, "tokens"),
      card("A side", 3, "sideboard"),
      card("A maybe", 1, "maybeboard"),
      { ...card("Excluded", 10), printExcluded: true },
    ],
  },
  {
    id: "b",
    title: "B",
    printOptions: {
      lands: "all",
      tokens: false,
      sideboard: true,
      maybeboard: true,
    },
    cards: [
      card("B spell", 2),
      card("B basic", 4, "mainboard", "Basic Land"),
      card("B token", 2, "tokens"),
      card("B side", 3, "sideboard"),
      card("B maybe", 1, "maybeboard"),
    ],
  },
];

test("deck settings override global filters independently and exclusions retain source entries", () => {
  const ds = decks(),
    before = JSON.stringify(ds);
  assert.deepEqual(
    C.printableCards(ds, { lands: "no-basic", tokens: false }).map(
      (x) => x.card.name,
    ),
    ["A spell", "A token", "B spell", "B basic", "B side", "B maybe"],
  );
  assert.equal(C.buildPages(ds).flat().length, 19);
  assert.equal(JSON.stringify(ds), before);
  assert.deepEqual(C.effectivePrintOptions({}, {}), {
    lands: "all",
    tokens: false,
    sideboard: true,
    maybeboard: true,
  });
  assert.deepEqual(
    C.effectivePrintOptions(
      { printOptions: { tokens: true } },
      { lands: "none", sideboard: false },
    ),
    { lands: "none", tokens: true, sideboard: false, maybeboard: true },
  );
});

test("category totals and sheet costs use the exact printable copies", () => {
  const ds = decks(),
    result = C.printingSummary(ds);
  assert.deepEqual(
    result.decks.map((d) => [d.cards, d.slots, d.standaloneSheets]),
    [
      [9, 9, 1],
      [10, 10, 2],
    ],
  );
  assert.equal(result.sheets, 3);
  assert.deepEqual(
    result.categories.map((c) => [c.key, c.included, c.excluded]),
    [
      ["main", 9, 10],
      ["basicLands", 4, 4],
      ["sideboard", 3, 3],
      ["maybeboard", 1, 1],
      ["tokens", 2, 2],
    ],
  );
  assert.equal(
    C.printCategories(ds[0]).reduce((n, c) => n + c.included, 0),
    9,
  );
  assert.deepEqual(C.printCostComparison(ds, {}, { a4: 2, a3: 3 }), {
    best: "tie",
    savingsCents: 0,
    a4: { sheets: 3, unitCents: 200, totalCents: 600 },
    a3: { sheets: 2, unitCents: 300, totalCents: 600 },
  });
  assert.equal(
    C.cardCategory(card("Reserve land", 1, "sideboard", "Basic Land")),
    "sideboard",
  );
  assert.equal(
    C.cardCategory({ name: "Deferred", card: { type_line: "Land" } }),
    "otherLands",
  );
  assert.equal(C.cardCategory({ name: "Unknown" }), "unresolved");
});

test("portable round trip preserves partial deck settings and loaded/deferred exclusions only", () => {
  const ds = decks();
  ds[0].printOptions.internal = "omit";
  ds[0].loadedSections = {
    tokens: true,
    sideboard: false,
    maybeboard: true,
    internal: "omit",
  };
  ds[0].deferredEntries = [
    { name: "Deferred", qty: 1, printExcluded: false, internal: "omit" },
  ];
  const clean = C.validatePortable(C.portableSession(ds));
  assert.deepEqual(clean.decks[0].printOptions, {
    lands: "none",
    tokens: true,
    sideboard: false,
    maybeboard: false,
  });
  assert.equal(clean.decks[0].cards[5].printExcluded, true);
  assert.equal(clean.decks[0].deferredEntries[0].printExcluded, false);
  assert.deepEqual(clean.decks[0].loadedSections, {
    tokens: true,
    sideboard: false,
    maybeboard: true,
  });
  assert.equal(JSON.stringify(clean).includes("internal"), false);
  const legacy = C.validatePortable({
    version: 1,
    decks: [{ title: "Old", cards: [] }],
  });
  assert.equal(Object.hasOwn(legacy.decks[0], "printOptions"), false);
});

test("portable validation rejects malformed granular settings and exclusion types", () => {
  const valid = C.portableSession(decks());
  for (const value of [
    null,
    [],
    "all",
    { lands: "basics" },
    { lands: null },
    { tokens: "false" },
    { sideboard: 1 },
    { maybeboard: null },
  ]) {
    const data = structuredClone(valid);
    data.decks[0].printOptions = value;
    assert.throws(
      () => C.validatePortable(data),
      undefined,
      JSON.stringify(value),
    );
  }
  for (const value of ["true", 1, null]) {
    const data = structuredClone(valid);
    data.decks[0].cards[0].printExcluded = value;
    assert.throws(() => C.validatePortable(data));
    delete data.decks[0].cards[0].printExcluded;
    data.decks[0].deferredEntries = [
      { name: "D", qty: 1, printExcluded: value },
    ];
    assert.throws(() => C.validatePortable(data));
  }
  for (const value of [
    null,
    [],
    "all",
    { tokens: "false" },
    { sideboard: 1 },
    { maybeboard: null },
  ]) {
    const data = structuredClone(valid);
    data.decks[0].loadedSections = value;
    assert.throws(() => C.validatePortable(data));
  }
});

test("custom card set identity round trips without leaking deck internals", () => {
  for (const isCustom of [true, false]) {
    const ds = [
      {
        title: "Custom cards",
        cards: [card("Custom", 3)],
        isCustom,
        internal: "secret",
      },
    ];
    const clean = C.validatePortable(C.portableSession(ds));
    assert.equal(clean.decks[0].isCustom, isCustom);
    assert.equal(Object.hasOwn(clean.decks[0], "internal"), false);
  }
  const old = C.validatePortable({
    version: 1,
    decks: [{ title: "Old", cards: [] }],
  });
  assert.equal(Object.hasOwn(old.decks[0], "isCustom"), false);
  for (const isCustom of [null, 1, "true", {}])
    assert.throws(() =>
      C.validatePortable({
        version: 1,
        decks: [{ title: "Bad", cards: [], isCustom }],
      }),
    );
});

test("partial deck options retain legacy fallback through portable data and DFC costs", () => {
  const ds = [
    {
      id: "partial",
      title: "Partial",
      printOptions: { lands: "no-basic" },
      cards: [
        { ...card("DFC", 4), faces: ["front", "back"] },
        card("Basic", 5, "mainboard", "Basic Land"),
        card("Nonbasic", 2, "mainboard", "Land"),
        card("Token", 1, "tokens"),
        card("Side", 1, "sideboard"),
      ],
    },
  ];
  assert.deepEqual(
    C.validatePortable(C.portableSession(ds)).decks[0].printOptions,
    { lands: "no-basic" },
  );
  const summary = C.printingSummary(ds, { tokens: true, dfc: "both" });
  assert.deepEqual(
    summary.decks.map((d) => [d.cards, d.slots, d.standaloneSheets]),
    [[8, 12, 2]],
  );
  assert.deepEqual(
    summary.categories.map((c) => [c.key, c.included, c.excluded]),
    [
      ["main", 4, 0],
      ["basicLands", 0, 5],
      ["otherLands", 2, 0],
      ["sideboard", 1, 0],
      ["tokens", 1, 0],
    ],
  );
  const costs = C.printCostComparison(
    ds,
    { tokens: true, dfc: "both" },
    { a4: 2.25, a3: 3 },
  );
  assert.deepEqual(costs.a4, { sheets: 2, unitCents: 225, totalCents: 450 });
  assert.deepEqual(costs.a3, { sheets: 1, unitCents: 300, totalCents: 300 });
});
