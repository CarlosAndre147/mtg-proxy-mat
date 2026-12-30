const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = require("./helpers/app-source.cjs");
const imagesSource = fs.readFileSync(require.resolve("../src/print/images.js"), "utf8");
const pdfSource = fs.readFileSync(require.resolve("../src/print/pdf.js"), "utf8");
function fixture(extra = {}) {
  return {
    name: "Fixture",
    lang: "en",
    english: { layout: "normal" },
    printIndex: 0,
    prints: [
      {
        lang: "en",
        image_status: "highres_scan",
        image_uris: {
          large: "https://example.test/large.jpg",
          normal: "https://example.test/normal.jpg",
        },
      },
    ],
    faces: ["data:image/jpeg;base64,legacy"],
    ...extra,
  };
}
function runtime(globals = {}) {
  const start = source.indexOf("// Native scan memory runtime");
  assert.ok(start >= 0, "image runtime exists");
  const end = source.indexOf(
    "/* ------------------------------------------------------------",
    start,
  );
  const ctx = vm.createContext({
    ProxyCore: require("../src/core/core.js"),
    window: {},
    TWO_IMAGE_LAYOUTS: new Set(["transform", "modal_dfc"]),
    printNeedsOverlay: (c) => !!c.needsOverlay,
    ...globals,
  });
  vm.runInContext(
    source.slice(source.indexOf("function faceImageUrls("), start) +
      source.slice(start, end),
    ctx,
  );
  return ctx;
}
test("native legacy faces normalize without losing translations or customization", () => {
  const ctx = runtime();
  const texts = [{ name: "Saved translation" }];
  const card = fixture({
    overlayTexts: texts,
    forceEnglish: true,
    printExcluded: true,
  });
  const deck = { cards: [card] };
  assert.equal(ctx.window.CardImageRuntime.normalizeDeck(deck), deck);
  assert.deepEqual(Array.from(card.faces), ["https://example.test/large.jpg"]);
  assert.equal(card.nativeFaces, true);
  assert.equal(card.overlayTexts, texts);
  assert.equal(card.printExcluded, true);
  assert.equal(ctx.cardPreviewUrl(card, 0), "https://example.test/normal.jpg");
});
test("normalization keeps translated, rotated and unknown images intact", () => {
  const ctx = runtime();
  for (const card of [
    fixture({ needsOverlay: true }),
    fixture({ rotated: true }),
    { faces: ["data:image/png;base64,custom"] },
  ]) {
    const faces = card.faces;
    ctx.window.CardImageRuntime.normalizeDeck({ cards: [card] });
    assert.equal(card.faces, faces);
    assert.notEqual(card.nativeFaces, true);
  }
});

test("a low-resolution print is only marked, without fetching its scan", async () => {
  const ctx = runtime();
  Object.assign(ctx, {
    loadFaceImage() {
      throw Error("eager lowres fetch");
    },
  });
  vm.runInContext(
    source.slice(
      source.indexOf("async function buildFaces("),
      source.indexOf(
        "/* ------------------------------------------------------------",
        source.indexOf("async function buildFaces("),
      ),
    ),
    ctx,
  );
  const card = fixture({
    prints: [{ image_status: "lowres", image_uris: { large: "low.jpg" } }],
  });
  assert.deepEqual(Array.from(await ctx.buildFaces(card)), ["low.jpg"]);
  assert.equal(card.nativeFaces, true);
  assert.equal(card.lowResScan, true);
});

test("legacy lowres faces become URLs with the mark restored from exact print", () => {
  const ctx = runtime();
  const card = fixture({
    lowResScan: false,
    prints: [{ image_status: "lowres", image_uris: { large: "low.jpg" } }],
  });
  ctx.window.CardImageRuntime.normalizeDeck({ cards: [card] });
  assert.deepEqual(Array.from(card.faces), ["low.jpg"]);
  assert.equal(card.lowResScan, true);
  assert.equal(card.nativeFaces, true);
});

