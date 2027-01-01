// The moments that are not only of the person: what the opponents of a race, a ghost and the horde
// do, what is heard from the graveyard or the command zone, and what the text says of the card or of
// the player that set it off.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Conditions = require("../src/play/conditions.js"),
  Costs = require("../src/play/costs.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");
require("../src/play/ghost.js");
const { Horde, DECK } = require("./helpers/horde-table.cjs");

const split = (text, name = "Tester", type = "Creature — Human") => Answers.split(text, name, type),
  one = (text, name, type) => split(text, name, type).answers[0],
  when = (text) => one(text)?.when;
const CREATURE = { types: [["Creature"]] };

/* ---- Reading ---- */

test("the words around a kind are kept, all of them", () => {
  for (const [text, found] of [
    ["Whenever a creature you control with power 4 or greater enters, draw a card.", { what: "enters", ...CREATURE, power: { least: 4 }, side: "mine" }],
    ["Whenever one or more other creatures you control with power 2 or less enter, draw a card.", { what: "enters", ...CREATURE, power: { most: 2 }, other: true, once: true, side: "mine" }],
    ["Whenever a creature you control of the chosen type enters, draw a card.", { what: "enters", ...CREATURE, chosen: "type", side: "mine" }],
    ["Whenever a creature you control with flying dies, draw a card.", { what: "dies", ...CREATURE, has: ["flying"], side: "mine" }],
    ["Whenever you cast a spell with {X} in its mana cost, draw a card.", { what: "cast", inCost: "{X}" }],
    ["Whenever a modified creature you control dies, draw a card.", { what: "dies", ...CREATURE, state: ["modified"], side: "mine" }],
    ["Whenever a player casts their second spell each turn, draw a card.", { what: "cast", whose: "each", nth: 2 }],
    ["Whenever an opponent casts a creature spell, draw a card.", { what: "cast", whose: "theirs", ...CREATURE }],
    ["Whenever an opponent draws a card, you gain 1 life.", { what: "drawn", whose: "theirs" }],
    ["Whenever you cast a spell from your graveyard, draw a card.", { what: "cast", from: "graveyard" }],
    ["Whenever you cast your first spell during each opponent's turn, draw a card.", { what: "cast", nth: 1, during: "theirs" }],
    ["Whenever you create a token, draw a card.", { what: "made" }],
    ["Whenever you play a land, draw a card.", { what: "landed", types: [["Land"]] }],
    ["Whenever one or more creature cards leave your graveyard, you gain 1 life.", { what: "dug", ...CREATURE, once: true }],
    ["Whenever a creature card is put into your graveyard from your library, you gain 1 life.", { what: "buried", ...CREATURE, side: "mine", from: "library" }],
    ["Whenever you gain life for the first time each turn, draw a card.", { what: "life", first: true }],
    ["Whenever a creature attacks you, you gain 1 life.", { what: "attacks", ...CREATURE, side: "theirs" }],
    ["Whenever one or more creatures you control deal combat damage to one or more players, draw a card.", { what: "hits", ...CREATURE, side: "mine", once: true, joint: true }],
  ])
    assert.deepEqual(when(text), [found], text);
  for (const [text, found] of [
    ["Whenever a creature you control with power greater than its base power attacks, draw a card.", { what: "attacks", ...CREATURE, grown: true, side: "mine" }],
    ["Whenever another creature you control with toughness greater than its power enters, draw a card.", { what: "enters", ...CREATURE, tall: true, side: "mine", other: true }],
    ["Whenever a creature you control with base power 1 enters, draw a card.", { what: "enters", ...CREATURE, base: [1, null], side: "mine" }],
    ["Whenever a creature you control with base power and toughness 2/2 dies, draw a card.", { what: "dies", ...CREATURE, base: [2, 2], side: "mine" }],
    ["Whenever you cast a spell from your library, draw a card.", { what: "cast", from: "library" }],
  ])
    assert.deepEqual(when(text), [found], text);
  assert.deepEqual(when("Whenever this creature enters or attacks, draw a card."), [{ what: "enters", self: true }, { what: "attacks", self: true }]);
  for (const text of [
    "Whenever a creature you control with the greatest power enters, draw a card.",
    "Whenever a creature you control enters from somewhere, draw a card.",
    "Whenever a creature with two heads you control dies, draw a card.",
    "Whenever an opponent casts a spell that targets you, draw a card.",
  ]) {
    // The person may still say that they came.
    const { fires: _, ...heard } = split(text);
    assert.deepEqual(heard, { answers: [], says: [], hand: [] }, text);
  }
});

