const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");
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

test("a replaced scan and a blurry one survive export, share link and saving", async () => {
  const S = require("../src/core/persistence.js");
  const print = (id) => ({ id, set: "abc", collector_number: "1", lang: "en" });
  const card = (extra) => ({
    name: "Beast Within",
    qty: 1,
    section: "mainboard",
    lang: "en",
    prints: [print("old"), print("sharp")],
    printIndex: 1,
    ...extra,
  });
  const swap = { from: "old", to: "sharp" };
  const deck = {
    title: "D",
    cards: [
      card({ scanSwap: swap }),
      card({ scanSoft: true, scanSoftId: "sharp" }),
      // The user picked another edition later: the replacement is over.
      card({ scanSwap: swap, printIndex: 0 }),
      card(),
    ],
    deferredEntries: [
      {
        name: "Forest",
        qty: 1,
        print: { id: "sharp", set: "abc", cn: "1" },
        custom: { scanSwap: swap, scanSoft: true },
      },
    ],
  };
  const portable = C.validatePortable(C.portableSession([deck]));
  const check = (data) => {
    const [a, b, c, d] = data.decks[0].cards;
    assert.deepEqual(a.scanSwap, swap);
    assert.equal(a.scanSoft, undefined);
    assert.equal(b.scanSoft, true);
    for (const plain of [c, d]) {
      assert.ok(!Object.hasOwn(plain, "scanSwap"));
      assert.ok(!Object.hasOwn(plain, "scanSoft"));
    }
    const [later] = data.decks[0].deferredEntries;
    assert.deepEqual(later.custom.scanSwap, swap);
    assert.equal(later.custom.scanSoft, true);
  };
  check(portable);
  // Dismissed once, the swap is not told again after the deck is saved and opened.
  const told = C.validatePortable(
    C.portableSession([{ title: "D", cards: [card({ scanSwap: { ...swap, seen: true } })] }]),
  );
  assert.deepEqual(told.decks[0].cards[0].scanSwap, { ...swap, seen: true });
  check(await S.decode(await S.encode(portable)));
  check(C.validatePortable(JSON.parse(JSON.stringify(portable))));
  const saved = S.snapshot(deck, new Map());
  assert.deepEqual(saved.cards[0].scanSwap, swap);
  assert.equal(saved.cards[0].prints[0].id, "sharp");
  assert.equal(saved.cards[1].scanSoft, true);
  assert.equal(saved.cards[1].scanSoftId, "sharp");
  for (const bad of [{ scanSwap: "x" }, { scanSwap: {} }, { scanSwap: { ...swap, seen: 1 } }, { scanSoft: 1 }]) {
    const broken = structuredClone(portable);
    Object.assign(broken.decks[0].cards[0], bad);
    assert.throws(() => C.validatePortable(broken));
  }
});
