/* Two versions of a deck that came from the same one, put together card by card.
   What only one side changed stays changed. What both changed in different ways
   leaves two decks, which are the same in everything else. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./core.js") : root.ProxyCore,
    node ? require("./deck-history.js") : root.DeckHistory,
  );
  if (node) module.exports = api;
  else root.DeckMerge = api;
})(globalThis, function (core, History) {
  "use strict";
  const LISTS = ["cards", "deferredEntries", "failedEntries"],
    // Where the deck came from goes as a whole, and never makes two decks of one.
    ORIGIN = ["source", "originalEntries", "reference", "precon", "isCustom"],
    CHOICES = ["printOptions", "loadedSections"];

  function hash(text) {
    let a = 0x811c9dc5,
      b = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x85ebca6b);
    }
    return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
  }
  // A sharper scan the site put in the place of another is not a change of the person, and
  // neither are the marks that go with one.
  function chosen({ scanSwap, scanSoft, manual, usedMT, ...entry }) {
    return { ...entry, print: scanSwap?.from || entry.print?.id || entry.print };
  }
  // The copies of each card, wherever they are: one that went to the sideboard on one side
  // and changed on the other is the same card, and must not end in both places.
  function groupsOf(deck, portable = core.portableSession([deck]).decks[0]) {
    const groups = new Map();
    for (const list of LISTS)
      (portable[list] || []).forEach((entry, i) => {
        const key = core.normalize(entry.name),
          own = deck[list][i];
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({
          list,
          own,
          text: JSON.stringify([list, chosen(entry), own.customArt || 0]),
        });
      });
    return groups;
  }
  const textOf = (group) => (group ? hash(group.map((e) => e.text).sort().join()) : "");

  // What is needed of a deck to tell, later, what each side changed in it.
  function print(deck) {
    const [portable] = core.portableSession([deck]).decks,
      groups = {};
    for (const [key, group] of groupsOf(deck, portable)) groups[key] = textOf(group);
    return {
      title: deck.title,
      origin: originOf(deck, portable),
      ...Object.fromEntries(CHOICES.map((name) => [name, portable[name] || {}])),
      groups,
    };
  }
  const originOf = (deck, { source, originalEntries, isCustom }) =>
    hash(JSON.stringify([source, originalEntries, deck.reference || "", !!isCustom]));

  // The side to follow: "theirs" when both are the same, null when they disagree.
  const side = (base, mine, theirs) =>
    mine === theirs || mine === base ? "theirs" : theirs === base ? "mine" : null;

  const inOrder = (keys, others) => keys.filter((key) => others.has(key)).join("\n");
  // The order of one side, with what only the other has beside its neighbours.
  function orderOf(base, mine, theirs) {
    const known = new Set(Object.keys(base)),
      moved =
        inOrder([...mine.keys()], known) !==
        inOrder([...known], mine),
      [first, second] = moved ? [mine, theirs] : [theirs, mine],
      order = [...first.keys()];
    let last = -1;
    for (const key of second.keys()) {
      const at = order.indexOf(key);
      if (at >= 0) last = at;
      else {
        while (last + 1 < order.length && !second.has(order[last + 1])) last++;
        order.splice(++last, 0, key);
      }
    }
    return order;
  }

  // `base` is the print of the deck both came from. When nothing disagrees `mine` and
  // `theirs` are the same deck; otherwise each keeps its own side of what does.
  function merge(base, mine, theirs) {
    const decks = { mine, theirs },
      parts = {},
      prints = {};
    for (const who of ["mine", "theirs"]) {
      parts[who] = groupsOf(decks[who]);
      prints[who] = print(decks[who]);
    }
    const order = orderOf(base.groups, parts.mine, parts.theirs),
      sides = new Map(
        order.map((key) => [
          key,
          side(base.groups[key] || "", textOf(parts.mine.get(key)), textOf(parts.theirs.get(key))),
        ]),
      ),
      title = side(base.title, prints.mine.title, prints.theirs.title),
      origin = side(base.origin, prints.mine.origin, prints.theirs.origin) || "mine",
      history = History.merge(theirs.history, mine.history);
    function build(preferred) {
      const deck = { ...mine, title: decks[title || preferred].title };
      const take = (name, value) => {
        if (value === undefined) delete deck[name];
        else deck[name] = value;
      };
      for (const name of ORIGIN) take(name, decks[origin][name]);
      for (const name of CHOICES) {
        if (!mine[name] && !theirs[name]) continue;
        const was = base[name] || {},
          values = {};
        for (const key of new Set([...Object.keys(mine[name] || {}), ...Object.keys(theirs[name] || {})])) {
          const { [key]: value } =
            decks[side(was[key], mine[name]?.[key], theirs[name]?.[key]) || "mine"][name] || {};
          if (value !== undefined) values[key] = value;
        }
        deck[name] = values;
      }
      for (const name of LISTS) if (deck[name]) deck[name] = [];
      for (const key of order)
        for (const { list, own } of parts[sides.get(key) || preferred].get(key) || [])
          (deck[list] ||= []).push(structuredClone(own));
      if (history) deck.history = History.follow(history, deck);
      return deck;
    }
    const isOne = !!title && ![...sides.values()].includes(null),
      own = build("mine");
    return { isOne, mine: own, theirs: isOne ? own : build("theirs") };
  }

  // The cards that are not the same in two decks, as each of them has it.
  function differences(mine, theirs) {
    const a = groupsOf(mine),
      b = groupsOf(theirs),
      own = (group) => (group || []).map((e) => e.own);
    return [...new Set([...a.keys(), ...b.keys()])]
      .filter((key) => textOf(a.get(key)) !== textOf(b.get(key)))
      .map((key) => {
        const [mine, theirs] = [own(a.get(key)), own(b.get(key))],
          { name } = mine[0] || theirs[0];
        return { name, mine, theirs };
      });
  }

  /* ---- The versions each deck went through in this browser ---- */

  // Only the prints of the last ones: what a change made here, or on a table that
  // stayed behind, started from. A version on its way to the account is `tried`
  // until an answer comes, because it may have arrived all the same.
  const KEPT = 3,
    TRIED = 5,
    rowOf = (id) => "versions:" + id;
  function createTrail(storage) {
    const change = async (id, edit) => {
      try {
        await storage.update("state", rowOf(id), (row) => ({
          id: rowOf(id),
          list: edit(row?.list || []),
        }));
        return true;
      } catch (error) {
        // Without room, two versions stay two decks.
        if (error?.name !== "QuotaExceededError") throw error;
        return false;
      }
    };
    const without = (list, sig) => list.filter((v) => v.sig !== sig);
    const versions = async (id) => (await storage.get("state", rowOf(id)))?.list || [];
    function printOf(deck) {
      try {
        return print(deck);
      } catch {
        return null;
      }
    }
    return {
      find: async (id, sig) =>
        (sig && (await versions(id)).find((v) => v.sig === sig)?.print) || null,
      // The deck stands on this version from now on.
      async stand(id, sig, deck) {
        const made = printOf(deck);
        return (
          !!made &&
          change(id, (list) =>
            [
              ...without(list, sig).filter((v) => v.print).map(({ sig, print }) => ({ sig, print })),
              { sig, print: made },
            ].slice(-KEPT),
          )
        );
      },
      // On its way to the account; no deck when what goes is the deletion.
      tries: (id, sig, deck, hist) =>
        change(id, (list) => {
          const others = without(list, sig),
            tried = { sig, tried: true, hist, print: deck && printOf(deck) };
          return [
            ...others.filter((v) => !v.tried),
            ...[...others.filter((v) => v.tried), tried].slice(-TRIED),
          ];
        }),
      tried: async (id, sig) => (await versions(id)).find((v) => v.tried && v.sig === sig) || null,
      clear: (id) => storage.remove("state", rowOf(id)),
    };
  }

  /* ---- Decks with two versions, waiting for somebody to choose ---- */

  const PAIRS = "pairs";
  const addPair = (storage, pair) =>
    storage.update("state", PAIRS, (row) => ({
      id: PAIRS,
      list: [...(row?.list || []).filter((p) => p.copy !== pair.copy), pair],
    }));

  return { print, merge, differences, createTrail, addPair, PAIRS };
});