test("a moment may carry what has to be true, and how a card is", () => {
  const whole = (text) => one(text) && [one(text).when, one(text).if];
  for (const [text, found, asked] of [
    ["Whenever this creature attacks while you control a creature with power 4 or greater, draw a card.", { what: "attacks", self: true }, { control: { ...CREATURE, power: { least: 4 } }, least: 1 }],
    ["When this creature is turned face up, draw a card.", { what: "up", self: true }],
    ["When this creature transforms into Tester, draw a card.", { what: "turned", self: true }],
    ["At the beginning of the upkeep of enchanted creature's controller, that player loses 2 life.", { what: "upkeep", whose: "host" }],
    ["When you cycle this card, draw a card.", { what: "cycled", self: true }],
    ["Descend 4 — Whenever you draw a card, if there are four or more permanent cards in your graveyard, you gain 1 life.", { what: "drawn" }, { zone: "graveyard", kind: { without: ["Instant", "Sorcery"] }, least: 4 }],
    ["Whenever you gain life for the first time during each of your turns, draw a card.", { what: "life", first: true, during: "mine" }],
    ["When this creature enters, if you control two or more tapped creatures, draw a card.", { what: "enters", self: true }, { control: { ...CREATURE, tapped: true }, least: 2 }],
    ["When this creature enters, if you control three or more creatures with different powers, draw a card.", { what: "enters", self: true }, { control: CREATURE, least: 3, powers: true }],
    ["When this creature enters, if you control a Desert or there is a Desert card in your graveyard, draw a card.", { what: "enters", self: true }, { either: [{ control: { types: [["Desert"]] }, least: 1 }, { zone: "graveyard", kind: { types: [["Desert"]] }, least: 1 }] }],
    ["At the beginning of your end step, if you haven't cast a spell from your hand this turn, draw a card.", { what: "end" }, { not: { turn: "cast", from: "hand" } }],
    ["At the beginning of your end step, if two or more nonland permanents entered the battlefield under your control this turn, draw a card.", { what: "end" }, { turn: "entered", kind: { without: ["Land"] }, least: 2 }],
    ["Whenever this creature blocks a creature with flying, draw a card.", { what: "blocks", self: true, against: { ...CREATURE, has: ["flying"] } }],
  ])
    assert.deepEqual(whole(text), [[found], asked], text);
  // Both halves are heard, also when the first is of the spell.
  assert.deepEqual(when("When you cast this spell and whenever this creature attacks, draw a card."), [{ what: "cast", self: true }, { what: "attacks", self: true }]);
  // Who "each other player" is depends on who did it, and the ability is for the person.
  assert.equal(one("Whenever a player casts their second spell each turn, each other player draws a card."), undefined);
  // In a block "it" could be any of the two.
  assert.equal(one("Whenever this creature blocks a creature, tap it."), undefined);
});

test("what the text says of the card or the player that came is told apart from the card itself", () => {
  const does = (text) => one(text)?.does;
  assert.deepEqual(does("Whenever another creature you control enters, you gain life equal to that creature's power."), [{ do: "gain", n: { of: "power", on: { came: "card" } } }]);
  assert.deepEqual(does("Whenever another creature dies, its controller loses 1 life."), [{ do: "lose", n: 1, who: { came: "card" } }]);
  assert.deepEqual(does("Whenever an opponent draws a card, that player loses 1 life."), [{ do: "lose", n: 1, on: { came: "player" } }]);
  // "It" is the card when nothing else was named, and nobody knows who the two are.
  assert.deepEqual(does("When this creature enters, put a +1/+1 counter on it."), [{ do: "count", n: 1, kind: "+1/+1", on: "self" }]);
});

test("the choices of an ability come with it, and one that is not known keeps its words", () => {
  const [found] = split("When this creature enters, choose one —\n• Draw a card.\n• Win the clash.\nWhenever you gain life, draw a card.").answers;
  assert.deepEqual(found.does, []);
  assert.deepEqual(found.modes, { least: 1, most: 1, list: [{ says: "Draw a card.", does: [{ do: "draw", n: 1 }] }, { says: "Win the clash.", does: null }] });
});

/* ---- At the table ---- */

const card = (name, type, oracle_text = "", more = {}, line = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
};
const body = { power: "2", toughness: "2" },
  human = (name, text, more = {}) => card(name, "Creature — Human", text, { ...body, ...more }, { qty: 2 });