test("restoring a corrected localized raster never guesses that its scan is native", () => {
  const ctx = runtime();
  const card = fixture({
    lang: "fr",
    overlayTexts: [{ name: "Correction sauvegardée" }],
    prints: [
      {
        lang: "fr",
        image_status: "highres_scan",
        image_uris: { large: "english-scan.jpg" },
      },
    ],
    faces: ["data:image/jpeg;base64,CORRECTED"],
    nativeFaces: false,
  });
  const faces = card.faces;
  ctx.window.CardImageRuntime.normalizeDeck({ cards: [card] });
  assert.equal(card.faces, faces);
  assert.equal(card.nativeFaces, false);
});
test("double-faced native cards retain both original print scans", () => {
  const ctx = runtime();
  const card = fixture({
    english: { layout: "transform" },
    prints: [
      {
        layout: "transform",
        card_faces: [
          { image_uris: { large: "front-large", normal: "front-normal" } },
          { image_uris: { large: "back-large", normal: "back-normal" } },
        ],
      },
    ],
  });
  ctx.window.CardImageRuntime.normalizeDeck({ cards: [card] });
  assert.deepEqual(Array.from(card.faces), ["front-large", "back-large"]);
  assert.equal(ctx.cardPreviewUrl(card, 1), "back-normal");
});
test("native import does not fetch or rasterize any image", async () => {
  const ctx = runtime();
  Object.assign(ctx, {
    loadFaceImage() {
      throw Error("eager image fetch");
    },
  });
  vm.runInContext(
    source.slice(
      source.indexOf("async function buildFaces("),
      source.indexOf(
        "/* ------------------------------------------------------------",
        source.indexOf("async function buildFaces("),
      ),
    ),
    ctx,
  );
  const card = fixture();
  assert.deepEqual(Array.from(await ctx.buildFaces(card)), [
    "https://example.test/large.jpg",
  ]);
  assert.equal(card.nativeFaces, true);
});

test("offscreen previews release src and restore the current DFC side at normal resolution", () => {
  let notify,
    disconnected = 0;
  const ctx = runtime({
    IntersectionObserver: class {
      constructor(fn) {
        notify = fn;
      }
      observe() {}
      disconnect() {
        disconnected++;
      }
    },
  });
  const card = fixture({
    nativeFaces: true,
    faces: ["front-large", "back-large"],
    prints: [
      {
        layout: "transform",
        card_faces: [
          { image_uris: { normal: "front-normal" } },
          { image_uris: { normal: "back-normal" } },
        ],
      },
    ],
  });
  const img = {
    dataset: {},
    addEventListener() {},
    removeAttribute(key) {
      delete this[key];
    },
  };
  ctx.setCardPreview(img, card, 0);
  ctx.watchCardPreview(img);
  assert.equal(img.src, undefined);
  notify([{ target: img, isIntersecting: true }]);
  assert.equal(img.src, "front-normal");
  notify([{ target: img, isIntersecting: false }]);
  ctx.setCardPreview(img, card, 1);
  assert.equal(img.src, undefined);
  notify([{ target: img, isIntersecting: true }]);
  assert.equal(img.src, "back-normal");
  ctx.clearGridPreviews();
  assert.equal(img.src, undefined);
  assert.equal(disconnected, 1);
});

test("while the game covers the grid its pictures give way, and come back after it", () => {
  let notify;
  const ctx = runtime({
    IntersectionObserver: class {
      constructor(fn) {
        notify = fn;
      }
      observe() {}
      disconnect() {}
    },
  });
  const tile = () => ({
      dataset: {},
      addEventListener() {},
      removeAttribute(key) {
        delete this[key];
      },
    }),
    card = fixture({ nativeFaces: true, prints: [{ image_uris: { normal: "front-normal" } }] }),
    [coming, here, later] = [tile(), tile(), tile()];
  for (const img of [coming, here]) {
    ctx.setCardPreview(img, card, 0);
    ctx.watchCardPreview(img);
    notify([{ target: img, isIntersecting: true }]);
  }
  here.complete = true;
  ctx.holdGridPreviews(true);
  assert.deepEqual([coming.src, here.src], [undefined, "front-normal"]);
  ctx.setCardPreview(later, card, 0);
  ctx.watchCardPreview(later);
  notify([{ target: later, isIntersecting: true }]);
  assert.equal(later.src, undefined);
  ctx.holdGridPreviews(false);
  assert.deepEqual([coming.src, later.src], ["front-normal", "front-normal"]);
});

