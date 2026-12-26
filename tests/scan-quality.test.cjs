const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../src/print/scan-quality.js"), "utf8");
const app = require("./helpers/app-source.cjs");
// rebuildCard and choosePrinting: the edits a comparison may run into.
const edits =
  app.slice(
    app.indexOf("const cardRebuilds"),
    app.indexOf("// Edit the texts painted"),
  ) + ";Object.assign(globalThis, { rebuildCard, choosePrinting });";

// A picture of the card and of its text box, as the server sends them. Words
// are blocks of ink; `ink` washes them out and `tint` slopes the background.
const LINES = {
  short: [
    [4, 14, 20, 30, 33, 44],
    [4, 10, 13, 25],
  ],
  long: [
    [4, 14, 20, 30, 33, 44],
    [4, 10, 13, 25, 28, 44],
    [4, 16, 19, 40],
  ],
};
function signal({ text = "short", art = 1, ink = 160, tint = 0 } = {}) {
  const card = Array.from({ length: 24 * 34 }, (_, i) =>
    Math.round(128 + 100 * Math.sin((i * art) / 7)),
  );
  const box = Array.from(
    { length: 48 * 16 },
    (_, i) => 220 - ((i % 48) * tint) / 48,
  );
  LINES[text].forEach((line, row) => {
    for (let w = 0; w < line.length; w += 2)
      for (let x = line[w]; x < line[w + 1]; x++)
        for (const y of [3 + row * 3, 4 + row * 3])
          box[y * 48 + x] -= ink * (x % 3 ? 1 : 0.6);
  });
  return Buffer.from([
    ...card,
    ...box.map((v) => Math.max(0, Math.round(v))),
  ]).toString("base64");
}
const measure = (texto, extra = {}) => ({
  arte: 1000,
  texto,
  borrada: texto < 2900,
  sinal: signal(extra),
});

let serial = 0;
const print = (id, extra = {}) => ({
  id,
  set: "scd",
  collector_number: String(++serial),
  lang: "en",
  layout: "normal",
  illustration_id: "art",
  image_uris: { large: id + ".jpg" },
  image_status: "highres_scan",
  frame: "2015",
  border_color: "black",
  finishes: ["nonfoil"],
  released_at: "2022-12-02",
  oracle_text: "Destroy target permanent.",
  ...extra,
});
const card = (prints, extra = {}) => ({
  name: "Beast Within",
  qty: 1,
  section: "mainboard",
  english: { type_line: "Instant" },
  prints,
  printIndex: 0,
  faces: [prints[0].id + ".jpg"],
  nativeFaces: true,
  lowResScan: false,
  status: "english",
  ...extra,
});
const deckOf = (...cards) => ({
  id: "d",
  title: "D",
  cards,
  precon: { exact: [], candidates: [] },
});

// scan-quality.js with a pretend server and the app functions it calls.
function setup(measures, { pendingRounds = 0, ...globals } = {}) {
  const requests = [],
    calls = { catalogs: 0, changed: 0, tiles: [] };
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    atob,
    Uint8Array,
    ProxyCore: require("../src/core/core.js"),
    setTimeout: (fn, ms) => setTimeout(fn, ms > 60000 ? ms : ms / 1000),
    completePrintCatalogs: async (list) => {
      calls.catalogs++;
      return list;
    },
    buildFaces: async (entry) => {
      const chosen = entry.prints[entry.printIndex];
      entry.lowResScan = chosen.image_status !== "highres_scan";
      return [chosen.id + ".jpg"];
    },
    computeStatus: () => "english",
    hideStatus() {},
    cards: [],
    printKey: (chosen) => chosen.id,
    updateCardTile() {},
    fetch: async (url, { body }) => {
      assert.equal(url, "api/nitidez");
      const { ids } = JSON.parse(body);
      requests.push(ids);
      assert.ok(ids.length <= 60);
      if (requests.length <= pendingRounds)
        return Response.json({ itens: {}, pendentes: ids });
      return Response.json({
        itens: Object.fromEntries(ids.map((id) => [id, measures[id] ?? null])),
        pendentes: [],
      });
    },
    ...globals,
  });
  ctx.window = ctx;
  vm.runInContext(source, ctx);
  vm.runInContext(edits, ctx);
  ctx.refreshCardTile = (c) => calls.tiles.push(c);
  ctx.SessionUI ||= { changed: () => calls.changed++ };
  return { Q: ctx.ScanQuality, ctx, requests, calls };
}
beforeEach(() => (serial = 0));