const LIST = [
  card("Plains", "Basic Land — Plains", "", {}, { qty: 20 }),
  card("Bear", "Creature — Bear", "", { ...body, mana_cost: "{1}{G}", cmc: 2 }, { qty: 6 }),
  card("Giant", "Creature — Giant", "", { power: "5", toughness: "4", mana_cost: "{X}{G}", cmc: 1 }, { qty: 4 }),
  card("Relic", "Artifact", "", { mana_cost: "{4}", cmc: 4 }, { qty: 4 }),
  card("Shock", "Instant", "Shock deals 2 damage to any target.", { mana_cost: "{R}", cmc: 1 }, { qty: 4 }),
  human("Lifer", "Whenever another creature you control enters, you gain life equal to that creature's power."),
  human("Nekusar", "Whenever an opponent draws a card, that player loses 1 life."),
  human("Clock", "At the beginning of each opponent's end step, that player loses 1 life."),
  human("Howl", "At the beginning of each player's draw step, that player draws a card."),
  human("Bully", "Whenever this creature attacks a player, that player loses 1 life."),
  human("Lover", "Whenever an opponent loses life, you gain that much life."),
  human("Tithe", "Whenever an opponent casts a spell, you gain 1 life."),
  human("Pinger", "Whenever an opponent casts a noncreature spell, you gain life equal to that spell's mana value."),
  human("Rider", "When you cast this spell, draw two cards."),
  human("Big", "Whenever a creature you control with power 4 or greater enters, draw a card."),
  human("Maker", "Whenever you create a token, you gain 1 life."),
  human("Farmer", "Whenever you play a land, you gain 1 life."),
  human("Digger", "Whenever one or more creature cards leave your graveyard, you gain 1 life."),
  human("Miller", "Whenever a creature card is put into your graveyard from anywhere, you gain 1 life."),
  human("First", "Whenever you gain life for the first time each turn, draw a card."),
  human("Ghoul", "At the beginning of your upkeep, you may return this card from your graveyard to the battlefield."),
  human("Last", "When this creature dies, you gain life equal to its power."),
  human("Chooser", "When this creature enters, choose one —\n• Draw a card.\n• You gain 3 life.\n• Win the clash."),
  human("Kicked", "When this creature enters, if it was kicked, draw a card."),
  card("Shield", "Enchantment", "Whenever a creature attacks you, you gain 1 life.", {}, { qty: 2 }),
  card("Payback", "Enchantment", "Whenever a creature deals combat damage to you, you gain that much life.", {}, { qty: 2 }),
  human("Avenger", "Whenever another creature you control dies, if it had a +1/+1 counter on it, draw a card."),
  human("Sprite", "Whenever you tap a land for mana, you gain 1 life."),
  human("Taxer", "Whenever an opponent draws a card, draw a card unless that player pays {1}."),
  human("Celebrant", "At the beginning of your end step, if two or more nonland permanents entered the battlefield under your control this turn, you gain 1 life."),
  human("Morph", "When this creature is turned face up, you gain 1 life."),
  human("Pack", "Whenever this creature attacks while you control a creature with power 4 or greater, you gain 1 life."),
  human("Blight", "Whenever another creature dies, if it had a -1/-1 counter on it, you gain 1 life."),
  human("Thor", "Whenever you cast a spell, you gain life equal to that spell's mana value."),
  human("Mentor", "Whenever this creature attacks, put a +1/+1 counter on it."),
  card("Pursuer", "Enchantment", "Whenever a face-down creature you control enters, draw a card.", {}, { qty: 2 }),
  human("Fencer", "Whenever this creature deals combat damage, you gain 1 life."),
  human("Kingpin", "Whenever this creature attacks, put a +1/+1 counter on it, then create a number of 1/1 red Goblin creature tokens equal to this creature's power."),
  card("Tusker", "Creature — Beast", "When you cycle this card, you gain 2 life.", { ...body }, { qty: 2 }),
  card("Drake", "Creature — Drake", "Whenever you cycle or discard a card, you gain 1 life.", { ...body }, { qty: 2 }),
  human("Gym", "Whenever another creature you control with power greater than its base power enters, draw a card."),
  human("Base", "Whenever another creature you control with base power and toughness 2/2 enters, draw a card."),
  card("Ox", "Creature — Ox", "", { power: "1", toughness: "4", cmc: 2 }, { qty: 2 }),
  human("Wide", "At the beginning of your end step, if you control two or more creatures with toughness greater than their power, draw a card."),
  human("Squire", "Whenever another creature you control enters, you may tap two untapped creatures you control. If you do, draw a card."),
  human("Bearer", "At the beginning of your upkeep, draw a card for each Equipment attached to it."),
  card("Blade", "Artifact — Equipment", "Equip {1}", {}, { qty: 3 }),
  human("Jar", "When this creature dies, you gain 1 life for each counter on it."),
  human("Back", "Whenever another creature you control dies, return it to its owner's hand."),
];
function table({ modes, unsure, more = [] } = {}) {
  const dealt = Cards.fromDeck({ cards: [...LIST, ...more] }),
    it = Record.start(dealt, { seed: 3, options: { hand: 0 } }),
    watch = Offers.watch({ modes, unsure });
  const act = (action) => {
    const before = it.game,
      told = it.do(action);
    return watch.acted(before, it.game, told, action, it.at);
  };
  const find = (name, n = 1) => it.game.seats[0].zones.library.filter((id) => Game.defOf(it.game, it.game.cards[id]).name === name).slice(0, n);
  act({ type: "keep" });
  const t = {
    it,
    act,
    find,
    watch,
    id: (name) => it.game.seats[0].zones.battlefield.find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
    put(...names) {
      for (const name of names) act({ type: "move", ids: find(name), zone: "battlefield", cast: false });
      return names.map((name) => t.id(name));
    },
    take(name, n = 1) {
      const ids = find(name, n);
      act({ type: "move", ids, zone: "hand" });
      return ids;
    },
    who: (offers) => offers.map((offer) => [it.game.defs[offer.def].name, offer.n]),
    yes(offers) {
      const { action, undone } = Offers.answer(it.game, offers);
      assert.deepEqual(undone, []);
      return act(action);
    },
    hand: () => watch.byHand().map(({ def }) => it.game.defs[def].name),
    life: () => it.game.seats[0].life,
    foes: () => it.game.race.foes.map(({ life }) => life),
  };
  return t;
}
const race = (t, foes = 2) => t.act({ type: "race", foes, life: 20, at: 1 });

