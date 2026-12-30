/* The games in this browser, one for each deck. They have their own database: a full or
 * blocked one never touches the decks. */
window.PlayStore = (() => {
  const NAME = "proxy-mat-play",
    MOST = 40;
  let ready = null;
  const wait = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  function open() {
    ready ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("games", { keyPath: "key" });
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
  const games = async (mode) => (await open()).transaction("games", mode).objectStore("games");
  // A deck kept in the library has the same game wherever it is opened from.
  const keysOf = (deck) => [deck.libraryId, deck.id].filter(Boolean);

  async function get(deck) {
    for (const key of keysOf(deck)) {
      const found = await wait((await games("readonly")).get(key));
      if (found) return found;
    }
    return null;
  }
  async function put(deck, saved) {
    const [key, ...older] = keysOf(deck),
      store = await games("readwrite");
    for (const other of older) store.delete(other);
    await wait(store.put({ ...saved, key, when: Date.now() }));
  }
  // The ones not touched for longest make room.
  async function tidy() {
    const store = await games("readwrite"),
      keys = await wait(store.getAllKeys());
    if (keys.length <= MOST) return;
    const all = await wait(store.getAll());
    all.sort((a, b) => b.when - a.when);
    for (const { key } of all.slice(MOST)) store.delete(key);
  }
  return { get, put, tidy };
})();
