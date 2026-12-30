"use strict";
// What is chosen before a game: how a plan is made, what it asks of the game, and how the game
// that was left comes back.
const { test, beforeEach } = require("node:test"),
  assert = require("node:assert/strict");
const { Record, creature, entry, dealt } = require("./helpers/play-modes.cjs"),
  Formats = require("../src/play/formats.js"),
  Plan = require("../src/play/plan.js");

const deck = dealt([entry("Forest", "Basic Land — Forest", {}, { qty: 30 }), creature("Bear", 2, 2, 2, "", { qty: 30 })]),
  commander = Formats.optionsOf("commander"),
  race = { type: "race", foes: 2, life: 30, at: 1000 },
  ghost = { type: "ghost", level: "hard", off: ["wipe"] };

beforeEach(() => {
  const kept = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) },
  });
});

test("with nothing chosen before, one plays alone, by the numbers of the format", () => {
  const plan = Plan.fresh(commander);
  assert.equal(plan.against, "alone");
  assert.equal(Plan.ghostOf(plan), null);
  assert.deepEqual(plan.race, { foes: 3, life: 40 });
  assert.equal(Plan.optionsOf(plan).life, 40);
});

test("the last choices are there for the next game, and a word nobody knows is not", () => {
  const plan = { ...Plan.fresh(commander), against: "race", race: { foes: 1, life: 25 } };
  Plan.keep(plan);
  assert.equal(Plan.fresh(commander).against, "race");
  assert.deepEqual(Plan.fresh(commander).race, { foes: 1, life: 25 });
  assert.deepEqual(Plan.fresh(Formats.optionsOf("constructed")).race, { foes: 1, life: 20 }, "another format has its own");
  Plan.remember({ against: "nobody", level: "impossible" });
  assert.deepEqual([Plan.fresh(commander).against, Plan.fresh(commander).level], ["alone", "normal"]);
});

test("the ghost is one to play against, or goes along with the horde and the race", () => {
  const plan = Plan.fresh(commander),
    { level, off } = plan.ghost;
  assert.deepEqual(Plan.ghostOf({ ...plan, against: "ghost" }), { level, off });
  const along = { ...plan, ghost: { ...plan.ghost, on: true } };
  for (const against of ["horde", "race"]) assert.deepEqual(Plan.ghostOf({ ...along, against }), { level, off });
  assert.equal(Plan.ghostOf({ ...along, against: "alone" }), null, "alone is alone");
});

test("a saved game says what it was", () => {
  const start = (...then) => Plan.of(Record.start(deck, { seed: 3 }, then).game);
  assert.equal(start().against, "alone");
  const alone = start(ghost);
  assert.equal(alone.against, "ghost");
  assert.deepEqual(alone.ghost, { on: false, level: "hard", off: ["wipe"] });
  const both = start(race, ghost);
  assert.deepEqual([both.against, both.race, both.ghost.on], ["race", { foes: 2, life: 30 }, true]);
});

test("another format brings its own numbers", () => {
  const plan = Plan.inFormat(Plan.fresh(commander), "constructed");
  assert.deepEqual([plan.options.format, plan.options.life, plan.race], ["constructed", 20, { foes: 1, life: 20 }]);
});

test("another game and who it is against are one step to undo", () => {
  const it = Record.start(deck, { seed: 3 }, [ghost]);
  assert.equal(it.game.ghost.level, "hard");
  assert.equal(it.canUndo, false, "who sat down before the first hand is not a step");
  it.do({ type: "keep" });
  const left = it.game;
  it.do({ type: "restart", deck, options: left.options, seed: 9, then: [{ type: "ghost", level: null }, race] });
  assert.deepEqual([it.game.step, !!it.game.ghost, it.game.race.foes.length], ["opening", false, 2]);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.equal(again.game.race.foes.length, 2, "and it is saved so");
  it.undo();
  assert.deepEqual([it.game.step, it.game.ghost.level, it.game.race], [left.step, "hard", left.race]);
});
