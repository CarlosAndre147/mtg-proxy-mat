"use strict";
// What a card asks for and the table does not know how to do is told to the person.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js");

const SAGE = "When this creature enters, you may destroy target artifact or enchantment.",
  define = (name, text) => Cards.define({ card: { id: name, name, layout: "normal", type_line: "Creature — Elf", power: "1", toughness: "1", oracle_text: text } });
function table(...cards) {
  const defs = cards.map(([name, text]) => define(name, text)),
    deck = { defs: Object.fromEntries(defs.map((def) => [def.key, def])), list: defs.map((def) => ({ def: def.key, n: 1, zone: "library" })), tokens: [] },
    watch = Offers.watch();
  let game = Game.apply(Game.start(deck, { seed: 1, options: { hand: 0 } }), { type: "keep" }).game;
  const idOf = (name) => Object.values(game.cards).find((card) => Game.defOf(game, card).name === name).id;
  return (name, zone) => {
    const action = { type: "move", ids: [idOf(name)], zone },
      { game: next, told } = Game.apply(game, action),
      offers = watch.acted(game, next, told, action);
    game = next;
    return { offers, hand: watch.byHand().map(({ says, gone }) => [says, !!gone]) };
  };
}

test("an ability of which only the moment is known keeps its words", () => {
  const { answers, hand } = Answers.split(`Flying\n${SAGE}\nWhen this creature dies, draw a card.`, "Sage", "Creature");
  assert.equal(answers.length, 1);
  assert.deepEqual(hand, [{ when: [{ what: "enters", self: true }], says: SAGE }]);
});
test("it is told when it comes, and only then", () => {
  const move = table(["Sage", SAGE], ["Bear", "Trample"]);
  assert.deepEqual(move("Bear", "battlefield").hand, []);
  const { offers, hand } = move("Sage", "battlefield");
  assert.deepEqual(offers, []);
  assert.deepEqual(hand, [[SAGE, false]]);
  assert.deepEqual(move("Bear", "graveyard").hand, []);
});
test("one that left is told as gone", () => {
  const says = "When this creature dies, return target card from your graveyard to your hand.",
    move = table(["Myr", says]);
  move("Myr", "battlefield");
  assert.deepEqual(move("Myr", "graveyard").hand, [[says, true]]);
});
test("what another card changes is not done, and is told", () => {
  const draws = "When this creature enters, draw a card.",
    move = table(["Seer", draws], ["Thief", "If you would draw a card, exile the top card of your library instead."]);
  move("Thief", "battlefield");
  const { offers, hand } = move("Seer", "battlefield");
  assert.deepEqual(offers, []);
  assert.deepEqual(hand, [[draws, false]]);
});
test("alone at the table, what is about an opponent asks for nothing", () => {
  const move = table(["Bandit", "When this creature enters, target opponent discards a card."]);
  assert.deepEqual(move("Bandit", "battlefield").hand, []);
});
