"use strict";
// The phases belong to whoever has the turn: in that of the horde the key changes none,
// and the table is not told that the person did something, which would make it wait.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/play/moves.js"), "utf8");

function table({ phase, away }) {
  const did = [],
    context = {
      PlayGame: require("../src/play/game.js"),
      PlayModes: { away: () => away, turn: () => did.push("turn") },
      PlayUI: { game: { phase }, act: (action) => did.push(action.to) },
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
