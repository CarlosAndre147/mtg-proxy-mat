const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/persistence.js");

test("equal exact prints share metadata across decks and undo without changing user state", () => {
  const print = {
    object: "card",
    id: "metadata-test-exact",
    oracle_id: "oracle",
    lang: "en",
    set: "tst",
    collector_number: "1",
    image_uris: { large: "large.jpg", normal: "normal.jpg" },
    image_status: "highres_scan",
  };
  const first = { prints: [print], qty: 1, overlayTexts: [{ text: "First" }] };
  const second = {
    prints: [JSON.parse(JSON.stringify(print))],
    qty: 3,
    overlayTexts: [{ text: "Second" }],
  };
  const decks = [
    { cards: [first], undo: S.snapshot([first]) },
    { cards: [second] },
  ];
  assert.equal(S.sharePrints(decks), decks);
  assert.equal(second.prints[0], first.prints[0]);
  assert.equal(decks[0].undo[0].prints[0], first.prints[0]);
  assert.notEqual(first.overlayTexts, second.overlayTexts);
  assert.equal(second.qty, 3);
  assert.equal(
    S.snapshot(decks)[0].cards[0].prints[0].image_uris.large,
    "large.jpg",
  );
});

test("art identity or exact ID alone cannot replace a different scan or edition", () => {
  const base = {
    object: "card",
    id: "metadata-test-quality",
    oracle_id: "oracle",
    illustration_id: "same-art",
    lang: "en",
    set: "old",
    collector_number: "1",
    image_status: "lowres",
    image_uris: { large: "old.jpg" },
  };
  const cards = [
    base,
    { ...base, id: "metadata-test-other", set: "new" },
    { ...base, image_status: "highres_scan", image_uris: { large: "new.jpg" } },
  ];
  S.sharePrints(cards);
  assert.notEqual(cards[0], cards[1]);
  assert.notEqual(cards[0], cards[2]);
  assert.equal(cards[2].image_uris.large, "new.jpg");
});

test("sharing exact scans preserves verified localization and rejects conflicting flags", () => {
  const base = {
    object: "card",
    id: "metadata-test-badscan",
    oracle_id: "oracle",
    lang: "fr",
    set: "tst",
    collector_number: "1",
    image_uris: { large: "scan.jpg" },
  };
  const cards = [
    { ...base },
    { ...base, _badScan: true },
    { ...base, _badScan: false },
  ];
  S.sharePrints(cards);
  assert.equal(cards[0], cards[1]);
  assert.equal(cards[0]._badScan, true);
  assert.notEqual(cards[0], cards[2]);
  assert.equal(cards[2]._badScan, false);
  assert.equal(S.snapshot(cards)[0]._badScan, undefined);
});

test("snapshot preserves shared print graphs without sharing mutable source objects", () => {
  const print = { id: "exact-print", image_uris: { large: "scan" } };
  const source = {
    cards: [{ english: print, prints: [print] }],
    undo: [print],
  };
  const copy = S.snapshot(source);
  assert.equal(copy.cards[0].english, copy.cards[0].prints[0]);
  assert.equal(copy.undo[0], copy.cards[0].english);
  assert.notEqual(copy.cards[0].english, print);
  copy.undo[0].id = "changed";
  assert.equal(print.id, "exact-print");
});

test("snapshot scrubs public promises and private state with JSON-compatible values", () => {
  const value = {
    ready: Promise.resolve("pending"),
    _cache: { data: "discard" },
    absent: undefined,
    unsupported: () => {},
    badNumber: Infinity,
    items: [undefined, Promise.resolve(), NaN, () => {}],
    date: new Date("2026-11-24T00:00:00Z"),
  };
  assert.deepEqual(S.snapshot(value), {
    badNumber: null,
    items: [null, null, null, null],
    date: "2026-11-24T00:00:00.000Z",
  });
});

test("snapshot rejects cycles and bigint instead of silently damaging saved data", () => {
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => S.snapshot(cyclic), TypeError);
  assert.throws(() => S.snapshot({ qty: 1n }), TypeError);
});

