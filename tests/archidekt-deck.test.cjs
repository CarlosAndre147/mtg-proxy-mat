const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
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

test("a link to Archidekt brings the deck without what its author keeps out of it", async () => {
  const data = {
    name: "Elves",
    categories,
    cards: [card("Elf", ["Ramp"]), card("Cut Elf", ["Owned", "Ramp"]), card("Chief Elf", ["Commander"])],
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/app/deck-sources.js"), "utf8");
  const load = new Function("ArchidektDeck", "viaServer", "sourceJson", `${source}\nreturn loadArchidekt;`)(
    { read },
    async () => data,
    async (value) => value,
  );
  const { title, entries } = await load("https://archidekt.com/decks/7/elves");
  assert.equal(title, "Elves");
  assert.deepEqual(
    entries.map(({ name, section }) => [name, section]),
    [
      ["Elf", "mainboard"],
      ["Cut Elf", "maybeboard"],
      ["Chief Elf", "commander"],
    ],
  );
});

test("the tags are the categories of the author, without the ones that say a place", () => {
  const tags = (names) => read({ categories, cards: [card("x", names)] })[0].tags;
  assert.deepEqual(tags(["Commander", "Ramp"]), ["Ramp"]);
  assert.deepEqual(tags(["Sideboard", "Ramp", "Unknown"]), ["Ramp", "Unknown"]);
  assert.deepEqual(tags([]), []);
});
