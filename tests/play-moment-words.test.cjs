// What the abilities that answer a moment say they do, in the words of the cards: each text with what
// the table reads in it. What they do at the table is in play-moments and play-more-moments.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js");

const split = (text, { name = "Tester", type = "Creature — Human", cost = "" } = {}) => Answers.split(text, name, type, cost),
  does = (text, more) => split(text, more).answers[0]?.does,
  CREATURE = { types: [["Creature"]] },
  ofIt = (kind) => ({ fits: kind, on: { came: "card" } });

test("the one that is attacked is that player", () => {
  assert.deepEqual(does("Whenever a creature you control with power 2 or less attacks, this enchantment deals 1 damage to the player or planeswalker that creature is attacking."), [{ do: "damage", n: 1, on: { came: "player" } }]);
});

test("whether the card on top was shown is asked, after it is looked at", () => {
  for (const text of [
    "At the beginning of your upkeep, look at the top card of your library. You may reveal that card. If an instant or sorcery card is revealed this way, transform this creature.",
    "Kinship — At the beginning of your upkeep, you may look at the top card of your library. If it shares a creature type with this creature, you may reveal it. If you do, transform this creature.",
  ]) {
    const [look, ask, flip] = does(text);
    assert.deepEqual([look, ask.do, ask.may, flip], [{ do: "reveal", n: 1 }, "ask", true, { do: "flip", on: "self", hang: 1 }]);
  }
});

test("what is the same for other words is said once for each of them", () => {
  const gives = (word) => ({ do: "give", words: [word], on: "self", if: { control: { ...CREATURE, has: [word] }, least: 1 } });
  assert.deepEqual(does("Whenever this creature attacks, it gains flying until end of turn if you control a creature with flying. The same is true for first strike, hexproof, and trample."), ["flying", "first strike", "hexproof", "trample"].map(gives));
  // A word with more to choose is for the person.
  assert.equal(does("Whenever this creature attacks, it gains flying until end of turn if you control a creature with flying. The same is true for landwalk and trample."), undefined);
});

test("one thing or the other, as what came is", () => {
  const it = ofIt({ counter: "+1/+1" });
  assert.deepEqual(does("Whenever a creature you control deals combat damage to a player, draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it."), [
    { do: "draw", n: 1, if: it },
    { do: "count", n: 1, kind: "+1/+1", on: { came: "card" }, if: { not: it } },
  ]);
  const ability = split("At the beginning of your upkeep, if you control a Forest, draw a card. Otherwise, you lose 1 life.").answers[0];
  assert.equal(ability.if, undefined);
  assert.equal(ability.does.length, 2);
  // And that of a later sentence says nothing of the first condition.
  assert.equal(split("At the beginning of your end step, if you gained life this turn, reveal the top card of your library. If it's a land card, put it into your hand. Otherwise, put it into your graveyard.").answers[0].if, "gained");
});

test("an instead takes the place of all that the sentence before it did", () => {
  const party = { party: true, least: 4 },
    unicorn = ofIt({ types: [["Unicorn"]] });
  assert.deepEqual(does("Whenever you attack, draw a card, then discard a card. If you have a full party, instead draw three cards."), [
    { do: "draw", n: 1, if: { not: party } },
    { do: "discard", n: 1, how: "choose", if: { not: party } },
    { do: "draw", n: 3, if: party },
  ]);
  assert.deepEqual(does("Whenever another creature you control enters, you may pay {G/W}. If you do, put a +1/+1 counter on it. If it's a Unicorn, put two +1/+1 counters on it instead.").slice(1), [
    { do: "count", n: 1, kind: "+1/+1", on: { came: "card" }, if: { not: unicorn }, hang: 0 },
    { do: "count", n: 2, kind: "+1/+1", on: { came: "card" }, if: unicorn, hang: 0 },
  ]);
  // At the end of the sentence, which of the two things it is for is not said.
  assert.equal(does("Whenever you attack, draw a card, then discard a card. If you have a full party, draw three cards instead."), undefined);
});

test("the numbers of the moment, in other words", () => {
  assert.deepEqual(does("Whenever a creature you control deals combat damage to a player, add that much {G}."), [{ do: "mana", n: { that: true }, colors: ["G"] }]);
  assert.deepEqual(does("Whenever you cast a spell with {X} in its mana cost, put X +1/+1 counters on this creature."), [{ do: "count", n: { x: true }, kind: "+1/+1", on: "self" }]);
  assert.equal(does("Whenever an opponent casts a spell with {X} in its mana cost, draw X cards."), undefined);
  assert.deepEqual(does("Whenever this creature attacks, discard a card. Then draw a card for each card you've discarded this turn.").at(-1), { do: "draw", n: { past: "discarded" } });
  const [told, pay, draw] = does("Whenever you gain life, you may pay {X}, where X is less than or equal to the amount of life you gained. If you do, draw X cards.");
  assert.deepEqual([told, pay.may, draw], [{ do: "hand", says: "X can't be greater than the amount of life you gained." }, true, { do: "draw", n: { x: true }, hang: 1 }]);
});

test("what something becomes lasts as long as what it gains with it", () => {
  assert.equal(does("Whenever you cast a noncreature spell, this Vehicle becomes an artifact creature and gets +1/+1 until end of turn.")[0].turn, true);
});
