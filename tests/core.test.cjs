const { test } = require("node:test");
const assert = require("node:assert/strict");
let core = {};
try {
  core = require("../src/core/core.js");
} catch {}
const card = (name, qty = 1, type = "Creature", extra = {}) => ({
  name,
  qty,
  section: "mainboard",
  english: { name, type_line: type },
  faces: ["front"],
  ...extra,
});
const deck = (id, cards, extra = {}) => ({
  id,
  title: id,
  cards,
  selected: true,
  ...extra,
});
test("packs two 100 card decks into 23 A4 sheets with a shared boundary sheet", () => {
  const pages = core.buildPages(
    [deck("a", [card("A", 100)]), deck("b", [card("B", 100)])],
    {},
  );
  assert.equal(pages.length, 23);
  assert.deepEqual(
    pages[11].map((s) => s.deckId),
    ["a", "b", "b", "b", "b", "b", "b", "b", "b"],
  );
  assert.equal(pages[22].length, 2);
});
test("A3 on its side fits 18 full size cards and 200 cards take 12 sheets", () => {
  const pages = core.buildPages([deck("a", [card("A", 200)])], {
    paper: "a3",
    size: "card",
  });
  assert.equal(pages.length, 12);
  const l = core.layout("a3", "card");
  assert.equal(l.cols, 6);
  assert.equal(l.rows, 3);
  // The same border as on A4, where the ruler and the cut marks go.
  assert.equal(l.marginY, core.layout("a4", "card").marginY);
  assert.equal(l.w, 420);
  assert.equal(l.h, 297);
});
test("selection and order determine PDF ownership, never merging equal names", () => {
  const pages = core.buildPages(
    [
      deck("b", [card("Same", 2)]),
      deck("ignored", [card("X", 100)], { selected: false }),
      deck("a", [card("Same")]),
    ],
    {},
  );
  assert.deepEqual(
    pages[0].map((s) => s.deckId),
    ["b", "b", "a"],
  );
  assert.equal(core.buildPages([], {}).length, 0);
});
test("land filters classify snow basics, Wastes and DFC land faces", () => {
  const cards = [
    card("Snow", 2, "Basic Snow Land — Island"),
    card("Wastes", 1, "Basic Land"),
    card("Dual", 1, "Land"),
    card("Spell", 1, "Sorcery"),
    card("DFC", 1, "Sorcery // Land", {
      english: {
        type_line: "Sorcery // Land",
        card_faces: [{ type_line: "Sorcery" }, { type_line: "Land" }],
      },
      faces: ["f", "b"],
    }),
  ];
  const ds = [deck("a", cards)];
  assert.equal(core.printableCards(ds, { lands: "no-basic" }).length, 3);
  assert.equal(core.printableCards(ds, { lands: "none" }).length, 1);
  assert.equal(core.buildPages(ds, { lands: "none" })[0].length, 1);
  assert.equal(cards.length, 5);
});
test("DFC mode determines slots and tokens are excluded unless selected", () => {
  const ds = [
    deck("a", [
      card("DFC", 2, "Creature", { faces: ["f", "b"] }),
      card("Token", 1, "Token", { section: "tokens" }),
    ]),
  ];
  assert.equal(core.buildPages(ds, { dfc: "front" })[0].length, 2);
  assert.equal(core.buildPages(ds, { dfc: "both" })[0].length, 4);
  assert.equal(core.buildPages(ds, { dfc: "duplex" })[0].length, 2);
  assert.equal(core.buildPages(ds, { tokens: true })[0].length, 5);
});
test("parses pasted printing identifiers, distinct arts, commander and mainboard after blank line", () => {
  const parsed = core.parseList(
    "Commander\n1 Valgavoth, Harrower of Souls (DSC) 4\n\nDeck\n2 Mountain (DSK) 284\n3 Mountain (DSK) 285\n\nSideboard\n1 Duress",
  );
  assert.equal(parsed[0].section, "commander");
  assert.deepEqual(parsed[1].print, { set: "dsk", cn: "284" });
  assert.equal(parsed[2].qty, 3);
  assert.equal(parsed[3].section, "sideboard");
  assert.equal(core.mergeEntries(parsed).length, 4);
});
test("merge only combines same section and printing", () => {
  const merged = core.mergeEntries([
    {
      name: "Island",
      qty: 2,
      print: { set: "dsk", cn: "280" },
      section: "mainboard",
    },
    {
      name: "Island",
      qty: 3,
      print: { set: "dsk", cn: "281" },
      section: "mainboard",
    },
    {
      name: "Island",
      qty: 1,
      print: { set: "dsk", cn: "280" },
      section: "mainboard",
    },
  ]);
  assert.deepEqual(
    merged.map((c) => c.qty),
    [3, 3],
  );
});
const reference = {
  name: "Example",
  code: "ABC",
  cards: [
    { name: "Commander", qty: 1, section: "commander", set: "abc", cn: "1" },
    { name: "Mountain", qty: 2, section: "mainboard", set: "xyz", cn: "10" },
    { name: "Mountain", qty: 3, section: "mainboard", set: "xyz", cn: "11" },
  ],
};
test("only a unique exact precon match is automatic; altered lists report differences", () => {
  const entries = [
    { name: "Commander", qty: 1, section: "commander" },
    { name: "Mountain", qty: 5, section: "mainboard" },
  ];
  assert.equal(core.matchPrecons(entries, [reference]).exact.length, 1);
  assert.equal(
    core.matchPrecons(entries, [reference, { ...reference, code: "ALT" }]).exact
      .length,
    2,
  );
  const altered = core.matchPrecons(
    [...entries, { name: "New card", qty: 1, section: "mainboard" }],
    [reference],
  );
  assert.equal(altered.exact.length, 0);
  assert.ok(
    altered.candidates[0].differences.some((d) => d.name === "New card"),
  );
});
test("precon assignments preserve total while splitting basic artwork counts", () => {
  const assignments = core.preconAssignments(
    [card("Commander"), card("Mountain", 5, "Basic Land")],
    reference,
  );
  assert.deepEqual(
    assignments.map((a) => [a.card.name, a.qty, a.set, a.cn]),
    [
      ["Commander", 1, "abc", "1"],
      ["Mountain", 2, "xyz", "10"],
      ["Mountain", 3, "xyz", "11"],
    ],
  );
});
test("preferred collection retains current print or chooses a normal matching print", () => {
  const entry = {
    printIndex: 0,
    prints: [
      { set: "old", collector_number: "1" },
      { set: "new", collector_number: "99", promo: true },
      { set: "new", collector_number: "2", promo: false },
    ],
  };
  assert.equal(core.preferredPrint(entry, "new"), 2);
  assert.equal(core.preferredPrint(entry, "missing"), -1);
  entry.printIndex = 1;
  assert.equal(core.preferredPrint(entry, "new"), 1);
});
test("portable format carries exact printing, custom texts and settings without image blobs", () => {
  const ds = [
    deck("a", [
      card("A", 2, "Creature", {
        prints: [
          { id: "print-id", set: "abc", collector_number: "2", lang: "en" },
        ],
        printIndex: 0,
        lang: "pt",
        overlayTexts: [
          { name: "Meu nome", type: "Criatura", text: "Meu texto" },
        ],
        forceEnglish: false,
        useOriginalImage: true,
        manual: true,
      }),
    ]),
  ];
  const data = core.portableSession(ds, { paper: "a3", lands: "none" });
  assert.equal(data.decks[0].cards[0].print.id, "print-id");
  assert.equal(data.decks[0].cards[0].overlayTexts[0].text, "Meu texto");
  assert.equal(data.settings.paper, "a3");
  assert.ok(!JSON.stringify(data).includes("front"));
  assert.deepEqual(core.validatePortable(data), data);
});
test("rejects untrusted imports with invalid quantities, oversized customizations or settings", () => {
  assert.throws(() =>
    core.validatePortable({
      version: 1,
      decks: [{ title: "A", cards: [{ name: "A", qty: -1 }] }],
    }),
  );
  assert.throws(() =>
    core.validatePortable({
      version: 1,
      decks: [
        {
          title: "A",
          cards: [
            { name: "A", qty: 1, overlayTexts: [{ text: "x".repeat(30000) }] },
          ],
        },
      ],
    }),
  );
  assert.throws(() => core.validatePortable({ version: 999, decks: [] }));
});
test("sheet summary counts token copies and excludes them when switched off", () => {
  const ds = [
    deck("a", [
      card("Commander", 100),
      card("Drake", 10, "Token Creature", { section: "tokens" }),
    ]),
  ];
  const included = core.printingSummary(ds, { paper: "a4", tokens: true });
  assert.equal(included.decks[0].cards, 110);
  assert.equal(included.sheets, 13);
  const excluded = core.printingSummary(ds, { paper: "a4", tokens: false });
  assert.equal(excluded.decks[0].cards, 100);
  assert.equal(excluded.sheets, 12);
});

test("double-faced cards print both faces by default and front-only stays explicit", () => {
  const decks = [
    deck("dfc-default", [
      card("Transform", 2, "Creature", { faces: ["front", "back"] }),
    ]),
  ];
  assert.deepEqual(
    core
      .buildPages(decks)
      .flat()
      .map((slot) => slot.url),
    ["front", "back", "front", "back"],
  );
  assert.equal(core.printingSummary(decks).decks[0].slots, 4);
  assert.deepEqual(
    core
      .buildPages(decks, { dfc: "front" })
      .flat()
      .map((slot) => slot.url),
    ["front", "front"],
  );
  assert.equal(core.printingSummary(decks, { dfc: "front" }).decks[0].slots, 2);
  assert.equal(core.buildPages(decks, { dfc: "duplex" }).flat().length, 2);
});
