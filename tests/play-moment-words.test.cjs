// What the abilities that answer a moment say they do, in the words of the cards: each text with what
// the table reads in it, and a few of them at the table.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");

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

test("life is paid as much as something else says", () => {
  const power = { of: "power", on: { came: "card" } };
  assert.deepEqual(does("Whenever equipped creature dies, you may pay X life, where X is its power. If you do, draw X cards.", { type: "Artifact — Equipment" }), [{ do: "lose", n: power, must: true }, { do: "draw", n: power }]);
  const any = { x: true, says: "any amount of life" };
  assert.deepEqual(does("At the beginning of your end step, you may pay any amount of life. If you do, draw that many cards."), [{ do: "lose", n: any, must: true }, { do: "draw", n: any }]);
});

test("as many as were discarded are not as many as the damage was", () => {
  const [, draw, mana] = does("Whenever this creature deals combat damage to a player, you may discard any number of cards. If you do, draw that many cards and add that much {R}.");
  assert.deepEqual([draw.n, mana.n], [{ made: 0 }, { made: 0 }]);
});

test("the controller of who hit an opponent is the person, and of anybody else nobody knows", () => {
  assert.deepEqual(does("Whenever a creature deals combat damage to one of your opponents, its controller may draw a card."), [{ do: "draw", n: 1 }]);
  assert.equal(does("Whenever a creature deals combat damage to a player, its controller may draw a card."), undefined);
});

test("a spell that is one thing or of some kind is heard once", () => {
  assert.deepEqual(split("Whenever you cast a noncreature or Dragon spell, draw a card.").answers[0].when, [{ what: "cast", without: ["Creature"] }, { what: "cast", types: [["Creature", "Dragon"]] }]);
});

test("spells of a kind that were cast this turn, with the one of now or without it", () => {
  const kind = { types: [["Instant"], ["Sorcery"]] },
    n = { past: "cast", kind };
  assert.deepEqual(does("Whenever you cast an instant or sorcery spell, copy it for each other instant and sorcery spell you've cast before it this turn."), [{ do: "again", on: { came: "card" }, n: { ...n, plus: -1 } }]);
  assert.deepEqual(does("At the beginning of combat on your turn, draw cards equal to one plus the number of instant and sorcery spells you've cast this turn.")?.[0].n, { ...n, plus: 1 });
  // Where nothing is being cast, which one the others are other than is for the person to say.
  assert.equal(does("When this creature enters, draw a card for each other spell you've cast this turn.")[0].n.x, true);
});

test("counters shared out by a number that is not written, and how far power is from toughness", () => {
  const among = { target: CREATURE, side: "mine", n: 99, upTo: true };
  assert.deepEqual(does("When this creature dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of +1/+1 counters on this creature."), [{ do: "count", n: { of: "counters", on: "self", kind: "+1/+1" }, kind: "+1/+1", on: among, divide: true }]);
  assert.deepEqual(does("Whenever a creature you control enters, target opponent loses life equal to the difference between that creature's power and its toughness.")[0].n, { of: "gap", on: { came: "card" } });
});

test("a copy that isn't legendary is made, and the rest is told if it was", () => {
  const [copy, told] = does("Whenever you cast an artifact spell, you may copy it, except the copy isn't legendary.");
  assert.deepEqual([copy.do, copy.may, told], ["again", true, { do: "hand", says: "The copy isn't legendary.", hang: 0 }]);
});

/* ---- At the table ---- */

