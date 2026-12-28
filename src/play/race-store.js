/* The races of each deck in this browser: one book with all of them, and the whole game of
 * the few that can be seen again. They stay when the deck changes and when its game is dealt
 * again, in a database of their own that never touches the decks. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("./race.js") : root.PlayRace);
  if (node) module.exports = api;
  else root.PlayRaceStore = api;
})(globalThis, function (Race) {
  "use strict";
  const NAME = "proxy-mat-races";
  let ready = null;
  const wait = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  function open() {
    ready ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("books", { keyPath: "key" });
        request.result.createObjectStore("games", { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = db.onclose = () => {
          db.close();
          ready = null;
        };
        resolve(db);
      };
      request.onblocked = () => reject(Error("blocked"));
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }
  // A deck kept in the library has the same races wherever it is opened from.
  const keysOf = (deck) => [deck.libraryId, deck.id].filter(Boolean);
  async function found(store, deck) {
    for (const key of keysOf(deck)) {
      const book = await wait(store.get(key));
      if (book) return book;
    }
    return { ...Race.empty(), games: [] };
  }

  async function get(deck) {
    return found((await open()).transaction("books").objectStore("books"), deck);
  }
  // `saved` is the record of the game (record.js). Two tabs that finish together do not lose
  // a race: the book is read and written in one transaction.
  async function add(deck, run, saved) {
    const both = (await open()).transaction(["books", "games"], "readwrite"),
      books = both.objectStore("books"),
      games = both.objectStore("games"),
      [key, ...older] = keysOf(deck),
      before = await found(books, deck),
      { book, keep } = Race.add(before, run),
      whole = new Set(before.games);
    if (saved && keep.includes(run.id)) {
      games.put({ id: run.id, saved });
      whole.add(run.id);
    }
    for (const id of whole)
      if (!keep.includes(id)) {
        games.delete(id);
        whole.delete(id);
      }
    for (const other of older) books.delete(other);
    const next = { ...book, key, games: [...whole], when: Date.now() };
    await wait(books.put(next));
    return next;
  }
  // The end of that race was undone.
  async function drop(deck, id) {
    const store = (await open()).transaction("books", "readwrite").objectStore("books"),
      book = await found(store, deck);
    if (book.key) await wait(store.put(Race.drop(book, id)));
  }
  // The whole game of a race, or nothing when only its line was kept.
  async function game(id) {
    return (await wait((await open()).transaction("games").objectStore("games").get(id)))?.saved || null;
  }
  async function remove(deck) {
    const both = (await open()).transaction(["books", "games"], "readwrite"),
      books = both.objectStore("books"),
      { games } = await found(books, deck);
    for (const id of games) both.objectStore("games").delete(id);
    for (const key of keysOf(deck)) books.delete(key);
  }
  return { get, add, drop, game, remove };
});
