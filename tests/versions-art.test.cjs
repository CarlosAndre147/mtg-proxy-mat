/* The person's own pictures when a deck is put together from two, when one of two
   versions is chosen and when that is undone. The pictures stay in each browser and are
   cleared by what the saved decks point to, so a version forgotten there loses its own. */
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  vm = require("node:vm");
const { options, start, record, card, device } = require("./helpers/accounts.cjs");
const source = require("./helpers/app-source.cjs");
const Storage = require("../src/core/persistence.js");
const CustomArt = require("../src/core/custom-art.js");
const { createVersions } = require("../src/account/deck-versions.js");

const OLD = "0".repeat(40),
  OF_PC = "1".repeat(40),
  OF_PHONE = "2".repeat(40),
  ALTERNATE = "3".repeat(40);
const art = (photo, own) => [{ photo, fit: "art", x: 0.5, y: 0.5, zoom: 1, name: "", ...own }];

// The browser's own pictures: what is stored, and the clearing the page does, here with
// nothing given time to wait.
function photosOf(one, ...ids) {
  const from = source.indexOf("const CustomArtDecks = "),
    kept = new Set(ids);
  const context = vm.createContext({
    CustomArt,
    console,
    createLimiter: () => (run) => run(),
    localStorage: { getItem: () => null, setItem() {} },
    ProxyStorage: { each: async (store, see) => [...one.storage.stores[store].values()].forEach(see) },
    ArtPhotos: {
      prune: async (inUse) => {
        for (const id of kept) if (!inUse.has(id)) kept.delete(id);
        context.done();
      },
    },
  });
  context.window = { requestIdleCallback: (run) => run() };
  vm.runInContext(source.slice(from, source.indexOf("})();", from) + 5) + ";this.decks = CustomArtDecks;", context);
  return {
    add: (id) => kept.add(id),
    // Closed since: no deck is open on the table.
    clear: async () => {
      await new Promise((done) => {
        context.done = done;
        context.decks.tidySoon([]);
      });
      return [...kept].sort();
    },
  };
}
const paint = (name, own) => (d) => (d.cards.find((c) => c.name === name).customArt = own);
const artOf = (deck, name) => deck.cards.find((c) => c.name === name).customArt?.[0].photo;
const inLibrary = async (one, name) =>
  Object.fromEntries((await one.storage.list("decks")).map(({ id, title }) => [title, artOf(one.storage.stores.decks.get(id).deck, name)]));

async function pair(t) {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  const row = record("d1", "Alfa");
  row.deck.cards = ["A", "B", "C"].map((name) => card(name));
  await pc.save(row);
  await pc.edit("d1", paint("A", art(OLD)));
  await pc.sync();
  await phone.sync();
  return { pc, phone };
}
async function settle(...devices) {
  for (let turn = 0; turn < 4; turn++) for (const one of devices) await one.sync();
}

test("a picture put on each side is in the deck they make together", options, async (t) => {
  const { pc, phone } = await pair(t);
  await pc.edit("d1", paint("B", art(OF_PC)));
  await phone.edit("d1", paint("C", art(OF_PHONE, { second: { name: "", photo: ALTERNATE, x: 0.5, y: 0.5, zoom: 1 } })));
  await pc.sync();
  await settle(phone, pc);
  for (const [one, ...own] of [
    [pc, OLD, OF_PC],
    [phone, OF_PHONE, ALTERNATE],
  ]) {
    const [{ deck }] = one.storage.stores.decks.values();
    assert.equal(one.storage.stores.decks.size, 1);
    assert.deepEqual(["A", "B", "C"].map((name) => artOf(deck, name)), [OLD, OF_PC, OF_PHONE]);
    assert.equal(deck.cards.find((c) => c.name === "C").customArt[0].second.photo, ALTERNATE);
    assert.deepEqual(await photosOf(one, ...own).clear(), own.sort());
  }
});

// The same card with a picture of each side; both were made in the phone's browser or came
// to it in a file, so it has the two.
async function clash(t) {
  const { pc, phone } = await pair(t);
  await pc.edit("d1", paint("A", art(OF_PC)));
  await phone.edit("d1", paint("A", art(OF_PHONE)));
  await pc.sync();
  await settle(phone, pc);
  const versions = createVersions({ storage: phone.storage, newId: () => "left-" + Math.random() });
  return { pc, phone, versions, photos: photosOf(phone, OF_PC, OF_PHONE), found: (await versions.list())[0] };
}

test("two pictures for the same card leave two decks, each with its own", options, async (t) => {
  const { pc, phone, photos, found } = await clash(t);
  assert.deepEqual(found.cards.map(({ mine, theirs }) => [mine[0].customArt[0].photo, theirs[0].customArt[0].photo]), [[OF_PHONE, OF_PC]]);
  for (const one of [phone, pc])
    assert.deepEqual(await inLibrary(one, "A"), { Alfa: OF_PC, "Alfa (1)": OF_PHONE });
  assert.deepEqual(await photos.clear(), [OF_PC, OF_PHONE]);
});

for (const [which, kept, left] of [
  ["mine", OF_PHONE, OF_PC],
  ["theirs", OF_PC, OF_PHONE],
])
  test(`choosing "${which}" keeps the picture of the other in the recent sessions, and undoing brings it back`, options, async (t) => {
    const { pc, phone, versions, photos, found } = await clash(t);
    const undo = await versions.choose(found, which);
    await settle(phone, pc);
    for (const one of [phone, pc]) assert.deepEqual(await inLibrary(one, "A"), { Alfa: kept });
    const [session] = phone.storage.stores.history.values();
    assert.equal(artOf(session.value.decks[0], "A"), left);
    assert.deepEqual(await photos.clear(), [OF_PC, OF_PHONE]);
    await undo();
    await settle(phone, pc);
    for (const one of [phone, pc])
      assert.deepEqual(await inLibrary(one, "A"), { Alfa: OF_PC, "Alfa (1)": OF_PHONE });
    // Even with that session gone from the list.
    phone.storage.stores.history.clear();
    assert.deepEqual(await photos.clear(), [OF_PC, OF_PHONE]);
  });

test("once nothing points to it, a picture is let go", options, async (t) => {
  const { phone, versions, photos, found } = await clash(t);
  await versions.choose(found, "mine");
  phone.storage.stores.history.clear();
  assert.deepEqual(await photos.clear(), [OF_PHONE]);
});

test("what is saved says which picture goes where, and never holds the painted face", async () => {
  const cards = (...photos) => ["A", "B"].map((name, i) => ({ ...card(name), ...(photos[i] && { customArt: art(photos[i]) }) }));
  const row = { ...record("d1", "Alfa").deck, cards: cards(OF_PHONE, OF_PC) };
  // What is saved never has the painted face, which only that browser can make.
  const painted = { ...row, cards: row.cards.map((c) => ({ ...c, faces: ["data:image/jpeg;base64,AA"], plainFaces: ["https://cards.scryfall.io/a.jpg"], plainNative: true })) };
  const saved = Storage.libraryDeck(painted);
  assert.deepEqual(saved.cards.map((c) => [c.customArt[0].photo, c.faces[0], "plainFaces" in c]), [
    [OF_PHONE, "https://cards.scryfall.io/a.jpg", false],
    [OF_PC, "https://cards.scryfall.io/a.jpg", false],
  ]);
});
