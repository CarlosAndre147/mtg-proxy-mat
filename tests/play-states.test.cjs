"use strict";
// What the table keeps for a while, said by the person: more turns and more combats, creatures that
// regenerate, and damage that is prevented. Each of them ends when it should, goes back
// with an undo, and is used by the horde, by the race and by the ghost.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, entry, table, run } = require("./helpers/horde-table.cjs"),
  Modes = require("./helpers/play-modes.cjs");

const act = (it, step) => it.do({ type: "horde", ...step }),
  bear = (name = "Bear", pt = "2/2", text, type = "Creature — Bear") => entry(name, type, pt, text),
  life = (it) => it.game.seats[0].life,
  has = (it, id, zone = "battlefield") => it.game.seats.some(({ zones }) => zones[zone].includes(id)),
  toPhase = (it, to) => it.do({ type: "phase", to });
// The turn of the horde up to its attack, and the blows of it with these blocks.
const attacked = (scene) => {
    const it = table(scene);
    act(it, { do: "wake" });
    run(it, {});
    return it;
  },
  blows = (it, blocks = {}) => {
    act(it, { do: "block", blocks });
    return run(it, { damage: true }, ({ action }) => action?.do === "end");
  };
const deck = [
  Modes.entry("Forest", "Basic Land — Forest", {}, { qty: 24 }),
  Modes.creature("Bear", 2, 2, 2, "", { qty: 12 }),
  Modes.creature("Giant", 6, 6, 6, "", { qty: 8 }),
];
function alone(mode) {
  const it = Modes.start(deck, { seed: 5 });
  if (mode) it.do({ seed: 5, at: 1000, ...mode });
  it.do({ type: "keep" });
  return it;
}

/* ---- Turns ---- */

test("one more turn comes before the one of the horde, and then the horde plays", () => {
  const it = table({ library: ["Zombie"], life: 500 }),
    turn = it.game.turn;
  it.do({ type: "extra", turns: 2 });
  assert.deepEqual(Horde.pass(it.game), { type: "turn" });
  it.do(Horde.pass(it.game));
  it.do(Horde.pass(it.game));
  assert.deepEqual([it.game.turn, it.game.extra, it.game.horde.turns], [turn + 2, undefined, 0]);
  // The turns that were added do not count for the ones it waits for.
  assert.equal(Horde.pass(it.game).do, "wake");
  const early = table({ library: ["Zombie"], set: { prep: 3 } });
  early.do({ type: "extra", turns: 1 });
  early.do(Horde.pass(early.game));
  assert.equal(early.game.horde.late, 1);
});

test("the turn that comes after the horde is never the extra one", () => {
  const it = table({ library: ["Zombie"], life: 500 });
  act(it, { do: "wake" });
  it.do({ type: "extra", turns: 1 });
  run(it, true);
  assert.deepEqual([it.game.horde.on, it.game.extra], [false, 1]);
  assert.equal(Horde.pass(it.game).type, "turn");
  it.do(Horde.pass(it.game));
  assert.equal(Horde.pass(it.game).do, "wake");
});

test("nobody else plays before an extra turn: no opponent of the race draws and the ghost does nothing", () => {
  const it = alone({ type: "ghost", level: "hard" });
  for (let i = 0; i < 12; i++) it.do({ type: "turn" });
  for (let i = 0; i < 25; i++) {
    for (const { id } of it.game.ghost.asks) it.do({ type: "answer", id, ok: false });
    it.do({ type: "extra", turns: 1 });
    it.do({ type: "turn" });
    assert.deepEqual(it.game.ghost.asks, []);
  }
});

/* ---- Combats ---- */

test("an additional combat follows the phase it was said in", () => {
  const it = alone(),
    phases = () => {
      const all = [];
      for (let to; (to = Game.nextStop(it.game)) && all.length < 9; ) (toPhase(it, to), all.push(to));
      return all;
    };
  // In the main phase: a combat with another main phase after it, and then the one of every turn.
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "second", "combat", "second"]);
  it.do({ type: "turn" });
  // In the combat itself.
  toPhase(it, "combat");
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "second"]);
  assert.equal(it.game.again, 1);
  it.do({ type: "turn" });
  // In the combat, and heard once the blows were dealt.
  toPhase(it, "combat");
  toPhase(it, "second");
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "second"]);
  it.do({ type: "turn" });
  // In the last main phase.
  toPhase(it, "combat");
  toPhase(it, "second");
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "second"]);
  it.do({ type: "turn" });
  assert.deepEqual([it.game.ahead, Game.nextStop(it.game)], [undefined, "combat"]);
});

