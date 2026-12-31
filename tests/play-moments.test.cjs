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
  const untap = (who) => Answers.read(`Whenever ${who} becomes tapped, untap it.`, "Tester", "Creature")[0].does;
  assert.deepEqual(untap("another creature you control"), [{ do: "untap", n: 1, on: { came: "card" } }]);
  assert.deepEqual(untap("this creature"), [{ do: "untap", n: 1, on: "self" }]);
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
function table(list = LIST, change) {
  const dealt = Cards.fromDeck({ cards: list });
  change?.(Object.values(dealt.defs));
  const it = Record.start(dealt, { seed: 3, options: { hand: 0 } }),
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

test("for what says \"that much\", each time comes with its own number", () => {
  // No reader writes it here yet: the offer is made with it as it will come.
  const t = table(LIST, (defs) => {
    defs.find((def) => def.name === "Raider").faces[0].answers = [{ when: [{ what: "hits", types: [["Creature"]], side: "mine" }], does: [{ do: "gain", n: { that: true } }] }];
  });
  t.put("Raider", "Bear");
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  t.act({ type: "count", ids: [t.id("Bear")], kind: "+1/+1", by: 3 });
  const offers = t.act({ type: "attack", ids: [t.id("Raider"), t.id("Bear")], foe: 0 });
  assert.deepEqual(offers.map(({ n, news }) => [n, news.n]), [[1, 2], [1, 5]]);
  assert.equal(Offers.grouped(offers).length, 2);
});

/* ---- Conditions ---- */

test("the conditions are read as the cards write them", () => {
  const asked = (text) => Answers.split(`When this creature enters, ${text}, draw a card.`, "Tester", "Creature").answers[0]?.if;
  for (const [text, found] of [
    ["if you control three or more artifacts", { control: { types: [["Artifact"]] }, least: 3 }],
    ["if you control an Island or a Swamp", { control: { types: [["Island"], ["Swamp"]] }, least: 1 }],
    ["if you control a creature with power 4 or greater", { control: { types: [["Creature"]], power: { least: 4 } }, least: 1 }],
    ["if you control another Elf", { control: { types: [["Elf"]] }, least: 1, other: true }],
    ["if you control no creatures", { control: { types: [["Creature"]] }, most: 0 }],
    ["if creatures you control have total power 8 or greater", { control: { types: [["Creature"]] }, total: "power", least: 8 }],
    ["if you control your commander", { commander: "yours" }],
    ["if you have 40 or more life", { life: "you", least: 40 }],
    ["if you have 5 or less life", { life: "you", most: 5 }],
    ["if an opponent has 10 or less life", { life: "opponent", most: 10 }],
    ["if you have no cards in hand", { zone: "hand", most: 0 }],
    ["if there are seven or more cards in your graveyard", { zone: "graveyard", least: 7 }],
    ["if there are four or more card types among cards in your graveyard", { zone: "graveyard", types: true, least: 4 }],
    ["if an opponent has three or more poison counters", { poison: "opponent", least: 3 }],
    ["if this creature's power is 7 or greater", { of: "power", least: 7 }],
    ["if it has three or more +1/+1 counters on it", { counters: "+1/+1", least: 3 }],
    ["if it had no -1/-1 counters on it", { counters: "-1/-1", most: 0 }],
    ["if there are five or more charge counters on this creature", { counters: "charge", least: 5 }],
    ["if this creature is tapped", { self: "tapped" }],
    ["if it's untapped", { self: "untapped" }],
    ["if this creature is equipped", { self: "equipped" }],
    ["if you cast it", { self: "cast" }],
    ["if you cast it from your hand", { self: "cast", from: "hand" }],
    ["if it's your turn", { yourTurn: true }],
    ["if you've cast two or more spells this turn", { turn: "cast", least: 2 }],
    ["if you've cast a noncreature spell this turn", { turn: "cast", kind: { without: ["Creature"] }, least: 1 }],
    ["if you attacked this turn", { turn: "attacked" }],
    ["if you gained 3 or more life this turn", { turn: "gained", least: 3 }],
    ["if you lost life this turn", { turn: "lost" }],
    ["if you've drawn two or more cards this turn", { turn: "drew", least: 2 }],
    ["if a land entered the battlefield under your control this turn", { turn: "landed" }],
    ["if you sacrificed a permanent this turn", { turn: "sacrificed", kind: {}, least: 1 }],
    ["if you have the city's blessing", { has: "blessing" }],
    ["if you're the monarch", { has: "monarch" }],
  ])
    assert.deepEqual(asked(text), found, text);
  assert.deepEqual(Answers.conditionOf("as long as you control a Forest"), { control: { types: [["Forest"]] }, least: 1 });
  for (const text of ["if it was kicked", "if you control a creature with flying", "if an opponent controls more lands than you", "if you do"])
    assert.equal(asked(text), undefined, text);
});

const ASKING = [
  ...LIST,
  human("Forge", "At the beginning of your end step, if you control two or more artifacts, you gain 1 life."),
  human("Hermit", "At the beginning of your end step, if you have no cards in hand, you gain 1 life."),
  human("Wild", "At the beginning of your end step, if this creature has two or more +1/+1 counters on it, you gain 1 life."),
  human("Ambush", "When this creature enters, if you cast it, you gain 1 life."),
  human("Storm", "At the beginning of your end step, if you've cast two or more spells this turn, you gain 1 life."),
  human("Butcher", "At the beginning of your end step, if you sacrificed a permanent this turn, you gain 1 life."),
];
const end = (t) => t.who(t.act({ type: "phase", to: "end" }));

test("a condition is checked when the moment comes", () => {
  const cases = [
    ["Forge", (t) => t.put("Relic"), (t) => t.put("Relic", "Relic")],
    ["Hermit", (t) => t.take("Plains"), () => {}],
    ["Wild", () => {}, (t) => t.act({ type: "count", ids: [t.id("Wild")], kind: "+1/+1", by: 2 })],
    ["Storm", (t) => t.act({ type: "move", ids: t.take("Relic"), zone: "battlefield" }), (t) => t.act({ type: "move", ids: t.take("Relic", 2), zone: "battlefield" })],
  ];
  for (const [name, no, yes] of cases) {
    const without = table(ASKING);
    without.put(name);
    no(without);
    assert.deepEqual(end(without), [], name);
    const met = table(ASKING);
    met.put(name);
    yes(met);
    assert.deepEqual(end(met), [[name, 1]], name);
  }
  const t = table(ASKING);
  assert.deepEqual(t.who(t.act({ type: "move", ids: t.take("Ambush"), zone: "battlefield" })), [["Ambush", 1]]);
  assert.deepEqual(t.act({ type: "move", ids: t.find("Ambush"), zone: "battlefield" }), []);
});

test("a sacrifice that nobody told leaves the card to the person instead of saying no", () => {
  const t = table(ASKING);
  t.put("Butcher", "Relic");
  t.act({ type: "move", ids: [t.id("Relic")], zone: "graveyard" });
  assert.deepEqual(end(t), []);
  assert.equal(t.watch.byHand().length, 1);
  const told = table(ASKING);
  told.put("Butcher", "Relic");
  told.act({ type: "move", ids: [told.id("Relic")], zone: "graveyard", sacrifice: true });
  assert.deepEqual(end(told), [["Butcher", 1]]);
});

test("the conditions are pure: the helpers, the sides and the old words", () => {
  const t = table(ASKING);
  const [bear] = t.put("Bear"),
    holds = (condition, id = bear) => Conditions.holds(t.it.game, id, condition);
  const game = t.it.game;
  assert.equal(holds({ yourTurn: true }), true);
  assert.equal(holds({ life: "opponent", most: 100 }), false);
  assert.equal(holds({ has: "monarch" }), false);
  assert.equal(holds({ self: "untapped" }), true);
  assert.equal(holds({ of: "power", least: 2 }), true);
  assert.equal(holds({ control: { types: [["Creature"]] }, other: true }), false);
  assert.equal(holds("died"), false);
  assert.equal(t.it.game, game);
});

test("what the table saw come and cannot do is told for the new moments, when its condition holds", () => {
  const list = [...LIST, human("Vague", "Whenever you cast a noncreature spell, choose a card."), human("Picky", "Whenever this creature becomes tapped, if you control two or more artifacts, choose a card.")],
    t = table(list);
  t.put("Vague", "Picky");
  t.act({ type: "move", ids: t.take("Shock"), zone: "stack" });
  assert.equal(t.watch.byHand().length, 1);
  t.act({ type: "tap", ids: [t.id("Picky")], on: true });
  assert.equal(t.watch.byHand().length, 0);
});