test("the size of the one that came is what it is when the offer is done, and what it was when it left", () => {
  const t = table();
  t.put("Lifer");
  const [offer] = t.act({ type: "move", ids: t.find("Giant"), zone: "battlefield" });
  t.act({ type: "count", ids: [t.id("Giant")], kind: "+1/+1", by: 1 });
  const life = t.life();
  t.yes([offer]);
  assert.equal(t.life(), life + 6);
  // Two that come together are each one time, with its own number.
  assert.deepEqual(t.who(t.act({ type: "move", ids: [...t.find("Bear"), ...t.find("Giant")], zone: "battlefield" })), [["Lifer", 1], ["Lifer", 1]]);
  const [last] = t.put("Last");
  t.act({ type: "count", ids: [last], kind: "+1/+1", by: 3 });
  assert.deepEqual(t.act({ type: "move", ids: [last], zone: "graveyard" }).map(({ does }) => does), [[{ do: "gain", n: 5 }]]);
});

test("a creature is asked for its power as it is there, and not for the one it is printed with", () => {
  const t = table();
  t.put("Big");
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.find("Giant"), zone: "battlefield" })), [["Big", 1]]);
  assert.deepEqual(t.act({ type: "move", ids: t.find("Bear"), zone: "battlefield" }), []);
  assert.deepEqual(t.who(t.act({ type: "create", of: t.id("Bear"), counters: { "+1/+1": 2 } })), [["Big", 1]]);
});

test("what a creature is over its base power is what its counters and its effects gave it", () => {
  const t = table(),
    enters = (of, counters = {}) => t.who(t.act({ type: "create", of: t.id(of), counters }));
  t.put("Gym", "Base", "Giant", "Bear");
  assert.deepEqual(enters("Bear"), [["Base", 1]]);
  assert.deepEqual(enters("Bear", { "+1/+1": 1 }), [["Gym", 1], ["Base", 1]]);
  assert.deepEqual(enters("Giant", { "-1/-1": 3 }), []);
  assert.deepEqual(enters("Giant", { "+1/+1": 3, "-1/-1": 1 }), [["Gym", 1]]);
});

test("the creatures that are taller than they are strong are counted", () => {
  const t = table(),
    end = () => t.who(t.act({ type: "phase", to: "end" }));
  t.put("Wide", "Ox");
  assert.deepEqual(end(), []);
  t.act({ type: "create", of: t.id("Ox") });
  t.act({ type: "turn" });
  assert.deepEqual(end(), [["Wide", 1]]);
});

test("blocked by a creature comes once for each of them, and only the person counts them", () => {
  const text = "Whenever this creature becomes blocked by a creature, draw a card.",
    { answers, hand, fires } = split(text);
  assert.deepEqual([answers, hand.map(({ says }) => says), fires.map(({ does }) => does)], [[], [text], [[{ do: "draw", n: 1 }]]]);
  assert.equal(one(text.replace("by a creature", "by one or more creatures")).does[0].do, "draw");
});

test("the untapped ones are a price, and with too few of them there is nothing to say yes to", () => {
  const t = table();
  t.put("Squire");
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.find("Bear"), zone: "battlefield" })), [["Squire", 1]]);
  const [squire, bear] = [t.id("Squire"), t.id("Bear")],
    [offer] = t.act({ type: "move", ids: t.find("Giant"), zone: "battlefield" });
  t.yes([{ ...offer, chosen: { 0: [squire, bear] } }]);
  assert.deepEqual([squire, bear, t.id("Giant")].map((id) => t.it.game.cards[id].tapped), [true, true, false]);
  assert.equal(t.it.game.seats[0].zones.hand.length, 1);
  const [other] = t.act({ type: "move", ids: t.find("Ox"), zone: "battlefield" });
  t.act({ type: "tap", ids: [t.id("Ox")], on: true });
  assert.deepEqual(Offers.parts(t.it.game, other), []);
});

test("what is attached to it is counted, and so are its counters of every kind", () => {
  const t = table();
  t.put("Bearer", "Jar");
  const [one, two] = t.find("Blade", 2);
  t.act({ type: "move", ids: [one, two], zone: "battlefield" });
  t.act({ type: "attach", ids: [one, two], to: t.id("Bearer") });
  const offers = t.act({ type: "turn" }).filter(({ def }) => t.it.game.defs[def].name === "Bearer"),
    had = t.it.game.seats[0].zones.hand.length;
  t.yes(offers);
  assert.equal(t.it.game.seats[0].zones.hand.length, had + 2);
  const jar = t.id("Jar"),
    life = t.life();
  t.act({ type: "count", ids: [jar], kind: "+1/+1", by: 2 });
  t.act({ type: "count", ids: [jar], kind: "charge", by: 1 });
  t.yes(t.act({ type: "move", ids: [jar], zone: "graveyard" }));
  assert.equal(t.life(), life + 3);
});

test("that creature is the one it is on, in the upkeep of who controls it", () => {
  assert.deepEqual(one("At the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature.", "Curse", "Enchantment — Aura").does, [{ do: "count", n: 1, kind: "-1/-1", on: "host" }]);
  // "It" would be the one that it is on too, and what the card itself did says nothing of that.
  assert.equal(one("At the beginning of the end step of enchanted creature's controller, destroy that creature if it didn't attack this turn.", "Curse", "Enchantment — Aura").does[0].do, "ask");
});

test("an enchantment that wakes up is itself what becomes a creature, and not the spell that woke it", () => {
  const [found] = split("When an opponent casts a creature spell, if this permanent is an enchantment, it becomes a 2/2 Soldier creature.", "Opal", "Enchantment").answers;
  assert.equal(found.does[0].on, "self");
  assert.deepEqual(found.if, { is: { types: [["Enchantment"]] } });
});

