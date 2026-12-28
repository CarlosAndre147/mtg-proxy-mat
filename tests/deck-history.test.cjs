const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../src/core/deck-history.js");

const MIN = 60000;
const card = (name, qty = 1, id = "p-" + name, extra = {}) => ({
  name,
  qty,
  section: "mainboard",
  lang: "en",
  english: { name, type_line: "Creature" },
  prints: [{ id, set: "abc", collector_number: id.slice(2), lang: "en" }],
  printIndex: 0,
  faces: ["face-" + id],
  ...extra,
});
const deck = (cards, extra = {}) => ({
  id: "d",
  title: "Deck",
  selected: true,
  cards,
  deferredEntries: [],
  originalEntries: [],
  ...extra,
});
const kinds = (deck) =>
  H.view(deck.history).map((e) => [e.type, e.changes.map((c) => c.kind + " " + c.name)]);

test("a deck starts its history when it arrives and stays quiet while nothing changes", () => {
  const d = deck([card("Sol Ring"), card("Island", 10)]);
  assert.equal(H.record(d, { at: 1000 }), true);
  assert.equal(H.record(d, { at: 2000 }), false);
  const [event] = H.view(d.history);
  assert.equal(event.type, "import");
  assert.equal(event.cards, 11);
  assert.deepEqual(event.changes, []);
});

test("edits close together become one event with the balance", () => {
  const d = deck([card("Sol Ring"), card("Island", 10), card("Opt")]);
  H.record(d, { at: 0 });
  d.cards[1].qty = 9;
  H.record(d, { at: 1 * MIN });
  d.cards.push(card("Ponder"));
  d.cards[1].qty = 8;
  H.record(d, { at: 10 * MIN });
  d.cards = d.cards.filter((c) => c.name !== "Opt");
  H.record(d, { at: 20 * MIN });
  const events = H.view(d.history);
  assert.equal(events.length, 2);
  assert.equal(events[0].from, 1 * MIN);
  assert.equal(events[0].to, 20 * MIN);
  assert.deepEqual(
    events[0].changes.map((c) => [c.kind, c.name, c.before, c.after]),
    [
      ["added", "Ponder", 0, 1],
      ["removed", "Opt", 1, 0],
      ["qty", "Island", 10, 8],
    ],
  );
});

test("an edit taken back leaves no event", () => {
  const d = deck([card("Sol Ring")]);
  H.record(d, { at: 0 });
  d.cards[0].qty = 4;
  H.record(d, { at: 1000 });
  d.cards[0].qty = 1;
  H.record(d, { at: 2000 });
  assert.deepEqual(kinds(d), [["import", []]]);
});

test("edits half an hour apart, or with a PDF between them, stay separate", () => {
  const d = deck([card("Sol Ring")]);
  H.record(d, { at: 0 });
  d.cards[0].qty = 2;
  H.record(d, { at: 1 * MIN });
  d.cards[0].qty = 3;
  H.record(d, { at: 32 * MIN });
  H.printed(d, H.missing([d], {}), { at: 33 * MIN, sheets: 1 });
  d.cards[0].qty = 4;
  H.record(d, { at: 34 * MIN });
  assert.deepEqual(
    H.view(d.history).map((e) => e.type),
    ["edit", "pdf", "edit", "edit", "import"],
  );
});

test("a sharper scan chosen by the site is not a change, another edition is", () => {
  const d = deck([card("Sol Ring", 1, "p-1")]);
  H.record(d, { at: 0 });
  d.cards[0].prints = [{ id: "p-2", set: "xyz", collector_number: "2", lang: "en" }];
  d.cards[0].scanSwap = { from: "p-1", to: "p-2" };
  assert.equal(H.record(d, { at: 1 }), false);
  d.cards[0].prints = [{ id: "p-3", set: "neo", collector_number: "3", lang: "en" }];
  H.record(d, { at: 2 });
  const [{ changes }] = H.view(d.history);
  assert.equal(changes.length, 1);
  const [{ kind, name, was, now }] = changes;
  assert.deepEqual([kind, name], ["printing", "Sol Ring"]);
  assert.deepEqual(was, { id: "p-1", set: "abc", cn: "1" });
  assert.deepEqual(now, { id: "p-3", set: "neo", cn: "3" });
});

test("a land that waited without an image is the same card once it loads", () => {
  const d = deck([], {
    deferredEntries: [{ name: "Island", qty: 10, section: "mainboard" }],
  });
  H.record(d, { at: 0 });
  d.cards = [card("Island", 10)];
  d.deferredEntries = [];
  assert.equal(H.record(d, { at: 1 }), false);
});