test("JPEG preparation preserves quality and releases canvas backing storage", () => {
  const start = imagesSource.indexOf("function releaseImage("),
    end = imagesSource.indexOf(
      "/* ------------------------------------------------------------",
      start,
    );
  const ctx = vm.createContext({});
  vm.runInContext(imagesSource.slice(start, end), ctx);
  let settings;
  const canvas = {
    width: 672,
    height: 936,
    getContext() {},
    toDataURL(...args) {
      settings = args;
      return "encoded";
    },
  };
  assert.equal(ctx.canvasJpeg(canvas), "encoded");
  assert.deepEqual(settings, ["image/jpeg", 0.92]);
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
});

const JPEG = "data:image/jpeg;base64,/9j/2Q==";
const ROTATED = "data:image/jpeg;base64,/9j//9k=";
const CORNERS = { tl: [1, 2, 3], tr: [1, 2, 3], bl: [1, 2, 3], br: [1, 2, 3] };
// Runs the real pdf.js against jsPDF, with the scans already prepared.
async function pdfFixture(options, entries, { during = null } = {}) {
  const { jsPDF } = require("../vendor/jspdf.umd.min.js");
  const core = require("../src/core/core.js");
  const docs = [],
    placements = [],
    fetched = [],
    turned = [],
    events = [],
    saved = [];
  let waiting = 0,
    peakWaiting = 0,
    decoded = 0;
  function Pdf(args) {
    const doc = new jsPDF(args);
    const add = doc.addImage.bind(doc);
    doc.addImage = (...args) => {
      placements.push(args);
      if (args[0].length) waiting--;
      return add(...args);
    };
    doc.save = (name) => saved.push(name);
    docs.push(doc);
    return doc;
  }
  const prepared = (url) => {
    fetched.push(url);
    waiting++;
    peakWaiting = Math.max(peakWaiting, waiting);
    return { data: JPEG, corners: CORNERS };
  };
  const btn = { addEventListener() {}, style: {} };
  const deck = { id: "a", title: "A", cards: entries };
  const ctx = vm.createContext({
    window: { jspdf: { jsPDF: Pdf } },
    SessionUI: {
      hasMissingSelected: () => false,
      options: () => options,
      decks: () => [deck],
      pdfName: (decks) => decks.map((d) => d.title || "Deck").join() + " - A4.pdf",
    },
    ProxyCore: core,
    DeckHistory: require("../src/core/deck-history.js"),
    ...require("./helpers/no-pictures.cjs"),
    PrintRuler: { onSheet() {} },
    drawPageLegend() {},
    addEventListener() {},
    $: () => btn,
    prepareScan: async (url) => {
      // Finishing out of order must not change where each face lands.
      await new Promise((r) => setTimeout(r, fetched.length % 3));
      return prepared(url);
    },
    scanWorkers: () => ({ size: 1 }),
    pageScans: (work) => work(),
    pageCanvas: null,
    abortError: (signal) => signal.reason,
    loadDisplayImage: async (url) => {
      decoded++;
      if (url === ROTATED) prepared("rotated");
      else if (url === JPEG) prepared("raster");
      else turned.push(url);
      return {};
    },
    cornerColors: () => CORNERS,
    loadImage: async () => ({}),
    bitmapToDataUrl: () => JPEG,
    canvasJpeg: () => ROTATED,
    releaseImage: () => decoded--,
    yieldToUI: async () => {},
    setStatus: () => {},
    t: (s) => s,
    console,
    Uint8Array,
    AbortController,
    CustomEvent,
    setTimeout,
    document: {
      addEventListener() {},
      dispatchEvent: (event) => {
        events.push({ type: event.type, ...event.detail });
        during?.(event, { ctx, deck });
      },
      head: { append: (script) => setTimeout(() => script.onload(), 0) },
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ translate() {}, rotate() {}, drawImage() {} }),
      }),
    },
  });
  vm.runInContext(pdfSource, ctx);
  const result = await ctx.window.PdfJob.start();
  assert.equal(result, "done", JSON.stringify(events.at(-1)));
  assert.ok(decoded === 0, "every image decoded on the page is released");
  assert.ok(peakWaiting <= 9, "only a few prepared files wait to be placed");
  return { doc: docs[0], placements, fetched, turned, events, result, saved };
}