test("in a race each opponent draws and ends its turn, between two of the person", () => {
  const t = table();
  t.put("Nekusar", "Clock", "Howl");
  // Alone there is nobody to do it.
  assert.deepEqual(t.who(t.act({ type: "turn" })), [["Howl", 1]]);
  race(t);
  const offers = t.act({ type: "turn" });
  assert.deepEqual(t.who(offers), [["Nekusar", 1], ["Nekusar", 1], ["Clock", 1], ["Clock", 1], ["Howl", 1], ["Howl", 1], ["Howl", 1]]);
  t.yes(offers.slice(0, 4));
  assert.deepEqual(t.foes(), [18, 18]);
  const drew = t.yes(offers.slice(4));
  // Their library is one less for each, and it was a draw.
  assert.deepEqual(t.who(drew), [["Nekusar", 1], ["Nekusar", 1]]);
  // One that is out has no turn.
  t.act({ type: "hit", foe: 0, life: 30 });
  assert.equal(t.act({ type: "turn" }).filter(({ def }) => t.it.game.defs[def].name === "Clock").length, 1);
});

test("that player is the one who was attacked", () => {
  const t = table();
  const [bully] = t.put("Bully");
  race(t);
  const offers = t.act({ type: "attack", at: { 1: [bully] } });
  assert.deepEqual(offers.map(({ does }) => does), [[{ do: "lose", n: 1, on: { ids: ["foe:1"] } }]]);
  t.yes(offers);
  assert.deepEqual(t.foes(), [20, 17]);
});

test("the life of an opponent that goes down by the button is one loss, and it grows", () => {
  const t = table();
  t.put("Lover");
  race(t);
  const [first] = t.act({ type: "hit", foe: 0, life: 1 });
  assert.deepEqual(t.act({ type: "hit", foe: 0, life: 1 }), []);
  assert.equal(first.news.n, 2);
  // Another opponent is another loss, and giving life back is none.
  assert.equal(t.act({ type: "hit", foe: 1, life: 1 }).length, 1);
  assert.deepEqual(t.act({ type: "hit", foe: 1, life: -1 }), []);
});

test("what was paid for X is written nowhere, so its mana value is for the person", () => {
  const t = table();
  t.put("Thor");
  assert.equal(t.act({ type: "move", ids: t.take("Relic"), zone: "battlefield" })[0].does[0].n.of, "mv");
  assert.deepEqual(t.act({ type: "move", ids: t.take("Giant"), zone: "battlefield" }), []);
  assert.deepEqual(t.hand(), ["Thor"]);
});

test("a counter for the attack comes before the damage when somebody tells of the attack in time", () => {
  const late = table(),
    [mentor] = late.put("Mentor");
  race(late);
  // With the damage done it is only told that it came.
  assert.deepEqual(late.act({ type: "attack", ids: [mentor], foe: 0 }), []);
  assert.deepEqual(late.hand(), ["Mentor"]);
  const t = table(),
    [first, bully] = t.put("Mentor", "Bully");
  race(t);
  const offers = t.watch.attacking({ 0: [first, bully] }, t.it.game, t.it.at);
  assert.deepEqual(t.who(offers), [["Mentor", 1]]);
  t.yes(offers);
  // Nothing is said twice, what can wait comes with the attack, and the counter counts.
  assert.deepEqual(t.who(t.act({ type: "attack", at: { 0: [first, bully] } })), [["Bully", 1]]);
  assert.deepEqual(t.hand(), []);
  assert.deepEqual(t.foes(), [15, 20]);
  // Another attack than the one that was told is told by itself.
  t.act({ type: "turn" });
  t.watch.attacking({ 0: [first, bully] }, t.it.game, t.it.at);
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [bully], foe: 0 })), [["Bully", 1]]);
});

test("a ghost that answers has cast a spell, whose cost is known", () => {
  const t = table();
  t.put("Tithe", "Pinger");
  t.act({ type: "ghost", level: "normal", seed: 5 });
  const { ghost } = t.it.game;
  // A question as the ghost asks it.
  t.it.game.ghost.asks = [{ id: "g1", kind: "spot", card: "Mortify", rival: 0, ids: [] }];
  assert.ok(ghost);
  const offers = t.act({ type: "answer", id: "g1" });
  assert.deepEqual(offers.map(({ does }) => does[0].n), [1, 3]);
  t.it.undo();
  t.it.game.ghost.asks = [{ id: "g1", kind: "spot", card: "Mortify", rival: 0, ids: [] }];
  assert.deepEqual(t.act({ type: "answer", id: "g1", ok: false }), []);
});

test("a spell hears that it was cast, on the stack or on the battlefield, and only once", () => {
  const t = table(),
    [rider] = t.take("Rider");
  assert.deepEqual(t.who(t.act({ type: "move", ids: [rider], zone: "stack" })), [["Rider", 1]]);
  assert.deepEqual(t.act({ type: "move", ids: [rider], zone: "battlefield" }), []);
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.take("Rider"), zone: "battlefield" })), [["Rider", 1]]);
  // What something puts there was not.
  assert.deepEqual(table().act({ type: "move", ids: table().find("Rider"), zone: "battlefield" }), []);
});

