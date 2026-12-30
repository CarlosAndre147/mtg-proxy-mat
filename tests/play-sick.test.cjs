"use strict";
// Summoning sickness, rule 302.6: who came this turn, who it is told of, and that it never
// stops the person.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, Record, entry, read, table, run } = require("./helpers/horde-table.cjs"),
  Layout = require("../src/play/layout.js"),
  Race = require("../src/play/race.js");

const LAND = entry("Forest", "Basic Land — Forest"),
  filler = Array.from({ length: 20 }, (_, i) => entry("Forest " + i, "Basic Land — Forest"));
function game(...cards) {
  const it = Record.start(read([...cards, ...filler]), { seed: 4 });
  it.do({ type: "keep" });
  return it;
}
const find = (it, name) =>
    Object.keys(it.game.cards).find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
  move = (it, id, zone, how) => it.do({ type: "move", ids: [id], zone, ...how }),
  enter = (it, ...names) => names.map((name) => (move(it, find(it, name), "battlefield"), find(it, name))),
  sick = (it, id) => Game.sick(it.game, id),
  bear = (name = "Bear", text, more) => entry(name, "Creature — Bear", "2/2", text, more);

test("a creature is sick in the turn it came, until the next one of the person starts", () => {
  const it = game(bear());
  const [id] = enter(it, "Bear");
  assert.ok(sick(it, id));
  it.do({ type: "phase", to: "end" });
  assert.ok(sick(it, id));
  it.do({ type: "turn" });
  assert.ok(!sick(it, id));
  it.undo();
  assert.ok(sick(it, id), "undone, the turn is the same as before");
});

test("one that left and came back is sick again, and leaves nothing written behind", () => {
  const it = game(bear());
  const [id] = enter(it, "Bear");
  it.do({ type: "turn" });
  move(it, id, "exile");
  assert.equal(it.game.cards[id].came, null);
  move(it, id, "battlefield");
  assert.ok(sick(it, id));
  move(it, id, "hand");
  assert.ok(!sick(it, id), "it is only of the battlefield");
});

test("tokens and copies, a commander, and a card face down are creatures like the others", () => {
  const chief = { ...entry("Chief", "Legendary Creature — Elf", "3/3"), section: "commander" },
    it = game(chief, bear(), LAND);
  const [own, id] = enter(it, "Bear", "Chief");
  it.do({ type: "turn" });
  it.do({ type: "create", of: [own], n: 2 });
  const copies = it.game.seats[0].zones.battlefield.filter((each) => it.game.cards[each].token);
  assert.deepEqual([own, id, ...copies].map((each) => sick(it, each)), [false, false, true, true]);
  move(it, id, "command");
  move(it, id, "battlefield");
  assert.ok(sick(it, id));
  const land = find(it, "Forest");
  move(it, land, "battlefield", { down: true });
  assert.ok(sick(it, land), "face down it is a 2/2");
  it.do({ type: "flip", ids: [land] });
  assert.ok(!sick(it, land));
});

test("what is not a creature has none, and gets it in the turn it becomes one", () => {
  const it = game(LAND, entry("Ring", "Artifact"), entry("Car", "Artifact — Vehicle", "4/4"));
  const [land, ring, car] = enter(it, "Forest", "Ring", "Car");
  assert.deepEqual([land, ring, car].map((id) => sick(it, id)), [false, false, false]);
  it.do({ type: "strength", ids: [land], size: [3, 3] });
  assert.ok(sick(it, land), "a land that was made a creature");
  it.do({ type: "turn" });
  assert.ok(!sick(it, land));
});

test("turned to its other face it is still the same permanent", () => {
  const two = entry("Wolf // Moon", "Creature — Wolf // Enchantment", null, "", {
    layout: "transform",
    card_faces: [
      { name: "Wolf", type_line: "Creature — Wolf", power: "2", toughness: "2" },
      { name: "Moon", type_line: "Enchantment" },
    ],
  });
  const it = game(two);
  const [id] = enter(it, "Wolf");
  it.do({ type: "flip", ids: [id] });
  assert.ok(!sick(it, id));
  it.do({ type: "flip", ids: [id] });
  assert.ok(sick(it, id));
  it.do({ type: "turn" });
  it.do({ type: "flip", ids: [id] });
  it.do({ type: "flip", ids: [id] });
  assert.ok(!sick(it, id), "it did not leave the battlefield");
});

test("haste spares it, printed or given by a counter, an equipment or another card", () => {
  const it = game(
    bear("Fast", "Haste"),
    bear(),
    bear("Twin"),
    entry("Greaves", "Artifact — Equipment", null, "Equipped creature has haste and shroud."),
    entry("Fervor", "Enchantment", null, "Creatures you control have haste."),
  );
  const [fast, id, twin, greaves] = enter(it, "Fast", "Bear", "Twin", "Greaves");
  assert.deepEqual([fast, id, twin].map((each) => sick(it, each)), [false, true, true]);
  it.do({ type: "attach", ids: [greaves], to: id });
  it.do({ type: "count", ids: [twin], kind: "haste" });
  assert.deepEqual([id, twin].map((each) => sick(it, each)), [false, false]);
  it.do({ type: "attach", ids: [greaves], to: null });
  assert.ok(sick(it, id));
  enter(it, "Fervor");
  assert.ok(!sick(it, id));
});

