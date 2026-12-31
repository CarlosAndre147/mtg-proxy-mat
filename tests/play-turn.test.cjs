"use strict";
// The phases belong to whoever has the turn: in that of the horde the key changes none,
// and the table is not told that the person did something, which would make it wait.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/play/moves.js"), "utf8");

function table({ phase, away, shown, taken, waits = false }) {
  const did = [],
    context = {
      PlayGame: require("../src/play/game.js"),
      PlayModes: { away: () => away, turn: () => did.push("turn"), step: () => taken && did.push("own") },
      PlaySuggest: { insists: () => waits, isAsking: () => false, atEnd: () => false },
      PlayUI: { game: { phase }, phase: shown, act: (action) => did.push(action.to) },
    };
  context.window = context;
  vm.runInNewContext(SOURCE, context);
  return { did, moves: context.PlayMoves };
}

test("the yellow button goes from stop to stop, and after the last one passes the turn", () => {
  const Game = require("../src/play/game.js"),
    after = Object.fromEntries(Game.PHASES.map((phase) => [phase, Game.stopAfter(phase)]));
  assert.deepEqual(after, {
    upkeep: "main",
    draw: "main",
    main: "combat",
    combat: "second",
    second: null,
    end: null,
  });
  const went = (phase) => {
    const { did, moves } = table({ phase });
    moves.step();
    return did;
  };
  assert.deepEqual(["main", "combat", "second", "end"].flatMap(went), ["combat", "second", "turn", "turn"]);
});

test("whoever is on the other side may take the button for something else", () => {
  const { did, moves } = table({ phase: "main", taken: true });
  moves.step();
  assert.deepEqual(did, ["own"]);
});

test("the keys: P does what the yellow button does, and with Shift goes back through all six", () => {
  const { did, moves } = table({ phase: "main" });
  moves.forward();
  moves.back();
  assert.deepEqual(did, ["combat", "draw"]);
  const last = table({ phase: "second" });
  last.moves.forward();
  assert.deepEqual(last.did, ["turn"]);
  const first = table({ phase: "upkeep" });
  first.moves.back();
  assert.deepEqual(first.did, []);
});

test("in the turn of the horde the key of the phases does nothing", () => {
  for (const phase of ["main", "end"]) {
    const { did, moves } = table({ phase, away: "Horde", taken: true });
    moves.forward();
    moves.back();
    assert.deepEqual(did, []);
  }
});

// A mark is narrower than a finger: under one the button of the turn answers for all of them,
// with its own box. What a ::after added to it took the press and lost the click.
test("a finger on the marks of the phases opens their menu", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/styles/play.css"), "utf8"),
    touch = css.match(/@media ([^{]+) \{\s*\.play-phases \{\s*pointer-events: none;[^@]+/);
  assert.match(touch[1], /\(pointer: coarse\)/);
  assert.match(touch[0], /#play-turn-now \{[^}]*padding-bottom: var\(--marks\)/);
  assert.doesNotMatch(css, /#play-turn-now::(after|before)/);
});

test("with an attack declared the key walks on from the combat", () => {
  const { did, moves } = table({ phase: "main", shown: "combat" });
  moves.forward();
  moves.back();
  assert.deepEqual(did, ["second", "main"]);
});

test("the turn does not go on over what a card obliges to", () => {
  const { did, moves } = table({ phase: "main", waits: true });
  moves.step();
  moves.turn();
  moves.forward();
  assert.deepEqual(did, []);
});