test("tokens that are made, lands that are played and what goes through the graveyard", () => {
  const t = table();
  t.put("Maker", "Farmer", "Digger", "Miller", "Bear");
  assert.deepEqual(t.who(t.act({ type: "create", of: t.id("Bear"), n: 2 })), [["Maker", 2]]);
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.take("Plains"), zone: "battlefield" })), [["Farmer", 1]]);
  // One that an effect puts there was not played, and from the graveyard nobody knows.
  assert.deepEqual(t.act({ type: "move", ids: t.take("Plains"), zone: "battlefield", cast: false }), []);
  assert.deepEqual(t.act({ type: "move", ids: [t.find("Plains", 20).at(-1)], zone: "battlefield" }), []);
  const plains = t.id("Plains");
  t.act({ type: "move", ids: [plains], zone: "graveyard" });
  assert.deepEqual(t.act({ type: "move", ids: [plains], zone: "battlefield" }), []);
  assert.deepEqual(t.hand(), ["Farmer"]);
  const bears = t.take("Bear", 2);
  assert.deepEqual(t.who(t.act({ type: "move", ids: bears, zone: "graveyard" })), [["Miller", 2]]);
  assert.deepEqual(t.who(t.act({ type: "move", ids: bears, zone: "exile" })), [["Digger", 1]]);
});

test("the first life of the turn is the first one only", () => {
  const t = table();
  t.put("First");
  assert.equal(t.act({ type: "life", by: 2 }).length, 1);
  t.act({ type: "draw", n: 1 });
  assert.deepEqual(t.act({ type: "life", by: 2 }), []);
  t.act({ type: "turn" });
  assert.equal(t.act({ type: "life", by: 1 }).length, 1);
});

test("a card in the graveyard is heard from there, and nowhere else", () => {
  const t = table(),
    [ghoul] = t.put("Ghoul");
  assert.deepEqual(t.act({ type: "turn" }), []);
  t.act({ type: "move", ids: [ghoul], zone: "graveyard" });
  const offers = t.act({ type: "turn" });
  assert.deepEqual(offers.map(({ may, gone }) => [may, gone]), [[true, true]]);
  assert.ok(Offers.stands(t.it.game, offers[0]));
  t.yes(offers);
  assert.equal(t.id("Ghoul"), ghoul);
});

test("what has choices is offered with them when asked for, and is left to the person when not", () => {
  const plain = table();
  assert.deepEqual(plain.act({ type: "move", ids: plain.find("Chooser"), zone: "battlefield" }), []);
  assert.deepEqual(plain.hand(), ["Chooser"]);
  const t = table({ modes: true }),
    [offer] = t.act({ type: "move", ids: t.find("Chooser"), zone: "battlefield" });
  assert.deepEqual([offer.does, offer.modes.list.map(({ does }) => !!does)], [[], [true, true, false]]);
  const life = t.life();
  t.yes([Offers.picked(offer, [1, 0], t.it.game)]);
  assert.equal(t.life(), life + 3);
  assert.equal(t.it.game.seats[0].zones.hand.length, 1);
});

test("a choice that was made is not there again, in the turn or for as long as the card stays", () => {
  const more = [
      human("Turner", "Whenever you gain life, choose one that hasn't been chosen this turn —\n• Draw a card.\n• Win the clash."),
      human("Bowls", "{1}: Choose one that hasn't been chosen —\n• Draw a card.\n• You gain 3 life."),
    ],
    t = table({ modes: true, more }),
    [id] = t.put("Turner"),
    used = ({ modes }) => modes.list.map((mode) => Offers.isPicked(t.it.game, id, modes, mode)),
    gain = () => t.act({ type: "life", by: 1 });
  let [offer] = gain();
  assert.deepEqual(used(offer), [false, false]);
  t.yes([Offers.picked(offer, [0], t.it.game)]);
  [offer] = gain();
  assert.deepEqual(used(offer), [true, false]);
  // One that the table does not do was chosen as well, and then there is nothing left.
  t.yes([Offers.picked(offer, [1], t.it.game)]);
  assert.deepEqual([gain(), t.hand()], [[], []]);
  t.act({ type: "turn" });
  assert.deepEqual(used(gain()[0]), [false, false]);

  const [bowls] = t.put("Bowls"),
    press = () => Costs.presses(t.it.game, bowls)[0];
  for (const i of [0, 1]) {
    const { press: one } = press();
    assert.deepEqual(one.modes.list.map((mode) => Offers.isPicked(t.it.game, bowls, one.modes, mode)), [i > 0, false]);
    t.yes([Costs.press(t.it.game, bowls, one, { modes: [i] })]);
    t.act({ type: "turn" });
  }
  assert.equal(press(), undefined);
  for (const zone of ["exile", "battlefield"]) t.act({ type: "move", ids: [bowls], zone });
  assert.ok(press());
});

test("nobody wrote whether it was kicked, so a spell that was cast is left to the person", () => {
  const t = table();
  assert.deepEqual(t.act({ type: "move", ids: t.take("Kicked"), zone: "battlefield" }), []);
  assert.deepEqual(t.hand(), ["Kicked"]);
  // One that was not cast was not kicked either.
  t.act({ type: "move", ids: t.find("Kicked"), zone: "battlefield" });
  assert.deepEqual(t.hand(), []);
  // Or the person is asked, when whoever shows the offers knows how to.
  const other = table({ unsure: true }),
    offers = other.act({ type: "move", ids: other.take("Kicked"), zone: "battlefield" });
  assert.deepEqual(offers.map(({ may, unsure, n }) => [may, unsure, n]), [[true, true, 1]]);
  assert.deepEqual(other.hand(), []);
});

