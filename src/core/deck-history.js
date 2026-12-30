/* What happened to a deck: what came in, what left, which PDFs were made.
   It is found by comparing the list each time the deck is saved, so every way
   of editing is covered. Histories of two devices join without conflicts. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./core.js") : root.ProxyCore);
  if (node) module.exports = api;
  else root.DeckHistory = api;
})(globalThis, function (core) {
  "use strict";
  const MAX = 60;
  const TOGETHER = 30 * 60000;
  // What one kind of thing holds: a map from "name|section" to its printings,
  // each [id, qty, set, number]. The id is "" while it is not known. A back in
  // another edition adds its own [id, set, number] at the end.
  const groupKey = (name, section) => `${section || "mainboard"}|${name}`;
  const total = (prints) => prints.reduce((n, p) => n + p[1], 0);

  // The printing the person chose: a sharper scan put in its place by the site
  // does not count as another one.
  function chosen(card) {
    const p = card.prints?.[card.printIndex];
    if (!p) {
      const e = card.print || {};
      return [e.id || "", e.set || "", String(e.cn ?? "")];
    }
    if (card.scanSwap && card.scanSwap.to === p.id) {
      const from = card.prints.find((x) => x.id === card.scanSwap.from);
      return [
        card.scanSwap.from,
        from?.set || "",
        String(from?.collector_number ?? ""),
      ];
    }
    return [p.id, p.set || "", String(p.collector_number ?? "")];
  }
  function chosenBack(card) {
    const front = card.prints?.[card.printIndex]?.id ?? card.print?.id,
      back = card.backPrint || card.custom?.back;
    return back?.id && back.id !== front
      ? [back.id, back.set || "", String(back.collector_number ?? back.cn ?? "")]
      : [];
  }
  const backId = (p) => p[4] || "";
  const backOf = ([, , , , id, set, cn]) => (id ? { back: { id, set, cn } } : {});
  const isOut = (entry) => !!(entry.printExcluded ?? entry.custom?.printExcluded);
  // The cards of the deck or, with `only`, those it is true for.
  function stateOf(deck, only = () => true) {
    const state = {};
    const add = (entry) => {
      if (entry.section === "tokens" || !(entry.qty > 0) || !only(entry)) return;
      const [id, set, cn] = chosen(entry),
        back = chosenBack(entry);
      const prints = (state[groupKey(entry.name, entry.section)] ||= []);
      const same = prints.find(
        (p) => p[0] === id && p[2] === set && p[3] === cn && p[4] === back[0],
      );
      if (same) same[1] += entry.qty;
      else prints.push([id, entry.qty, set, cn, ...back]);
    };
    for (const list of [deck.cards, deck.deferredEntries, deck.failedEntries])
      (list || []).forEach(add);
    // A sideboard left out of the import still belongs to the deck.
    for (const section of ["sideboard", "maybeboard"])
      if (deck.loadedSections?.[section] === false)
        (deck.originalEntries || [])
          .filter((e) => e.section === section)
          .forEach(add);
    return state;
  }
  const samePrints = (a = [], b = []) => {
    if (total(a) !== total(b)) return false;
    // An edition not known yet is not another edition.
    if ([...a, ...b].some((p) => !p[0])) return true;
    const text = (list) =>
      list
        .map((p) => p[0] + " " + p[1] + " " + backId(p))
        .sort()
        .join();
    return text(a) === text(b);
  };
  const usable = (h) =>
    !!h &&
    Array.isArray(h.events) &&
    !!h.now &&
    typeof h.now === "object" &&
    !!h.have &&
    typeof h.have === "object";
  const newId = () =>
    typeof crypto === "object" && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 13)
      : Math.random().toString(36).slice(2, 15);
  const byTime = (a, b) =>
    a.to - b.to || a.from - b.from || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const cardsIn = (state) =>
    Object.values(state).reduce((n, prints) => n + total(prints), 0);
  function push(history, event) {
    // Always after what is there: two events in the same instant, or a clock
    // running behind the one of another device, must not trade places.
    const last = history.events.at(-1)?.to ?? -Infinity;
    const to = Math.max(event.to, last + 1);
    history.events = [
      ...history.events,
      { id: newId(), ...event, from: Math.max(event.from, last + 1), to },
    ].slice(-MAX);
  }

  // The cards the person took out of the PDF, or put back, while they stayed in the
  // deck. One that arrives or leaves with the mark is told by the list alone, and so is
  // another number of copies of a card that is out as a whole.
  function outChanges(old, state, out) {
    const changes = {};
    // A history from before this was kept has nothing to compare with.
    if (!old.out) return changes;
    for (const key of new Set([...Object.keys(old.out), ...Object.keys(out)])) {
      const [was, is] = [old.now[key], state[key]];
      if (!was || !is) continue;
      const before = old.out[key] || [],
        after = out[key] || [];
      if (total(before) === total(after)) continue;
      if (total(before) === total(was) && total(after) === total(is)) continue;
      changes[key] = [before, after];
    }
    return changes;
  }

  // Compares the deck with what was last seen and writes down the difference.
  // Returns whether the history changed.
  function record(deck, { at = Date.now(), type = "edit" } = {}) {
    const state = stateOf(deck),
      out = stateOf(deck, isOut);
    if (!usable(deck.history)) {
      if (!Object.keys(state).length) return false;
      deck.history = { now: state, out, have: {}, events: [] };
      push(deck.history, {
        // A deck older than its history did not arrive now.
        type: type === "start" ? "start" : "import",
        from: at,
        to: at,
        cards: cardsIn(state),
        changes: {},
      });
      return true;
    }
    const old = deck.history,
      changes = {};
    let loaded = false;
    for (const key of new Set([...Object.keys(old.now), ...Object.keys(state)])) {
      const before = old.now[key] || [],
        after = state[key] || [];
      // The set of a replaced scan may no longer be at hand; it was known once.
      for (const p of after)
        if (p[0] && !p[2]) {
          const was = before.find((q) => q[0] === p[0]);
          if (was) [, , p[2], p[3]] = was;
        }
      if (!samePrints(before, after)) changes[key] = [before, after];
      else if (JSON.stringify(before) !== JSON.stringify(after)) loaded = true;
    }
    const paper = outChanges(old, state, out),
      moved = Object.keys(paper).length > 0;
    if (!Object.keys(changes).length && !moved) {
      // Only details that were still unknown; nothing the person did.
      if (loaded || JSON.stringify(old.out) !== JSON.stringify(out))
        deck.history = { ...old, now: state, out };
      return false;
    }
    const history = { ...old, now: state, out, events: [...old.events] };
    deck.history = history;
    const last = history.events.at(-1);
    const joins = type === "edit" || type === "undo";
    if (joins && last?.type === type && at - last.to < TOGETHER) {
      const merged = { ...last.changes };
      for (const [key, [before, after]] of Object.entries(changes)) {
        const first = merged[key]?.[0] || before;
        if (samePrints(first, after)) delete merged[key];
        else merged[key] = [first, after];
      }
      const mergedOut = { ...last.out };
      for (const [key, [before, after]] of Object.entries(paper)) {
        const first = mergedOut[key]?.[0] || before;
        if (total(first) === total(after)) delete mergedOut[key];
        else mergedOut[key] = [first, after];
      }
      // Taken back, the event stays without changes: removed, it would return
      // from the library or from another device.
      const { out: _, ...event } = last;
      history.events[history.events.length - 1] = {
        ...event,
        to: Math.max(at, last.to),
        cards: cardsIn(state),
        changes: merged,
        ...(Object.keys(mergedOut).length ? { out: mergedOut } : {}),
      };
      return true;
    }
    push(history, {
      type,
      from: at,
      to: at,
      cards: cardsIn(state),
      changes,
      ...(moved ? { out: paper } : {}),
    });
    return true;
  }

  // One printed face as it looked: another edition, language or text is
  // another card on paper.
  function paperKey(card) {
    const [id] = chosen(card),
      [back] = chosenBack(card);
    const look = [
      card.lang || "en",
      card.overlayTexts || 0,
      card.forceEnglish ? 1 : 0,
      0, // an old setting: its place keeps the keys of what was already printed
      ...(card.customArt ? [card.customArt] : []),
      ...(back ? ["back " + back] : []),
    ];
    const plain =
      look[0] === "en" && !look[1] && !look[2] && !look[4];
    return (id || card.name) + (plain ? "" : "|" + hash(JSON.stringify(look)));
  }
  function hash(text) {
    let a = 0x811c9dc5,
      b = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x85ebca6b);
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  // Copies of the chosen decks holding only what no PDF has had yet, and
  // whether any of them has been in a PDF at all.
  function missing(decks, options = {}) {
    let cards = 0,
      known = false;
    const result = decks.map((deck) => {
      const have = usable(deck.history) ? { ...deck.history.have } : {};
      if (deck.selected !== false && Object.keys(have).length) known = true;
      const left = [];
      for (const { card } of core.printableCards([deck], options)) {
        const key = paperKey(card),
          had = Math.min(have[key] || 0, card.qty);
        if (had) have[key] -= had;
        if (card.qty === had) continue;
        left.push({ ...card, qty: card.qty - had });
        cards += card.qty - had;
      }
      return { ...deck, cards: left };
    });
    return { cards, known, decks: result };
  }
  // Only what printed() reads of it, small enough to be written down.
  const leftAsPaper = (left) => ({
    decks: left.decks.map((deck) => ({
      id: deck.id,
      cards: deck.cards.map((card) => ({ paper: paperKey(card), qty: card.qty })),
    })),
  });
  // `left` is what missing() returned when the PDF was asked for. After it,
  // the deck has on paper everything it held then.
  function printed(deck, left, { at = Date.now(), sheets, only = false, cards } = {}) {
    const mine = left.decks.find((d) => d.id === deck.id);
    if (!mine || !usable(deck.history)) return false;
    const have = { ...deck.history.have };
    let copies = 0;
    for (const card of mine.cards) {
      const key = card.paper || paperKey(card);
      have[key] = (have[key] || 0) + card.qty;
      copies += card.qty;
    }
    deck.history = { ...deck.history, have };
    push(deck.history, {
      type: "pdf",
      from: at,
      to: at,
      cards: cards ?? copies,
      sheets,
      ...(only ? { only: true } : {}),
      changes: {},
    });
    return true;
  }

  // Union of the events and the most ever printed of each card. `theirs` says
  // what the list is now, because it is the deck that stays.
  function merge(mine, theirs) {
    if (!usable(theirs)) return usable(mine) ? mine : undefined;
    if (!usable(mine)) return theirs;
    const events = new Map(mine.events.map((e) => [e.id, e]));
    for (const event of theirs.events) {
      const here = events.get(event.id);
      if (!here || byTime(here, event) < 0) events.set(event.id, event);
    }
    const have = { ...mine.have };
    for (const [key, qty] of Object.entries(theirs.have))
      have[key] = Math.max(have[key] || 0, qty);
    return {
      now: theirs.now,
      ...(theirs.out ? { out: theirs.out } : {}),
      have,
      events: [...events.values()].sort(byTime).slice(-MAX),
    };
  }
  // The history of a deck put together from two: its list is not a change by itself.
  const follow = (history, deck) =>
    usable(history) ? { ...history, now: stateOf(deck), out: stateOf(deck, isOut) } : history;
  // The same history gives the same mark on every device.
  function mark(history) {
    if (!usable(history)) return "";
    return hash(
      JSON.stringify([
        history.events.map((e) => [e.id, e.to]),
        Object.entries(history.have).sort(([a], [b]) => (a < b ? -1 : 1)),
      ]),
    );
  }

  const ORDER = { added: 0, removed: 1, qty: 2, printing: 3 };
  function change(key, [before, after]) {
    const cut = key.indexOf("|"),
      section = key.slice(0, cut),
      name = key.slice(cut + 1),
      a = total(before),
      b = total(after);
    // The printing that tells one side from the other.
    const other = (list, against) => {
      const p =
        list.find(
          (p) =>
            !against.some(
              (q) => q[0] === p[0] && q[1] === p[1] && backId(q) === backId(p),
            ),
        ) || list[0];
      return p ? { id: p[0], set: p[2], cn: p[3], ...backOf(p) } : null;
    };
    return {
      key,
      kind: a === b ? "printing" : !a ? "added" : !b ? "removed" : "qty",
      name,
      section,
      before: a,
      after: b,
      was: other(before, after),
      now: other(after, before),
    };
  }
  // The cards of an event that left the PDF or came back to it.
  function outChange(history, key, [before, after]) {
    const cut = key.indexOf("|"),
      left = total(after) > total(before),
      [p] = left ? after : before;
    return {
      key,
      kind: left ? "unprinted" : "printed",
      name: key.slice(cut + 1),
      section: key.slice(0, cut),
      before: total(before),
      after: total(after),
      now: { id: p[0], set: p[2], cn: p[3], ...backOf(p) },
      was: null,
      canUndo: !!history.now[key] && total(history.out?.[key] || []) !== total(before),
    };
  }
  // What the page shows, newest first.
  function view(history) {
    if (!usable(history)) return [];
    const told = history.events.filter(
      (e) =>
        !["edit", "undo"].includes(e.type) || Object.keys(e.changes || {}).length || Object.keys(e.out || {}).length,
    );
    return told.reverse().map((e) => ({
      id: e.id,
      type: e.type,
      from: e.from,
      to: e.to,
      cards: e.cards,
      sheets: e.sheets || 0,
      only: !!e.only,
      changes: Object.entries(e.changes || {})
        .map(([key, pair]) => ({
          ...change(key, pair),
          // Already as it was before: there is nothing to take back.
          canUndo: !samePrints(pair[0], history.now[key]),
        }))
        .sort(
          (a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name),
        ),
      out: Object.entries(e.out || {})
        .map(([key, pair]) => outChange(history, key, pair))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }
  const entriesOf = (state) =>
    Object.entries(state).flatMap(([key, prints]) => {
      const cut = key.indexOf("|");
      return prints.map((p) => {
        const [id, qty, set, cn] = p,
          custom = backOf(p);
        return {
          name: key.slice(cut + 1),
          section: key.slice(0, cut),
          qty,
          ...(id || set ? { print: { ...(id ? { id } : {}), set, cn } } : {}),
          ...(custom.back ? { custom } : {}),
        };
      });
    });
  // The list as it was right after an event, or null when it is gone.
  function listAt(history, eventId) {
    if (!usable(history)) return null;
    const at = history.events.findIndex((e) => e.id === eventId);
    if (at < 0) return null;
    const state = { ...history.now };
    for (const event of history.events.slice(at + 1).reverse())
      for (const [key, [before]] of Object.entries(event.changes || {}))
        if (before.length) state[key] = before;
        else delete state[key];
    return entriesOf(state);
  }
  const listNow = (deck) => entriesOf(stateOf(deck));

  // What to add (positive) or take away (negative) to go from one list to the
  // other, card by card. `entries` is how the second list names the card.
  function delta(before, after) {
    const groups = new Map();
    const add = (list, sign) => {
      for (const e of list || []) {
        if (e.section === "tokens") continue;
        const section = e.section || "mainboard",
          key = groupKey(core.normalize(e.name), section);
        if (!groups.has(key))
          groups.set(key, { name: e.name, section, qty: 0, entries: [] });
        const group = groups.get(key);
        group.qty += sign * e.qty;
        if (sign > 0) group.entries.push(e);
      }
    };
    add(before, -1);
    add(after, 1);
    return [...groups.values()].filter((g) => g.qty);
  }

  // How a deck goes from here to another list: the copies each card of it
  // ends with, and what has to be loaded.
  const heldBy = (deck) =>
    [deck.cards, deck.deferredEntries, deck.failedEntries].flatMap((l) => l || []);
  const isLeftOut = (deck, section) => deck.loadedSections?.[section] === false;
  const matcher = (deck) => {
    const held = heldBy(deck).filter((c) => c.section !== "tokens");
    return (name, section) =>
      held.filter(
        (c) =>
          (c.section || "mainboard") === section &&
          core.normalize(c.name) === core.normalize(name),
      );
  };
  // Only what changed at the source moves; what the person changed here stays.
  function planUpdate(deck, before, after) {
    const find = matcher(deck),
      qty = new Map(),
      load = [];
    const now = (c) => qty.get(c) ?? c.qty;
    for (const g of delta(before, after)) {
      if (isLeftOut(deck, g.section)) continue;
      const mine = find(g.name, g.section);
      if (g.qty < 0) {
        let left = -g.qty;
        for (const c of mine.reverse()) {
          const take = Math.min(left, now(c));
          if (take) qty.set(c, now(c) - take);
          left -= take;
        }
      } else if (mine.length) qty.set(mine[0], now(mine[0]) + g.qty);
      else {
        let left = g.qty;
        for (const e of g.entries) {
          const n = Math.min(left, e.qty);
          if (n) load.push({ ...e, qty: n });
          left -= n;
        }
      }
    }
    // Another edition at the source, for a card still in the old one here.
    const editions = (list) => {
      const map = new Map();
      for (const e of list) {
        const key = groupKey(core.normalize(e.name), e.section);
        map.set(key, map.has(key) ? null : e);
      }
      return map;
    };
    const was = editions(before);
    for (const [key, e] of editions(after)) {
      const old = was.get(key);
      if (!e?.print?.set || !old?.print?.set || isLeftOut(deck, e.section))
        continue;
      const same = (p, q) =>
        p.set.toLowerCase() === q.set.toLowerCase() &&
        String(p.cn ?? "") === String(q.cn ?? "");
      if (same(e.print, old.print)) continue;
      const [mine, other] = find(e.name, e.section || "mainboard");
      if (!mine || other || !now(mine)) continue;
      const [, set, cn] = chosen(mine);
      if (!same({ set, cn }, old.print)) continue;
      // The back the person picked stays.
      const [id, ...rest] = chosenBack(mine),
        custom = { ...e.custom, back: { id, set: rest[0], cn: rest[1] } };
      load.push({ ...e, qty: now(mine), ...(id ? { custom } : {}) });
      qty.set(mine, 0);
    }
    return { qty, load };
  }
  function planRestore(deck, eventId) {
    const target = listAt(deck.history, eventId);
    return target && planList(deck, target, listNow(deck));
  }
  // Takes back what one event did to one card, whatever came after it. The
  // rest of the deck stays.
  function planUndo(deck, eventId, key) {
    const event =
      usable(deck.history) && deck.history.events.find((e) => e.id === eventId);
    const pair = event && Object.hasOwn(event.changes || {}, key) && event.changes[key];
    if (!pair) return null;
    return planList(
      deck,
      entriesOf({ [key]: pair[0] }),
      entriesOf({ [key]: stateOf(deck)[key] || [] }),
    );
  }
  // The same for a card taken out of the PDF or put back: each copy of it in the deck and
  // whether it should be out.
  function planOut(deck, eventId, key) {
    const event =
      usable(deck.history) && deck.history.events.find((e) => e.id === eventId);
    const pair = event && Object.hasOwn(event.out || {}, key) && event.out[key];
    if (!pair) return null;
    const [before] = pair,
      mine = heldBy(deck).filter((c) => groupKey(c.name, c.section) === key),
      was = mine.filter((c) => before.some(([id]) => id === chosen(c)[0]));
    // Now in another edition, the card is still the one that was out.
    const out = new Set(before.length && !was.length ? mine : was);
    return new Map(mine.filter((c) => isOut(c) !== out.has(c)).map((c) => [c, out.has(c)]));
  }
  // From the list some cards have to the one they should have.
  function planList(deck, target, current) {
    const find = matcher(deck),
      qty = new Map(),
      load = [],
      groups = new Map();
    for (const e of [...target, ...current.map((e) => ({ ...e, qty: 0 }))]) {
      if (isLeftOut(deck, e.section)) continue;
      const key = groupKey(core.normalize(e.name), e.section);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ...e });
    }
    for (const wanted of groups.values()) {
      for (const c of find(wanted[0].name, wanted[0].section)) {
        const [id] = chosen(c),
          [back] = chosenBack(c);
        const match = wanted.find(
          (e) =>
            e.qty > 0 &&
            (!id ||
              !e.print?.id ||
              (e.print.id === id && e.custom?.back?.id === back)),
        );
        const n = match?.qty || 0;
        if (match) match.qty = 0;
        if (n !== c.qty) qty.set(c, n);
      }
      load.push(...wanted.filter((e) => e.qty > 0));
    }
    return { qty, load };
  }

  return {
    MAX,
    planUpdate,
    planRestore,
    planUndo,
    planOut,
    record,
    missing,
    leftAsPaper,
    printed,
    merge,
    follow,
    mark,
    view,
    listAt,
    listNow,
    delta,
  };
});
