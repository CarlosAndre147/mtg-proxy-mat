"use strict";

const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const root = path.join(__dirname, ".."),
  read = (file) => fs.readFileSync(path.join(root, file), "utf8"),
  M = require("../src/core/deck-math.js");

const card = (name, type_line, cmc, colors, section = "mainboard", more = {}) => ({
  name,
  qty: 1,
  section,
  faces: ["scan"],
  english: { name, type_line, cmc, colors, rarity: "common" },
  ...more,
});
const DECK = [
  card("Zealot", "Creature — Human", 3, ["W"]),
  card("Minthara", "Legendary Creature — Elf", 4, ["W", "B"], "commander"),
  card("Forest", "Basic Land — Forest", 0, []),
  card("Bolt", "Instant", 1, ["R"], "mainboard", { qty: 4 }),
  card("Angel", "Creature — Angel", 5, ["W"]),
  card("Duress", "Sorcery", 1, ["B"], "sideboard"),
];
const PART = { commander: "commander", sideboard: "sideboard" };

// The view with a page that has only what it asks for.
function open(kept) {
  const store = { "proxy-mat-arrange": kept && JSON.stringify(kept) },
    node = () => ({ addEventListener() {}, append() {}, querySelectorAll: () => [], matches: () => false, dataset: {} }),
    nodes = {};
  const context = vm.createContext({
    DeckMath: M,
    CardFacts: require("../src/core/card-facts.js"),
    CustomArt: { nameOf: (one) => one.name },
    WorkspaceUI: { anchorMenu() {} },
    WorkbenchUI: {
      groups(items) {
        const found = new Map();
        for (const one of items) {
          const key = PART[one.section] || (/Land/.test(one.english.type_line) ? "basicLands" : "main");
          found.set(key, [...(found.get(key) || []), one]);
        }
        return ["commander", "main", "basicLands", "sideboard"].filter((key) => found.has(key)).map((key) => ({ key, cards: found.get(key) }));
      },
    },
    $: (id) => (nodes[id] ||= node()),
    document: { querySelector: node, createElement: node, addEventListener() {}, body: node() },
    localStorage: { getItem: (key) => store[key] ?? null, setItem: (key, value) => (store[key] = value) },
    ResizeObserver: class { observe() {} },
    cardPreviewUrl: (one) => one.faces[0],
    uiLang: "en",
    uiLangEntry: () => ({ tag: "en" }),
    t: (key, values) => key + (values ? values.n : ""),
    cards: [],
  });
  context.window = context;
  vm.runInContext(read("src/ui/table-view.js"), context);
  return context.TableView;
}
const shown = (view) => Array.from(view.groups(DECK), ({ title, cards }) => `${title}: ${cards.map((one) => one.name).join(", ")}`);

test("until someone chooses, the cards stay as they were listed", () => {
  const view = open();
  assert.equal(view.draws(), false);
  assert.deepEqual(shown(view), [
    "main.section.commander: Minthara",
    "main.section.main: Zealot, Bolt, Angel",
    "main.section.basicLands: Forest",
    "main.section.sideboard: Duress",
  ]);
});

test("an order stays inside each part of the deck", () => {
  assert.deepEqual(shown(open({ view: "cards", cards: { by: "", sort: "cost" } }))[1], "main.section.main: Bolt, Zealot, Angel");
  assert.deepEqual(shown(open({ view: "cards", cards: { by: "", sort: "quantity" } }))[1], "main.section.main: Bolt, Zealot, Angel");
});

test("grouped, the commander comes first and the sideboard last", () => {
  assert.deepEqual(shown(open({ view: "cards", cards: { by: "type", sort: "name" } })), [
    "main.section.commander: Minthara",
    "view.type.Creature: Angel, Zealot",
    "view.type.Instant: Bolt",
    "view.type.Land: Forest",
    "main.section.sideboard: Duress",
  ]);
  assert.deepEqual(shown(open({ view: "cards", cards: { by: "cost", sort: "" } })).slice(1, 5), [
    "view.costN1: Bolt",
    "view.costN3: Zealot",
    "view.costN5: Angel",
    "view.type.Land: Forest",
  ]);
});

test("each view keeps its own groups, and what is not known is left aside", () => {
  const view = open({ view: "piles", cards: { by: "color", sort: "name" }, piles: { by: "moon", sort: "cost" } });
  assert.equal(view.draws(), true);
  assert.equal(shown(view)[1], "view.type.Creature: Zealot, Angel");
  assert.equal(open({ view: "wall" }).draws(), false);
});

test("the names in the menu are the ones the view knows", () => {
  const html = read("index.html"),
    values = (id) => [...html.slice(html.indexOf(`id="${id}"`)).split("</select")[0].matchAll(/value="(\w*)"/g)].map((m) => m[1]);
  assert.deepEqual(values("table-view-by").filter(Boolean).filter((key) => !M.GROUPS[key]), []);
  assert.deepEqual(values("table-view-sort").filter(Boolean).filter((key) => !M.ORDERS[key]), []);
  assert.deepEqual([...html.matchAll(/name="table-view" value="(\w+)"/g)].map((m) => m[1]), ["cards", "piles", "text", "rules"]);
});