test("what entered this turn is counted, also when it is gone, and the next turn starts from none", () => {
  const t = table();
  t.put("Celebrant");
  t.act({ type: "turn" });
  t.put("Bear", "Plains");
  t.act({ type: "move", ids: [t.id("Bear")], zone: "hand" });
  assert.equal(t.it.game.past.entered.length, 2);
  assert.deepEqual(t.act({ type: "phase", to: "end" }), []);
  t.act({ type: "turn" });
  t.put("Bear", "Relic");
  assert.deepEqual(t.who(t.act({ type: "phase", to: "end" })), [["Celebrant", 1]]);
});

test("turned face up, and an attack that is asked how the table was before it", () => {
  const t = table();
  t.act({ type: "move", ids: t.find("Morph"), zone: "battlefield", down: true });
  const [morph] = t.it.game.seats[0].zones.battlefield;
  assert.deepEqual(t.who(t.act({ type: "down", ids: [morph], on: false })), [["Morph", 1]]);
  const [pack] = t.put("Pack");
  race(t);
  assert.deepEqual(t.act({ type: "attack", ids: [pack], foe: 0 }), []);
  t.put("Giant");
  t.act({ type: "turn" });
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [pack], foe: 0 })), [["Pack", 1]]);
});

test("a counter that came in the same step as the death is not known to have been there", () => {
  const t = table();
  t.put("Blight", "Bear", "Bear");
  const [, one, two] = t.it.game.seats[0].zones.battlefield;
  t.act({ type: "count", ids: [one], kind: "-1/-1", by: 1 });
  assert.deepEqual(t.who(t.act({ type: "move", ids: [one], zone: "graveyard" })), [["Blight", 1]]);
  assert.deepEqual(t.act({ type: "answer", by: [], then: [{ type: "count", ids: [two], kind: "-1/-1", by: 2 }, { type: "move", ids: [two], zone: "graveyard" }] }), []);
  assert.deepEqual(t.hand(), ["Blight"]);
});

test("what the one that died had is told from how it was", () => {
  const t = table();
  t.put("Avenger", "Bear", "Giant");
  t.act({ type: "count", ids: [t.id("Bear")], kind: "+1/+1", by: 1 });
  assert.deepEqual(t.who(t.act({ type: "move", ids: [t.id("Bear"), t.id("Giant")], zone: "graveyard" })), [["Avenger", 1]]);
  t.put("Back", "Bear");
  const bear = t.id("Bear"),
    offers = t.act({ type: "move", ids: [bear], zone: "graveyard" });
  t.yes(offers);
  assert.ok(t.it.game.seats[0].zones.hand.includes(bear));
});

test("a land tapped for its mana is heard, and one that is only tapped is not", () => {
  const t = table();
  t.put("Sprite", "Plains");
  const plains = t.id("Plains");
  assert.deepEqual(t.who(t.act({ type: "tapFor", ids: [plains], mana: "W" })), [["Sprite", 1]]);
  t.act({ type: "tap", ids: [plains], on: false });
  assert.deepEqual(t.act({ type: "tap", ids: [plains], on: true }), []);
});

test("what an opponent may pay for is asked, with its price", () => {
  const t = table();
  t.put("Taxer");
  race(t, 1);
  assert.deepEqual(t.act({ type: "turn" }).map(({ may, unless }) => [may, unless]), [[true, "{1}"]]);
});

test("what untaps who attacks is left to the person when another part of it comes before", () => {
  const read = (text) => Answers.read(text, "Tester", "Enchantment");
  assert.deepEqual(read("Whenever you attack, put a +1/+1 counter on target attacking creature and untap it."), []);
  assert.equal(read("Whenever you attack, put a +1/+1 counter on target attacking creature. Untap target land.")[0].when[0].soon, true);
});

test("the creature that attacked is not the land that was given for it", () => {
  const [{ does }] = Answers.read("Whenever equipped creature attacks, you may sacrifice a Forest. If you do, that creature gains trample until end of turn.", "Tester");
  assert.deepEqual(does[1].on, { came: "card" });
});

test("from where it came is said of the land and of the spell", () => {
  const when = (text) => Answers.read(text, "Tester", "Enchantment")[0].when;
  assert.deepEqual(when("Whenever you play a land or cast a spell from anywhere other than your hand, draw a card."), [
    { what: "landed", types: [["Land"]], from: "elsewhere" },
    { what: "cast", from: "elsewhere" },
  ]);
  assert.deepEqual(when("Whenever you play a land from exile or cast a spell from exile, you gain 2 life."), [
    { what: "landed", types: [["Land"]], from: "exile" },
    { what: "cast", from: "exile" },
  ]);
});

test("it is the one that wears the Aura when the condition was about it", () => {
  const does = (text) => Answers.read(text, "Tester", "Enchantment — Aura")[0]?.does;
  assert.deepEqual(does("At the beginning of each upkeep, if enchanted creature is untapped, tap it."), [{ do: "tap", n: 1, on: "host" }]);
  assert.deepEqual(does("At the beginning of your end step, if enchanted creature's power is 4 or greater, sacrifice this Aura."), [{ do: "sacrifice", on: "self" }]);
  // What is said of the first kind is not said of the second.
  assert.equal(does("Whenever an enchanted creature or enchantment creature you control attacks, draw a card."), undefined);
});

