// The back of a two-sided card in an edition of its own (`backPrint`).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const C = require("../src/core/core.js");
const H = require("../src/core/deck-history.js");
const S = require("../src/core/persistence.js");
const CustomArt = require("../src/core/custom-art.js");
const app = require("./helpers/app-source.cjs");
const cut = (from, to) => {
  const start = app.indexOf(from),
    end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return app.slice(start, end);
};
const plain = (value) => JSON.parse(JSON.stringify(value));

const print = (cn, { lang = "en", art = cn, backArt = art, ...more } = {}) => ({
  object: "card",
  id: `id-${cn}-${lang}`,
  oracle_id: "o",
  name: "Front // Back",
  layout: "transform",
  set: "fin",
  collector_number: cn,
  lang,
  frame: "2015",
  image_status: "highres_scan",
  released_at: "2025-01-01",
  card_faces: ["front", "back"].map((side, i) => ({
    name: ["Front", "Back"][i],
    type_line: "Creature",
    oracle_text: "",
    illustration_id: `${side}-${[art, backArt][i]}`,
    image_uris: {
      normal: `n/${side}/${cn}-${lang}`,
      large: `l/${side}/${cn}-${lang}`,
    },
  })),
  ...more,
});
const card = (prints, more = {}) => ({
  name: "Front",
  qty: 1,
  section: "mainboard",
  lang: "en",
  english: prints[0],
  prints,
  printIndex: 0,
  faces: prints[0].card_faces.map((face) => face.image_uris.large),
  nativeFaces: true,
  ...more,
});
const deck = (cards, more = {}) => ({
  id: "d",
  title: "D",
  selected: true,
  cards,
  deferredEntries: [],
  failedEntries: [],
  ...more,
});

// The functions of the table that build and change a card.
function table(cards = [], more = {}) {
  const ctx = vm.createContext({
    ProxyCore: C,
    CustomArt,
    CardPlaces: { viewsOf: () => [] },
    HELPER_CARDS: {},
    applyCustomArt: async (entry, faces) => faces,
    isEnglishScan: async () => false,
    // A painted face says what was painted on what.
    loadFaceImage: async (url) => url,
    bitmapToDataUrl: (url) => "data:" + url,
    releaseImage() {},
    preloadSymbols: async () => {},
    readyText: async () => {},
    readyFont: async () => {},
    resolveTranslations: async () => ({
      texts: [{ name: "Frente" }, { name: "Verso" }],
      usedMT: false,
      failed: false,
    }),
    drawTranslated: (url, { print, side }) =>
      `data:translated ${url} as ${print.collector_number} side ${side}`,
    updateCardTile() {},
    loadTrack: null,
    tellOf() {},
    renderGrid() {},
    sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
    cards,
    t: (key) => key,
    ...more,
  });
  ctx.window = ctx;
  vm.runInContext(
    cut("const TWO_IMAGE_LAYOUTS", "// State: list of") +
      cut("function faceImageUrls(", "window.CardImageRuntime") +
      cut("const TOKEN_LAYOUTS", "// Decks saved before this kept") +
      cut("function overlayableFace(", "// T or MT:") +
      cut("async function buildFaces(", '"use strict"') +
      cut("const printKey", ";") +
      ";" +
      cut("const cardRebuilds", "// Edit the texts painted"),
    ctx,
  );
  return ctx;
}

test("the back follows the front until it has an edition of its own", async () => {
  const prints = [print("1"), print("2"), print("3")],
    one = card(prints),
    page = table([one]);
  await page.choosePrinting(one, 1);
  assert.deepEqual(plain(one.faces), ["l/front/2-en", "l/back/2-en"]);
  // Marked, nothing changes on the card.
  await page.setOwnBack(one, true);
  assert.equal(one.backPrint.collector_number, "2");
  assert.deepEqual(plain(one.faces), ["l/front/2-en", "l/back/2-en"]);
  // The front changes alone, and so does the back.
  await page.choosePrinting(one, 0);
  assert.deepEqual(plain(one.faces), ["l/front/1-en", "l/back/2-en"]);
  await page.choosePrinting(one, one.printIndex, prints[2]);
  assert.deepEqual(plain(one.faces), ["l/front/1-en", "l/back/3-en"]);
  assert.equal(page.cardPreviewUrl(one, 0), "n/front/1-en");
  assert.equal(page.cardPreviewUrl(one, 1), "n/back/3-en");
  // Unmarked, it goes back to the edition of the front at once.
  await page.setOwnBack(one, false);
  assert.ok(!("backPrint" in one));
  assert.deepEqual(plain(one.faces), ["l/front/1-en", "l/back/1-en"]);
});

