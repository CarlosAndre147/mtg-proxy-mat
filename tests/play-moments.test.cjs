// The moments of the abilities: what is read of each of them, when the table hears that it came,
// against the horde, in a race and alone, and when it must keep quiet.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Conditions = require("../src/play/conditions.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");
const { Horde, DECK } = require("./helpers/horde-table.cjs");

const when = (text, name = "Tester") => Answers.split(text, name, "Creature — Human").answers[0]?.when;

/* ---- Reading ---- */

test("the moments are read as the cards write them", () => {
  for (const [text, found] of [
    ["Whenever you cast a noncreature spell, you gain 1 life.", [{ what: "cast", without: ["Creature"] }]],
    ["Magecraft — Whenever you cast or copy an instant or sorcery spell, you gain 1 life.", [{ what: "cast", types: [["Instant"], ["Sorcery"]] }]],
    ["Whenever you cast your second spell each turn, draw a card.", [{ what: "cast", nth: 2 }]],
    ["Whenever you cast your first creature spell each turn, draw a card.", [{ what: "cast", types: [["Creature"]], nth: 1 }]],
    ["Whenever you cast an Aura, Equipment, or Vehicle spell, draw a card.", [{ what: "cast", types: [["Aura"], ["Equipment"], ["Vehicle"]] }]],
    ["Whenever you cast a spell with mana value 5 or greater, draw a card.", [{ what: "cast", mv: { least: 5 } }]],
    ["Whenever you cast a creature spell with power 4 or greater, draw a card.", [{ what: "cast", types: [["Creature"]], power: { least: 4 } }]],
    ["Whenever you cast a blue spell, draw a card.", [{ what: "cast", color: "U" }]],
    ["Whenever you cast a multicolored spell, draw a card.", [{ what: "cast", color: "M" }]],
    ["Whenever you cast a permanent spell, draw a card.", [{ what: "cast", without: ["Instant", "Sorcery"] }]],
    ["Whenever you draw a card, you gain 1 life.", [{ what: "drawn" }]],
    ["Whenever you draw your second card each turn, you gain 1 life.", [{ what: "drawn", nth: 2 }]],
    ["Whenever you discard a card, you gain 1 life.", [{ what: "discard" }]],
    ["Whenever you discard a land card, you gain 1 life.", [{ what: "discard", types: [["Land"]] }]],
    ["Whenever you cycle or discard a card, you gain 1 life.", [{ what: "discard" }]],
    ["Whenever you discard one or more cards, you gain 1 life.", [{ what: "discard", once: true }]],
    ["Whenever you sacrifice a Food, draw a card.", [{ what: "sacrificed", types: [["Food"]] }]],
    ["Whenever you sacrifice another permanent, draw a card.", [{ what: "sacrificed", other: true }]],
    ["Whenever this creature becomes tapped, you gain 1 life.", [{ what: "tapped", self: true }]],
    ["Inspired — Whenever this creature becomes untapped, you gain 1 life.", [{ what: "untapped", self: true }]],
    ["Whenever enchanted land becomes tapped, you gain 1 life.", [{ what: "tapped", host: true }]],
    ["Whenever one or more +1/+1 counters are put on this creature, you gain 1 life.", [{ what: "counters", self: true, kind: "+1/+1" }]],
    ["Whenever one or more counters are put on a creature you control, you gain 1 life.", [{ what: "counters", types: [["Creature"]], side: "mine" }]],
    ["Whenever a +1/+1 counter is put on this creature, you gain 1 life.", [{ what: "counters", self: true, kind: "+1/+1", each: true }]],
    ["Whenever you put one or more +1/+1 counters on a creature you control, you gain 1 life.", [{ what: "counters", types: [["Creature"]], side: "mine", kind: "+1/+1" }]],
    ["Whenever you lose life, draw a card.", [{ what: "lost" }]],
    ["Whenever this creature deals combat damage to a player, draw a card.", [{ what: "hits", self: true }]],
    ["Whenever equipped creature deals combat damage to an opponent, draw a card.", [{ what: "hits", host: true }]],
    ["Whenever one or more creatures you control deal combat damage to a player, draw a card.", [{ what: "hits", types: [["Creature"]], once: true, side: "mine" }]],
    ["Whenever a creature you control attacks alone, draw a card.", [{ what: "attacks", types: [["Creature"]], side: "mine", alone: true }]],
    ["Whenever you attack with two or more creatures, draw a card.", [{ what: "attacks", you: true, least: 2 }]],
    ["Battalion — Whenever this creature and at least two other creatures attack, draw a card.", [{ what: "attacks", self: true, with: 2 }]],
    ["Whenever this creature blocks, you gain 1 life.", [{ what: "blocks", self: true }]],
    ["Whenever this creature blocks or becomes blocked, you gain 1 life.", [{ what: "blocks", self: true }]],
    ["At the beginning of each opponent's upkeep, you gain 1 life.", [{ what: "upkeep", whose: "theirs" }]],
    ["At the beginning of each end step, you gain 1 life.", [{ what: "end", whose: "each" }]],
    ["Landfall — Whenever a land enters the battlefield under your control, you gain 1 life.", [{ what: "enters", types: [["Land"]], side: "mine" }]],
    ["Whenever one or more lands you control enter, you gain 1 life.", [{ what: "enters", types: [["Land"]], once: true, side: "mine" }]],
    ["Whenever a black creature you control dies, draw a card.", [{ what: "dies", types: [["Creature"]], color: "B", side: "mine" }]],
    ["Whenever a nonblack creature you control dies, draw a card.", [{ what: "dies", types: [["Creature"]], without: ["B"], side: "mine" }]],
  ])
    assert.deepEqual(when(text), found, text);
});