test("autosave stores each version catalog once and restores it beside the light state", () => {
  const prints = [
    { id: "a", set: "one", collector_number: "1" },
    { id: "b", set: "two", collector_number: "2", _badScan: true },
  ];
  const card = { name: "Card", qty: 2, printIndex: 1, prints };
  const single = { name: "Only", qty: 1, printIndex: 0, prints: [prints[0]] };
  const state = { decks: [{ cards: [card, single], undo: [card] }] };
  const first = S.captureSession(state);
  assert.equal(first.fresh.length, 1);
  assert.equal(first.keys.size, 1);
  const saved = first.value.decks[0].cards[0];
  // Without the catalog, the saved card is still a valid one-printing card.
  assert.deepEqual(
    saved.prints.map((p) => p.id),
    ["b"],
  );
  assert.equal(saved.printIndex, 0);
  assert.equal(saved.printsIndex, 1);
  assert.equal(saved.prints[0]._badScan, undefined);
  assert.deepEqual(first.value.decks[0].cards[1].prints, [prints[0]]);
  assert.equal(first.value.decks[0].undo[0], saved);
  // The same catalog keeps its key, so later captures can skip it.
  card.qty = 3;
  const again = S.captureSession(state);
  assert.equal([...again.keys][0], [...first.keys][0]);
  const restored = JSON.parse(JSON.stringify(again.value));
  S.attachCatalogs(
    restored,
    new Map(first.fresh.map((row) => [row.id, row.prints])),
  );
  const back = restored.decks[0].cards[0];
  assert.equal(back.qty, 3);
  assert.equal(back.printIndex, 1);
  assert.deepEqual(
    back.prints.map((p) => p.id),
    ["a", "b"],
  );
  assert.equal("printsRef" in back || "printsIndex" in back, false);
  assert.equal(S.captureSession(restored).keys.has([...first.keys][0]), true);
});

test("a missing catalog falls back to the chosen printing and reloads later", () => {
  const value = {
    cards: [
      {
        prints: [{ id: "kept", set: "abc" }],
        printIndex: 0,
        printsIndex: 4,
        printsRef: "gone",
      },
    ],
  };
  S.attachCatalogs(value, new Map());
  assert.deepEqual(value.cards[0].prints, [{ id: "kept", set: "abc" }]);
  assert.equal(value.cards[0].printIndex, 0);
  assert.equal(value.cards[0].catalogPartial, true);
});

test("a catalog reattaches by printing id after another app version edited the card", () => {
  const catalog = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const value = {
    cards: [
      {
        prints: [{ id: "c" }],
        printIndex: 0,
        printsIndex: 1,
        printsRef: "kept",
      },
    ],
  };
  S.attachCatalogs(value, new Map([["kept", catalog]]));
  assert.equal(value.cards[0].prints, catalog);
  assert.equal(value.cards[0].printIndex, 2);
});

const turn = () => new Promise((resolve) => setImmediate(resolve));
test("save queue captures only one pending payload and flush awaits newest edits", async () => {
  let version = 1,
    saved = 0,
    captures = 0,
    concurrent = 0,
    peak = 0;
  const releases = [],
    writes = [];
  const queue = S.createSaveQueue({
    capture: () => {
      captures++;
      return version;
    },
    shouldWrite: () => saved !== version,
    write: async (value) => {
      concurrent++;
      peak = Math.max(peak, concurrent);
      await new Promise((resolve) => releases.push(resolve));
      writes.push(value);
      concurrent--;
      saved = value;
    },
  });
  let complete = false;
  const first = queue.flush().then(() => {
    complete = true;
  });
  await turn();
  for (version = 2; version <= 50; version++) queue.request();
  version = 50;
  const latest = queue.flush();
  assert.equal(captures, 1);
  releases.shift()();
  await turn();
  assert.equal(complete, false);
  assert.equal(captures, 2);
  releases.shift()();
  await Promise.all([first, latest]);
  assert.deepEqual(writes, [1, 50]);
  assert.equal(peak, 1);
  assert.equal(saved, 50);
});

