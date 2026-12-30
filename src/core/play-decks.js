/* The decks that were asked for only to be played. They have a place of their own in this
 * browser and never go to the table, which is what is going to be printed, unless the
 * person sends them there. Each one is named after what was asked (Loads.toPlay), so the
 * same precon or list is always the same game. */
window.PlayDecks = (() => {
  "use strict";
  const NAME = "proxy-mat-play-decks",
    MOST = 12;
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
        // What a list of them shows is apart from the decks, which are big.
        request.result.createObjectStore("about", { keyPath: "id" });
        request.result.createObjectStore("decks", { keyPath: "id" });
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
  // Without room, or in a private window, a deck lasts while its page does.
  const here = new Map();
  async function both(mode, act) {
    const turn = (await open()).transaction(["about", "decks"], mode);
    return act(turn.objectStore("about"), turn.objectStore("decks"));
  }

  const about = async (id) => (here.has(id) ? here.get(id).about : both("readonly", (rows) => wait(rows.get(id))).catch(() => null));
  const list = () =>
    both("readonly", (rows) => wait(rows.getAll())).then(
      (rows) => rows.sort((a, b) => b.when - a.when),
      () => [],
    );
  async function get(id) {
    if (here.has(id)) return here.get(id).deck;
    return (await both("readonly", (_, decks) => wait(decks.get(id))).catch(() => null))?.deck || null;
  }
  // What a line about a deck shows: how many cards it is played with, and the art of its
  // commander or of its first card.
  function face({ id, title, cards = [], deferredEntries = [] }) {
    const all = [...cards, ...deferredEntries].filter(({ section }) => !["sideboard", "maybeboard", "tokens"].includes(section)),
      first = all.find(({ section }) => section === "commander") || all[0],
      print = first?.prints?.[first.printIndex] || first?.english || first?.card,
      uris = print?.image_uris || print?.card_faces?.[0]?.image_uris;
    return {
      id,
      title,
      count: all.reduce((n, { qty }) => n + (qty || 1), 0),
      art: (uris?.large || uris?.normal || "").replace(/\/(normal|large)\//, "/art_crop/"),
    };
  }
  async function put(deck, ask) {
    const row = { ...face(deck), ask, when: Date.now() };
    here.set(deck.id, { about: row, deck });
    try {
      await both("readwrite", (rows, decks) => {
        rows.put(row);
        return wait(decks.put({ id: deck.id, deck }));
      });
      for (const { id } of (await list()).slice(MOST)) await remove(id);
    } catch (error) {
      console.error("Keeping the deck of a game:", error);
    }
  }
  async function remove(id) {
    here.delete(id);
    await both("readwrite", (rows, decks) => {
      rows.delete(id);
      return wait(decks.delete(id));
    }).catch(() => {});
  }
  // Played again, it goes to the top of the list.
  async function touch(id) {
    const row = await about(id);
    if (row) await both("readwrite", (rows) => wait(rows.put({ ...row, when: Date.now() }))).catch(() => {});
  }

  // The deck of a game: the one kept here, or the one that is coming. A link is read again
  // whenever it is asked for, since its deck may have changed; what is kept answers when it
  // cannot be read.
  async function bring(id) {
    let stop = () => {};
    const coming = new Promise((resolve, reject) => {
      const look = (load, before) => {
        if (load?.id === id && load.state === "failed") reject(load.error);
        else if (!load && before?.id === id) before.state === "landed" ? resolve() : reject(null);
      };
      stop = Loads.watch(look);
      look(Loads.get(id), null);
    });
    coming.catch(() => {});
    try {
      const kept = await get(id),
        load = Loads.get(id),
        mayChange = ["link", "archidekt"].includes(load?.ask.type);
      if (kept && !mayChange) {
        if (load) Loads.end(id);
        return kept;
      }
      if (!load) return kept || (await get(id));
      try {
        await coming;
      } catch (error) {
        if (!kept) throw error;
        if (Loads.get(id)) Loads.end(id);
        return kept;
      }
      return await get(id);
    } finally {
      stop();
    }
  }
  return { face, put, get, about, list, remove, touch, bring };
})();