test("what the table cannot know is not a moment", () => {
  for (const text of [
    "Whenever this creature becomes the target of a spell or ability, draw a card.",
    "Whenever this creature becomes blocked, draw a card.",
    "Whenever a creature becomes blocked, draw a card.",
    "Whenever a creature an opponent controls blocks, draw a card.",
    "Whenever you cast this spell, draw a card.",
    "Whenever you cast a spell that targets this creature, draw a card.",
    "Whenever you cast a spell from your graveyard, draw a card.",
    "Whenever you cast a spell during an opponent's turn, draw a card.",
    "Whenever an opponent casts a spell, draw a card.",
    "Whenever an opponent draws a card, draw a card.",
    "Whenever this creature deals damage to a player, draw a card.",
    "Whenever this creature deals combat damage to a creature, draw a card.",
    "Whenever you lose life for the first time each turn, draw a card.",
    "Whenever you put a -1/-1 counter on a creature, draw a card.",
    "Whenever you cycle a card, draw a card.",
    "Whenever you tap a land for mana, draw a card.",
    "Whenever a creature an opponent controls attacks alone, draw a card.",
  ]) {
    const { answers, hand } = Answers.split(text, "Tester", "Creature — Human");
    assert.deepEqual([answers, hand], [[], []], text);
  }
});

test("'it' is the card that the moment names, when it names one", () => {
  assert.deepEqual(Answers.read("Whenever another creature you control becomes tapped, untap it.", "Tester", "Creature"), []);
  assert.equal(Answers.read("Whenever this creature becomes tapped, untap it.", "Tester", "Creature").length, 1);
});

/* ---- At the table ---- */

const card = (name, type, oracle_text = "", more = {}, line = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
};
const body = { power: "2", toughness: "2" };
const human = (name, text, more = {}) => card(name, "Creature — Human", text, { ...body, ...more }, { qty: 2 });
const LIST = [
  card("Plains", "Basic Land — Plains", "", {}, { qty: 20 }),
  card("Bear", "Creature — Bear", "", body, { qty: 12 }),
  card("Shock", "Instant", "Shock deals 2 damage to any target.", { mana_cost: "{R}", cmc: 1 }, { qty: 4 }),
  card("Relic", "Artifact", "", { mana_cost: "{4}", cmc: 4 }, { qty: 4 }),
  human("Talrand", "Whenever you cast an instant or sorcery spell, you gain 1 life."),
  human("Monk", "Whenever you cast a noncreature spell, you gain 1 life."),
  human("Ember", "Whenever you cast your second spell each turn, you gain 1 life."),
  human("Sage", "Whenever you draw a card, you gain 1 life."),
  human("Twice", "Whenever you draw your second card each turn, you gain 1 life."),
  human("Waste", "Whenever you discard a card, you gain 1 life."),
  human("Altar", "Whenever you sacrifice a permanent, you gain 1 life."),
  human("Sleeper", "Whenever this creature becomes tapped, you gain 1 life."),
  human("Riser", "Whenever this creature becomes untapped, you gain 1 life."),
  human("Grower", "Whenever one or more +1/+1 counters are put on this creature, you gain 1 life."),
  human("Scales", "Whenever a +1/+1 counter is put on a creature you control, you gain 1 life."),
  human("Pain", "Whenever you lose life, you gain 1 life."),
  human("Raider", "Whenever this creature deals combat damage to a player, you gain 1 life."),
  human("Crew", "Whenever one or more creatures you control deal combat damage to a player, you gain 1 life."),
  human("Loner", "Whenever a creature you control attacks alone, you gain 1 life."),
  human("Pair", "Whenever you attack with two or more creatures, you gain 1 life."),
  human("Guard", "Whenever this creature blocks, you gain 1 life."),
  human("Owl", "At the beginning of each opponent's upkeep, you gain 1 life."),
  human("Clock", "At the beginning of each end step, you gain 1 life."),
  human("Both", "At the beginning of each upkeep, you gain 1 life."),
];
function table(list = LIST) {
  const dealt = Cards.fromDeck({ cards: list }),
    it = Record.start(dealt, { seed: 3, options: { hand: 0 } }),
    watch = Offers.watch();
  const act = (action) => {
    const before = it.game,
      told = it.do(action);
    return watch.acted(before, it.game, told, action, it.at);
  };
  const find = (name, n = 1) =>
    it.game.seats[0].zones.library.filter((id) => Game.defOf(it.game, it.game.cards[id]).name === name).slice(0, n);
  act({ type: "keep" });
  const t = {
    it,
    watch,
    act,
    find,
    id: (name) => it.game.seats[0].zones.battlefield.find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
    // Puts cards there without their being cast or heard of.
    put(...names) {
      for (const name of names) act({ type: "move", ids: find(name), zone: "battlefield", cast: false });
      return names.map((name) => t.id(name));
    },
    // From the library to the hand, which is no draw.
    take(name, n = 1) {
      const ids = find(name, n);
      act({ type: "move", ids, zone: "hand" });
      return ids;
    },
    who: (offers) => offers.map((offer) => [it.game.defs[offer.def].name, offer.n]),
    undo() {
      it.undo();
      watch.went(it.at);
    },
  };
  return t;
}

