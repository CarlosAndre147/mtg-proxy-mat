"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { MODES, modeOf } = require("../src/core/precon-modes.js"),
  { decks } = require("../data/precons-index.json");

test("every type of precon has a place, or a reason to have none", () => {
  const none = new Set(decks.filter((deck) => !modeOf(deck)).map((deck) => deck.type));
  assert.deepEqual([...none].sort(), ["Advanced Pack", "Box Set", "Demo Deck"]);
  const used = new Set(decks.map(modeOf));
  for (const { key } of MODES) assert.ok(used.has(key), key);
});

test("a type nobody has seen goes to the last group", () => {
  assert.equal(modeOf({ type: "Hologram Deck", name: "New", count: 60 }), "special");
  assert.equal(modeOf({ type: "Hologram Deck", name: "New", count: 5 }), null);
  assert.equal(modeOf({ type: "Box Set", name: "From the Vault: Dragons", count: 15 }), null);
  assert.equal(modeOf({ type: "Box Set", name: "Beginner Box - Allies", count: 20 }), "starter");
});

test("no address is used twice", () => {
  assert.equal(new Set(MODES.map((mode) => mode.path)).size, MODES.length);
});
