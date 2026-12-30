"use strict";
// The phases belong to whoever has the turn: in that of the horde the key changes none,
// and the table is not told that the person did something, which would make it wait.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/play/moves.js"), "utf8");

function table({ phase, away, shown }) {
  const did = [],
    context = {
      PlayGame: require("../src/play/game.js"),
      PlayModes: { away: () => away, turn: () => did.push("turn") },
      PlayUI: { game: { phase }, phase: shown, act: (action) => did.push(action.to) },
    };
  context.window = context;
  vm.runInNewContext(SOURCE, context);
  return { did, moves: context.PlayMoves };
}

test("the key of the phases walks the turn of the person and passes it at the end", () => {
  const { did, moves } = table({ phase: "main", away: false });
  moves.phase(1);
  moves.phase(-1);
  assert.deepEqual(did, ["combat", "draw"]);
  const end = table({ phase: "end" });
  end.moves.phase(1);
  assert.deepEqual(end.did, ["turn"]);
});

test("in the turn of the horde the key of the phases does nothing", () => {
  for (const phase of ["main", "end"]) {
    const { did, moves } = table({ phase, away: "Horde" });
    moves.phase(1);
    moves.phase(-1);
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
  moves.phase(1);
  moves.phase(-1);
  assert.deepEqual(did, ["second", "main"]);
});