test("a spell is cast by going to the stack, or a permanent from the hand to the battlefield", () => {
  const t = table();
  t.put("Talrand", "Monk", "Ember");
  const [shock] = t.take("Shock"),
    [relic] = t.take("Relic"),
    [plains] = t.take("Plains");
  // A land is played, and is no spell.
  assert.deepEqual(t.who(t.act({ type: "move", ids: [plains], zone: "battlefield" })), []);
  assert.deepEqual(t.who(t.act({ type: "move", ids: [shock], zone: "stack" })), [["Talrand", 1], ["Monk", 1]]);
  // Resolving it is not casting it again.
  assert.deepEqual(t.act({ type: "move", ids: [shock], zone: "graveyard" }), []);
  const second = t.act({ type: "move", ids: [relic], zone: "battlefield" });
  assert.deepEqual(t.who(second), [["Monk", 1], ["Ember", 1]]);
  assert.deepEqual(second[0].news, { n: 1, ids: [relic] });
  // The third is not the second.
  const [other] = t.take("Relic");
  assert.deepEqual(t.who(t.act({ type: "move", ids: [other], zone: "battlefield" })), [["Monk", 1]]);
  // Undone, it was not cast, and the second is the second again.
  t.undo();
  t.undo();
  assert.equal(t.it.game.past.cast.length, 2);
  // From the library, the graveyard, a token and what an effect puts there were not cast.
  for (const [name, zone] of [["Relic", "graveyard"], ["Relic", "exile"]]) {
    const [id] = t.find(name);
    t.act({ type: "move", ids: [id], zone });
    assert.deepEqual(t.act({ type: "move", ids: [id], zone: "battlefield" }), [], zone);
  }
  assert.deepEqual(t.act({ type: "move", ids: t.find("Relic"), zone: "battlefield" }), []);
  assert.deepEqual(t.act({ type: "create", of: t.id("Relic") }), []);
  assert.deepEqual(t.act({ type: "move", ids: t.take("Relic"), zone: "battlefield", cast: false }), []);
  // A new turn starts from the first spell, whose second is heard again.
  t.act({ type: "turn" });
  t.act({ type: "move", ids: t.take("Shock"), zone: "stack" });
  assert.ok(t.who(t.act({ type: "move", ids: t.take("Shock"), zone: "stack" })).some(([name]) => name === "Ember"));
});

test("two cast in one action count as two, and the second is told once", () => {
  const t = table();
  t.put("Ember", "Monk");
  const ids = t.take("Relic", 2);
  assert.deepEqual(t.who(t.act({ type: "move", ids, zone: "battlefield" })), [["Ember", 1], ["Monk", 2]]);
});