const BLURRY = () => measure(2729),
  SHARP = (extra) => measure(4890, extra);

test("a blurry scan gives way to the sharp one of the same card", async () => {
  const c = card([print("scd"), print("lcc", { set: "lcc" })], { qty: 3 });
  const { Q, calls } = setup({
    scd: BLURRY(),
    lcc: SHARP({ ink: 200, tint: 25 }),
  });
  const seen = [];
  const result = await Q.improve(deckOf(c), { onChange: (x) => seen.push(x) });
  assert.equal(result.trocadas, 1);
  assert.equal(c.printIndex, 1);
  assert.deepEqual([...c.faces], ["lcc.jpg"]);
  assert.deepEqual({ ...c.scanSwap }, { from: "scd", to: "lcc" });
  assert.equal(c.scanSoft, undefined);
  assert.equal(c.qty, 3);
  assert.deepEqual(seen, [c], "only this card's tile is updated");
  assert.equal(calls.catalogs, 1);
});

test("different text, art, frame, language, flavor, foil or image keep the edition", async () => {
  for (const [why, other, sharp] of [
    ["printed text", {}, SHARP({ text: "long" })],
    ["picture", {}, SHARP({ art: 3 })],
    ["artwork", { illustration_id: "other" }, SHARP()],
    ["frame", { frame: "2003" }, SHARP()],
    ["border", { border_color: "borderless" }, SHARP()],
    ["language", { lang: "pt" }, SHARP()],
    ["flavor text", { flavor_text: "Rawr." }, SHARP()],
    ["foil only", { finishes: ["foil"] }, SHARP()],
    ["low resolution", { image_status: "lowres" }, SHARP()],
    ["not much sharper", {}, measure(3500)],
    ["worse artwork", {}, { ...SHARP(), arte: 500 }],
    ["no signal", {}, { ...SHARP(), sinal: "" }],
    ["no image", {}, null],
  ]) {
    const c = card([print("scd"), print("x", other)]);
    const { Q } = setup({ scd: BLURRY(), x: sharp });
    assert.equal((await Q.improve(deckOf(c))).trocadas, 0, why);
    assert.equal(c.printIndex, 0, why);
    assert.equal(c.scanSwap, undefined, why);
    assert.equal(c.scanSoft, true, why + ": blurry with nothing better");
  }
});

// Real pairs the image alone accepted: Orzhov Basilica DMC 224 and C17 268
// ("to your mana pool"), Myriad Landscape SCD 311 and ZNC 135 ("shuffle your
// library").
test("printings from opposite sides of a change of wording are not the same", () => {
  const { Q } = setup({});
  const allowed = (oracle_text, own, other, extra = {}) =>
    Q.candidatesFor(
      card([
        print("own", { oracle_text, released_at: own }),
        print("other", { oracle_text, released_at: other, ...extra }),
      ]),
    ).length === 1;
  const mana = "{T}: Add {W}{B}.",
    search = "Search your library for a basic land card, then shuffle.",
    enters = "Path of Ancestry enters tapped.",
    self = "Sacrifice this artifact: Draw a card.",
    plain = "Destroy target permanent.";
  assert.equal(allowed(mana, "2022-09-09", "2017-08-25"), false);
  assert.equal(allowed(mana, "2022-09-09", "2020-04-17"), true);
  assert.equal(allowed(search, "2022-12-02", "2020-09-25"), false);
  assert.equal(allowed(search, "2022-12-02", "2023-08-04"), true);
  assert.equal(allowed(enters, "2022-12-02", "2024-08-02"), false);
  assert.equal(allowed(enters, "2022-12-02", "2024-06-14"), true);
  assert.equal(allowed(self, "2022-12-02", "2025-02-14"), false);
  assert.equal(allowed(plain, "2022-12-02", "2026-10-02"), true);
  assert.equal(allowed("", "2022-12-02", "2026-10-02"), false);
  // The List keeps the wording of the printing it copies.
  assert.equal(
    allowed(mana, "2022-09-09", "2023-05-08", { set: "plst" }),
    false,
  );
  assert.equal(
    allowed(plain, "2022-09-09", "2023-05-08", { set: "plst" }),
    true,
  );
});

