const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ProxyCore = require("../src/core/core.js");

const source = fs.readFileSync(path.join(__dirname, "..", "src/ui/pick-ui.js"), "utf8");

// The page with only what choosing cards touches: the buttons of its bar, the
// grid in the order shown and the open deck with its options.
function page(decks) {
  const elements = new Map();
  const element = () => {
    const handlers = {},
      classes = new Set();
    const el = {
      hidden: true,
      disabled: false,
      textContent: "",
      dataset: {},
      style: { setProperty() {} },
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        toggle: (name, state) => (state ? classes.add(name) : classes.delete(name)),
        contains: (name) => classes.has(name),
      },
      addEventListener: (type, handler) => (handlers[type] = handler),
      fire: (type, event = {}) => handlers[type]?.(event),
      contains: () => false,
      setAttribute() {},
      removeAttribute() {},
      querySelector: () => null,
      getBoundingClientRect: () => ({ left: 0, width: 800 }),
      focus() {},
      hidePopover() {},
    };
    el.firstElementChild = el;
    return el;
  };
  const $ = (id) => elements.get(id) || elements.set(id, element()).get(id);
  const deck = decks[0],
    undo = {};
  const options = () => ({ lands: "all", tokens: false });
  const context = {
    ProxyCore,
    $,
    document: {
      body: element(),
      activeElement: null,
      querySelector: () => element(),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    addEventListener() {},
    gridOrder: [...deck.cards],
    gridSections: [],
    tileOf: { get: () => element() },
    tileCard: new Map(),
    focusTile: () => true,
    refreshGridCounts() {},
    setStatus() {},
    friendlyError: String,
    t: (key) => key,
    plural: (key, n) => `${key} ${n}`,
    SessionUI: {
      activeDeck: () => deck,
      decks: () => decks,
      options,
      async configurePrint(id, partial) {
        deck.printOptions = { ...deck.printOptions, ...partial };
      },
    },
    WorkbenchUI: {
      isPrinted: (card) =>
        ProxyCore.printableCards([{ ...deck, selected: true }], options()).some((x) => x.card === card),
    },
    Undo: { push: (action) => Object.assign(undo, action) },
  };
  context.window = context;
  vm.runInNewContext(source, context);
  const printed = () => ProxyCore.printableCards(decks, options()).map((x) => x.card.name);
  return { $, pick: context.PickUI, undo, printed };
}
const card = (name, type = "Instant", section) => ({
  name,
  qty: 2,
  faces: ["face"],
  english: { type_line: type },
  ...(section ? { section } : {}),
});
const deckOf = (cards, printOptions = {}) => ({
  id: "a",
  selected: true,
  cards,
  printOptions: { lands: "all", tokens: false, sideboard: true, maybeboard: true, ...printOptions },
});

test("the chosen cards leave the PDF in one step, and one step brings them back", async () => {
  const [bolt, ponder, island] = [card("Bolt"), card("Ponder"), card("Island", "Basic Land — Island")];
  const { $, pick, undo, printed } = page([deckOf([bolt, ponder, island])]);
  assert.equal(pick.click({}, bolt), false, "a plain click still opens the card");
  assert.equal(pick.click({ ctrlKey: true }, bolt), true);
  pick.click({}, island);
  await $("pick-out").fire("click");
  assert.deepEqual(printed(), ["Ponder"]);
  assert.equal(pick.isOn(), false);
  assert.equal(undo.text, "pick.leftOut 4");
  await undo.undo();
  assert.deepEqual(printed(), ["Bolt", "Ponder", "Island"]);
  assert.equal(Object.hasOwn(bolt, "printExcluded"), false);
});

test("Shift takes every card from the last one touched to this one", async () => {
  const cards = ["a", "b", "c", "d", "e"].map((name) => card(name));
  const { $, pick, printed } = page([deckOf(cards)]);
  pick.click({ ctrlKey: true }, cards[1]);
  pick.click({ shiftKey: true }, cards[3]);
  await $("pick-only").fire("click");
  assert.deepEqual(printed(), ["b", "c", "d"]);
});

test("printing only the chosen ones opens what the options of the deck kept out", async () => {
  const [bolt, island, forest, blast, hydro] = [
    card("Bolt"),
    card("Island", "Basic Land — Island"),
    card("Forest", "Basic Land — Forest"),
    card("Pyroblast", "Instant", "sideboard"),
    card("Hydroblast", "Instant", "sideboard"),
  ];
  const other = { ...deckOf([card("Other")]), id: "b" };
  const deck = deckOf([bolt, island, forest, blast, hydro], { lands: "none", sideboard: false });
  const { $, pick, undo, printed } = page([deck, other]);
  assert.deepEqual(printed(), ["Bolt", "Other"]);
  pick.click({ ctrlKey: true }, island);
  pick.click({}, blast);
  await $("pick-only").fire("click");
  assert.deepEqual(printed(), ["Island", "Pyroblast"]);
  assert.equal(undo.text, "pick.onlyLeft 4");
  await undo.undo();
  assert.deepEqual(printed(), ["Bolt", "Other"]);
  assert.equal(deck.printOptions.lands, "none");
  assert.equal(deck.printOptions.sideboard, false);
  assert.equal(other.selected, true);
});

test("chosen cards that are all out go back in, and the rest of their group stays out", async () => {
  const [bolt, blast, hydro] = [
    card("Bolt"),
    card("Pyroblast", "Instant", "sideboard"),
    card("Hydroblast", "Instant", "sideboard"),
  ];
  const { $, pick, undo, printed } = page([deckOf([bolt, blast, hydro], { sideboard: false })]);
  pick.click({ metaKey: true }, blast);
  await $("pick-out").fire("click");
  assert.deepEqual(printed(), ["Bolt", "Pyroblast"]);
  assert.equal(undo.text, "pick.putBack 2");
});
