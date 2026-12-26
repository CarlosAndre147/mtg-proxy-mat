const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/persistence.js");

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
  const put = async (_, row) => {
    writes.push(row.id);
    rows.set(row.id, structuredClone(row));
  };
  return {
    rows,
    writes,
    put,
    get: async (_, id) => structuredClone(rows.get(id)),
    update: async (_, id, decide) => {
      const next = decide(structuredClone(rows.get(id)));
      if (next) await put(_, next);
      return next || null;
    },
    list: async () =>
      [...rows.values()].map(({ id, title, sig, base, hist }) => ({
        id,
        title,
        sig,
        base,
        hist,
      })),
  };
}
// A session as it comes back from storage.
const reload = (value) => structuredClone(value);
const qty = (store, id) => store.rows.get(id).deck.cards[0].qty;
let serial = 0;
const libraryOf = (store, max) =>
  S.createLibrary(store, max, () => "new-" + ++serial);

test("a new deck enters the library once and is rewritten only when edited", async () => {
  const store = memory(),
    library = libraryOf(store),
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
  assert.equal(qty(store, "a"), 3);
});

test("the stored card keeps only its chosen printing and loads the rest later", async () => {
  const store = memory(),
    d = deck("a");
  await libraryOf(store).sync([d], {});
  const saved = store.rows.get("a").deck;
  assert.equal(saved.cards[0].prints.length, 1);
  assert.equal(saved.cards[0].catalogPartial, true);
  assert.equal(saved.librarySig, undefined);
  assert.equal(d.cards[0].prints.length, 2);
});

test("reloading an old copy of the session never writes over the library", async () => {
  const store = memory(),
    d = deck("a");
  await libraryOf(store).sync([d], {});
  // A recovery point, or a tab that stayed behind.
  const old = reload(d);
  d.cards[0].qty = 4;
  await libraryOf(store).sync([d], {});
  const library = libraryOf(store);
  await library.baseline([old]);
  await library.sync([old], {});
  old.selected = false;
  await library.sync([old], {});
  assert.equal(qty(store, "a"), 4);
  assert.equal(store.rows.size, 1);
});

test("an edit on an old copy becomes a record of its own", async () => {
  const store = memory(),
    d = deck("a", "Alfa");
  await libraryOf(store).sync([d], {});
  const old = reload(d);
  d.cards[0].qty = 4;
  await libraryOf(store).sync([d], {});
  old.cards[0].qty = 7;
  const result = await libraryOf(store).sync([old], {});
  assert.equal(qty(store, "a"), 4);
  assert.notEqual(old.libraryId, "a");
  assert.equal(old.title, "Alfa (1)");
  assert.equal(qty(store, old.libraryId), 7);
  assert.equal(result.renamed.length, 1);
});

test("a session never saved by the library does not take another state's record", async () => {
  const store = memory(),
    d = deck("a", "Alfa");
  const early = reload(d);
  d.cards[0].qty = 4;
  await libraryOf(store).sync([d], {});
  await libraryOf(store).sync([early], {});
  assert.equal(qty(store, "a"), 4);
  assert.equal(store.rows.size, 2);
});

test("a deck saved by the old version is adopted if equal and kept if not", async () => {
  const legacy = (d) => ({ id: "old", title: d.title, deck: reload(d) });
  const store = memory(),
    equal = { ...deck("a", "Alfa"), libraryId: "old" };
  store.rows.set("old", legacy(equal));
  const library = libraryOf(store);
  assert.equal(await library.baseline([equal]), 1);
  await library.sync([equal], {});
  assert.deepEqual(store.writes, []);
  equal.cards[0].qty = 2;
  await library.sync([equal], {});
  assert.deepEqual(store.writes, ["old"]);

  const other = memory(),
    ahead = { ...deck("a", "Alfa"), libraryId: "old" };
  other.rows.set("old", legacy(ahead));
  ahead.cards[0].qty = 3;
  const second = libraryOf(other);
  await second.baseline([ahead]);
  await second.sync([ahead], {});
  assert.deepEqual(other.writes, []);
  ahead.cards[0].qty = 5;
  await second.sync([ahead], {});
  assert.equal(qty(other, "old"), 1);
  assert.equal(qty(other, ahead.libraryId), 5);
});

test("a deleted deck stays deleted until the deletion is undone", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = deck("a");
  await library.sync([d], {});
  const record = store.rows.get("a");
  store.rows.delete("a");
  d.cards[0].qty = 4;
  await library.sync([d], {});
  assert.equal(store.rows.size, 0);
  assert.equal(library.isCurrent(d), true);
  store.rows.set("a", record);
  d.cards[0].qty = 5;
  await library.sync([d], {});
  assert.equal(qty(store, "a"), 5);
});