test("each card drawn is heard of, and the second one once", () => {
  const t = table();
  t.put("Sage", "Twice");
  const three = t.act({ type: "draw", n: 3 });
  assert.deepEqual(t.who(three), [["Sage", 3], ["Twice", 1]]);
  assert.equal(three[0].news.ids.length, 3);
  assert.deepEqual(t.who(t.act({ type: "draw", n: 1 })), [["Sage", 1]]);
  t.undo();
  t.undo();
  assert.deepEqual(t.who(t.act({ type: "draw", n: 1 })), [["Sage", 1]]);
  assert.deepEqual(t.who(t.act({ type: "draw", n: 1 })), [["Sage", 1], ["Twice", 1]]);
  // The draw of the turn is the first of the next one, and a search is no draw.
  assert.deepEqual(t.who(t.act({ type: "turn" })), [["Sage", 1]]);
  assert.deepEqual(t.act({ type: "move", ids: t.find("Plains"), zone: "hand" }), []);
});

test("discarding is from the hand to the graveyard, and from nowhere else", () => {
  const t = table();
  t.put("Waste");
  const ids = t.take("Plains", 2),
    offers = t.act({ type: "move", ids, zone: "graveyard" });
  assert.deepEqual(t.who(offers), [["Waste", 2]]);
  assert.deepEqual(offers[0].news.ids, ids);
  assert.deepEqual(t.act({ type: "move", ids: t.find("Plains"), zone: "graveyard" }), []);
  assert.deepEqual(t.act({ type: "mill", n: 2 }), []);
  assert.deepEqual(t.act({ type: "move", ids: t.take("Plains"), zone: "exile" }), []);
});

test("a sacrifice is only heard of when it is told that it was one", () => {
  const t = table();
  t.put("Altar", "Bear", "Relic");
  // To the graveyard by hand, it may as well have been destroyed.
  assert.deepEqual(t.act({ type: "move", ids: [t.id("Bear")], zone: "graveyard" }), []);
  const relic = t.id("Relic"),
    offers = t.act({ type: "move", ids: [relic], zone: "graveyard", sacrifice: true });
  assert.deepEqual(t.who(offers), [["Altar", 1]]);
  assert.deepEqual(offers[0].news, { n: 1, ids: [relic] });
  // It sees itself go.
  assert.deepEqual(t.who(t.act({ type: "move", ids: [t.id("Altar")], zone: "graveyard", sacrifice: true })), [["Altar", 1]]);
  assert.equal(t.it.game.past.sacrificed.length, 2);
});

test("tapping and untapping are heard when they change, and entering tapped is neither", () => {
  const t = table();
  t.put("Sleeper", "Riser");
  const [sleeper, riser] = [t.id("Sleeper"), t.id("Riser")];
  assert.deepEqual(t.who(t.act({ type: "tap", ids: [sleeper, riser], on: true })), [["Sleeper", 1]]);
  assert.deepEqual(t.act({ type: "tap", ids: [sleeper], on: true }), []);
  assert.deepEqual(t.who(t.act({ type: "turn" })), [["Riser", 1]]);
  assert.deepEqual(table().act({ type: "move", ids: [], zone: "battlefield" }), []);
  const other = table();
  assert.deepEqual(other.act({ type: "move", ids: other.find("Sleeper"), zone: "battlefield", tapped: true }), []);
});

test("counters are heard when they come, also with the card, and each moment in its own way", () => {
  const t = table();
  t.put("Grower", "Scales");
  const [grower] = [t.id("Grower")],
    offers = t.act({ type: "count", ids: [grower], kind: "+1/+1", by: 3 });
  // "One or more" once for the card, "a counter" once for each.
  assert.deepEqual(t.who(offers), [["Grower", 1], ["Scales", 3]]);
  assert.deepEqual(offers[0].news, { n: 3, ids: [grower] });
  // Taking them away is nothing, and so are other kinds.
  assert.deepEqual(t.act({ type: "count", ids: [grower], kind: "+1/+1", by: -1 }), []);
  assert.deepEqual(t.act({ type: "count", ids: [grower], kind: "charge", by: 1 }), []);
  // A card that comes with them has had them put on it.
  assert.deepEqual(t.who(t.act({ type: "create", of: grower, counters: { "+1/+1": 2 } })), [["Scales", 2], ["Grower", 1]]);
});

test("life that is lost is heard once while the button is pressed, and it says how much", () => {
  const t = table();
  t.put("Pain");
  const first = t.act({ type: "life", by: -1 });
  assert.deepEqual(t.who(first), [["Pain", 1]]);
  assert.equal(first[0].news.n, 1);
  assert.deepEqual(t.act({ type: "life", by: -1 }), []);
  assert.deepEqual(t.act({ type: "life", by: -1 }), []);
  assert.equal(first[0].news.n, 3);
  t.undo();
  assert.equal(first[0].news.n, 2);
  // Another action, and the next point lost is another loss.
  t.act({ type: "draw", n: 1 });
  assert.equal(t.act({ type: "life", by: -2 }).length, 1);
});