test("precons, library and custom decks, basics and cards added by hand are left alone", async () => {
  const prints = () => [print("scd"), print("lcc", { set: "lcc" })];
  const measures = { scd: BLURRY(), lcc: SHARP() };
  const basic = { english: { type_line: "Basic Land — Forest" } };
  for (const [why, deckExtra, cardExtra] of [
    ["exact precon", { precon: { exact: ["LCC"] } }],
    ["one of several precons", { precon: { exact: ["A", "B"] } }],
    ["precon editions applied", { reference: "LCC" }],
    ["precon catalog unavailable", { precon: { error: "offline" } }],
    ["never compared with precons", { precon: undefined }],
    ["library", { libraryId: "k" }],
    ["individual cards", { isCustom: true }],
    ["basic land", {}, basic],
    ["added by hand", {}, { manual: true }],
    ["already replaced", {}, { scanSwap: { from: "z", to: "scd" } }],
  ]) {
    const c = card(prints(), cardExtra),
      { Q, requests } = setup(measures);
    await Q.improve({ ...deckOf(c), ...deckExtra });
    assert.equal(c.printIndex, 0, why);
    assert.equal(c.scanSoft, undefined, why);
    assert.equal(requests.length, 0, why);
  }
});

test("a deck that joins the library while it waits is still compared", async () => {
  const c = card([print("scd"), print("lcc", { set: "lcc" })]);
  const { Q } = setup({ scd: BLURRY(), lcc: SHARP() });
  const deck = deckOf(c),
    job = Q.improve(deck);
  deck.libraryId = "just-saved";
  assert.equal((await job).trocadas, 1);
});

test("an edition picked or a removed card during the comparison wins", async () => {
  const prints = () => [
    print("scd"),
    print("lcc", { set: "lcc" }),
    print("alt", { illustration_id: "other" }),
  ];
  const measures = { scd: BLURRY(), lcc: SHARP() };
  const picked = card(prints()),
    removed = card(prints()),
    deck = deckOf(picked, removed);
  const { Q } = setup(measures, {
    completePrintCatalogs: async () => {
      picked.printIndex = 2;
      deck.cards = [picked];
    },
  });
  await Q.improve(deck);
  assert.equal(picked.printIndex, 2);
  assert.equal(picked.scanSwap, undefined);
  assert.equal(removed.printIndex, 0);
});

test("a card chosen by hand while its deck waits is never replaced", async () => {
  const other = { illustration_id: "other" };
  const measures = {
    a1: BLURRY(),
    a2: SHARP(),
    b1: BLURRY(),
    b2: measure(2729, { art: 3 }),
    b3: SHARP({ art: 3 }),
    c1: BLURRY(),
    c2: SHARP(),
  };
  const first = card([print("a1"), print("a2")]),
    chosen = card([print("b1"), print("b2", other), print("b3", other)]),
    // Went to another edition and back to where it was.
    back = card([print("c1"), print("c2")]);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let waited = false;
  const { Q, ctx } = setup(measures, {
    completePrintCatalogs: async () => {
      if (!waited) await gate;
      waited = true;
    },
  });
  const jobs = [Q.improve(deckOf(first)), Q.improve(deckOf(chosen, back))];
  await ctx.choosePrinting(chosen, 1);
  await ctx.choosePrinting(back, 1);
  await ctx.choosePrinting(back, 0);
  release();
  await Promise.all(jobs);
  assert.equal(first.prints[first.printIndex].id, "a2");
  assert.equal(chosen.prints[chosen.printIndex].id, "b2");
  assert.equal(chosen.scanSwap, undefined);
  assert.equal(back.prints[back.printIndex].id, "c1");
});