test("changing only the back leaves the sharper scan of the front alone", async () => {
  const prints = [print("1"), print("2")],
    swap = { from: "id-0-en", to: "id-1-en" },
    one = card(prints, { backPrint: prints[0], scanSwap: swap }),
    page = table([one]);
  await page.choosePrinting(one, 0, prints[1]);
  assert.equal(one.scanSwap, swap);
  await page.choosePrinting(one, 1);
  assert.equal(one.scanSwap, undefined);
});

test("two copies join only when both sides are the same", async () => {
  const prints = [print("1"), print("2"), print("3")],
    a = card(prints, { backPrint: prints[2] }),
    b = card(prints, { printIndex: 1 }),
    page = table([a, b]);
  assert.equal(await page.choosePrinting(b, 0), b);
  assert.equal(page.cards.length, 2);
  assert.equal(await page.choosePrinting(b, 0, prints[2]), a);
  assert.equal(a.qty, 2);
});

test("each side is translated by its own edition", async () => {
  const pt = print("1", { lang: "pt" }),
    en = print("2");
  const build = async (front, back) => {
    const entry = card([front, back], {
        lang: "pt",
        english: en,
        backPrint: back,
      }),
      page = table();
    entry.faces = await page.buildFaces(entry);
    return [plain(entry.faces), page.computeStatus(entry), entry.nativeFaces];
  };
  assert.deepEqual(await build(pt, en), [
    ["data:l/front/1-pt", "data:translated l/back/2-en as 2 side 1"],
    "overlay",
    false,
  ]);
  assert.deepEqual(await build(en, pt), [
    ["data:translated l/front/2-en as 2 side 0", "data:l/back/1-pt"],
    "overlay",
    false,
  ]);
  assert.deepEqual(await build(pt, print("3", { lang: "pt" })), [
    ["l/front/1-pt", "l/back/3-pt"],
    "localized",
    true,
  ]);
});

test("a card with one image takes nothing from it", () => {
  const { card_faces, ...split } = print("1"),
    page = table();
  split.image_uris = { large: "whole" };
  const entry = {
    lang: "en",
    english: split,
    prints: [split],
    printIndex: 0,
    faces: [],
  };
  page.normalizeImageDeck({ cards: [entry] });
  assert.deepEqual(plain(entry.faces), ["whole"]);
});

test("the mark of a low resolution counts the two sides", async () => {
  const low = print("2", { image_status: "lowres" }),
    entry = card([print("1"), low], { backPrint: low });
  await table().buildFaces(entry);
  assert.equal(entry.lowResScan, true);
});

test("a deck saved with it opens with it, and one from before as always", () => {
  const prints = [print("1"), print("2")],
    page = table(),
    open = (cards) => page.normalizeImageDeck(plain(deck(cards))).cards[0];
  assert.deepEqual(plain(open([card(prints, { backPrint: prints[1] })]).faces), [
    "l/front/1-en",
    "l/back/2-en",
  ]);
  assert.deepEqual(plain(open([card(prints)]).faces), [
    "l/front/1-en",
    "l/back/1-en",
  ]);
  // The library keeps one edition of each card, and this one beside it.
  const [kept] = S.libraryDeck(deck([card(prints, { backPrint: prints[1] })])).cards;
  assert.equal(kept.prints.length, 1);
  assert.equal(kept.backPrint.id, "id-2-en");
});

test("the full catalog arriving keeps an edition only the back has", async () => {
  const foil = print("9", { finishes: ["foil"] }),
    one = card([print("1")], { backPrint: foil, catalogPartial: true }),
    page = table([one], {
      findLocalizedBatch: async () =>
        new Map([["o", { prints: [print("0"), print("1")] }]]),
    });
  vm.runInContext(
    cut("async function completePrintCatalogs(", "async function completePrintCatalog("),
    page,
  );
  await page.completePrintCatalogs([one]);
  assert.deepEqual(
    plain(one.prints.map((p) => p.collector_number)).sort(),
    ["0", "1", "9"],
  );
  assert.equal(one.prints[one.printIndex].collector_number, "1");
});

