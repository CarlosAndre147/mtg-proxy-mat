const test = require("node:test"),
  assert = require("node:assert/strict"),
  DeckFace = require("../src/core/deck-face.js");

const card = (
  name,
  { qty = 1, section, type = "Creature", cmc = 1, colors = [], identity = colors, ...rest } = {},
) => ({
  name,
  qty,
  section,
  english: { name, type_line: type, cmc, colors, color_identity: identity },
  ...rest,
});

test("a deck is led by its commanders, with the names the person gave them", () => {
  const deck = {
    cards: [
      card("Sol Ring", { type: "Artifact" }),
      card("Tymna the Weaver", { section: "commander", colors: ["W", "B"] }),
      card("Thrasios, Triton Hero", {
        section: "commander",
        colors: ["U", "G"],
        customArt: [{ name: "My Triton" }],
      }),
    ],
  };
  assert.deepEqual(DeckFace.namesOf(deck), ["Tymna the Weaver", "My Triton"]);
  assert.deepEqual(DeckFace.colorsOf(deck), ["W", "U", "B", "G"]);
});

test("the back of a commander is not part of the name", () => {
  const deck = { cards: [card("Esika, God of the Tree // The Prismatic Bridge", { section: "commander" })] };
  assert.deepEqual(DeckFace.namesOf(deck), ["Esika, God of the Tree"]);
});

test("the colors of a commander are its identity, and none of them is colorless", () => {
  const led = (identity) => ({ cards: [card("Leader", { section: "commander", colors: [], identity })] });
  assert.deepEqual(DeckFace.colorsOf(led(["G", "W"])), ["W", "G"]);
  assert.deepEqual(DeckFace.colorsOf(led([])), ["C"]);
});

test("without a commander the colors are those of the spells, never of lands or of the sideboard", () => {
  const deck = {
    cards: [
      card("Lightning Bolt", { colors: ["R"] }),
      card("Forest", { type: "Basic Land — Forest", identity: ["G"] }),
      card("Negate", { section: "sideboard", colors: ["U"] }),
      {
        ...card("Delver of Secrets"),
        english: { name: "x", type_line: "Creature", cmc: 1, card_faces: [{ colors: ["U"] }] },
      },
    ],
  };
  assert.deepEqual(DeckFace.namesOf(deck), ["Lightning Bolt"]);
  assert.deepEqual(DeckFace.colorsOf(deck), ["U", "R"]);
  assert.deepEqual(DeckFace.colorsOf({ cards: [] }), []);
  assert.deepEqual(DeckFace.colorsOf({ cards: [card("Forest", { type: "Basic Land — Forest" })] }), []);
});

test("the costs count copies, leave lands out and end in one column", () => {
  const deck = {
    cards: [
      card("Elf", { qty: 8 }),
      card("Forest", { qty: 20, type: "Basic Land — Forest", cmc: 0 }),
      card("Titan", { qty: 2, cmc: 6 }),
      card("Eldrazi", { qty: 3, cmc: 15 }),
      card("Aside", { qty: 4, cmc: 2, section: "sideboard" }),
    ],
  };
  assert.deepEqual(DeckFace.curveOf(deck), [0, 8, 0, 0, 0, 0, 2, 3]);
  assert.equal(DeckFace.curveOf({ cards: [card("Elf", { qty: 4 })] }), null);
});
