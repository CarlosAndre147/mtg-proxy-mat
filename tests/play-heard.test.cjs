// What is heard in other words, what every player does and is done here for the person, and the
// moments that ask what the table keeps: the cards a permanent exiled, the combat, whose card it is.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Conditions = require("../src/play/conditions.js"),
  Effects = require("../src/play/effects.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");

const split = (text, name = "Tester", type = "Creature — Human") => Answers.split(text, name, type),
  one = (text, name, type) => split(text, name, type).answers[0],
  does = (text) => one(text)?.does;

/* ---- Reading ---- */

test("more ways of saying when", () => {
  for (const [text, found] of [
    ["Whenever you attack with Tester and another legendary creature, draw a card.", { what: "attacks", self: true, with: 1, among: { types: [["Legendary", "Creature"]] } }],
    ["Whenever you attack with Tester and/or your commander, draw a card.", { what: "attacks", you: true, led: true }],
    ["When you control seven or more Thrulls, sacrifice Tester.", { what: "gathered", types: [["Thrull"]], least: 7 }],
    ["Whenever you untap one or more permanents during your untap step, draw a card.", { what: "untapped", once: true, side: "mine", step: true }],
    ["When there are 1,000 or more time counters on Tester, draw a card.", { what: "counters", self: true, kind: "time", to: 1000 }],
  ])
    assert.deepEqual(one(text)?.when, [found], text);
  assert.deepEqual(one("Whenever you cast a spell during combat, draw a card.").if, { phase: "combat" });
  assert.deepEqual(one("At the beginning of your end step, if there are three or more cards exiled with Tester, draw a card.").if, { kept: true, least: 3 });
});

test("what every player does is done here for the person, and told of the others", () => {
  const { answers, hand } = split("At the beginning of each player's upkeep, that player returns a creature they control to its owner's hand.");
  assert.deepEqual(answers[0].when, [{ what: "upkeep" }]);
  assert.equal(answers[0].does[0].on.side, "mine");
  assert.deepEqual(hand.map(({ when }) => when), [[{ what: "upkeep", whose: "theirs" }]]);
  // "You" is somebody else than the player it speaks of.
  assert.equal(one("At the beginning of each player's upkeep, that player sacrifices a creature and each other player draws a card."), undefined);
  const list = does("At the beginning of your end step, each player may put two +1/+1 counters on a creature they control. Goad each creature that had counters put on it this way.");
  assert.deepEqual(list.map((each) => each.do), ["count", "hand", "hand"]);
  assert.match(list[1].says, /^Each other player may put/);
});

test("the same said in other words", () => {
  const kinds = (text) => does(text)?.map((each) => each.do);
  for (const [text, found] of [
    ["When this creature enters, exile target creature an opponent controls until an opponent becomes the monarch.", ["exileIt", "hand"]],
    ["Whenever this creature attacks, put a flood counter on target land. It's an Island in addition to its other types for as long as it has a flood counter on it.", ["count", "become"]],
    ["When this creature enters, each opponent loses 1,000 life.", ["drain"]],
    ["Whenever you put one or more counters on a creature, until end of turn, that creature can't be blocked by creatures your opponents control.", ["give"]],
    ["Whenever a creature you don't control dies, return it to the battlefield under your control with an additional +1/+1 counter on it at the beginning of the next end step. That creature is a black Zombie in addition to its other colors and types.", ["later", "hand"]],
  ])
    assert.deepEqual(kinds(text), found, text);
  // One of them is one of those that came.
  assert.deepEqual(does("Whenever one or more other creatures you control enter, create a token that's a copy of one of them.")[0].on, { choose: {}, side: "any", zone: "among", among: { came: "cards" }, n: 1 });
  // A number nobody could mean is still not read.
  assert.equal(does("When this creature enters, draw 1,000 cards."), undefined);
});

test("\"that land\" is the one that came, and \"transform it\" is the one that was asked about", () => {
  const list = does("Whenever a land you control enters, this creature deals 1 damage to any target. If that land is a Mountain, this creature deals 2 damage instead.");
  assert.deepEqual(list.at(-1).if, { fits: { types: [["Mountain"]] }, on: { came: "card" } });
  const last = (text) => does(text).at(-1);
  assert.equal(last("At the beginning of your end step, create a 1/1 white Human creature token. Then if this creature has three or more oil counters on it, transform it.").on, "self");
  assert.equal(last("When this creature enters, exile target creature. Then if there are three or more cards exiled with Tester, transform it.").on, "self");
});