test("files and links carry it, and the ones without it still open", () => {
  const prints = [print("1"), print("2")],
    before = C.portableSession([deck([card(prints)])]),
    after = C.portableSession([deck([card(prints, { backPrint: prints[1] })])]);
  assert.ok(!JSON.stringify(before).includes('"back"'));
  assert.ok(!("back" in C.validatePortable(before).decks[0].cards[0]));
  const [read] = C.validatePortable(plain(after)).decks[0].cards;
  assert.equal(read.print.id, "id-1-en");
  assert.deepEqual(read.back, { id: "id-2-en", set: "fin", cn: "2", lang: "en" });
  for (const back of ["x", [], { id: "x" }, { ...read.back, id: "x".repeat(101) }]) {
    const wrong = plain(after);
    wrong.decks[0].cards[0].back = back;
    assert.throws(() => C.validatePortable(wrong), /Invalid/);
  }
  // A card left out until its section is wanted remembers it too.
  const waiting = deck([], {
    deferredEntries: [{ name: "Front", qty: 1, custom: { back: read.back } }],
  });
  assert.deepEqual(
    C.validatePortable(C.portableSession([waiting])).decks[0].deferredEntries[0]
      .custom.back,
    read.back,
  );
});

test("the library and the undo of editions notice the change", () => {
  const prints = [print("1"), print("2")],
    a = card(prints),
    b = card(prints, { backPrint: prints[1] });
  assert.notEqual(S.deckSignature(deck([a])), S.deckSignature(deck([b])));
  assert.notEqual(C.cardEditSignature([a]), C.cardEditSignature([b]));
});

// Loading entries with the lookups replaced.
async function load(entries, answer) {
  const built = [],
    asked = [],
    english = print("1");
  const page = table([], {
    SCRYFALL: "",
    setStatus() {},
    yieldToUI: async () => {},
    performance,
    console: { error() {} },
    $: () => ({ value: "language" }),
    hasGoodImage: () => true,
    findLocalizedBatch: async () => new Map([["o", { prints: [english] }]]),
    fetchRetry: async (url, { body }) => {
      const ids = JSON.parse(body).identifiers.map((x) => x.id);
      asked.push(...ids);
      return answer(ids);
    },
    buildCardEntry: async (...args) => ({ custom: args[6] }),
  });
  vm.runInContext(
    cut("async function loadEntries(", "// Which token/emblem printing"),
    page,
  );
  const failed = await page.loadEntries(
    entries.map((entry) => ({ qty: 1, card: english, ...entry })),
    "en",
    false,
    built,
  );
  return { built, asked, failed };
}
test("loading a deck asks once for the editions of the backs", async () => {
  const found = async () => ({
    ok: true,
    json: async () => ({ data: [print("2"), print("3", { oracle_id: "other" })] }),
  });
  const { built, asked, failed } = await load(
    [
      { name: "A", custom: { back: { id: "id-2-en" }, forceEnglish: true } },
      { name: "B", custom: { back: { id: "id-2-en" } } },
      // Another card altogether: a link can say anything.
      { name: "C", custom: { back: { id: "id-3-en" } } },
      { name: "D" },
    ],
    found,
  );
  assert.deepEqual(asked, ["id-2-en", "id-3-en"]);
  assert.equal(failed.length, 0);
  assert.deepEqual(
    built.map(({ custom }) => custom.backPrint?.id),
    ["id-2-en", "id-2-en", undefined, undefined],
  );
  assert.ok(built.every(({ custom }) => !("back" in custom)));
  assert.equal(built[0].custom.forceEnglish, true);
});
test("without an answer only the cards that need one are left to try again", async () => {
  const { built, failed } = await load(
    [{ name: "A", custom: { back: { id: "id-2-en" } } }, { name: "D" }],
    async () => ({ ok: false, status: 503 }),
  );
  assert.deepEqual(plain(failed.map((e) => e.name)), ["A"]);
  assert.deepEqual(plain(built.map((e) => e.name)), ["D"]);
});