const card = (name, type, oracle_text = "", more = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text, mana_cost: "{1}", cmc: 2, ...(/Creature/.test(type) && { power: "2", toughness: "2" }), ...more };
  return { name, qty: 2, section: "mainboard", english, prints: [english], printIndex: 0 };
};
const LIST = [
  card("Herd", "Enchantment", "Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it."),
  card("Prism", "Artifact", "Whenever you cast a spell, put a charge counter on this artifact for each of that spell's colors."),
  card("Heirloom", "Artifact — Equipment", "Whenever equipped creature dies, reveal cards from the top of your library until you reveal a creature card that shares a creature type with it. Put that card into your hand and the rest on the bottom of your library in a random order."),
  card("Storm", "Enchantment", "Whenever you cast an instant or sorcery spell, draw a card for each other instant and sorcery spell you've cast this turn."),
  card("Raider", "Creature — Goblin Warrior"),
  card("Goblin", "Creature — Goblin"),
  card("Elf", "Creature — Elf Warrior"),
  card("Ox", "Creature — Ox"),
  card("Blob", "Creature — Shapeshifter", "Changeling"),
  card("Charm", "Instant", "Draw a card.", { mana_cost: "{U}{R}{G}" }),
];
function table() {
  const it = Record.start(Cards.fromDeck({ cards: LIST }), { seed: 3, options: { hand: 0 } }),
    watch = Offers.watch(),
    nameOf = (id) => Game.defOf(it.game, it.game.cards[id]).name,
    find = (name, zone = "library") => it.game.seats[0].zones[zone].find((id) => nameOf(id) === name),
    t = {
      it,
      watch,
      find,
      nameOf,
      id: (name) => find(name, "battlefield"),
      act(action) {
        const before = it.game,
          told = it.do(action);
        return watch.acted(before, it.game, told, action, it.at);
      },
      put: (...names) => names.forEach((name) => t.act({ type: "move", ids: [find(name)], zone: "battlefield", cast: false })),
      yes(offers) {
        const { action, undone } = Offers.answer(it.game, offers);
        assert.deepEqual(undone, []);
        return t.act(action);
      },
    };
  t.act({ type: "keep" });
  return t;
}

test("the attackers that share a type of creature are counted before the damage, and the one itself is not", () => {
  const t = table();
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  t.put("Herd", "Raider", "Goblin", "Elf", "Ox");
  // One that stays home shares its type with nobody who attacks.
  t.put("Blob");
  const offers = t.watch.attacking({ 0: ["Raider", "Goblin", "Elf", "Ox"].map(t.id) }, t.it.game, t.it.at);
  assert.deepEqual(offers.map(({ does: [{ power, on }] }) => [t.nameOf(on.ids[0]), power]), [["Raider", 2], ["Goblin", 1], ["Elf", 1]]);
  const all = t.watch.attacking({ 0: ["Ox", "Blob"].map(t.id) }, t.it.game, t.it.at);
  assert.deepEqual(all.map(({ does: [{ power }] }) => power), [1, 1]);
});

test("the colors of the spell are the ones of its cost", () => {
  const t = table();
  t.put("Prism");
  const ids = [t.find("Charm")];
  t.act({ type: "move", ids, zone: "hand" });
  t.yes(t.act({ type: "move", ids, zone: "stack" }));
  assert.equal(t.it.game.cards[t.id("Prism")].counters.charge, 3);
});

test("what a token was is known when it is gone", () => {
  const t = table();
  t.put("Heirloom", "Goblin");
  t.act({ type: "create", of: t.id("Goblin") });
  const token = t.it.game.seats[0].zones.battlefield.at(-1);
  t.act({ type: "attach", ids: [t.id("Heirloom")], to: token });
  t.yes(t.act({ type: "move", ids: [token], zone: "graveyard" }));
  const [found] = t.it.game.seats[0].zones.hand;
  assert.ok(["Goblin", "Raider", "Blob"].includes(t.nameOf(found)));
});

test("the spells of the turn are counted by their kind, without the one that was just cast", () => {
  const t = table();
  t.put("Storm");
  const [first, second] = t.it.game.seats[0].zones.library.filter((id) => t.nameOf(id) === "Charm"),
    cast = (id) => (t.act({ type: "move", ids: [id], zone: "hand" }), t.act({ type: "move", ids: [id], zone: "stack" })),
    size = () => t.it.game.seats[0].zones.hand.length;
  assert.deepEqual(cast(first).filter(({ name }) => name === "Storm").flatMap(({ does }) => does).filter((each) => each.n > 0), []);
  // A creature in between is no instant.
  cast(t.find("Elf"));
  const offers = cast(second),
    before = size();
  t.yes(offers);
  assert.equal(size(), before + 1);
});
