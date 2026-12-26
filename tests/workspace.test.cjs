const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../src/core/core.js");
test("defers lands before print/image lookup while keeping original entries", () => {
  const entries = [
    { name: "Sol Ring", qty: 1, section: "mainboard" },
    { name: "Mountain", qty: 8, section: "mainboard" },
    { name: "Bala Ged Recovery", qty: 1, section: "mainboard" },
  ];
  const found = new Map([
    ["sol ring", { name: "Sol Ring", type_line: "Artifact" }],
    ["mountain", { name: "Mountain", type_line: "Basic Land — Mountain" }],
    [
      "bala ged recovery",
      {
        name: "Bala Ged Recovery // Bala Ged Sanctuary",
        type_line: "Sorcery // Land",
        card_faces: [{ type_line: "Sorcery" }, { type_line: "Land" }],
      },
    ],
  ]);
  const plan = C.planEntries(entries, found, "none");
  assert.deepEqual(
    plan.load.map((c) => c.name),
    ["Sol Ring"],
  );
  assert.deepEqual(
    plan.deferred.map((c) => c.name),
    ["Mountain", "Bala Ged Recovery"],
  );
  assert.equal(entries.length, 3);
  assert.equal(plan.deferred[0].qty, 8);
  const basic = C.planEntries(entries, found, "no-basic");
  assert.equal(basic.load.length, 2);
  assert.equal(basic.deferred.length, 1);
});
test("sideboard summary distinguishes included, excluded and failed copies", () => {
  const original = [{ name: "Duress", qty: 3, section: "sideboard" }],
    loaded = [{ name: "Duress", qty: 2, section: "sideboard" }];
  assert.deepEqual(
    C.boardSummary(original, loaded, [
      { name: "Duress", qty: 1, section: "sideboard" },
    ]),
    { found: 3, loaded: 2, excluded: 0, failed: 1 },
  );
  assert.deepEqual(C.boardSummary(original, [], []), {
    found: 3,
    loaded: 0,
    excluded: 3,
    failed: 0,
  });
});
test("per-deck sheet costs respect shared pages instead of summing rounding", () => {
  const card = {
    name: "A",
    qty: 100,
    faces: ["image"],
    english: { type_line: "Creature" },
  };
  const s = C.printingSummary(
    [
      { id: "a", title: "A", cards: [card], selected: true },
      { id: "b", title: "B", cards: [card], selected: true },
    ],
    { paper: "a4", dfc: "front" },
  );
  assert.equal(s.sheets, 23);
  assert.equal(s.decks[0].standaloneSheets, 12);
  assert.equal(s.decks[0].equivalentSheets, 100 / 9);
  assert.deepEqual(s.decks[1].pageRange, [12, 23]);
  assert.equal(s.decks[1].slots, 100);
  const a3 = C.printingSummary([{ id: "a", title: "A", cards: [card] }], {
    paper: "a3",
    dfc: "duplex",
  });
  assert.equal(a3.sheets, 6);
  assert.equal(a3.pages, 12);
  assert.equal(a3.decks[0].standaloneSheets, 6);
});
test("precon token lookup matches exact set and collector number, including face names", () => {
  const refs = [
    { name: "Zombie // Spider", set: "tdsc", cn: "7", qty: 1 },
    { name: "Treasure", set: "tdsc", cn: "12", qty: 1 },
  ];
  assert.equal(
    C.tokenReference({ name: "Spider", english: { name: "Spider" } }, refs)[0]
      .cn,
    "7",
  );
  assert.equal(C.tokenReference({ name: "Treasure" }, refs)[0].set, "tdsc");
  assert.equal(C.tokenReference({ name: "Soldier" }, refs).length, 0);
});
test("deferred lands survive sharing without exporting trusted internal card data", () => {
  const data = C.portableSession([
    {
      title: "A",
      cards: [],
      deferredEntries: [
        {
          name: "Mountain",
          qty: 8,
          section: "mainboard",
          print: { set: "dsk", cn: "283" },
          lang: "en",
          card: { type_line: "Basic Land", image_uris: { large: "cached" } },
        },
      ],
    },
  ]);
  assert.equal(data.decks[0].deferredEntries[0].qty, 8);
  assert.ok(!JSON.stringify(data).includes("image_uris"));
  const clean = C.validatePortable(data);
  assert.equal(clean.decks[0].deferredEntries[0].print.cn, "283");
});
test("customized deferred lands preserve their language, exact UUID and custom text through sharing", () => {
  const original = {
    title: "A",
    cards: [],
    deferredEntries: [
      {
        name: "Island",
        qty: 3,
        section: "mainboard",
        lang: "pt",
        preferredSet: "dsk",
        print: { id: "exact-id", set: "dsk", cn: "280", lang: "en" },
        custom: {
          overlayTexts: [
            { name: "Minha ilha", type: "Terreno", text: "Meu texto" },
          ],
          forceEnglish: false,
          useOriginalImage: true,
          usedMT: false,
          untrusted: "drop",
        },
      },
    ],
  };
  const clean = C.validatePortable(C.portableSession([original]));
  const e = clean.decks[0].deferredEntries[0];
  assert.equal(e.lang, "pt");
  assert.equal(e.print.id, "exact-id");
  assert.equal(e.custom.overlayTexts[0].name, "Minha ilha");
  assert.equal(e.preferredSet, "dsk");
  assert.ok(!Object.hasOwn(e.custom, "untrusted"));
});
test("a Commander precon is recognized from its main deck despite optional source sideboard extras", () => {
  const reference = {
    name: "Example",
    cards: [
      { name: "Commander", qty: 1, section: "commander" },
      { name: "Card", qty: 99, section: "mainboard" },
    ],
  };
  const source = [
    ...reference.cards,
    { name: "Upgrade options", qty: 46, section: "sideboard" },
  ];
  assert.equal(C.matchPrecons(source, [reference]).exact.length, 1);
});
