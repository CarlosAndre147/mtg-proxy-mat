// The races in the browser: that a book survives the deck being kept in the library, that
// only the games worth it are kept whole, and that taking a race back forgets it.
const { test, beforeEach } = require("node:test"),
  assert = require("node:assert/strict");
const { Race } = require("./helpers/play-modes.cjs");

// As much of IndexedDB as the store uses. Values are copied on the way in and out, like there.
function memory() {
  const stores = new Map();
  const answer = (result) => {
    const request = { result };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const copy = (value) => value && structuredClone(value);
  const db = {
    createObjectStore: (name, { keyPath }) => stores.set(name, { keyPath, rows: new Map() }),
    transaction: () => ({
      objectStore(name) {
        const { keyPath, rows } = stores.get(name);
        return {
          get: (key) => answer(copy(rows.get(key))),
          put: (row) => answer(rows.set(row[keyPath], copy(row))),
          delete: (key) => answer(rows.delete(key)),
        };
      },
    }),
    close() {},
  };
  const open = () => {
    const request = { result: db };
    queueMicrotask(() => {
      if (!stores.size) request.onupgradeneeded();
      request.onsuccess();
    });
    return request;
  };
  return { open, stores };
}
let Store, stores;
beforeEach(() => {
  const own = memory();
  globalThis.indexedDB = { open: own.open };
  ({ stores } = own);
  delete require.cache[require.resolve("../src/play/race-store.js")];
  Store = require("../src/play/race-store.js");
});
const run = (id, turn, result = "won") => ({
  id,
  when: turn,
  result,
  turn,
  how: "life",
  foes: 1,
  life: 20,
  seed: 1,
  format: "constructed",
  list: [["bear", 4, "library", "Bear"]],
});

test("a deck without races has an empty book, and the first one opens it", async () => {
  const deck = { id: "tab" };
  assert.deepEqual((await Store.get(deck)).runs, []);
  await Store.add(deck, run("a", 6), { records: [1] });
  const book = await Store.get(deck);
  assert.equal(Race.read(book, Race.kinds(book.runs)[0]).best.turn, 6);
  assert.deepEqual(await Store.game("a"), { records: [1] });
  assert.equal(await Store.game("nobody"), null);
});

test("kept in the library, the deck brings its races along", async () => {
  await Store.add({ id: "tab" }, run("a", 6), {});
  const kept = { id: "tab", libraryId: "kept" };
  assert.equal((await Store.get(kept)).runs.length, 1);
  await Store.add(kept, run("b", 7), {});
  assert.deepEqual([...stores.get("books").rows.keys()], ["kept"]);
  assert.equal((await Store.get({ id: "other tab", libraryId: "kept" })).runs.length, 2);
});

test("only the best game and the last three stay whole", async () => {
  const deck = { id: "tab" };
  for (const [id, turn] of Object.entries({ a: 9, b: 4, c: 8, d: 8, e: 8, f: 8 }))
    await Store.add(deck, run(id, turn), { id });
  await Store.add(deck, run("g", 3, "gave"), {});
  assert.deepEqual([...stores.get("games").rows.keys()].sort(), ["b", "d", "e", "f"]);
  assert.equal((await Store.get(deck)).runs.length, 7, "every line stays");
});

test("an end that was undone is forgotten, and a deck that goes takes its games with it", async () => {
  const deck = { id: "tab" };
  await Store.add(deck, run("a", 6), {});
  await Store.add(deck, run("b", 5), {});
  await Store.drop(deck, "b");
  assert.deepEqual(
    (await Store.get(deck)).runs.map((each) => each.id),
    ["a"],
  );
  await Store.remove(deck);
  assert.equal(stores.get("books").rows.size + stores.get("games").rows.size, 0);
});
