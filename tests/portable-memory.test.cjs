const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../core.js");
test("portable JSON excludes runtime images, unused print pools and internal history while preserving user choices", () => {
  const heavy = {
    id: "selected",
    set: "dsc",
    collector_number: "25",
    lang: "en",
    image_uris: { large: "runtime-image-only" },
    prices: { usd: "99" },
    metadata: "unused-runtime-data".repeat(10000),
  };
  const card = {
    name: "Suspended Sentence",
    qty: 3,
    section: "mainboard",
    lang: "pt",
    prints: [
      heavy,
      ...Array.from({ length: 120 }, (_, i) => ({
        ...heavy,
        id: "unused-" + i,
      })),
    ],
    printIndex: 0,
    faces: ["data:image/jpeg;base64," + "A".repeat(100000)],
    english: heavy,
    _pending: Promise.resolve(),
    nativeFaces: true,
    printExcluded: true,
    overlayTexts: [
      { name: "Texto meu", type: "Feitiço", text: "Personalização salva" },
    ],
    forceEnglish: false,
    useOriginalImage: true,
  };
  const deck = {
    title: "Amigos",
    selected: true,
    isCustom: true,
    printOptions: {
      lands: "none",
      tokens: true,
      sideboard: false,
      maybeboard: false,
    },
    loadedSections: { tokens: true },
    cards: [card],
    history: ["unused-runtime-data"],
  };
  const out = C.validatePortable(
      C.portableSession([deck], { paper: "a3", size: "card" }),
    ),
    json = JSON.stringify(out);
  assert.ok(Buffer.byteLength(json) < 3000);
  for (const value of [
    "data:image/",
    "runtime-image-only",
    "unused-runtime-data",
    "unused-119",
    "_pending",
    "nativeFaces",
    "image_uris",
    "prices",
  ])
    assert.ok(!json.includes(value), value + " leaked");
  assert.equal(out.decks[0].cards[0].print.id, "selected");
  assert.equal(out.decks[0].cards[0].qty, 3);
  assert.equal(
    out.decks[0].cards[0].overlayTexts[0].text,
    "Personalização salva",
  );
  assert.equal(out.decks[0].cards[0].printExcluded, true);
  assert.deepEqual(out.decks[0].printOptions, deck.printOptions);
});
