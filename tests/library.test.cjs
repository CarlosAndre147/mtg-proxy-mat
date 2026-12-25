const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../persistence.js");

const card = (name, id, qty = 1) => ({
  name,
  qty,
  section: "mainboard",
  lang: "en",
  prints: [
    { id, set: "abc", collector_number: "1", lang: "en" },
    { id: id + "-alt", set: "xyz", collector_number: "2", lang: "en" },
  ],
  printIndex: 0,
});
const deck = (id, title = "Deck " + id) => ({
  id,
  title,
  selected: true,
  cards: [card("Sol Ring", "p-" + id)],
  deferredEntries: [],
  failedEntries: [],
  originalEntries: [],
});
function memory() {
  const rows = new Map();
  const writes = [];
  return {
    rows,
    writes,
    get: async (_, id) => rows.get(id),
    put: async (_, row) => {
      writes.push(row.id);
      rows.set(row.id, structuredClone(row));
    },
    list: async () =>
      [...rows.values()].map(({ id, title, sig, base }) => ({
        id,
        title,
        sig,
        base,
      })),
  };
}

test("a new deck enters the library once and is rewritten only when edited", async () => {
  const store = memory(),
    library = S.createLibrary(store),
    d = deck("a");
  await library.sync([d], {});
  await library.sync([d], {});
  d.selected = false;
  await library.sync([d], {});
  assert.equal(d.libraryId, "a");
  assert.deepEqual(store.writes, ["a"]);
  d.cards[0].qty = 3;
  await library.sync([d], {});
  assert.deepEqual(store.writes, ["a", "a"]);
  assert.equal(store.rows.get("a").deck.cards[0].qty, 3);
});

test("the stored card keeps only its chosen printing and loads the rest later", async () => {
  const store = memory(),
    d = deck("a");
  await S.createLibrary(store).sync([d], {});
  const saved = store.rows.get("a").deck.cards[0];
  assert.equal(saved.prints.length, 1);
  assert.equal(saved.catalogPartial, true);
  assert.equal(d.cards[0].prints.length, 2);
  assert.equal(d.cards[0].catalogPartial, undefined);
});

test("a saved deck is not duplicated and a deleted one stays deleted", async () => {
  const store = memory(),
    library = S.createLibrary(store),
    d = { ...deck("new-session-id"), libraryId: "old" };
  store.rows.set("old", { id: "old", title: d.title, deck: {} });
  library.baseline([d]);
  await library.sync([d], {});
  assert.deepEqual(store.writes, []);
  d.cards[0].qty = 2;
  await library.sync([d], {});
  assert.deepEqual(store.writes, ["old"]);
  store.rows.delete("old");
  d.cards[0].qty = 4;
  await library.sync([d], {});
  assert.equal(store.rows.size, 0);
});

test("homonyms stay apart, identical imports are reused, shared copies are their own", async () => {
  const store = memory(),
    library = S.createLibrary(store);
  const first = deck("a", "Riders");
  await library.sync([first], {});
  const other = deck("b", "Riders");
  await library.sync([other], {});
  assert.equal(store.rows.size, 2);
  const again = { ...structuredClone(first), id: "c", libraryId: undefined };
  await library.sync([again], {});
  assert.equal(again.libraryId, "a");
  assert.equal(store.rows.size, 2);
  const shared = {
    ...structuredClone(first),
    id: "d",
    libraryId: undefined,
    ownCopy: true,
  };
  await library.sync([shared], {});
  assert.equal(shared.libraryId, "d");
  assert.equal(store.rows.size, 3);
});

test("a session-only suffix does not rename the library deck", async () => {
  const store = memory(),
    d = {
      ...deck("a", "Riders (1)"),
      libraryTitle: "Riders",
      sessionTitle: "Riders (1)",
    };
  await S.createLibrary(store).sync([d], {});
  assert.equal(store.rows.get("a").title, "Riders");
});

test("an empty deck waits for a card and a full library says so", async () => {
  const store = memory(),
    library = S.createLibrary(store, 1);
  const empty = { ...deck("e"), cards: [] };
  await library.sync([empty], {});
  assert.equal(store.rows.size, 0);
  await library.sync([deck("a")], {});
  const result = await library.sync([deck("b")], {});
  assert.equal(result.full, true);
  assert.equal(store.rows.size, 1);
});

test("a sharper scan is saved with the deck, and the same list still finds it", async () => {
  const store = memory(),
    library = S.createLibrary(store);
  const first = deck("a");
  const list = structuredClone(first);
  await library.sync([first], {});
  Object.assign(first.cards[0], {
    printIndex: 1,
    scanSwap: { from: "p-a", to: "p-a-alt" },
    scanSoft: true,
  });
  await library.sync([first], {});
  const [saved] = store.rows.get("a").deck.cards;
  assert.equal(saved.prints[0].id, "p-a-alt");
  assert.deepEqual(saved.scanSwap, { from: "p-a", to: "p-a-alt" });
  assert.equal(saved.scanSoft, true);
  const again = { ...list, id: "b" };
  await library.sync([again], {});
  assert.equal(again.libraryId, "a");
  assert.equal(store.rows.size, 1);
});
