// The scans kept for when there is no connection: whose they are, how many and when none
// is downloaded.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/offline/keep-pictures.js"), "utf8"),
  deckOf = (name, n) => ({ cards: Array.from({ length: n }, (_, i) => ({ prints: [{}], url: `${name}${i}` })) });

// Runs the keeper once over a table and a library, and says what stays.
async function keep({ table = [], library = {}, kept = [], quota, connection, room = Infinity, smaller, horde } = {}) {
  const pictures = new Set(kept),
    listeners = {},
    asked = [],
    tools = [];
  let finish;
  const over = new Promise((resolve) => (finish = resolve));
  vm.runInNewContext(SOURCE, {
    CARD_BACK_URL: "back",
    CardSymbols: { USUAL: ["T"], GROUPS: [["W/U"]], pictureOf: (code) => code },
    cardImageUrls: (card) => [card.url],
    PdfJob: { running: false },
    localStorage: { getItem: () => (horde ? JSON.stringify(horde) : null) },
    SessionUI: { ready: Promise.resolve(), decks: () => table },
    ProxyStorage: {
      list: async () => Object.entries(library).map(([id, { updated }]) => ({ id, updated })),
      get: async (_, id) => ({ deck: library[id].deck }),
    },
    navigator: {
      connection,
      serviceWorker: { controller: { postMessage: (message) => tools.push(message) }, addEventListener() {} },
      storage: { estimate: async () => quota || {} },
      locks: { request: async (_name, _options, work) => finish(await work({})) },
    },
    caches: {
      open: async () => ({
        keys: async () => [...pictures].map((url) => ({ url })),
        delete: async (url) => pictures.delete(url),
        async put(url) {
          if (pictures.size >= room) throw Object.assign(Error("full"), { name: "QuotaExceededError" });
          pictures.add(url);
        },
      }),
    },
    fetch: async (url) => {
      asked.push(url);
      return { ok: true, url: smaller || url, headers: new Map([["Content-Type", "image/jpeg"]]) };
    },
    document: { addEventListener() {} },
    addEventListener: (type, then) => (listeners[type] = then),
    setTimeout: (run) => setTimeout(run),
    clearTimeout,
    console,
  });
  listeners.load();
  await over;
  return { pictures: [...pictures].sort(), asked, tools };
}

test("the decks on the table and the last ones changed are kept, and what no deck uses goes", async () => {
  const { pictures, asked } = await keep({
    table: [deckOf("table", 2)],
    library: { a: { updated: 1, deck: deckOf("old", 1) }, b: { updated: 2, deck: deckOf("new", 1) } },
    kept: ["new0", "gone0"],
  });
  assert.deepEqual(pictures, ["back", "new0", "old0", "table0", "table1"]);
  assert.ok(!asked.includes("new0"), "what is here is not downloaded again");
});

test("past the limit, the decks nobody touched for longest are left out", async () => {
  const library = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`d${i}`, { updated: i, deck: deckOf(`d${i}-`, 100) }]),
  );
  const { pictures } = await keep({ library, kept: ["d0-0"] });
  assert.equal(pictures.length, 800);
  assert.ok(!pictures.some((url) => url.startsWith("d0-")));
  assert.ok(pictures.includes("d8-99"));
});

test("the cards of the horde are kept after the decks, for who has played against it", async () => {
  const horde = [{ id: "ab1" }, { id: "cd2" }],
    { pictures } = await keep({ table: [deckOf("table", 1)], horde });
  assert.deepEqual(pictures, [
    "back",
    "https://cards.scryfall.io/normal/front/a/b/ab1.jpg",
    "https://cards.scryfall.io/normal/front/c/d/cd2.jpg",
    "table0",
  ]);
  const full = await keep({ table: [deckOf("table", 900)], horde });
  assert.ok(!full.pictures.some((url) => url.startsWith("https")), "the decks have the room to themselves");
});

test("a browser short of space keeps fewer, and one that is full gives some back", async () => {
  const table = [deckOf("card", 100)];
  assert.equal((await keep({ table, quota: { quota: 20 * 150e3, usage: 0 } })).pictures.length, 10);
  assert.equal((await keep({ table, quota: { quota: 1e6, usage: 9e5 } })).pictures.length, 0);
  const full = await keep({ table, room: 40 });
  assert.ok(full.pictures.length < 40 && full.pictures.length > 20, String(full.pictures.length));
});

test("nothing is downloaded on data that is paid for", async () => {
  for (const connection of [{ saveData: true }, { type: "cellular" }]) {
    const { pictures, asked } = await keep({ table: [deckOf("card", 3)], kept: ["card1"], connection });
    assert.deepEqual(pictures, ["card1"]);
    assert.equal(asked.length, 0);
  }
});
