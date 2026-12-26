const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../pdf.js"), "utf8");
const CORNERS = { tl: [0, 0, 0], tr: [0, 0, 0], bl: [0, 0, 0], br: [0, 0, 0] };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function page({
  cards,
  prepare,
  settled = null,
  options = {},
  missing = false,
}) {
  const events = [],
    placed = [],
    scripts = [],
    tabs = [],
    rulers = [],
    made = [];
  const deck = { id: "d", title: "Deck", selected: true, cards };
  const doc = {
    addImage: (...args) => placed.push(args),
    save() {
      this.saved = true;
    },
    output: () => new Blob(["pdf"]),
  };
  for (const name of [
    "addPage",
    "setFillColor",
    "triangle",
    "setDrawColor",
    "setLineWidth",
    "line",
  ])
    doc[name] = () => {};
  const node = { addEventListener() {}, style: {} };
  const ctx = vm.createContext({
    window: {
      jspdf: {
        jsPDF: function () {
          return doc;
        },
      },
      open: () => {
        const tab = {
          closed: false,
          document: { body: {} },
          location: { replace: (url) => (tab.url = url) },
          close: () => (tab.closed = true),
        };
        tabs.push(tab);
        return tab;
      },
      ...(settled ? { ScanQuality: { settled } } : {}),
    },
    SessionUI: {
      hasMissingSelected: () => missing,
      options: () => ({ paper: "a4", size: "card", dfc: "both", ...options }),
      decks: () => [deck],
      drawPageLegend() {},
      pdfMade: (left, summary, only) => made.push({ left, summary, only }),
    },
    ProxyCore: require("../core.js"),
    DeckHistory: require("../deck-history.js"),
    PrintRuler: { onSheet: () => rulers.push(1) },
    $: () => node,
    prepareScan: prepare,
    wantsEnhancement: (c) => !!(c.lowResScan || c.scanSoft),
    scanWorkers: () => ({ size: 1 }),
    trimScanCache: async () => {},
    abortError: (signal) => signal.reason,
    yieldToUI: () => tick(),
    setStatus() {},
    t: (key, params) => key + (params?.msg ? ": " + params.msg : ""),
    console: { ...console, error() {} },
    AbortController,
    CustomEvent,
    URL: { createObjectURL: () => "blob:pdf", revokeObjectURL() {} },
    setTimeout: (fn, ms) => setTimeout(fn, ms > 1000 ? 0 : ms),
    Uint8Array,
    document: {
      addEventListener() {},
      dispatchEvent: (e) => events.push({ type: e.type, ...e.detail }),
      createElement: () => ({ remove() {} }),
      head: {
        append: (script) => {
          scripts.push(script);
          setTimeout(() => script.onload(), 0);
        },
      },
    },
  });
  vm.runInContext(source + ";globalThis.loadOnce = loadScriptOnce;", ctx);
  return {
    job: ctx.window.PdfJob,
    ctx,
    deck,
    doc,
    events,
    placed,
    scripts,
    tabs,
    rulers,
    made,
    types: () => events.map((e) => e.type).filter((x) => x !== "pdfprogress"),
  };
}
const card = (url, extra = {}) => ({
  name: url,
  qty: 1,
  section: "mainboard",
  english: { type_line: "Artifact" },
  prints: [{ id: url }],
  printIndex: 0,
  faces: [url],
  nativeFaces: true,
  ...extra,
});
const ready = async () => ({ data: new Uint8Array(4), corners: CORNERS });

test("cancelling stops downloads at once and frees the job for another PDF", async () => {
  const signals = [];
  let hold = true;
  const p = page({
    cards: Array.from({ length: 20 }, (_, i) => card("u" + i)),
    prepare: (url, { signal }) => {
      signals.push(signal);
      return hold && url !== "u0"
        ? new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          )
        : ready();
    },
  });
  const done = p.job.start();
  assert.equal(p.job.running, true);
  assert.equal(p.job.start(), done, "a second click joins the same job");
  while (!p.placed.length) await tick(1);
  p.job.cancel();
  assert.equal(await done, "cancel");
  assert.ok(signals.every((s) => s.aborted));
  assert.ok(signals.length < 20, "scans far ahead were never requested");
  assert.deepEqual(p.types(), ["pdfcancel"]);
  assert.equal(p.doc.saved, undefined);
  assert.equal(p.job.running, false);
  hold = false;
  assert.equal(await p.job.start(), "done");
  assert.equal(p.doc.saved, true);
});

