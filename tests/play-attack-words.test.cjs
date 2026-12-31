// What an attack tells to the abilities that come with it: who is attacking, while the attack is only
// about to be made, and whose side "that player" is.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Aims = require("../src/play/aims.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");
const { Horde, DECK } = require("./helpers/horde-table.cjs");

const card = (name, type, text) => ({
    qty: 1,
    card: {
      id: name,
      name,
      layout: "normal",
      type_line: type,
      oracle_text: text,
      color_identity: [],
      power: "2",
      toughness: "2",
    },
  }),
  LIST = [
    card(
      "Drummer",
      "Creature — Human",
      "Whenever this creature attacks, attacking creatures get +1/+0 until end of turn.",
    ),
    card("Bear", "Creature — Bear", ""),
    card("Wall", "Creature — Wall", ""),
    card(
      "Breaker",
      "Creature — Human",
      "Whenever this creature attacks, destroy target creature defending player controls.",
    ),
    card(
      "Graves",
      "Enchantment",
      "Whenever a card is put into your graveyard from anywhere, you gain 1 life.",
    ),
  ];
function table() {
  const it = Record.start(Cards.fromDeck({ cards: LIST }), {
      seed: 3,
      options: { hand: 0 },
    }),
    watch = Offers.watch(),
    act = (action) => {
      const before = it.game,
        told = it.do(action);
      return watch.acted(before, it.game, told, action, it.at);
    };
  act({ type: "keep" });
  act({
    type: "move",
    ids: [...it.game.seats[0].zones.library],
    zone: "battlefield",
    cast: false,
  });
  return {
    it,
    watch,
    act,
    id: (name) =>
      it.game.seats[0].zones.battlefield.find(
        (id) => Game.defOf(it.game, it.game.cards[id]).name === name,
      ),
  };
}

test("the creatures that attack are known before the attack is made", () => {
  const t = table(),
    [drummer, bear, wall] = ["Drummer", "Bear", "Wall"].map(t.id);
  t.act({ type: "race", foes: 2, life: 20, at: 1 });
  const offers = t.watch.attacking({ 0: [drummer, bear] }, t.it.game, t.it.at);
  assert.equal(offers.length, 1);
  const { action, undone } = Offers.answer(t.it.game, offers);
  assert.deepEqual(undone, []);
  t.act(action);
  assert.deepEqual(
    [drummer, bear, wall].map((id) => Aims.sizeOf(t.it.game, id, "power")),
    [3, 3, 2],
  );
  // Told before, it is not told again by the attack itself.
  assert.deepEqual(t.act({ type: "attack", ids: [drummer, bear], foe: 0 }), []);
});

test("what the defending player controls is on the table of the horde, and in a race it is not here", () => {
  const horde = table(),
    breaker = horde.id("Breaker");
  horde.act({
    type: "horde",
    do: "sit",
    deck: DECK,
    set: Horde.LEVELS.plain.original,
  });
  // Something of the horde has to be there to be pointed at.
  const [theirs] = horde.it.game.seats[1].zones.library.filter((id) =>
    /Creature/.test(Game.faceOf(horde.it.game, horde.it.game.cards[id]).type),
  );
  horde.act({ type: "move", ids: [theirs], zone: "battlefield", seat: 1 });
  const [ask] = horde.act({ type: "horde", do: "hit", ids: [breaker] });
  assert.deepEqual(Offers.asks(horde.it.game, ask)[0].ids, [theirs]);
  const race = table();
  race.act({ type: "race", foes: 2, life: 20, at: 1 });
  // The foes of a race have no cards, and no creature of the person is offered in the place of theirs.
  assert.deepEqual(
    race.act({ type: "attack", ids: [race.id("Breaker")], foe: 0 }),
    [],
  );
});

test("a token that leaves is not a card that is put into the graveyard", () => {
  const t = table();
  t.act({ type: "create", of: t.id("Bear") });
  const token = Object.values(t.it.game.cards).find((one) => one.token).id;
  assert.deepEqual(
    t.act({ type: "move", ids: [token], zone: "graveyard" }),
    [],
  );
  assert.equal(
    t.act({ type: "move", ids: [t.id("Wall")], zone: "graveyard" }).length,
    1,
  );
});
