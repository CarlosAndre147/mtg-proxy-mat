"use strict";
// What the person does to a spell on the table: cast, copied and sent to where it goes, and what is
// written of a card. The table does nothing by itself of what the text of a card says.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Record = require("../src/play/record.js");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/play/moves.js"), "utf8");
const entry = (name, type_line, oracle_text = "", more = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line, oracle_text, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0 };
};
const SPIRIT = { ...entry("Spirit", "Token Creature — Spirit", "", { power: "1", toughness: "1" }), section: "tokens" };
// A game with these cards in the hand, and the moves over it as a click makes them.
function table(cards, options = {}) {
  const land = { ...entry("Waste", "Land"), qty: 20 },
    it = Record.start(Cards.fromDeck({ cards: [...cards, SPIRIT, land] }), { seed: 4, options: { hand: 0, ...options } });
  it.do({ type: "keep" });
  const find = (name) => Object.keys(it.game.cards).find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
    zoneOf = (id) => Game.whereIs(it.game, id)?.zone;
  it.do({ type: "move", ids: cards.map(({ name }) => find(name)), zone: "hand" });
  const context = {
    PlayGame: Game,
    PlayCards: Cards,
    PlayModes: {},
    PlayGroup: { of: (id) => [id] },
    PlayTable: { zoneOf, unfold() {}, item: () => null },
    PlayUI: { get game() { return it.game; }, act: (action) => it.do(action) },
  };
  context.window = context;
  vm.runInNewContext(SOURCE, context);
  return { it, find, zoneOf, moves: context.PlayMoves, zone: (name) => it.game.seats[0].zones[name] };
}

test("a spell waits on the stack, and to resolve it only sends it to its place", () => {
  const { it, find, zoneOf, moves } = table([
      entry("Divination", "Sorcery", "Draw two cards."),
      entry("Omen Seer", "Creature — Human", "When this creature enters, draw a card and create a 1/1 Spirit creature token.", { power: "1", toughness: "1" }),
    ]),
    spell = find("Divination"),
    seer = find("Omen Seer"),
    hand = it.game.seats[0].zones.hand.length;
  moves.play(spell);
  assert.equal(zoneOf(spell), "stack");
  moves.resolve(spell);
  assert.equal(zoneOf(spell), "graveyard");
  moves.play(seer);
  // Nobody drew, and nothing was created: that is done by hand.
  assert.deepEqual([it.game.seats[0].zones.hand.length, it.game.seats[0].zones.battlefield], [hand - 2, [seer]]);
});

test("the adventure of a creature goes to exile, from where it is cast, and an omen into the library", () => {
  const faces = (name, type, other, otherType) => ({
      layout: "adventure",
      type_line: `${type} // ${otherType}`,
      card_faces: [
        { name, type_line: type, oracle_text: "", mana_cost: "{2}{G}", power: "4", toughness: "3" },
        { name: other, type_line: otherType, oracle_text: "Draw a card.", mana_cost: "{1}{G}" },
      ],
    }),
    giant = entry("Giant // Stomp", "Creature — Giant", "", faces("Giant", "Creature — Giant", "Stomp", "Instant — Adventure")),
    dragon = entry("Dragon // Roar", "Creature — Dragon", "", faces("Dragon", "Creature — Dragon", "Roar", "Sorcery — Omen")),
    { it, find, zoneOf, moves } = table([giant, dragon]),
    [one, other] = [find("Giant // Stomp"), find("Dragon // Roar")];
  assert.equal(moves.faceOf(one).beside.name, "Stomp");
  moves.castBeside(one);
  assert.deepEqual([zoneOf(one), it.game.cards[one].cast], ["stack", { from: "hand", beside: true }]);
  moves.resolve(one);
  assert.equal(zoneOf(one), "exile");
  moves.play(one);
  assert.deepEqual([zoneOf(one), it.game.cards[one].cast], ["battlefield", undefined]);
  moves.castBeside(other);
  moves.resolve(other);
  assert.equal(zoneOf(other), "library");
});

test("what was cast from the graveyard with flashback goes to exile, and the rest back to it", () => {
  const { it, find, zoneOf, moves } = table([entry("Think Twice", "Instant", "Draw a card.\nFlashback {2}{U}"), entry("Opt", "Instant", "Scry 1. Draw a card.")]);
  for (const [name, to] of [["Think Twice", "exile"], ["Opt", "graveyard"]]) {
    const id = find(name);
    moves.play(id);
    moves.resolve(id);
    assert.equal(zoneOf(id), "graveyard", "the first time");
    moves.play(id);
    moves.resolve(id);
    assert.equal(zoneOf(id), to);
  }
  assert.deepEqual(Game.problems(it.game), []);
});

test("the copy of a spell is over it on the stack, and is gone once it resolves", () => {
  const { it, find, zone, moves } = table([entry("Bolt", "Instant", "Bolt deals 3 damage to any target.")]),
    bolt = find("Bolt");
  moves.play(bolt);
  moves.clone(bolt);
  const [under, copy] = zone("stack");
  assert.equal(under, bolt);
  assert.equal(Game.faceOf(it.game, it.game.cards[copy]).name, "Bolt");
  moves.resolve(copy);
  assert.deepEqual([zone("stack"), it.game.cards[copy], zone("graveyard")], [[bolt], undefined, []]);
  it.undo();
  assert.deepEqual(zone("stack"), [bolt, copy]);
  assert.deepEqual(Game.problems(it.game), []);
});

test("what was chosen for a card stays with it until it leaves", () => {
  const { it, find, moves } = table([entry("Banner", "Artifact", "As this artifact enters, choose a creature type.")]),
    banner = find("Banner");
  moves.play(banner);
  it.do({ type: "choose", ids: [banner], what: "type", value: "Elf" });
  assert.deepEqual(it.game.cards[banner].chosen, { type: "Elf" });
  it.do({ type: "move", ids: [banner], zone: "graveyard" });
  assert.equal(it.game.cards[banner].chosen, undefined);
});

test("proliferate takes every counter that is wanted, and none that is not", () => {
  const { it, find, moves } = table([entry("Walker", "Legendary Planeswalker — Jace", "", { loyalty: "3" }), entry("Bear", "Creature — Bear", "", { power: "2", toughness: "2" })]),
    [walker, bear] = ["Walker", "Bear"].map(find);
  [walker, bear].forEach(moves.play);
  it.do({ type: "count", ids: [bear], kind: "stun", by: 1 });
  it.do(moves.growth());
  assert.deepEqual([it.game.cards[walker].counters.loyalty, it.game.cards[bear].counters.stun], [4, 1]);
});

/* ---- Games saved before this ---- */

test("a game saved by the table that answered by itself goes on from where it was", () => {
  const { it, find } = table([entry("Bear", "Creature — Bear", "", { power: "2", toughness: "2" })]),
    bear = find("Bear");
  it.do({ type: "move", ids: [bear], zone: "battlefield" });
  const saved = { ...it.save(), version: 1 },
    { library, hand } = saved.last.seats[0].zones;
  // An action that no longer exists is not made again.
  saved.records = [...saved.records, { type: "answer-all" }];
  const open = Record.open(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual([open.length, open.game.seats[0].zones.battlefield], [0, [bear]]);
  // The card of the turn that waited for the upkeep is drawn.
  const waited = Record.open(JSON.parse(JSON.stringify({ ...saved, last: { ...saved.last, holding: true } })));
  assert.deepEqual([waited.game.seats[0].zones.library.length, waited.game.seats[0].zones.hand.length], [library.length - 1, hand.length + 1]);
  assert.equal("holding" in waited.game, false);
});