test("in the race the blows of an attack lead to the other combat", () => {
  const it = alone({ type: "race", foes: 1 }),
    [giant] = Modes.field(it, "Giant");
  it.do({ type: "turn" });
  toPhase(it, "combat");
  it.do({ type: "extra", combats: 1 });
  it.do({ type: "attack", ids: [giant] });
  assert.deepEqual([it.game.phase, it.game.again], ["combat", 1]);
  it.do({ type: "untap", ids: [giant] });
  it.do({ type: "attack", ids: [giant] });
  assert.deepEqual([it.game.phase, it.game.race.foes[0].life], ["second", 8]);
});

/* ---- Regeneration ---- */

test("one that regenerates stays in a combat with the horde, tapped and out of the fight", () => {
  const it = attacked({ mine: [bear("Troll", "1/1"), bear("Bear", "1/1")], field: ["Zombie", "Zombie"] }),
    [troll, other] = it.ids.mine,
    [a, b] = it.ids.field;
  it.do({ type: "regenerate", ids: [troll] });
  blows(it, { [a]: [troll], [b]: [other] });
  assert.deepEqual([has(it, troll), has(it, other)], [true, false]);
  assert.deepEqual([it.game.cards[troll].tapped, it.game.cards[troll].regen], [true, undefined]);
});

test("one that regenerated before the blows is out of the combat, and what it blocked stays blocked", () => {
  const it = attacked({ mine: [bear("Troll", "5/5")], field: ["Zombie"] }),
    [troll] = it.ids.mine,
    [zombie] = it.ids.field,
    before = life(it);
  act(it, { do: "block", blocks: { [zombie]: [troll] } });
  it.do({ type: "regenerate", ids: [troll] });
  it.do({ type: "regenerate", ids: [troll], used: true });
  // Whatever else came to attack.
  it.do({ type: "fog", ids: it.game.horde.combat.attackers.filter((id) => id !== zombie) });
  run(it, { damage: true }, ({ action }) => action?.do === "end");
  assert.deepEqual([life(it), has(it, zombie), has(it, troll)], [before, true, true]);
});

test("regeneration is over with the turn, and is no use to what has no toughness or is not destroyed", () => {
  const it = attacked({ mine: [bear()], field: ["Zombie"] }),
    [one] = it.ids.mine;
  it.do({ type: "regenerate", ids: [one] });
  it.do({ type: "regenerate", ids: [one] });
  assert.equal(it.game.cards[one].regen, 2);
  run(it, { block: () => ({}), damage: true });
  assert.equal(it.game.cards[one].regen, undefined);
  it.do({ type: "regenerate", ids: [one] });
  it.do({ type: "move", ids: [one], zone: "graveyard" });
  assert.equal(has(it, one, "graveyard"), true);
  assert.equal(it.game.cards[one].regen, undefined);
});

test("the ghost destroys one that regenerates only with a card that says so", () => {
  for (const [card, stays] of [["Murder", true], ["Terminate", false], ["Swords to Plowshares", false]]) {
    const it = alone({ type: "ghost", level: "normal" }),
      [one] = Modes.field(it, "Bear"),
      ask = { id: "g99", kind: "spot", card, rival: 0, turn: it.game.turn, ids: [one] };
    it.do({ type: "regenerate", ids: [one] });
    const game = { ...it.game, ghost: { ...it.game.ghost, asks: [ask] } },
      { game: after } = Game.apply(game, { type: "answer", id: "g99", ok: true });
    assert.equal(after.seats[0].zones.battlefield.includes(one), stays, card);
  }
});

/* ---- Damage that is prevented ---- */

test("with a fog nobody is hurt in the combat of the horde, and it goes with the turn", () => {
  const it = attacked({ mine: [bear("Bear", "1/1")], field: ["Zombie", "Zombie"] }),
    [one] = it.ids.mine,
    [a, b] = it.ids.field,
    before = life(it);
  it.do({ type: "fog" });
  blows(it, { [a]: [one] });
  assert.deepEqual([life(it), has(it, one), has(it, a), has(it, b)], [before, true, true, true]);
  run(it, true);
  assert.equal(it.game.fog, undefined);
});

test("one alone deals no combat damage and is dealt none, until the person says otherwise", () => {
  const it = attacked({ mine: [bear("Bear", "1/1"), bear("Ogre", "9/9")], field: ["Zombie", "Zombie"] }),
    [one, ogre] = it.ids.mine,
    [a, b] = it.ids.field,
    fog = (ids, on) => it.do({ type: "fog", ids, on });
  fog([one, ogre], true);
  fog([ogre], false);
  assert.deepEqual(it.game.fog, [one]);
  blows(it, { [a]: [one], [b]: [ogre] });
  assert.deepEqual([one, ogre, a, b].map((id) => has(it, id)), [true, true, true, false]);
  fog([one], false);
  assert.equal(it.game.fog, undefined);
});