test("save queue defers capture until busy imports finish and can retry failed storage", async () => {
  let busy = true,
    value = "partial",
    saved,
    fail = true,
    captures = 0;
  const queue = S.createSaveQueue({
    canWrite: () => !busy,
    capture: () => {
      captures++;
      return value;
    },
    write: async (data) => {
      if (fail) throw Error("quota");
      saved = data;
    },
  });
  const pending = queue.flush();
  await turn();
  assert.equal(captures, 0);
  value = "complete";
  busy = false;
  queue.flush();
  await assert.rejects(pending, /quota/);
  fail = false;
  await queue.flush();
  assert.equal(saved, "complete");
  assert.equal(captures, 2);
});

test("a database already at a newer version opens at that version", async () => {
  const fs = require("node:fs"),
    vm = require("node:vm");
  const opened = [],
    saved = { id: "current", value: { decks: [{ title: "Kept" }] } };
  const conn = {
    objectStoreNames: { contains: () => false },
    transaction() {
      const tx = {
        objectStore: () => ({
          get: () => {
            const req = {};
            setImmediate(() => {
              req.result = saved;
              req.onsuccess();
              setImmediate(() => tx.oncomplete());
            });
            return req;
          },
        }),
      };
      return tx;
    },
  };
  const sandbox = {
    module: { exports: {} },
    require: () => require("../src/core/core.js"),
    indexedDB: {
      open: (...args) => {
        opened.push(args.length > 1 ? args[1] : null);
        const req = {};
        setImmediate(() => {
          if (args.length > 1) {
            req.error = { name: "VersionError" };
            req.onerror();
          } else {
            req.result = conn;
            req.onsuccess();
          }
        });
        return req;
      },
    },
  };
  vm.runInNewContext(
    fs.readFileSync(require.resolve("../src/core/persistence.js"), "utf8"),
    sandbox,
  );
  assert.equal(await sandbox.module.exports.get("state", "current"), saved);
  assert.deepEqual(opened, [2, null]);
});

test("blocked database upgrades keep restoration pending and reuse the original open request", async () => {
  const fs = require("node:fs"),
    vm = require("node:vm");
  const requests = [],
    events = [],
    saved = { id: "current", value: { decks: [{ title: "Protected work" }] } };
  const conn = {
    transaction() {
      const tx = {
        objectStore: () => ({
          get: () => {
            const req = {};
            setImmediate(() => {
              req.result = saved;
              req.onsuccess();
              setImmediate(() => tx.oncomplete());
            });
            return req;
          },
        }),
      };
      return tx;
    },
  };
  const sandbox = {
    module: { exports: {} },
    require: () => require("../src/core/core.js"),
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options.detail;
      }
    },
    dispatchEvent: (event) => {
      events.push([event.type, event.detail.blocked]);
    },
    indexedDB: {
      open: () => {
        const req = {};
        requests.push(req);
        return req;
      },
    },
  };
  vm.runInNewContext(
    fs.readFileSync(require.resolve("../src/core/persistence.js"), "utf8"),
    sandbox,
  );
  const storage = sandbox.module.exports;
  let settled = false;
  const first = storage.get("state", "current").then(
    (value) => {
      settled = true;
      return value;
    },
    (error) => {
      settled = true;
      return error;
    },
  );
  await turn();
  requests[0].onblocked?.();
  await turn();
  assert.equal(
    settled,
    false,
    "Blocked restore must not fall through to an editable empty session",
  );
  assert.deepEqual(events, [["proxystorageblocked", true]]);
  const second = storage.get("state", "current");
  await turn();
  assert.equal(
    requests.length,
    1,
    "Concurrent restore calls must share the still-pending upgrade",
  );
  requests[0].result = conn;
  requests[0].onsuccess();
  assert.equal(await first, saved);
  assert.equal(await second, saved);
  assert.deepEqual(events, [
    ["proxystorageblocked", true],
    ["proxystorageblocked", false],
  ]);
});