test("tokens and a sideboard that only now loaded are not edits", () => {
  const d = deck([card("Sol Ring")], {
    loadedSections: { sideboard: false },
    originalEntries: [
      { name: "Sol Ring", qty: 1, section: "mainboard" },
      { name: "Duress", qty: 2, section: "sideboard" },
    ],
  });
  H.record(d, { at: 0 });
  d.loadedSections.sideboard = true;
  d.cards.push(card("Duress", 2, "p-d", { section: "sideboard" }));
  d.cards.push(card("Treasure", 1, "p-t", { section: "tokens" }));
  assert.equal(H.record(d, { at: 1 }), false);
});

test("the list at any event can be rebuilt", () => {
  const d = deck([card("Sol Ring"), card("Opt")]);
  H.record(d, { at: 0 });
  d.cards = [card("Sol Ring", 2), card("Ponder")];
  H.record(d, { at: 1 });
  d.cards = [card("Brainstorm", 4)];
  H.record(d, { at: 60 * MIN });
  const [, middle, first] = H.view(d.history);
  const names = (id) =>
    H.listAt(d.history, id)
      .map((e) => `${e.qty} ${e.name}`)
      .sort();
  assert.deepEqual(names(middle.id), ["1 Ponder", "2 Sol Ring"]);
  assert.deepEqual(names(first.id), ["1 Opt", "1 Sol Ring"]);
  assert.deepEqual(H.listAt(d.history, first.id)[0].print, {
    id: "p-Sol Ring",
    set: "abc",
    cn: "Sol Ring",
  });
});

test("only what the last PDF did not have is left to print", () => {
  const d = deck([card("Sol Ring"), card("Island", 10)]);
  H.record(d, { at: 0 });
  assert.equal(H.missing([d], {}).known, false);
  H.printed(d, H.missing([d], {}), { at: 1, sheets: 2 });
  assert.equal(H.missing([d], {}).cards, 0);
  d.cards[1].qty = 12;
  d.cards.push(card("Ponder"));
  d.cards[0] = card("Sol Ring", 1, "p-other");
  const left = H.missing([d], {});
  assert.equal(left.known, true);
  assert.equal(left.cards, 4);
  assert.deepEqual(
    left.decks[0].cards.map((c) => [c.name, c.qty]),
    [
      ["Sol Ring", 1],
      ["Island", 2],
      ["Ponder", 1],
    ],
  );
  // The deck itself is untouched.
  assert.equal(d.cards[1].qty, 12);
});

test("a card printed before does not need printing when it comes back", () => {
  const d = deck([card("Sol Ring"), card("Opt")]);
  H.record(d, { at: 0 });
  H.printed(d, H.missing([d], {}), { at: 1, sheets: 1 });
  d.cards = [card("Sol Ring"), card("Ponder")];
  H.printed(d, H.missing([d], {}), { at: 2, sheets: 1, only: true });
  d.cards = [card("Sol Ring"), card("Ponder"), card("Opt")];
  assert.equal(H.missing([d], {}).cards, 0);
});

test("editing the text of a card asks for printing it again", () => {
  const d = deck([card("Sol Ring")]);
  H.record(d, { at: 0 });
  H.printed(d, H.missing([d], {}), { at: 1, sheets: 1 });
  d.cards[0].overlayTexts = [{ name: "Anel Solar", type: null, text: null }];
  assert.equal(H.missing([d], {}).cards, 1);
});

test("a deck never printed goes whole beside one that was", () => {
  const a = deck([card("Sol Ring")]),
    b = { ...deck([card("Opt", 4)]), id: "b" };
  H.record(a, { at: 0 });
  H.record(b, { at: 0 });
  H.printed(a, H.missing([a], {}), { at: 1, sheets: 1 });
  const left = H.missing([a, b], {});
  assert.equal(left.known, true);
  assert.equal(left.cards, 4);
});

test("histories of two devices join the same way from either side", () => {
  const mine = deck([card("Sol Ring")]);
  H.record(mine, { at: 0 });
  const phone = structuredClone(mine);
  H.printed(mine, H.missing([mine], {}), { at: 5, sheets: 1 });
  phone.cards.push(card("Opt"));
  H.record(phone, { at: 6 });
  const a = H.merge(mine.history, phone.history),
    b = H.merge(phone.history, mine.history);
  assert.equal(H.mark(a), H.mark(b));
  assert.notEqual(H.mark(a), H.mark(mine.history));
  assert.deepEqual(
    H.view(a).map((e) => e.type),
    ["edit", "pdf", "import"],
  );
  const joined = { ...phone, history: a };
  assert.equal(H.missing([joined], {}).cards, 1);
  assert.equal(H.mark(H.merge(a, mine.history)), H.mark(a));
  assert.equal(H.merge(undefined, undefined), undefined);
  assert.equal(H.mark(H.merge(undefined, a)), H.mark(a));
});