test("a text or language changed while the sharper image is built is kept", async () => {
  for (const change of [
    { overlayTexts: [{ text: "mine" }] },
    { forceEnglish: true },
  ])
    // The change may start before or after the replacement does.
    for (const early of [true, false]) {
      const c = card([print("scd"), print("lcc", { set: "lcc" })], {
        overlayTexts: [{ text: "automatic" }],
      });
      let building;
      const started = new Promise((resolve) => (building = resolve));
      const { Q, ctx } = setup(
        { scd: BLURRY(), lcc: SHARP() },
        {
          buildFaces: async (entry) => {
            const { id } = entry.prints[entry.printIndex],
              shown = entry.forceEnglish
                ? "english"
                : entry.overlayTexts[0].text;
            building();
            await new Promise((resolve) => setTimeout(resolve, 15));
            return [id + "|" + shown];
          },
        },
      );
      const edit = early ? ctx.rebuildCard(c, change) : null;
      const job = Q.improve(deckOf(c));
      await started;
      await (edit || ctx.rebuildCard(c, change));
      await job;
      const shown = change.forceEnglish ? "english" : "mine";
      assert.deepEqual([...c.faces], ["lcc|" + shown]);
      assert.equal(c.forceEnglish, change.forceEnglish);
      assert.equal(c.scanSwap.to, "lcc");
    }
});

test("an original that is another card is refused and its mark goes", async () => {
  const c = card([print("lcc", { oracle_id: "beast" })], {
    english: { type_line: "Instant", oracle_id: "beast" },
    scanSwap: { from: "stranger", to: "lcc" },
  });
  const { Q, calls } = setup(
    {},
    {
      t: (key) => key,
      fetchRetry: async () =>
        Response.json(print("stranger", { oracle_id: "another" })),
    },
  );
  await assert.rejects(Q.revert(c), /scan\.notSameCard/);
  assert.deepEqual([...c.prints.map((p) => p.id)], ["lcc"]);
  assert.deepEqual([...c.faces], ["lcc.jpg"]);
  assert.equal(c.scanSwap, undefined);
  assert.equal(calls.changed, 1);
});

test("a quantity changed while the faces are built is kept", async () => {
  const c = card([print("scd"), print("lcc", { set: "lcc" })]);
  const { Q } = setup(
    { scd: BLURRY(), lcc: SHARP() },
    {
      buildFaces: async () => {
        c.qty = 7;
        return ["lcc.jpg"];
      },
    },
  );
  await Q.improve(deckOf(c));
  assert.equal(c.printIndex, 1);
  assert.equal(c.qty, 7);
});

test("two cards that end up with the same edition stay two cards", async () => {
  const lcc = print("lcc", { set: "lcc" });
  const a = card([print("scd"), lcc], { qty: 2 }),
    b = card([print("dmc", { set: "dmc" }), lcc], { qty: 5 }),
    deck = deckOf(a, b);
  const { Q } = setup({ scd: BLURRY(), dmc: BLURRY(), lcc: SHARP() });
  await Q.improve(deck);
  assert.deepEqual(deck.cards, [a, b]);
  assert.deepEqual(
    deck.cards.map((c) => [c.prints[c.printIndex].id, c.qty, c.scanSwap.from]),
    [
      ["lcc", 2, "scd"],
      ["lcc", 5, "dmc"],
    ],
  );
});

