/* The two decks that are left when the same card changed in two places, until somebody
   says which one stays. Both are decks like any other meanwhile, and choosing is never
   needed: these are only the pairs, in this browser. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("../core/deck-history.js") : root.DeckHistory,
    node ? require("../core/deck-merge.js") : root.DeckMerge,
  );
  if (node) module.exports = api;
  else root.DeckVersions = api;
})(globalThis, function (History, Merge) {
  "use strict";
  function createVersions({ storage, newId }) {
    const forget = (copy) =>
      storage.update("state", Merge.PAIRS, (row) =>
        row ? { ...row, list: row.list.filter((p) => p.copy !== copy) } : null,
      );
    async function open(pair) {
      const [mine, theirs] = [
        await storage.get("decks", pair.copy),
        await storage.get("decks", pair.original),
      ];
      if (!mine?.deck || !theirs?.deck) return null;
      const cards = Merge.differences(mine.deck, theirs.deck),
        isRenamed = nameOf(mine.title) !== nameOf(theirs.title);
      return cards.length || isRenamed ? { ...pair, mine, theirs, cards, isRenamed } : null;
    }
    // The number at the end is only how the copy was told apart.
    const nameOf = (title) => title.replace(/\s+\(\d+\)$/, "");
    return {
      // The pairs that still have something to choose. One of the decks deleted, or the
      // two made equal, settles it.
      async list() {
        const pairs = (await storage.get("state", Merge.PAIRS))?.list || [],
          found = [];
        for (const pair of pairs) {
          const seen = await open(pair);
          if (seen) found.push(seen);
          else await forget(pair.copy);
        }
        return found;
      },
      // "mine" puts the version of this browser in the place of the deck, "theirs" leaves
      // the deck as it is, and "both" only stops asking. What is not kept goes to the
      // recent sessions. Returns what takes it back, or null when a deck changed since.
      async choose({ original, copy, name, at, mine, theirs, isRenamed }, which) {
        const back = () => Merge.addPair(storage, { original, copy, name, at });
        if (which === "both") {
          await forget(copy);
          return back;
        }
        const isStill = (row, seen) =>
          !!row && storage.rowSignature(row) === storage.rowSignature(seen);
        if (!isStill(await storage.get("decks", copy), mine)) return null;
        const [kept, left] = which === "mine" ? [mine, theirs] : [theirs, mine],
          title = (isRenamed ? kept : theirs).title,
          deck = { ...kept.deck, title, libraryId: original },
          history = History.follow(History.merge(left.deck.history, deck.history), deck),
          { libraryId, ...gone } = left.deck;
        if (history) deck.history = history;
        await storage.put("history", {
          id: newId(),
          title: left.title,
          updated: Date.now(),
          value: {
            version: 1,
            decks: [{ ...gone, id: newId(), title: left.title }],
            settings: left.settings,
            updated: Date.now(),
          },
        });
        const written = await storage.update("decks", original, (row) =>
          isStill(row, theirs) ? { ...storage.recordOf(row, deck), id: original } : null,
        );
        if (!written) return null;
        await storage.removeIf("decks", copy, (row) => isStill(row, mine));
        await forget(copy);
        return async () => {
          await storage.update("decks", copy, (row) => (row ? null : mine));
          await storage.update("decks", original, (row) => (!row || isStill(row, written) ? theirs : null));
          await back();
        };
      },
    };
  }
  return { createVersions };
});
