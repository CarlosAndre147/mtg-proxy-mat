const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../app.js"), "utf8");
const core = require("../core.js");
function batch(respond) {
  const calls = [];
  const context = vm.createContext({
    Map,
    Set,
    SCRYFALL: "https://api.scryfall.com",
    ProxyCore: core,
    ownCards: async () => null, // our server out: Scryfall answers
    fetchRetry: async (url) => {
      calls.push(url);
      return respond(new URL(url));
    },
    sleep: async () => {},
    catalogCache: new Map(),
    rememberLookup: (cache, key, value) => cache.set(key, value),
    hasGoodImage: (c) => c.good !== false,
    printScore: () => 0,
    sanitizePrintedFields: (x) => x,
  });
  vm.runInContext(
    source.slice(
      source.indexOf("async function findLocalizedBatch("),
      source.indexOf("// Scryfall's printed_* fields"),
    ),
    context,
  );
  return { context, calls };
}
const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
test("normal without usable image permits a usable foil fallback", async () => {
  const { context, calls } = batch((url) =>
    ok(
      url.searchParams.get("q").includes("is:nonfoil")
        ? [
            {
              id: "normal",
              oracle_id: "a",
              lang: "en",
              good: false,
              finishes: ["nonfoil"],
            },
          ]
        : [{ id: "foil", oracle_id: "a", lang: "en", finishes: ["foil"] }],
    ),
  );
  const result = await context.findLocalizedBatch(["a"], "en");
  assert.equal(calls.length, 2);
  assert.equal(result.get("a").prints[0].id, "foil");
});
test("catalog requests normal prints first and only falls back for missing oracles", async () => {
  const { context, calls } = batch((url) => {
    const q = url.searchParams.get("q");
    return q.includes("is:nonfoil")
      ? ok([
          {
            id: "normal",
            oracle_id: "a",
            lang: "en",
            finishes: ["nonfoil", "foil"],
          },
        ])
      : ok([{ id: "foil", oracle_id: "b", lang: "en", finishes: ["foil"] }]);
  });
  const result = await context.findLocalizedBatch(["a", "b", "a"], "en");
  assert.equal(calls.length, 2);
  assert.match(new URL(calls[0]).searchParams.get("q"), /is:nonfoil/);
  assert.match(new URL(calls[1]).searchParams.get("q"), /oracleid:b/);
  assert.doesNotMatch(new URL(calls[1]).searchParams.get("q"), /oracleid:a/);
  assert.equal(result.get("a").prints[0].id, "normal");
  assert.equal(result.get("b").prints[0].id, "foil");
});
test("normal in English prevents requesting localized foil-only fallback", async () => {
  const { context, calls } = batch(() => ({ ok: false, status: 404 }));
  await context.findLocalizedBatch(["a"], "pt", {
    normalElsewhere: new Set(["a"]),
  });
  assert.equal(calls.length, 1);
});
test("a second deck reuses catalogs fetched for the first and gets its own arrays", async () => {
  const { context, calls } = batch((url) => {
    const q = url.searchParams.get("q");
    const ids = [...q.matchAll(/oracleid:(\w+)/g)].map((m) => m[1]);
    return ok(
      ids.map((id) => ({
        id: "print-" + id,
        oracle_id: id,
        lang: "en",
        finishes: ["nonfoil"],
      })),
    );
  });
  const first = await context.findLocalizedBatch(["a", "b"], "en");
  const second = await context.findLocalizedBatch(["b", "c"], "en");
  assert.equal(calls.length, 2);
  assert.doesNotMatch(new URL(calls[1]).searchParams.get("q"), /oracleid:b/);
  assert.equal(second.get("b").prints[0].id, "print-b");
  assert.notEqual(second.get("b").prints, first.get("b").prints);
  second.get("b").prints.push({ id: "exact" });
  assert.equal(first.get("b").prints.length, 1);
});
test("network/server errors do not pretend normal editions are absent", async () => {
  const { context, calls } = batch(() => ({ ok: false, status: 503 }));
  await assert.rejects(context.findLocalizedBatch(["a"], "en"), /503/);
  assert.equal(calls.length, 1);
});
test("restored catalog drops other foil choices while keeping selected image and index", () => {
  const selected = { id: "foil", finishes: ["foil"] };
  const normal = { id: "normal", finishes: ["nonfoil"] };
  const entry = {
    prints: [normal, { id: "other", finishes: ["foil"] }, selected],
    printIndex: 2,
    faces: ["exact-large.jpg"],
    qty: 9,
  };
  const context = vm.createContext({ ProxyCore: core });
  const start = source.indexOf("function preferNormalCardPrints(");
  assert.ok(start >= 0);
  vm.runInContext(
    source.slice(start, source.indexOf("function normalizeImageDeck(", start)),
    context,
  );
  context.preferNormalCardPrints(entry);
  assert.deepEqual(
    entry.prints.map((p) => p.id),
    ["normal", "foil"],
  );
  assert.equal(entry.printIndex, 1);
  assert.equal(entry.prints[entry.printIndex], selected);
  assert.deepEqual(entry.faces, ["exact-large.jpg"]);
  assert.equal(entry.qty, 9);
});
function entryBuilder(respond) {
  const calls = [];
  const context = vm.createContext({
    ProxyCore: core,
    SCRYFALL: "https://api.scryfall.com",
    TOKEN_LAYOUTS: new Set(),
    printScore: () => 0,
    hasGoodImage: () => true,
    sleep: async () => {},
    buildFaces: async (entry) => [
      entry.prints[entry.printIndex].id + "-large.jpg",
    ],
    computeStatus: () => "localized",
    ownCards: async () => null, // our server out: Scryfall answers
    fetchRetry: async (url) => {
      calls.push(url);
      return respond(url);
    },
  });
  const start = source.indexOf("async function buildCardEntry(");
  vm.runInContext(
    source.slice(start, source.indexOf("// Whether the selected print", start)),
    context,
  );
  return { context, calls };
}
const print = (id, finishes, lang = "en") => ({
  id,
  finishes,
  lang,
  oracle_id: "oracle",
  name: "Card",
  set: "abc",
  collector_number: id,
  released_at: "2020-01-01",
});
test("new cards prefer normals across languages but explicit selected foil stays exact", async () => {
  const foil = print("foil", ["foil"], "pt"),
    normal = print("normal", ["nonfoil"]);
  const { context, calls } = entryBuilder(() => {
    throw Error("unexpected lookup");
  });
  const newEntry = await context.buildCardEntry(
    normal,
    "pt",
    { prints: [foil] },
    { prints: [normal] },
  );
  assert.deepEqual(
    Array.from(newEntry.prints, (p) => p.id),
    ["normal"],
  );
  const savedEntry = await context.buildCardEntry(
    normal,
    "pt",
    { prints: [foil] },
    { prints: [normal] },
    { id: "foil" },
  );
  assert.equal(savedEntry.prints[savedEntry.printIndex].id, "foil");
  assert.equal(savedEntry.faces[0], "foil-large.jpg");
  assert.equal(calls.length, 0);
});
test("missing exact selected foil is fetched singly and kept, other foil editions are absent", async () => {
  const normal = print("normal", ["nonfoil"]),
    foil = print("selected", ["foil"]);
  const { context, calls } = entryBuilder(() => ({
    ok: true,
    status: 200,
    json: async () => foil,
  }));
  const entry = await context.buildCardEntry(
    normal,
    "en",
    null,
    { prints: [normal] },
    { id: "selected" },
  );
  assert.deepEqual(calls, ["https://api.scryfall.com/cards/selected"]);
  assert.equal(entry.prints[entry.printIndex].id, "selected");
  assert.equal(entry.faces[0], "selected-large.jpg");
});
test("foil-only card remains importable without a normal printing", async () => {
  const foil = print("only", ["foil"]);
  const { context } = entryBuilder(() => {
    throw Error("unexpected lookup");
  });
  const entry = await context.buildCardEntry(foil, "en", null, {
    prints: [foil],
  });
  assert.equal(entry.prints[entry.printIndex].id, "only");
});
