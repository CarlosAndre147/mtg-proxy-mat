// The abilities that go off when the person says that their moment came: what an opponent does where
// the table cannot see it, and the conditions that it cannot check.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Costs = require("../src/play/costs.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js");
require("../src/play/race.js");

const define = (name, oracle_text, type_line = "Enchantment") => Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, cmc: 1 } }),
  firesOf = (text, type) => define("Tester", text, type).faces[0].fires || [];

function table(name, text, { foes, type } = {}) {
  const defs = {},
    list = [define("Filler", "", "Artifact"), define(name, text, type)].map((def) => ((defs[def.key] = def), { def: def.key, n: 6, zone: "library" }));
  let game = Game.apply(Game.start({ defs, list, tokens: [] }, { seed: 5, options: { hand: 0, draw: false } }), { type: "keep" }).game;
  const act = (action) => (game = Game.apply(game, action).game);
  if (foes) act({ type: "race", foes, life: 20, at: 1 });
  const id = game.seats[0].zones.library.find((each) => Game.defOf(game, game.cards[each]).name === name);
  act({ type: "move", ids: [id], zone: "battlefield" });
  return {
    id,
    get game() {
      return game;
    },
    act,
    fires: () => Costs.fires(game, id),
    fire({ x, ...says } = {}) {
      const { action } = Offers.answer(game, [{ ...Costs.fire(game, id, Costs.fires(game, id)[0].fire, says), ...(x && { x }) }], () => null);
      return act(action);
    },
  };
}

test("what an opponent does somewhere else goes off when the person says it came", () => {
  const t = table("Keeper", "Whenever an opponent searches their library, you gain 1 life and draw a card.");
  const { life } = t.game.seats[0];
  assert.equal(t.fires().length, 1);
  t.fire();
  assert.equal(t.game.seats[0].life, life + 1);
  assert.equal(t.game.seats[0].zones.hand.length, 1);
});

test("a moment that the table knows and never sees can be told too", () => {
  const text = "Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.",
    t = table("Study", text);
  assert.equal(t.fires()[0].fire.says, text);
  t.fire();
  assert.equal(t.game.seats[0].zones.hand.length, 1);
  assert.deepEqual(table("Mine", "Whenever you cast a spell, draw a card.").fires(), []);
  assert.deepEqual(table("Own", "When this enchantment enters, draw a card.").fires(), []);
});

test("in a race the turns of the others are seen, and what they cast is not", () => {
  assert.equal(table("Up", "At the beginning of each opponent's upkeep, you gain 1 life.").fires().length, 1);
  assert.equal(table("Up", "At the beginning of each opponent's upkeep, you gain 1 life.", { foes: 2 }).fires().length, 0);
  assert.equal(table("Cast", "Whenever an opponent casts a spell, you gain 1 life.", { foes: 2 }).fires().length, 1);
});

test("that player is the one that the person points at", () => {
  const text = "Whenever an opponent discards a card, this enchantment deals 2 damage to that player.",
    t = table("Grin", text, { foes: 3 });
  assert.deepEqual(t.fires()[0].who, ["foe:0", "foe:1", "foe:2"]);
  t.fire({ who: "foe:1" });
  assert.deepEqual(t.game.race.foes.map(({ life }) => life), [20, 18, 20]);
  // Alone there is nobody whose life is counted here.
  assert.deepEqual(table("Grin", text).fires(), []);
});

test("only once each turn", () => {
  const t = table("Once", "Whenever an opponent discards a card, draw a card. This ability triggers only once each turn.");
  assert.equal(t.fires()[0].can, true);
  t.fire();
  assert.equal(t.fires()[0].can, false);
});

test("a condition that is not known is skipped whole, and nothing of what it does is", () => {
  assert.equal(firesOf("Whenever an opponent whistles, if the moon is made of cheese, draw a card.")[0].does[0].do, "draw");
  // A part of it that is not known leaves all of it.
  assert.deepEqual(firesOf("Whenever this creature attacks, whistle a tune for each creature. Then if it rains, draw a card.", "Creature — Human"), []);
  assert.deepEqual(firesOf("Whenever an opponent whistles, you may eat your hand. If you do, draw three cards."), []);
  assert.deepEqual(firesOf("Whenever an opponent whistles, whistle, then draw a card."), []);
});

test("how much it was is asked, when only the person saw it", () => {
  const t = table("Echo", "Whenever an opponent whistles, put that many +1/+1 counters on this creature and you gain that much life.", { type: "Creature — Human" }),
    { life } = t.game.seats[0];
  assert.deepEqual(t.fires()[0].fire.does[0].n, { x: true, says: "that many +1/+1 counters" });
  t.fire({ x: 3 });
  assert.equal(t.game.cards[t.id].counters["+1/+1"], 3);
  assert.equal(t.game.seats[0].life, life + 3);
  // What a part of the same ability did is counted by the table.
  assert.deepEqual(firesOf("Whenever an opponent whistles, discard up to two cards, then draw that many cards.")[0].does[1].n, { made: 0 });
  // Who is left out of it was never told.
  assert.deepEqual(firesOf("Whenever equipped creature whistles at a creature, this Equipment deals that much damage to each other creature defending player controls.", "Artifact — Equipment"), []);
});

test("what leans on a card or a number that came with the moment is for the person", () => {
  for (const text of ["Whenever an opponent whistles a creature, exile it.", "Whenever an opponent whistles a creature, that creature gets -1/-1 until end of turn."])
    assert.deepEqual(firesOf(text), [], text);
});

test("what it does may be one word", () => {
  assert.deepEqual(firesOf("Whenever an opponent commits a crime, proliferate.")[0].does, [{ do: "proliferate", n: 1 }]);
});

test("the player that it enchants is pointed at too", () => {
  const t = table("Curse", "Enchant player\nAt the beginning of enchanted player's upkeep, that player loses 2 life.", { foes: 2 });
  assert.deepEqual(t.fires()[0].who, ["you", "foe:0", "foe:1"]);
  t.fire({ who: "foe:0" });
  assert.deepEqual(t.game.race.foes.map(({ life }) => life), [18, 20]);
});

test("the list of a moment is not taken for what it does", () => {
  const [one] = firesOf("Whenever an opponent whistles a white, blue, or black tune, draw a card.");
  assert.deepEqual(one.does, [{ do: "draw", n: 1 }]);
});

test("a spell that waits for something this turn has no button on the table", () => {
  assert.deepEqual(firesOf("Whenever an opponent whistles this turn, draw a card.", "Instant"), []);
});