test("a card that was cycled hears of itself from the graveyard, and one that was discarded does not", () => {
  const t = table();
  t.put("Drake");
  const [first, second] = t.take("Tusker", 2);
  assert.deepEqual(t.who(t.act({ type: "move", ids: [first], zone: "graveyard", cycled: true })).sort(), [["Drake", 1], ["Tusker", 1]]);
  assert.deepEqual(t.who(t.act({ type: "move", ids: [second], zone: "graveyard" })), [["Drake", 1]]);
});

test("a creature that comes face down is one, whatever is on the other side", () => {
  const t = table();
  t.put("Pursuer");
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.find("Relic"), zone: "battlefield", down: true })), [["Pursuer", 1]]);
  assert.deepEqual(t.act({ type: "move", ids: t.find("Bear"), zone: "battlefield" }), []);
});

test("what is made after a counter counts it", () => {
  const t = table(),
    [kingpin] = t.put("Kingpin");
  race(t);
  const offers = t.watch.attacking({ 0: [kingpin] }, t.it.game, t.it.at),
    { action } = Offers.answer(t.it.game, offers, () => Game.defOf(t.it.game, t.it.game.cards[kingpin]));
  assert.equal([action, ...(action.then || [])].find(({ type }) => type === "create").n, 3);
});

test("the horde attacks the person and its blows are heard one by one", () => {
  const t = table();
  t.put("Shield", "Payback");
  t.act({ type: "horde", do: "sit", deck: DECK, set: Horde.LEVELS.plain.original });
  let attackers = 0,
    seen = [];
  for (let turn = 0; turn < 12 && !seen.some(([name]) => name === "Payback"); turn++) {
    t.act({ type: "horde", do: "wake" });
    for (let i = 0; i < 80 && t.it.game.horde.on; i++) {
      const next = Horde.next(t.it.game);
      let action = next.action;
      if (next.ask?.kind === "block") {
        attackers += next.ask.attackers.length;
        action = { type: "horde", do: "block", blocks: {} };
      } else if (next.ask?.kind === "damage") action = { type: "horde", do: "damage" };
      else if (next.ask) action = { type: "horde", do: "answer", ids: next.ask.ids?.slice(0, next.ask.n) || [] };
      if (action.do === undefined && action.type === undefined) action = { type: "horde", ...action };
      const life = t.life(),
        offers = t.act(action);
      seen.push(...t.who(offers));
      const back = offers.filter(({ news, does }) => does[0].n.that && news);
      if (back.length) assert.equal(back.reduce((sum, { news }) => sum + news.n, 0), life - t.life());
    }
  }
  assert.ok(attackers > 0);
  assert.equal(seen.filter(([name]) => name === "Shield").reduce((sum, [, n]) => sum + n, 0), attackers);
  assert.ok(seen.some(([name]) => name === "Payback"));
});

test("the damage of a creature that blocks is not told, and the person is reminded", () => {
  const t = table(),
    [fencer] = t.put("Fencer");
  t.act({ type: "horde", do: "sit", deck: DECK, set: Horde.LEVELS.plain.original });
  let told = null;
  for (let turn = 0; turn < 6 && !told; turn++) {
    t.act({ type: "horde", do: "wake" });
    for (let i = 0; i < 80 && t.it.game.horde.on && !told; i++) {
      const next = Horde.next(t.it.game);
      let action = next.action || { type: "horde", do: "answer", ids: next.ask.ids?.slice(0, next.ask.n) || [] };
      if (next.ask?.kind === "block") action = { type: "horde", do: "block", blocks: { [next.ask.attackers[0].id || next.ask.attackers[0]]: [fencer] } };
      if (next.ask?.kind === "damage") action = { type: "horde", do: "damage" };
      const blocked = Object.values(t.it.game.horde.combat?.blocks || {}).flat().includes(fencer),
        offers = t.act(action);
      if (blocked && action.do === "damage") told = [t.who(offers), t.hand()];
    }
  }
  assert.deepEqual(told, [[], ["Fencer"]]);
});

test("what the others have is not known in a race, so a no is not said", () => {
  const t = table(),
    more = { more: { types: [["Land"]] } };
  t.put("Bear");
  assert.equal(Conditions.unsure(t.it.game, more), false);
  race(t);
  assert.equal(Conditions.unsure(t.it.game, more), true);
});

test("the games of before are made again without what is remembered now", () => {
  const t = table();
  t.put("Bear");
  t.act({ type: "create", of: t.id("Bear") });
  race(t);
  t.act({ type: "hit", foe: 0, life: 2 });
  assert.deepEqual([t.it.game.past.made, t.it.game.past.theirs], [1, { lost: { "foe:0": 2 } }]);
  const saved = JSON.parse(JSON.stringify(t.it.save()));
  assert.deepEqual(Record.open(structuredClone(saved)).game, t.it.game);
  saved.first.reads = 5;
  const { past } = Record.open(saved).game;
  assert.deepEqual(["made", "theirs", "deaths", "descended", "entered", "dug"].filter((key) => key in (past || {})), []);
});