test("haste given to one kind of creature spares only that kind", () => {
  const goblin = (name, text) => entry(name, "Creature — Goblin Warrior", "2/2", text),
    it = game(
      goblin("Scout"),
      entry("Mystic", "Creature — Elf Druid", "1/1"),
      bear(),
      goblin("Chieftain", "Haste\nOther Goblin creatures you control get +1/+1 and have haste."),
      goblin("Warchief", "Goblin spells you cast cost {1} less to cast.\nGoblins you control have haste."),
      entry("Horn", "Artifact", null, "Elves you control have haste."),
    ),
    [scout, elf, other] = enter(it, "Scout", "Mystic", "Bear"),
    all = () => [scout, elf, other].map((id) => sick(it, id));
  assert.deepEqual(all(), [true, true, true]);
  const [chief] = enter(it, "Chieftain");
  assert.deepEqual(all(), [false, true, true]);
  move(it, chief, "graveyard");
  assert.deepEqual(all(), [true, true, true]);
  enter(it, "Warchief", "Horn");
  assert.deepEqual(all(), [false, false, true]);
});

test("the person says when one is not sick any more, and Undo takes it back", () => {
  const it = game(bear(), bear("Twin")),
    [id, twin] = enter(it, "Bear", "Twin");
  it.do({ type: "settle", ids: [id] });
  assert.deepEqual([sick(it, id), sick(it, twin)], [false, true]);
  it.undo();
  assert.ok(sick(it, id));
  it.redo();
  move(it, id, "hand");
  move(it, id, "battlefield");
  assert.ok(sick(it, id), "it came again");
});

test("one that hangs from another is no creature then", () => {
  const it = game(bear(), entry("Hopeful", "Enchantment Creature — Spirit", "1/1"));
  const [host, spirit] = enter(it, "Bear", "Hopeful");
  it.do({ type: "attach", ids: [spirit], to: host });
  assert.ok(!sick(it, spirit));
  move(it, host, "graveyard");
  assert.ok(sick(it, spirit));
});

test("it is told and never forbids: a sick creature still turns and attacks by hand", () => {
  const it = game(bear());
  const [id] = enter(it, "Bear");
  it.do({ type: "tap", ids: [id] });
  assert.ok(it.game.cards[id].tapped);
  const other = table({ mine: [bear()], library: ["Zombie", "Zombie", "Zombie"], only: true }),
    { came, ...card } = other.game.cards[other.ids.mine[0]];
  assert.equal(came, 1);
  move(other, card.id, "hand");
  move(other, card.id, "battlefield");
  assert.ok(sick(other, card.id));
  other.do({ type: "horde", do: "hit", ids: [card.id], attack: true });
  assert.equal(other.game.seats[1].zones.library.length, 1);
});

test("attacking with everybody leaves the sick ones out", () => {
  const it = game(bear(), bear("Twin"));
  const [id] = enter(it, "Bear");
  it.do({ type: "turn" });
  enter(it, "Twin");
  assert.deepEqual(Race.ready(it.game), [id]);
});

test("in the turn of the horde the ones of this turn are still sick, and in the next one they are not", () => {
  const it = table({ mine: [bear()], library: ["Zombie", "Zombie", "Zombie", "Vengeful Dead"], life: 40 }),
    [id] = it.ids.mine;
  move(it, id, "hand");
  move(it, id, "battlefield");
  it.do({ type: "horde", do: "wake" });
  assert.ok(it.game.horde.on && sick(it, id));
  run(it, true);
  assert.ok(!it.game.horde.on && !sick(it, id));
});

test("the creatures of the horde are never sick, and one the person takes is", () => {
  const it = table({ library: ["Zombie", "Zombie Giant", "Vengeful Dead"], life: 40 });
  it.do({ type: "horde", do: "wake" });
  run(it, true, ({ action }) => action?.do === "attack");
  const theirs = it.game.seats[1].zones.battlefield;
  assert.equal(theirs.length, 3);
  assert.ok(!theirs.some((id) => sick(it, id)));
  const attackers = Horde.next(it.game).action.do;
  assert.equal(attackers, "attack", "they came now and attack now");
  const [taken] = theirs;
  move(it, taken, "battlefield", { seat: 0 });
  assert.ok(sick(it, taken));
  run(it, true);
  assert.ok(!sick(it, taken));
});

test("a game saved before this was written down has nobody sick", () => {
  const it = game(bear());
  const [id] = enter(it, "Bear"),
    last = structuredClone(it.game);
  for (const card of Object.values(last.cards)) delete card.came;
  const old = Record.open({ version: 0, last });
  assert.ok(!sick(old, id));
  move(old, id, "hand");
  move(old, id, "battlefield");
  assert.ok(sick(old, id), "and what comes from now on is");
});

test("equal tokens lie apart while some of them are sick, and the sign is on the one seen whole", () => {
  const it = game(bear()),
    beast = { ...read([bear()]).defs };
  const [def] = Object.values(beast),
    make = (n) => it.do({ type: "create", def: { ...def, key: "o-beast", token: true }, n });
  make(2);
  it.do({ type: "turn" });
  make(3);
  const box = { x: 0, y: 0, w: 1000, h: 600, lanes: 3, card: 120, least: 54 },
    piles = () => Layout.placeField(it.game, box).lines.map(({ pile }) => pile.length);
  assert.deepEqual(piles(), [2, 3]);
  const { places, lines } = Layout.placeField(it.game, box);
  assert.deepEqual(lines[1].pile.map((id) => !!places.get(id).under), [true, true, false]);
  it.do({ type: "tap", ids: [lines[1].pile[2]] });
  const after = Layout.placeField(it.game, box).places;
  assert.deepEqual(lines[1].pile.map((id) => !!after.get(id).under), [true, false, false]);
  it.do({ type: "turn" });
  assert.deepEqual(piles(), [5]);
});