test("PDF embeds a native scan once for repeated copies and preserves A4 card geometry", async () => {
  const card = fixture({
    nativeFaces: true,
    faces: ["large-scan"],
    qty: 10,
    section: "mainboard",
  });
  const { doc, placements, fetched, saved, events, result } = await pdfFixture(
    { paper: "a4", size: "sleeve" },
    [card],
  );
  assert.equal(doc.getNumberOfPages(), 2);
  assert.match(doc.output(), /\/PrintScaling \/None/, "the print dialog opens at actual size");
  assert.equal(Object.keys(doc.internal.collections.addImage_images).length, 1);
  assert.deepEqual(fetched, ["large-scan"]);
  assert.equal(placements.length, 10);
  assert.equal(placements[0][4], 62);
  assert.equal(placements[0][5], 87);
  assert.equal(placements[1][0].length, 0, "repeated copies reuse jsPDF alias");
  assert.equal(result, "done");
  assert.deepEqual(saved, ["A - A4.pdf"]);
  assert.deepEqual(
    events.filter((e) => e.phase === "sheets").map((e) => [e.sheet, e.total]),
    [
      [1, 2],
      [2, 2],
    ],
  );
  assert.equal(events.at(-1).type, "pdfdone");
});

test("a low-resolution scan goes into the PDF as it is, once", async () => {
  const cards = [true, false].map((lowResScan) =>
    fixture({ nativeFaces: true, lowResScan, faces: ["same-scan"], qty: 2 }),
  );
  const { doc, fetched, placements } = await pdfFixture({ paper: "a4" }, cards);
  assert.deepEqual(fetched, ["same-scan"]);
  assert.equal(Object.keys(doc.internal.collections.addImage_images).length, 1);
  assert.equal(placements.length, 4);
});

test("DFC both/front/duplex keep exact faces and mirrored back positions on A3", async () => {
  const card = fixture({
    nativeFaces: true,
    faces: ["large-front", "large-back"],
    qty: 1,
  });
  const both = await pdfFixture({ paper: "a3", size: "card", dfc: "both" }, [
    card,
  ]);
  assert.equal(both.placements.length, 2);
  assert.deepEqual(both.fetched, ["large-front", "large-back"]);
  assert.equal(both.placements[0][4], 63);
  assert.equal(both.placements[0][5], 88);
  const front = await pdfFixture({ paper: "a3", size: "card", dfc: "front" }, [
    card,
  ]);
  assert.deepEqual(front.fetched, ["large-front"]);
  const duplex = await pdfFixture(
    { paper: "a3", size: "card", dfc: "duplex" },
    [card],
  );
  assert.equal(duplex.doc.getNumberOfPages(), 2);
  assert.deepEqual(duplex.fetched, ["large-front", "large-back"]);
  const g = require("../src/core/core.js").layout("a3", "card");
  assert.equal(duplex.placements[1][2], g.marginX + (g.cols - 1) * g.cw);
});

test("PDF keeps split rotation and pre-rendered custom faces", async () => {
  const result = await pdfFixture({ paper: "a4", size: "card" }, [
    fixture({ rotated: true, qty: 1, faces: ["split-landscape"] }),
    fixture({ qty: 1, faces: [JPEG], overlayTexts: [{ name: "Custom" }] }),
  ]);
  assert.deepEqual(result.turned, ["split-landscape"]);
  assert.deepEqual(result.fetched.sort(), ["raster", "rotated"]);
  assert.equal(result.placements.length, 2);
});

test("PDF follows paired DFC positions across A4 row and page boundaries", async () => {
  const result = await pdfFixture({ paper: "a4", size: "card", dfc: "both" }, [
    fixture({ nativeFaces: true, faces: ["front", "back"], qty: 4 }),
  ]);
  assert.equal(result.doc.getNumberOfPages(), 2);
  assert.equal(result.placements.length, 8);
  for (let i = 0; i < 8; i += 2) {
    assert.equal(result.placements[i][3], result.placements[i + 1][3]);
    assert.equal(result.placements[i + 1][2] - result.placements[i][2], 63);
  }
});
