"use strict";
// The place of a card that is still to come has the color of its frame.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

test("the blank card takes the color of the card, and a land the one of its mana", () => {
  const context = {
    document: { addEventListener() {} },
    IntersectionObserver: class {},
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/ui/slots.js"), "utf8"), context);
  const frame = (...card) => {
    const place = { dataset: {} };
    context.Slots.tint(place, ...card);
    return place.dataset.frame;
  };
  assert.equal(frame(["W"], "Creature — Angel"), "w");
  assert.equal(frame(new Set(["U", "B"]), "Instant"), "m");
  assert.equal(frame("g", "Sorcery"), "g");
  assert.equal(frame([], "Basic Land — Island"), "u");
  assert.equal(frame([], "Land — Plains Swamp"), "m");
  assert.equal(frame([], "Land"), "l");
  assert.equal(frame(undefined, "Artifact"), "c");
  assert.equal(frame(), "c");
});