test("the history keeps the newest events and what was printed", () => {
  const d = deck([card("Sol Ring")]);
  H.record(d, { at: 0 });
  H.printed(d, H.missing([d], {}), { at: 1, sheets: 1 });
  for (let i = 1; i <= 100; i++) {
    d.cards[0].qty = i + 1;
    H.record(d, { at: i * 60 * MIN });
  }
  assert.equal(H.view(d.history).length, H.MAX);
  assert.equal(H.missing([d], {}).cards, 100);
});

test("a source update is told apart from local edits", () => {
  // Sol Ring was cut here; the source swapped Opt for Ponder and has 9 Islands.
  const before = [
    { name: "Sol Ring", qty: 1, section: "mainboard" },
    { name: "Opt", qty: 1, section: "mainboard" },
    { name: "Island", qty: 10, section: "mainboard" },
  ];
  const after = [
    { name: "Sol Ring", qty: 1, section: "mainboard" },
    { name: "Ponder", qty: 1, section: "mainboard", print: { set: "lrw", cn: "79" } },
    { name: "Island", qty: 9, section: "mainboard" },
  ];
  assert.deepEqual(H.delta(before, after), [
    { name: "Opt", section: "mainboard", qty: -1, entries: [] },
    { name: "Island", section: "mainboard", qty: -1, entries: [after[2]] },
    { name: "Ponder", section: "mainboard", qty: 1, entries: [after[1]] },
  ]);
  assert.deepEqual(H.delta(before, before), []);
});

test("a damaged history starts over instead of breaking the deck", () => {
  const d = deck([card("Sol Ring")], { history: { events: "no" } });
  assert.equal(H.record(d, { at: 0 }), true);
  assert.equal(H.view(d.history).length, 1);
});

test("events of the same instant, or of a late clock, keep their order", () => {
  for (let i = 0; i < 20; i++) {
    const d = deck([card("Sol Ring")]);
    H.record(d, { at: 5000 });
    H.printed(d, H.missing([d], {}), { at: 5000, sheets: 1 });
    d.cards[0].qty = 2;
    H.record(d, { at: 100 });
    assert.deepEqual(H.view(d.history).map((e) => e.type), ["edit", "pdf", "import"]);
  }
});

test("one change is taken back alone, whatever came after it", () => {
  const d = deck([card("Sol Ring"), card("Island", 10), card("Opt")]);
  H.record(d, { at: 0 });
  // Another edition of Sol Ring and one Island less; an hour later Opt leaves.
  d.cards[0].prints.push({ id: "p-new", set: "xyz", collector_number: "7", lang: "en" });
  d.cards[0].printIndex = 1;
  d.cards[1].qty = 9;
  H.record(d, { at: 1 * MIN });
  d.cards.pop();
  H.record(d, { at: 90 * MIN });

  const [, edit] = H.view(d.history),
    ring = edit.changes.find((c) => c.name === "Sol Ring"),
    island = edit.changes.find((c) => c.name === "Island");
  assert.deepEqual(ring.was, { id: "p-Sol Ring", set: "abc", cn: "Sol Ring" });
  assert.deepEqual(ring.now, { id: "p-new", set: "xyz", cn: "7" });
  assert.deepEqual([ring.canUndo, island.canUndo], [true, true]);

  const plan = H.planUndo(d, edit.id, ring.key);
  assert.deepEqual([...plan.qty], [[d.cards[0], 0]]);
  assert.deepEqual(
    plan.load.map((e) => [e.name, e.qty, e.print.id]),
    [["Sol Ring", 1, "p-Sol Ring"]],
  );
  assert.deepEqual([...H.planUndo(d, edit.id, island.key).qty], [[d.cards[1], 10]]);
  assert.equal(H.planUndo(d, edit.id, "mainboard|Nothing"), null);
  assert.equal(H.planUndo(d, "no such event", ring.key), null);

  d.cards[0].printIndex = 0;
  H.record(d, { at: 91 * MIN, type: "undo" });
  const [undone, , first] = H.view(d.history);
  assert.equal(undone.type, "undo");
  assert.equal(first.changes.find((c) => c.name === "Sol Ring").canUndo, false);
  assert.equal(first.changes.find((c) => c.name === "Island").canUndo, true);

  // The next one taken back joins it; an edit after them does not.
  d.cards[1].qty = 10;
  H.record(d, { at: 92 * MIN, type: "undo" });
  d.cards[1].qty = 5;
  H.record(d, { at: 93 * MIN });
  assert.deepEqual(
    H.view(d.history).map((e) => [e.type, e.changes.length]),
    [["edit", 1], ["undo", 2], ["edit", 1], ["edit", 2], ["import", 0]],
  );
});