test("among scans within 10% of the best: regular set before The List, then the newest", async () => {
  const c = card([
    print("scd"),
    print("best-list", { set: "plst", released_at: "2025-01-01" }),
    print("older", { set: "lcc", released_at: "2023-11-17" }),
    print("newer", { set: "m3c", released_at: "2024-06-14" }),
    print("newest-worse", { set: "fdc", released_at: "2025-06-01" }),
  ]);
  const { Q } = setup({
    scd: BLURRY(),
    "best-list": measure(5000),
    older: measure(4900),
    newer: measure(4600),
    "newest-worse": measure(4200),
  });
  await Q.improve(deckOf(c));
  assert.equal(c.scanSwap.to, "newer");
});

test("at most twelve printings are compared per card", () => {
  const c = card(
    Array.from({ length: 40 }, (_, i) => print("p" + i, { set: "s" + i })),
  );
  const { Q } = setup({});
  const ids = Q.candidatesFor(c).map((p) => p.id);
  assert.equal(ids.length, 12);
  assert.ok(!ids.includes("p0"));
});

test("batches of sixty, asking again for what is still pending", async () => {
  const cards = Array.from({ length: 70 }, (_, i) =>
    card([print("a" + i), print("b" + i, { set: "lcc" })]),
  );
  const measures = {};
  for (let i = 0; i < 70; i++)
    Object.assign(measures, { ["a" + i]: BLURRY(), ["b" + i]: SHARP() });
  const { Q, requests } = setup(measures, { pendingRounds: 2 });
  const result = await Q.improve(deckOf(...cards));
  assert.equal(result.trocadas, 70);
  assert.ok(requests.length >= 5);
});

test("without the service nothing changes and no catalog is loaded", async () => {
  for (const fetch of [
    async () => new Response("", { status: 404 }),
    async () => {
      throw Error("offline");
    },
  ]) {
    const c = card([print("scd"), print("lcc", { set: "lcc" })]);
    const { Q, calls } = setup({}, { fetch });
    assert.equal((await Q.improve(deckOf(c))).trocadas, 0);
    assert.equal(calls.catalogs, 0);
    assert.equal(c.scanSoft, undefined);
  }
});

test("a low-resolution card with nothing better keeps its own mark only", async () => {
  const c = card([print("low", { image_status: "lowres" })], {
    lowResScan: true,
  });
  const { Q } = setup({ low: BLURRY() });
  await Q.improve(deckOf(c));
  assert.equal(c.scanSoft, undefined);
});

test("going back restores the original edition and it is not replaced again", async () => {
  const c = card([print("scd"), print("lcc", { set: "lcc" })]),
    deck = deckOf(c);
  const { Q, calls } = setup({ scd: BLURRY(), lcc: SHARP() });
  await Q.improve(deck);
  await Q.revert(c);
  assert.equal(c.printIndex, 0);
  assert.deepEqual([...c.faces], ["scd.jpg"]);
  assert.equal(c.scanSwap, undefined);
  assert.equal(c.scanSoft, true, "it is blurry again");
  assert.deepEqual([calls.changed, calls.tiles.length], [1, 1]);
  await Q.improve(deck);
  assert.equal(c.printIndex, 0);
  await Q.revert(c); // nothing to undo
  assert.equal(calls.changed, 1);
});

test("going back fetches the original when the file brought only the replacement", async () => {
  const c = card([print("lcc", { set: "lcc", oracle_id: "beast" })], {
    scanSwap: { from: "scd", to: "lcc" },
    catalogPartial: true,
  });
  const before = c.prints;
  const { Q } = setup(
    { scd: SHARP() },
    {
      completePrintCatalog: async () => {},
      fetchRetry: async (url) => {
        assert.match(url, /\/cards\/scd$/);
        return Response.json(print("scd", { oracle_id: "beast" }));
      },
    },
  );
  await Q.revert(c);
  assert.equal(c.prints[c.printIndex].id, "scd");
  assert.notEqual(c.prints, before, "a changed catalog is a new array");
  assert.equal(c.scanSoft, undefined);
});