test("the history tells a change of the back and takes it back", () => {
  const prints = [print("1"), print("2"), print("3")],
    one = card(prints),
    mine = deck([one]);
  H.record(mine, { at: 1 });
  one.backPrint = prints[0]; // marked, with nothing chosen yet
  assert.equal(H.record(mine, { at: 2 }), false);
  one.backPrint = prints[1];
  assert.equal(H.record(mine, { at: 3 }), true);
  const [event] = H.view(plain(mine.history)),
    [change] = event.changes;
  assert.equal(change.kind, "printing");
  assert.equal(change.canUndo, true);
  assert.equal(change.was.back, undefined);
  assert.equal(change.now.id, change.was.id);
  assert.deepEqual(change.now.back, { id: "id-2-en", set: "fin", cn: "2" });
  const back = H.planUndo(mine, event.id, change.key);
  assert.equal(back.qty.get(one), 0);
  assert.equal(back.load[0].print.id, "id-1-en");
  assert.equal(back.load[0].custom, undefined);
  // And the other way: from a plain card to the one with its own back.
  one.backPrint = undefined;
  H.record(mine, { at: 4, type: "undo" });
  const again = H.planRestore(mine, event.id);
  assert.equal(again.load[0].custom.back.id, "id-2-en");
  // The card as it was needs nothing.
  one.backPrint = prints[1];
  assert.equal(H.planRestore(mine, event.id).load.length, 0);
});
test("an update of the list changes the front and keeps the back", () => {
  const prints = [print("1"), print("2"), print("3")],
    mine = deck([card(prints, { backPrint: prints[1] })]),
    from = (cn) => [
      { name: "Front", qty: 1, section: "mainboard", print: { set: "fin", cn } },
    ];
  const plan = H.planUpdate(mine, from("1"), from("3"));
  assert.equal(plan.load[0].print.cn, "3");
  assert.equal(plan.load[0].custom.back.id, "id-2-en");
});
test("another back is another card on paper", () => {
  const prints = [print("1"), print("2")],
    one = card(prints),
    mine = deck([one]);
  H.record(mine, { at: 1 });
  H.printed(mine, H.missing([mine]), { at: 2, sheets: 1 });
  assert.equal(H.missing([mine]).cards, 0);
  one.backPrint = prints[0];
  assert.equal(H.missing([mine]).cards, 0);
  one.backPrint = prints[1];
  assert.equal(H.missing([mine]).cards, 1);
});

test("editions are grouped by the side in view", () => {
  const prints = [
      print("1", { art: "a", backArt: "x" }),
      print("2", { art: "a", backArt: "y" }),
      print("3", { art: "b", backArt: "y" }),
    ],
    groups = (side) =>
      C.groupPrintingsByArt(prints, -1, side).map((group) => group.indices);
  assert.deepEqual(groups(0), [[0, 1], [2]]);
  assert.deepEqual(groups(1), [[0], [1, 2]]);
  assert.equal(groups(null).length, 3, "a sharper scan has to match on both");
  prints[1].card_faces[1].watermark = "azorius";
  assert.equal(C.groupPrintingsByFrame(prints, [0, 1], 0).length, 1);
  assert.equal(C.groupPrintingsByFrame(prints, [0, 1], 1).length, 2);
});

test("the list of editions is the one of the side in view", () => {
  const prints = [print("1"), print("2"), print("3")],
    one = card(prints, { backPrint: prints[1] }),
    other = card(prints, { printIndex: 2, backPrint: prints[1] }),
    page = table([one, other], { predictStatus: () => "localized" });
  vm.runInContext(
    cut("const thumbUrl", "function createPickerImageLoader(") +
      cut("const printingLabel", "// The edition a group shows") +
      cut("function printingChoices(", "function makeTile("),
    page,
  );
  const front = page.printingChoices(one, 0),
    back = page.printingChoices(one, 1);
  assert.equal(front.items[2].thumb, "n/front/3-en");
  assert.equal(back.items[2].thumb, "n/back/3-en");
  assert.deepEqual([front.selected, back.selected], [0, 1]);
  // Picking the front of the other copy would join them; its back would not.
  assert.deepEqual(plain(front.items.map((item) => item.taken)), [false, false, true]);
  assert.deepEqual(plain(back.items.map((item) => item.taken)), [false, false, false]);
  // Without its own, the back is the edition of the front.
  assert.equal(page.printingChoices(card(prints), 1).selected, 0);
});

test("the text printed on each side is read from its own edition", () => {
  const prints = [print("1"), print("2")];
  prints[1].card_faces[1].flavor_text = "Only on the back of 2";
  const page = table([], {
    nameOnSide: () => "",
    aliasOn: () => null,
    CardSymbols: { tapOf: () => null },
  });
  vm.runInContext(cut("function printedTextOf(", "// What the text box says"), page);
  const entry = card(prints);
  assert.equal(page.printedTextOf(entry, 1).flavor, "");
  entry.backPrint = prints[1];
  assert.equal(page.printedTextOf(entry, 1).flavor, "Only on the back of 2");
  assert.equal(page.printedTextOf(entry, 0).flavor, "");
});
