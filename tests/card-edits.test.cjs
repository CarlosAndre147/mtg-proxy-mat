// Edits of a card that meet something else still running.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const app = require("./helpers/app-source.cjs");
const cut = (from, to) => {
  const start = app.indexOf(from),
    end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return app.slice(start, end);
};
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

// The grid functions of src/app over a session that works like the real one:
// one operation at a time, and the open deck shares the `cards` array.
function table(names) {
  const classes = new Set();
  let busy = false;
  const deck = {
    cards: names.map((name) => ({ name, qty: 1, section: "mainboard" })),
  };
  const ctx = vm.createContext({
    ...require("./helpers/no-pictures.cjs"),
    document: { body: { classList: { contains: (c) => classes.has(c) } } },
    t: (key) => key,
    pruneOrphanTokens() {},
    refreshGridCounts() {},
    focused: [],
    SessionUI: {
      decks: () => [deck],
      activeDeck: () => deck,
      changed: () =>
        vm.runInContext("SessionUI.activeDeck().cards = cards", ctx),
      run: async (action) => {
        if (busy) throw Error("session.busy");
        busy = true;
        classes.add("session-busy");
        try {
          return await action();
        } finally {
          busy = false;
          classes.delete("session-busy");
        }
      },
    },
    Undo: { push: ({ undo }) => (ctx.undo = undo) },
    renderGrid: () => ctx.SessionUI.changed(),
  });
  ctx.focusTile = (card) => ctx.focused.push([card.name, busy]);
  ctx.window = ctx;
  vm.runInContext(
    "let cards = SessionUI.activeDeck().cards;" +
      cut("const sessionBusy", ";") +
      ";" +
      cut("function setCardQuantity(", "// − n + over the card") +
      cut("function removeCard(", "/* ----") +
      ";Object.assign(globalThis, { removeCard, setCardQuantity });",
    ctx,
  );
  const list = () => deck.cards.map((c) => `${c.name}${c.qty}`).join(" ");
  return { ctx, deck, list };
}
// What "use a collection" does: works on copies and swaps the list at the end.
const useCollection = ({ ctx, deck }) =>
  ctx.SessionUI.run(async () => {
    const next = deck.cards.map((c) => ({ ...c }));
    await later();
    deck.cards = next;
    vm.runInContext("cards = SessionUI.activeDeck().cards", ctx);
  });
// What loading the sideboard does: adds to the list the deck had at the start.
const loadSideboard = ({ ctx, deck }) => {
  const list = deck.cards;
  return ctx.SessionUI.run(async () => {
    await later();
    list.push({ name: "S", qty: 1, section: "sideboard" });
    ctx.SessionUI.changed();
  });
};

test("undoing a removal waits its turn while the session is busy", async () => {
  for (const [load, end] of [
    [useCollection, "A1 B1 C1"],
    [loadSideboard, "A1 B1 C1 S1"],
  ]) {
    const page = table(["A", "B", "C"]);
    page.ctx.removeCard(page.deck.cards[1]);
    assert.equal(page.list(), "A1 C1");
    const loading = load(page);
    await assert.rejects(async () => page.ctx.undo(), /session\.busy/);
    await loading;
    await page.ctx.undo(); // the notice gives the action back
    assert.equal(page.list(), end);
    // The grid does not take the focus while it is locked.
    assert.deepEqual(
      page.ctx.focused.map((x) => [...x]),
      [["B", false]],
    );
  }
});

test("removing a card or changing its quantity is refused while the session is busy", async () => {
  for (const [load, end] of [
    [useCollection, "A1 B1"],
    [loadSideboard, "A1 B1 S1"],
  ]) {
    const page = table(["A", "B"]),
      [a, b] = page.deck.cards;
    const loading = load(page);
    assert.equal(page.ctx.removeCard(a), false);
    assert.equal(page.ctx.setCardQuantity(b, 9), false);
    await loading;
    assert.equal(page.list(), end);
    const now = page.deck.cards;
    assert.equal(page.ctx.setCardQuantity(now[1], 9), true);
    assert.equal(page.ctx.removeCard(now[0]), true);
    assert.equal(page.list(), end.replace("A1 B1", "B9"));
  }
});

test("an edition chosen while the full catalog arrives is the one that stays", async () => {
  const print = (id) => ({ id, set: id, collector_number: "1" });
  const card = {
    english: { oracle_id: "o" },
    prints: [print("p10"), print("p20")],
    printIndex: 0,
    faces: ["p10"],
  };
  const ctx = vm.createContext({
    cards: [card],
    updateCardTile() {},
    computeStatus: () => "english",
    printKey: (p) => p.id,
    buildFaces: async (draft) => {
      const { id } = draft.prints[draft.printIndex];
      await later();
      return [id];
    },
  });
  ctx.window = ctx;
  vm.runInContext(
    cut("const cardRebuilds", "// Edit the texts painted") +
      ";globalThis.choosePrinting = choosePrinting",
    ctx,
  );
  const choosing = ctx.choosePrinting(card, 1);
  card.prints = [print("p01"), print("p05"), ...card.prints];
  card.printIndex = 2;
  await choosing;
  assert.equal(card.prints[card.printIndex].id, "p20");
  assert.equal(card.prints.length, 4);
  assert.deepEqual([...card.faces], ["p20"]);
});

test("a foil-only edition the full catalog leaves out stays chosen", async () => {
  const print = (id) => ({ id, set: id, collector_number: "1" });
  const card = {
    english: { oracle_id: "o" },
    prints: [print("p10"), print("foil")],
    printIndex: 0,
    faces: ["p10"],
  };
  const ctx = vm.createContext({
    cards: [card],
    updateCardTile() {},
    computeStatus: () => "english",
    printKey: (p) => p.id,
    buildFaces: async (draft) => {
      const { id } = draft.prints[draft.printIndex];
      await later();
      return [id];
    },
  });
  ctx.window = ctx;
  vm.runInContext(
    cut("const cardRebuilds", "// Edit the texts painted") +
      ";globalThis.choosePrinting = choosePrinting",
    ctx,
  );
  const choosing = ctx.choosePrinting(card, 1);
  card.prints = [print("p01"), print("p10")];
  card.printIndex = 1;
  await choosing;
  assert.equal(card.prints[card.printIndex]?.id, "foil");
});

test("a group of editions hands over the one it shows", () => {
  const { editionOfGroup } = vm.runInNewContext(
    cut("function editionOfGroup(", "// items: [{ thumb") + ";({ editionOfGroup })",
  );
  const items = [
    { lang: "pt" },
    { lang: "en" },
    { lang: "pt", low: true },
    { lang: "pt" },
    { lang: "en", taken: true },
  ];
  // The edition in use keeps its place.
  assert.equal(editionOfGroup(items, [1, 0], 0), 0);
  // The language in use, unless its scan is a poor one.
  assert.equal(editionOfGroup(items, [1, 2, 3], 0), 3);
  assert.equal(editionOfGroup(items, [1, 2], 0), 1);
  // One of another copy would join the two cards.
  assert.equal(editionOfGroup(items, [4, 1], 0), 1);
  assert.equal(editionOfGroup(items, [4], 0), 4);
});
