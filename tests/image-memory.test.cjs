const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../app.js"), "utf8");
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
    ProxyCore: require("../core.js"),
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

test("lowres import defers enhancement without fetching and retains HD/LR toggle state", async () => {
  const ctx = runtime();
  Object.assign(ctx, {
    OVERLAY_LAYOUTS: new Set(),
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
  for (const useOriginalImage of [false, true]) {
    const card = fixture({
      useOriginalImage,
      prints: [{ image_status: "lowres", image_uris: { large: "low.jpg" } }],
    });
    assert.deepEqual(Array.from(await ctx.buildFaces(card)), ["low.jpg"]);
    assert.equal(card.nativeFaces, true);
    assert.equal(card.lowResScan, true);
    assert.equal(card.useOriginalImage, useOriginalImage);
  }
});

test("legacy lowres faces become URLs with enhancement flag restored from exact print", () => {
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

test("HD hover preview enhances only on demand without retaining raster data in the card", async () => {
  const ctx = runtime();
  let loads = 0,
    releases = 0;
  Object.assign(ctx, {
    loadFaceImage: async (card, url) => {
      loads++;
      assert.equal(url, "low.jpg");
      return { width: 2016 };
    },
    bitmapToDataUrl: () => "data:image/jpeg;base64,enhanced-preview",
    releaseImage: () => {
      releases++;
    },
  });
  const card = fixture({
    nativeFaces: true,
    lowResScan: true,
    faces: ["low.jpg"],
  });
  const faces = card.faces;
  assert.equal(
    await ctx.window.CardImageRuntime.previewSource(card, "low.jpg"),
    "data:image/jpeg;base64,enhanced-preview",
  );
  assert.equal(loads, 1);
  assert.equal(releases, 1);
  assert.equal(card.faces, faces);
  card.useOriginalImage = true;
  assert.equal(
    await ctx.window.CardImageRuntime.previewSource(card, "low.jpg"),
    "low.jpg",
  );
  assert.equal(loads, 1);
});

test("HD preview releases its enhanced image when encoding fails", async () => {
  const ctx = runtime();
  let releases = 0;
  Object.assign(ctx, {
    loadFaceImage: async () => ({}),
    bitmapToDataUrl: () => {
      throw Error("encode failure");
    },
    releaseImage: () => {
      releases++;
    },
  });
  await assert.rejects(
    ctx.window.CardImageRuntime.previewSource(
      fixture({ nativeFaces: true, lowResScan: true }),
      "low.jpg",
    ),
    /encode failure/,
  );
  assert.equal(releases, 1);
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
    OVERLAY_LAYOUTS: new Set(),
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
  assert.equal(img.dataset.previewSource, "back-large");
  notify([{ target: img, isIntersecting: true }]);
  assert.equal(img.src, "back-normal");
  ctx.clearGridPreviews();
  assert.equal(img.src, undefined);
  assert.equal(disconnected, 1);
});

test("JPEG preparation preserves quality and releases canvas backing storage", () => {
  const start = source.indexOf("function releaseImage("),
    end = source.indexOf(
      "/* ------------------------------------------------------------",
      start,
    );
  const ctx = vm.createContext({});
  vm.runInContext(source.slice(start, end), ctx);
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
async function pdfFixture(options, entries) {
  const { jsPDF } = require("../vendor/jspdf.umd.min.js");
  const core = require("../core.js");
  const docs = [],
    placements = [],
    fetched = [],
    released = [];
  let liveImages = 0,
    peakImages = 0;
  function bitmap(url) {
    liveImages++;
    peakImages = Math.max(peakImages, liveImages);
    return {
      width: 672,
      height: 936,
      url,
      close() {
        liveImages--;
        released.push(url);
      },
    };
  }
  function Pdf(args) {
    const doc = new jsPDF(args);
    const add = doc.addImage.bind(doc);
    doc.addImage = (...args) => {
      placements.push(args);
      return add(...args);
    };
    doc.save = () => {};
    docs.push(doc);
    return doc;
  }
  const btn = {};
  const ctx = vm.createContext({
    window: { jspdf: { jsPDF: Pdf } },
    SessionUI: {
      hasMissingSelected: () => false,
      options: () => options,
      decks: () => [{ id: "a", title: "A", cards: entries }],
      drawPageLegend() {},
    },
    ProxyCore: core,
    $: () => btn,
    paperFormat: () => ({ jspdf: options.paper || "a4" }),
    loadFaceImage: async (card, url) => {
      fetched.push(url);
      return bitmap(url);
    },
    loadImage: async (url) => bitmap(url),
    loadDisplayImage: async (url) => bitmap(url),
    bitmapToDataUrl: () => JPEG,
    cardBackDataUrl: async () => JPEG,
    rotateToPortrait: async (url) => {
      fetched.push("rotated:" + url);
      return JPEG;
    },
    releaseImage: (image) => {
      if (image.close) image.close();
      else image.width = image.height = 0;
    },
    sleep: async () => {},
    yieldToUI: async () => {},
    // Progress lines are expected; only an error status fails the test.
    setStatus: (message, frac, isError) => {
      if (isError) throw Error(message);
    },
    hideStatus: () => {},
    t: (s) => s,
    console,
    Uint8Array,
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage() {},
          getImageData: () => ({ data: [10, 20, 30, 255] }),
        }),
      }),
    },
  });
  const start = source.indexOf("async function generatePdfFile(");
  vm.runInContext(
    source.slice(
      start,
      source.indexOf(
        "/* ------------------------------------------------------------",
        start,
      ),
    ),
    ctx,
  );
  await ctx.generatePdfFile();
  assert.equal(liveImages, 0, "all prepared and sampled bitmaps released");
  assert.ok(peakImages <= 1, "PDF never retains more than one decoded image");
  return { doc: docs[0], placements, fetched, released, btn };
}

test("PDF embeds a native scan once for repeated copies and preserves A4 card geometry", async () => {
  const card = fixture({
    nativeFaces: true,
    faces: ["large-scan"],
    qty: 10,
    section: "mainboard",
  });
  const { doc, placements, fetched, btn } = await pdfFixture(
    { paper: "a4", size: "sleeve" },
    [card],
  );
  assert.equal(doc.getNumberOfPages(), 2);
  assert.equal(Object.keys(doc.internal.collections.addImage_images).length, 1);
  assert.deepEqual(fetched, ["large-scan"]);
  assert.equal(placements.length, 10);
  assert.equal(placements[0][4], 62);
  assert.equal(placements[0][5], 87);
  assert.equal(placements[1][0].length, 0, "repeated copies reuse jsPDF alias");
  assert.equal(btn.disabled, false);
});

test("PDF keeps HD and original lowres variants separate for the same scan URL", async () => {
  const cards = [false, true].map((useOriginalImage) =>
    fixture({
      nativeFaces: true,
      lowResScan: true,
      useOriginalImage,
      faces: ["same-lowres-scan"],
      qty: 2,
    }),
  );
  const { doc, fetched, placements } = await pdfFixture({ paper: "a4" }, cards);
  assert.deepEqual(fetched, ["same-lowres-scan", "same-lowres-scan"]);
  assert.equal(Object.keys(doc.internal.collections.addImage_images).length, 2);
  assert.equal(placements[0][6], placements[1][6]);
  assert.equal(placements[2][6], placements[3][6]);
  assert.notEqual(placements[0][6], placements[2][6]);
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
  const g = require("../core.js").layout("a3", "card");
  assert.equal(duplex.placements[1][2], g.marginX + (g.cols - 1) * g.cw);
});

test("PDF keeps split rotation and pre-rendered custom/enhanced faces", async () => {
  const result = await pdfFixture({ paper: "a4", size: "card" }, [
    fixture({ rotated: true, qty: 1, faces: ["split-landscape"] }),
    fixture({ qty: 1, faces: [JPEG], overlayTexts: [{ name: "Custom" }] }),
  ]);
  assert.deepEqual(result.fetched, ["rotated:split-landscape"]);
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