const paper = (d) => H.view(d.history).map((e) => e.out.map((c) => [c.kind, c.name, c.before, c.after]));

test("a card taken out of the PDF is told, and put back it is taken back", () => {
  const d = deck([card("Sol Ring"), card("Island", 10)]);
  H.record(d, { at: 0 });
  d.cards[1].printExcluded = true;
  assert.equal(H.record(d, { at: 1 * MIN }), true);
  assert.deepEqual(paper(d), [[["unprinted", "Island", 0, 10]], []]);
  // The list of the deck is the same: there is no earlier point to go back to.
  assert.deepEqual(H.view(d.history)[0].changes, []);
  assert.deepEqual(H.listNow(d), H.listAt(d.history, d.history.events[0].id));
  // Back within the same half hour, nothing happened.
  d.cards[1].printExcluded = false;
  H.record(d, { at: 2 * MIN });
  assert.deepEqual(paper(d), [[]]);
  // Later it is something that was done.
  d.cards[1].printExcluded = true;
  H.record(d, { at: 60 * MIN });
  d.cards[1].printExcluded = false;
  H.record(d, { at: 120 * MIN });
  assert.deepEqual(paper(d).slice(0, 2), [[["printed", "Island", 10, 0]], [["unprinted", "Island", 0, 10]]]);
});

test("a card that arrives, leaves or changes in number while out is told by the list alone", () => {
  const d = deck([card("Sol Ring"), card("Island", 10, "p-Island", { printExcluded: true })]);
  H.record(d, { at: 0 });
  d.cards.push(card("Opt", 1, "p-Opt", { printExcluded: true }));
  d.cards[1].qty = 8;
  H.record(d, { at: 1 * MIN });
  assert.deepEqual(paper(d)[0], []);
  d.cards = d.cards.slice(0, 1);
  H.record(d, { at: 60 * MIN });
  assert.deepEqual(paper(d)[0], []);
});

test("a history from before the PDF was told starts quietly, and joins with a new one", () => {
  const d = deck([card("Sol Ring", 1, "p-Sol", { printExcluded: true })]);
  H.record(d, { at: 0 });
  delete d.history.out;
  assert.equal(H.record(d, { at: 1 * MIN }), false);
  d.cards[0].printExcluded = false;
  H.record(d, { at: 2 * MIN });
  assert.deepEqual(paper(d)[0], [["printed", "Sol Ring", 1, 0]]);
  const other = { ...d.history, events: [...d.history.events] };
  delete other.out;
  assert.equal(H.merge(d.history, other).out, undefined);
  assert.deepEqual(H.merge(other, d.history).out, {});
});

test("taking back what was done to the PDF touches only the copies of that card", () => {
  const d = deck([card("Island", 3, "p-1"), card("Island", 2, "p-2"), card("Opt")]);
  H.record(d, { at: 0 });
  d.cards[1].printExcluded = true;
  H.record(d, { at: 40 * MIN });
  const first = H.view(d.history)[0];
  d.cards[0].printExcluded = d.cards[2].printExcluded = true;
  H.record(d, { at: 90 * MIN });
  const last = H.view(d.history)[0],
    island = last.out.find((c) => c.name === "Island");
  assert.equal(island.canUndo, true);
  assert.deepEqual([...H.planOut(d, last.id, island.key)], [[d.cards[0], false]]);
  // Before the first of them the whole card was in.
  assert.deepEqual([...H.planOut(d, first.id, island.key).keys()], d.cards.slice(0, 2));
  assert.equal(H.planOut(d, first.id, "mainboard|Nothing"), null);
});

test("a way back that was itself taken back leaves no event", () => {
  const d = deck([card("Sol Ring"), card("Opt")]);
  H.record(d, { at: 0 });
  d.cards[1].printExcluded = true;
  H.record(d, { at: 1 * MIN });
  for (const out of [false, true]) {
    d.cards[1].printExcluded = out;
    H.record(d, { at: 2 * MIN, type: "undo" });
  }
  assert.deepEqual(H.view(d.history).map((e) => e.type), ["edit", "import"]);
});