test("damage in a race: who got through answers, and alone there is none", () => {
  const t = table();
  t.put("Raider", "Crew", "Bear");
  const [raider, crew, bear] = [t.id("Raider"), t.id("Crew"), t.id("Bear")];
  t.act({ type: "race", foes: 2, life: 20, at: 1 });
  const offers = t.act({ type: "attack", at: { 0: [raider, bear], 1: [crew] } });
  // Each opponent that was hit is one time for the crew, and the raider hit one of them.
  assert.deepEqual(t.who(offers), [["Raider", 1], ["Crew", 2]]);
  assert.deepEqual(offers[0].news, { n: 2, ids: [raider] });
  assert.equal(offers[1].news.n, 6);
  assert.deepEqual(t.it.game.past.attacked.sort(), [raider, bear, crew].sort());
  // Another number than theirs went through, and nobody knows whose.
  t.act({ type: "turn" });
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [raider, bear], foe: 0, life: 1 })), []);
  // Alone, and it is all of it.
  t.act({ type: "turn" });
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [raider], foe: 0, life: 1 })), [["Raider", 1], ["Crew", 1]]);
  // A hit written by hand is no combat.
  assert.deepEqual(t.act({ type: "hit", foe: 0, life: 3 }), []);
});

test("alone and with others: who attacks", () => {
  const t = table();
  t.put("Loner", "Pair", "Bear");
  const [loner, pair, bear] = [t.id("Loner"), t.id("Pair"), t.id("Bear")];
  t.act({ type: "race", foes: 1, life: 40, at: 1 });
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [bear], foe: 0 })), [["Loner", 1]]);
  t.act({ type: "turn" });
  assert.deepEqual(t.who(t.act({ type: "attack", ids: [bear, loner, pair], foe: 0 })), [["Pair", 1]]);
});

test("against the horde: what takes cards from it is combat damage, and its turns have steps", () => {
  const t = table();
  t.put("Raider", "Guard", "Owl", "Clock", "Both");
  const [raider, guard] = [t.id("Raider"), t.id("Guard")];
  t.act({ type: "horde", do: "sit", deck: DECK, set: Horde.LEVELS.plain.original });
  const hit = t.act({ type: "horde", do: "hit", ids: [raider], attack: true });
  assert.deepEqual(t.who(hit).filter(([name]) => name === "Raider"), [["Raider", 1]]);
  // Damage written with no creature is no combat.
  assert.deepEqual(t.who(t.act({ type: "horde", do: "hit", n: 3 })).filter(([name]) => name === "Raider"), []);
  const woke = t.act({ type: "horde", do: "wake" });
  assert.deepEqual(t.who(woke).filter(([name]) => name === "Owl" || name === "Both"), [["Owl", 1], ["Both", 1]]);
  // Plays its turn until the blows, blocking with the guard, when something attacks.
  let found = [],
    blocked = false;
  for (let i = 0; i < 60 && t.it.game.horde.on; i++) {
    const next = Horde.next(t.it.game);
    let action = next.action;
    if (next.ask?.kind === "block") {
      const can = next.ask.can,
        [attacker] = next.ask.attackers.filter((id) => can[id]?.includes(guard));
      blocked = !!attacker;
      action = { type: "horde", do: "block", blocks: attacker ? { [attacker]: [guard] } : {} };
    } else if (next.ask?.kind === "damage") action = { type: "horde", do: "damage" };
    else if (next.ask) action = { type: "horde", do: "answer", ids: next.ask.ids?.slice(0, next.ask.n) || [] };
    if (action.do === undefined && action.type === undefined) action = { type: "horde", ...action };
    found = found.concat(t.who(t.act(action)));
  }
  assert.equal(t.it.game.horde.on, false);
  assert.equal(found.filter(([name]) => name === "Guard").length, blocked ? 1 : 0);
  // The end step of the horde and the upkeep of the person come with the same action.
  assert.equal(found.filter(([name]) => name === "Clock").length, 1);
  assert.equal(found.filter(([name]) => name === "Both").length, 1);
  assert.equal(found.filter(([name]) => name === "Owl").length, 0);
});

test("saved and opened again, what was remembered of the turn is the same", () => {
  const t = table();
  t.put("Monk");
  t.act({ type: "move", ids: t.take("Relic"), zone: "battlefield" });
  assert.deepEqual(Record.open(JSON.parse(JSON.stringify(t.it.save()))).game, t.it.game);
  assert.deepEqual(Game.problems(t.it.game), []);
});