test("homonyms stay apart, identical imports are reused, shared copies are their own", async () => {
  const store = memory(),
    library = libraryOf(store);
  const first = deck("a", "Riders");
  await library.sync([first], {});
  await library.sync([deck("b", "Riders")], {});
  assert.equal(store.rows.size, 2);
  const again = { ...reload(first), id: "c", libraryId: undefined };
  await library.sync([again], {});
  assert.equal(again.libraryId, "a");
  const shared = {
    ...reload(first),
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
  await libraryOf(store).sync([d], {});
  assert.equal(store.rows.get("a").title, "Riders");
});

test("an empty deck waits for a card, and a deck a full library refused is not current", async () => {
  const store = memory(),
    library = libraryOf(store, 1);
  await library.sync([{ ...deck("e"), cards: [] }], {});
  assert.equal(store.rows.size, 0);
  await library.sync([deck("a")], {});
  const refused = deck("b");
  const result = await library.sync([refused], {});
  assert.equal(result.full, true);
  assert.equal(library.isCurrent(refused), false);
  assert.equal(store.rows.size, 1);
});

test("a failed write leaves the deck to be written again", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = deck("a");
  await library.sync([d], {});
  const update = store.update;
  store.update = async () => {
    throw Error("full");
  };
  d.cards[0].qty = 9;
  await assert.rejects(library.sync([d], {}), /full/);
  assert.equal(library.isCurrent(d), false);
  store.update = update;
  await library.sync([d], {});
  assert.equal(qty(store, "a"), 9);
});

test("opening from the library refreshes an untouched old copy and spares an edited one", async () => {
  const store = memory(),
    d = deck("a");
  await libraryOf(store).sync([d], {});
  const old = reload(d);
  assert.equal(S.openChoice(undefined, store.rows.get("a")), "add");
  assert.equal(S.openChoice(old, store.rows.get("a")), "activate");
  d.cards[0].qty = 4;
  await libraryOf(store).sync([d], {});
  assert.equal(S.openChoice(old, store.rows.get("a")), "refresh");
  old.cards[0].qty = 2;
  assert.equal(S.openChoice(old, store.rows.get("a")), "separate");
});

test("undoing a cleared session never doubles a deck that already came back", () => {
  const a = { id: "1", libraryId: "a" },
    b = { id: "2" };
  const back = { id: "9", libraryId: "a" },
    extra = { id: "3" };
  assert.equal(S.sameDeck(a, back), true);
  assert.equal(S.sameDeck(b, extra), false);
  const merged = S.mergeSessions([a, b], [back, extra]);
  assert.deepEqual(merged.decks, [back, b]);
  assert.deepEqual(merged.added, [extra]);
});

test("restored decks never share an id or a list of cards", () => {
  const cards = [{ name: "A" }];
  const [a, b] = S.separateDecks(
    [
      { id: "d", cards },
      { id: "d", cards },
    ],
    () => "fresh",
  );
  assert.equal(b.id, "fresh");
  assert.notEqual(a.cards, b.cards);
  b.cards[0].name = "B";
  assert.equal(a.cards[0].name, "A");
});

test("a record rewritten by the old version, equal to the session, gets no copy", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = deck("a");
  await library.sync([d], {});
  d.cards[0].qty = 3;
  const row = store.rows.get("a");
  delete row.sig;
  delete row.base;
  row.deck.cards[0].qty = 3;
  await library.sync([d], {});
  assert.equal(store.rows.size, 1);
  assert.equal(d.title, "Deck a");
});

const H = require("../src/core/deck-history.js");
const print = (d, at) =>
  H.printed(d, H.missing([d], {}), { at, sheets: 1 });
const printable = (d) => {
  d.cards[0].faces = ["face"];
  d.cards[0].english = { name: "Sol Ring", type_line: "Artifact" };
  return d;
};

test("a PDF reaches the record without counting as an edit", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = printable(deck("a"));
  H.record(d, { at: 0 });
  await library.sync([d], {});
  const { sig, updated } = store.rows.get("a");
  print(d, 1);
  assert.equal((await library.sync([d], {})).written, 1);
  const row = store.rows.get("a");
  assert.equal(row.sig, sig);
  assert.equal(row.updated, updated);
  assert.equal(H.view(row.deck.history)[0].type, "pdf");
  assert.equal(row.hist, H.mark(d.history));
  assert.equal((await library.sync([d], {})).written, 0);
});

test("importing the same list again finds what was printed before", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = printable(deck("a"));
  H.record(d, { at: 0 });
  print(d, 1);
  await library.sync([d], {});
  const again = printable(deck("b", "Deck a"));
  again.cards = structuredClone(d.cards);
  H.record(again, { at: 9 });
  await library.sync([again], {});
  assert.equal(again.libraryId, "a");
  assert.equal(H.missing([again], {}).cards, 0);
});

test("an edit keeps what another tab added to the history", async () => {
  const store = memory(),
    library = libraryOf(store),
    d = printable(deck("a"));
  H.record(d, { at: 0 });
  await library.sync([d], {});
  const tab = reload(d);
  print(tab, 1);
  await libraryOf(store).sync([tab], {});
  d.cards[0].qty = 3;
  H.record(d, { at: 2 });
  await library.sync([d], {});
  assert.deepEqual(
    H.view(store.rows.get("a").deck.history).map((e) => e.type),
    ["edit", "pdf", "import"],
  );
  assert.equal(H.missing([d], {}).cards, 2);
});