test("two that may be chosen are offered, and a no is one too", () => {
  const found = one("At the beginning of combat on your turn, you may choose two. Each mode must target a different player.\n• Target player draws a card.\n• Target player gains 2 life.\n• Target player loses 2 life.");
  assert.equal(found.may, true);
  assert.deepEqual([found.modes.least, found.modes.most, found.modes.may], [2, 2, undefined]);
});

/* ---- At the table ---- */

const card = (name, type, oracle_text = "", more = {}, line = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
};
const body = { power: "2", toughness: "2" };
function table(list) {
  const dealt = Cards.fromDeck({ cards: [card("Forest", "Basic Land — Forest", "{T}: Add {G}.", {}, { qty: 6 }), card("Bear", "Creature — Bear", "", { ...body, mana_cost: "{1}{G}", cmc: 2 }, { qty: 6 }), ...list] }),
    it = Record.start(dealt, { seed: 3, options: { hand: 0 } }),
    watch = Offers.watch({});
  const act = (action) => {
      const before = it.game,
        told = it.do(action);
      return watch.acted(before, it.game, told, action, it.at);
    },
    find = (name, n = 1) => it.game.seats[0].zones.library.filter((id) => Game.defOf(it.game, it.game.cards[id]).name === name).slice(0, n);
  act({ type: "keep" });
  return {
    it,
    act,
    find,
    put: (name, n = 1) => {
      const ids = find(name, n);
      return [act({ type: "move", ids, zone: "battlefield", cast: false }), ...ids];
    },
    yes: (offers) => act(Offers.answer(it.game, offers).action),
    life: () => it.game.seats[0].life,
  };
}

test("seven of a kind are seven once, when the last of them comes", () => {
  const t = table([card("Breeder", "Creature — Human", "When you control three or more Bears, you gain 1 life.", body)]);
  t.put("Breeder");
  assert.equal(t.put("Bear", 2)[0].length, 0);
  const [offers, bear] = t.put("Bear");
  assert.equal(offers.length, 1);
  assert.equal(t.put("Bear")[0].length, 0);
  // It went under, and comes to be again.
  t.act({ type: "move", ids: [bear], zone: "graveyard" });
  t.act({ type: "move", ids: [t.it.game.seats[0].zones.battlefield.at(-1)], zone: "graveyard" });
  assert.equal(t.put("Bear")[0].length, 1);
});

test("the cards that a permanent exiled are counted, and go together", () => {
  const t = table([card("Vault", "Enchantment", "At the beginning of your end step, if there are cards exiled with this enchantment, put them into their owner's graveyard, then this enchantment deals that much damage to each opponent.")]);
  t.act({ type: "race", foes: 2, life: 20, at: 1 });
  const [, vault] = t.put("Vault"),
    end = () => t.act({ type: "phase", to: "end" });
  assert.deepEqual(end(), []);
  t.act({ type: "turn" });
  const two = t.find("Bear", 2);
  t.act({ type: "move", ids: two, zone: "exile", by: vault });
  // Of something else.
  t.act({ type: "move", ids: t.find("Forest"), zone: "exile" });
  const offers = end();
  assert.equal(offers.length, 1);
  t.yes(offers);
  assert.deepEqual(t.it.game.race.foes.map(({ life }) => life), [18, 18]);
  assert.deepEqual([...t.it.game.seats[0].zones.graveyard].sort(), [...two].sort());
  assert.equal(t.it.game.seats[0].zones.exile.length, 1);
});

test("the untap step is heard once with all it untapped, and a card untapped by hand is not", () => {
  const t = table([card("Calendar", "Artifact", "Whenever you untap one or more permanents during your untap step, put that many time counters on this artifact.")]);
  const [, calendar] = t.put("Calendar"),
    [, ...lands] = t.put("Forest", 3);
  t.act({ type: "tap", ids: lands });
  assert.deepEqual(t.act({ type: "tap", ids: [lands[0]], on: false }), []);
  const offers = t.act({ type: "turn" });
  assert.equal(offers.length, 1);
  t.yes(offers);
  assert.equal(t.it.game.cards[calendar].counters.time, 2);
});

