"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const CardMolds = require("../src/core/card-molds.js");

const edition = (more = {}) => ({
  frame: "2015",
  layout: "normal",
  set: "tst",
  border_color: "black",
  type_line: "Creature — Elf",
  ...more,
});
const showcase = (set, ...more) => edition({ set, frame_effects: ["showcase", ...more] });

test("a showcase only tries the frames of its own set", () => {
  assert.deepEqual(CardMolds.of(showcase("mkm")), ["showcase-magnifier", "showcase-dossier"]);
  assert.deepEqual(CardMolds.of(showcase("neo", "inverted")), ["showcase-neon", "showcase-ninja", "showcase-samurai"]);
  // Scryfall says which of its cards have the frame, and not only the set.
  assert.deepEqual(CardMolds.of(showcase("neo")), []);
  assert.deepEqual(CardMolds.of(showcase("tst")), []);
});

test("tokens are told apart by the scan, among the frames they come in", () => {
  const token = (more) => CardMolds.of(edition({ layout: "token", type_line: "Token Creature — Elf", ...more }));
  assert.equal(token()[0], "token-plain");
  assert.equal(token({ frame_effects: ["legendary"] })[0], "token-plain-legend");
  assert.equal(token({ security_stamp: "triangle" })[0], "token-plain-stamp");
  assert.ok(!token({ security_stamp: "oval" }).some((name) => name.startsWith("token-plain")));
  assert.ok(token({ frame: "2003" }).includes("token-oval"));
  assert.deepEqual(token({ frame: "1997" }), []);
  assert.deepEqual(token({ textless: true }), []);
  assert.deepEqual(token({ type_line: "Token Planeswalker — Elf" }), []);
});

test("full art lands have a mold and the usual ones do not need it", () => {
  const land = (more) => CardMolds.of(edition({ type_line: "Basic Land — Forest", full_art: true, ...more }));
  assert.deepEqual(land(), ["basic-disc", "basic-bar"]);
  assert.deepEqual(land({ security_stamp: "oval" }), ["basic-disc-oval", "basic-bar-oval"]);
  assert.ok(land({ set: "bfz" }).includes("basic-zendikar"));
  assert.deepEqual(land({ full_art: false }), []);
  // Painted over the frame.
  assert.deepEqual(land({ set: "fic" }), []);
});

test("knows the Future frame and the cards with a spell to prepare", () => {
  assert.deepEqual(CardMolds.of(edition({ frame: "future" })), ["future"]);
  assert.deepEqual(CardMolds.of(edition({ frame: "future", textless: true })), []);
  assert.deepEqual(CardMolds.of(edition({ layout: "prepare" })), ["prepare"]);
});
