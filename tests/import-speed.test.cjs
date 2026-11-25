const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const core = require("../core.js");

test("preparing a deck yields for the UI without per-card delays or changed prints", async () => {
  const source = fs.readFileSync(require.resolve("../app.js"), "utf8");
  const start = source.indexOf("async function loadEntries(");
  const end = source.indexOf("// Which token/emblem printing", start);
  let clock = 0;
  const delays = [],
    output = [];
  const entries = Array.from({ length: 100 }, (_, i) => ({
    name: "Card " + i,
    qty: i === 0 ? 2 : 1,
    section: "mainboard",
    card: {
      name: "Card " + i,
      id: "exact-print-" + i,
      oracle_id: "oracle-" + i,
      type_line: "Artifact",
    },
  }));
  const context = vm.createContext({
    ProxyCore: core,
    setStatus() {},
    t: (key) => key,
    $: () => ({ value: "source" }),
    console,
    performance: { now: () => clock },
    sleep: async (ms) => {
      delays.push(ms);
    },
    yieldToUI: async () => {
      delays.push(0);
    },
    findLocalizedBatch: async () => new Map(),
    buildCardEntry: async (card, lang) => {
      clock += 6;
      return {
        english: card,
        prints: [card],
        printIndex: 0,
        lang,
        nativeFaces: true,
        faces: [card.id + ".jpg"],
      };
    },
  });
  vm.runInContext(source.slice(start, end), context);
  const failed = await context.loadEntries(entries, "en", false, output);
  assert.equal(failed.length, 0);
  assert.deepEqual(
    output.map((c) => [c.name, c.qty, c.prints[c.printIndex].id]),
    entries.map((e) => [e.name, e.qty, e.card.id]),
  );
  assert.equal(
    delays.reduce((n, ms) => n + ms, 0),
    0,
    "no artificial delay for local card preparation",
  );
  assert.ok(
    delays.length > 0,
    "expensive card preparation still yields to the browser",
  );
});
