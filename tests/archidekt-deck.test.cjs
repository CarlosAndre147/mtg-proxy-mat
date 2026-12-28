const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { read } = require("../src/core/archidekt-deck.js");

const card = (name, categories, extra = {}) => ({
  quantity: 1,
  categories,
  card: {
    uid: "u",
    collectorNumber: 7,
    edition: { editioncode: "C17" },
    oracleCard: {
      name,
      types: ["Creature"],
      colors: ["Green"],
      cmc: 2,
      manaCost: "{1}{G}",
      layout: "normal",
      ...extra,
    },
  },
});
const categories = [
  { name: "Commander", isPremier: true, includedInDeck: true },
  { name: "Ramp", isPremier: false, includedInDeck: true },
  { name: "Owned", isPremier: false, includedInDeck: false },
  { name: "Maybeboard", isPremier: false, includedInDeck: false },
  { name: "Sideboard", isPremier: false, includedInDeck: false },
];

test("the first category says where a card is, and the others are tags", () => {
  const sections = (names) => read({ categories, cards: [card("x", names)] })[0].section;
  assert.equal(sections(["Commander"]), "commander");
  assert.equal(sections(["Ramp", "Owned"]), "mainboard");
  assert.equal(sections(["Owned", "Ramp"]), "maybeboard");
  assert.equal(sections(["Maybeboard"]), "maybeboard");
  assert.equal(sections(["Sideboard"]), "sideboard");
  assert.equal(sections([]), "mainboard");
  assert.equal(sections(["Unknown"]), "mainboard");
});

test("the printing, and what the front of a card says", () => {
  const [plain, two, split] = read({
    cards: [
      card("Elf", []),
      card("Ambush // Territory", [], {
        layout: "modal_dfc",
        manaCost: "",
        faces: [
          { types: ["Instant"], colors: ["Green"], manaCost: "{2}{G}" },
          { types: ["Land"], colors: [] },
        ],
      }),
      card("Collision // Colossus", [], {
        layout: "split",
        types: ["Instant"],
        manaCost: "{1} // {R}",
        faces: [{ types: ["Instant"], colors: [] }],
      }),
      { quantity: 1, card: {} },
    ],
  });
  assert.deepEqual(plain.print, { set: "c17", cn: "7" });
  assert.deepEqual([plain.type, plain.colors, plain.value, plain.back], ["Creature", "g", 2, false]);
  assert.deepEqual([two.type, two.cost, two.back], ["Instant", "{2}{G}", true]);
  assert.deepEqual([split.cost, split.colors, split.back], ["{1} // {R}", "g", false]);
});