test("the PDF waits for a running comparison, but not past its limit", async () => {
  const c = card([print("scd")]);
  let release;
  const { Q } = setup(
    { scd: BLURRY() },
    { completePrintCatalogs: () => new Promise((r) => (release = r)) },
  );
  await Q.settled(50000); // nothing running
  const job = Q.improve(deckOf(c));
  await Q.settled(20000);
  assert.equal(c.scanSoft, undefined);
  while (!release) await new Promise((r) => setTimeout(r, 1));
  release();
  await Q.settled(50000);
  assert.equal(c.scanSoft, true);
  await job;
});

test("an open card measures the printings of its artwork once", async () => {
  const c = card([
    print("scd"),
    print("lcc", { set: "lcc" }),
    print("other", { illustration_id: "another" }),
  ]);
  const { Q, requests } = setup({ scd: BLURRY(), lcc: SHARP() });
  assert.equal(await Q.learnArtwork(c), true);
  assert.deepEqual(
    requests.map((ids) => [...ids]),
    [["scd", "lcc"]],
  );
  assert.deepEqual([...Q.sortEditions(c.prints, [0, 1])], [1, 0]);
  assert.equal(await Q.learnArtwork(c), false);
  assert.equal(requests.length, 1);
});

test("editions sort by known sharpness, unknown before blurry, low resolution last", async () => {
  const prints = [
    print("low", { image_status: "lowres" }),
    print("blurry"),
    print("unknown", { illustration_id: "elsewhere" }),
    print("good", { set: "lcc" }),
    print("best", { set: "m3c" }),
  ];
  const { Q } = setup({
    blurry: BLURRY(),
    good: measure(4000),
    best: measure(5000),
  });
  await Q.improve(deckOf(card(prints, { printIndex: 1 })));
  const order = (indices) => [...Q.sortEditions(prints, indices)];
  assert.deepEqual(order([0, 1, 2, 3, 4]), [4, 3, 2, 1, 0]);
});

test("the sharpest editions stand out, all of them when they tie", async () => {
  const prints = [
    print("blurry"),
    print("good", { set: "lcc" }),
    print("best", { set: "m3c" }),
    print("low", { image_status: "lowres" }),
    print("fr", { lang: "fr" }),
    print("unknown", { illustration_id: "elsewhere" }),
  ];
  const { Q } = setup({
    blurry: BLURRY(),
    good: measure(4700),
    best: measure(5000),
    low: measure(9000),
    fr: measure(6000),
  });
  assert.deepEqual([...Q.sharpest(prints, [0, 1, 2])], [], "nothing measured yet");
  await Q.learnArtwork(card(prints, { printIndex: 0 }));
  const best = (indices) => [...Q.sharpest(prints, indices)];
  assert.deepEqual(best([0, 1, 2]), [1, 2], "as good as the best one counts");
  assert.deepEqual(best([1, 2]), [1, 2], "all as good");
  assert.deepEqual(best([2]), [], "nothing to compare with");
  const order = (indices, inUse) => Q.orderEditions(prints, indices, inUse);
  assert.deepEqual(order([0, 1, 3, 2], 0), [2, 1, 0, 3], "never in the middle");
  assert.deepEqual(order([0, 1, 2], 1), [1, 2, 0], "in use and as sharp");
  assert.equal(order([4, 0, 2, 1], 0).indexOf(4) > 1, true, "own language first");
  assert.deepEqual(best([1, 3]), [1], "a low resolution scan never wins");
  assert.deepEqual(best([0, 2, 4]), [2], "another language is no rival");
  assert.deepEqual(best([0, 2, 5]), [], "one still missing");
});