test("edits made while the PDF is generated do not reach it", async () => {
  const seen = [];
  const p = page({
    cards: [card("a"), card("b")],
    prepare: async (url) => {
      seen.push(url);
      return ready();
    },
  });
  const done = p.job.start();
  p.deck.cards[1].faces[0] = "changed";
  p.deck.cards[0].qty = 9;
  p.deck.cards.push(card("c"));
  await done;
  assert.deepEqual(seen, ["a", "b"]);
  assert.equal(p.placed.length, 2);
});

test("a scan comparison that ends in time reaches the PDF; a new edition does not", async () => {
  const seen = [];
  const cards = [card("old"), card("soft"), card("mine")];
  const p = page({
    cards,
    settled: async () => {
      const swap = (c, id, extra) =>
        Object.assign(c, { prints: [{ id }], faces: [id], ...extra });
      swap(cards[0], "sharp", { scanSwap: { from: "old", to: "sharp" } });
      cards[1].scanSoft = true;
      swap(cards[2], "picked", {});
    },
    prepare: async (url, { enhance }) => {
      seen.push(url + (enhance ? "+" : ""));
      return ready();
    },
  });
  await p.job.start();
  assert.deepEqual(seen, ["sharp", "soft+", "mine"]);
});

test("a failed scan reports the error and closes the preview tab", async () => {
  const p = page({
    cards: [card("a")],
    prepare: async () => {
      throw Error("HTTP 404");
    },
  });
  assert.equal(await p.job.start({ preview: true }), "error");
  assert.equal(p.tabs[0].closed, true);
  assert.deepEqual(p.events.at(-1), {
    type: "pdferror",
    message: "HTTP 404",
  });
  assert.equal(p.job.running, false);
});

test("preview opens the file in its tab, and closing the tab gives up", async () => {
  const p = page({ cards: [card("a")], prepare: ready });
  assert.equal(await p.job.start({ preview: true }), "done");
  assert.equal(p.tabs[0].url, "blob:pdf");
  p.tabs[0].closed = true; // ends the watch over open previews
  assert.equal(p.doc.saved, undefined);
  const q = page({
    cards: Array.from({ length: 12 }, (_, i) => card("u" + i)),
    prepare: async () => {
      q.tabs[0].closed = true;
      return ready();
    },
  });
  assert.equal(await q.job.start({ preview: true }), "cancel");
});

test("cards still missing or an empty selection never start a job", async () => {
  const p = page({ cards: [card("a")], prepare: ready, missing: true });
  assert.equal(await p.job.start(), "error");
  assert.equal(p.events[0].message, "workbench.resolvePending");
  const q = page({ cards: [], prepare: ready });
  assert.equal(await q.job.start(), "error");
  assert.equal(q.events.at(-1).message, "session.printNoCards");
});

test("a script loads once, and again only after failing", async () => {
  const p = page({ cards: [card("a")], prepare: ready });
  await Promise.all([p.ctx.loadOnce("lib.js"), p.ctx.loadOnce("lib.js")]);
  assert.equal(p.scripts.length, 1);
  p.ctx.document.head.append = (script) => {
    p.scripts.push(script);
    setTimeout(() => script.onerror(), 0);
  };
  await assert.rejects(p.ctx.loadOnce("other.js"), /other\.js/);
  await assert.rejects(p.ctx.loadOnce("other.js"));
  assert.equal(p.scripts.length, 3);
});

test("only what changed: the file holds the rest of the last one, and says so", async () => {
  const H = require("../deck-history.js");
  const p = page({
    cards: Array.from({ length: 12 }, (_, i) => card("u" + i)),
    prepare: ready,
  });
  H.record(p.deck, { at: 0 });
  await p.job.start();
  assert.equal(p.placed.length, 12);
  assert.equal(p.rulers.length, 1, "one ruler, on the first of two sheets");
  assert.equal(p.made[0].only, false);
  H.printed(p.deck, p.made[0].left, { at: 1, sheets: 2 });
  p.deck.cards[3] = card("new");
  p.deck.cards[4].qty = 3;
  p.placed.length = 0;
  await p.job.start({ only: "changed" });
  assert.equal(p.placed.length, 3);
  assert.equal(p.made[1].only, true);
  assert.equal(p.made[1].summary.sheets, 1);
  assert.equal(p.deck.cards[4].qty, 3);
});

test("a preview does not count as printed", async () => {
  const p = page({ cards: [card("a")], prepare: ready });
  await p.job.start({ preview: true });
  p.tabs[0].closed = true;
  assert.equal(p.made.length, 0);
});