test("mana of the chosen color, and of the land with the same name as the exiled card", () => {
  const t = table([
      card("Gauntlet", "Artifact", "As this artifact enters, choose a color.\nWhenever a basic land is tapped for mana of the chosen color, its controller adds an additional one mana of that color."),
      card("Lens", "Artifact", "Imprint — When this artifact enters, you may exile target land you control.\nWhenever a land with the same name as the exiled card is tapped for mana, its controller adds one mana of any type that land produced."),
      card("Island", "Basic Land — Island", "{T}: Add {U}."),
    ]),
    who = (offers) => offers.map(({ def }) => t.it.game.defs[def].name);
  const [, gauntlet] = t.put("Gauntlet"),
    [, lens] = t.put("Lens"),
    [, island] = t.put("Island"),
    [, forest] = t.put("Forest"),
    tap = (id, mana) => who(t.act({ type: "tapFor", ids: [id], mana }));
  t.act({ type: "choose", ids: [gauntlet], what: "color", value: "U" });
  t.act({ type: "move", ids: t.find("Forest"), zone: "exile", by: lens });
  assert.deepEqual([tap(island, "U"), tap(forest, "G")], [["Gauntlet"], ["Lens"]]);
});

test("a spell of somebody else is not one of the person's", () => {
  const t = table([]),
    [id] = t.find("Bear"),
    { def } = t.it.game.cards[id],
    theirs = { ...t.it.game, cards: { ...t.it.game.cards, [id]: { ...t.it.game.cards[id], seat: 1 } } };
  assert.equal(Conditions.was(t.it.game, { id, def }, { stolen: true }), false);
  assert.equal(Conditions.was(theirs, { id, def }, { stolen: true }), true);
  assert.equal(Conditions.was(theirs, { id, def }, { stolen: false }), false);
});

test("the commander counts for who attacks with it", () => {
  const t = table([card("Crier", "Creature — Human", "Whenever you attack with this creature and/or your commander, you gain 1 life.", body)]);
  t.act({ type: "race", foes: 2, life: 20, at: 1 });
  const [, crier] = t.put("Crier"),
    [, bear] = t.put("Bear");
  assert.equal(t.act({ type: "attack", ids: [bear], foe: 0 }).length, 0);
  assert.equal(t.act({ type: "attack", ids: [crier], foe: 0 }).length, 1);
});

test("what the dice gave comes with the roll", () => {
  const t = table([card("Gambler", "Creature — Human", "Whenever you roll one or more dice, put a number of +1/+1 counters on this creature equal to the result.", body)]);
  const [, gambler] = t.put("Gambler"),
    offers = t.act({ type: "roll", sides: 6, n: 1 });
  assert.equal(offers.length, 1);
  t.yes(offers);
  const n = t.it.game.cards[gambler].counters["+1/+1"];
  assert.ok(n >= 1 && n <= 6);
});

test("as many as were milled, and life that becomes half of what the game began with", () => {
  const t = table([
      card("Moth", "Creature — Insect", "Whenever one or more nonland cards are milled, put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way.", body),
      card("Stone", "Artifact", "At the beginning of your end step, your life total becomes half your starting life total, rounded up."),
    ]),
    bears = t.find("Bear", 2);
  t.put("Moth");
  t.act({ type: "move", ids: [...bears, ...t.find("Forest")], zone: "library", place: "top" });
  const [offer] = t.act({ type: "mill", n: 3 });
  assert.deepEqual(offer.news, { n: 2, ids: [...bears].sort((a, b) => offer.news.ids.indexOf(a) - offer.news.ids.indexOf(b)) });
  t.put("Stone");
  t.yes(t.act({ type: "phase", to: "end" }));
  assert.equal(t.life(), Math.ceil(t.it.game.options.life / 2));
});

test("every action of these is one the table knows", () => {
  assert.ok(Effects.isDone(does("When this creature enters, each player sacrifices half the creatures they control of their choice, rounded down.")));
});

test("the creature that wears it is not one of the others", () => {
  const [{ does }] = Answers.read("Whenever equipped creature attacks alone, it gets +1/+1 until end of turn for each other creature you control.", "Sigil", "Artifact — Equipment");
  const n = { count: { types: [["Creature"]] }, side: "mine", plus: -1 };
  assert.deepEqual([does[0].power, does[0].toughness], [n, n]);
});
