"use strict";
// What is asked or waited for before an ability is done: the number that X was, the card of the turn
// that is drawn after the upkeep, and what the others at the table are for it.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");

const split = (text, more = {}) => Answers.split(text, more.name || "Tester", more.type || "Creature — Human", more.cost),
  one = (text, more) => split(text, more).answers[0];
const FILL = [["Forest", "Basic Land — Forest", "", {}, 30], ["Bear", "Creature — Bear", "", { power: "2", toughness: "2", mana_cost: "{1}{G}", cmc: 2 }, 12]];
/* A table with these cards, each [name, type, text, more], on the battlefield. `foes` is how many
 * opponents there are in a race. */
function table(cards, { foes = 0, draw = false, hand = 0 } = {}) {
  const defs = {},
    list = [...cards, ...FILL].map(([name, type_line, oracle_text, more = {}, n = 1]) => {
      const sized = /Creature/.test(type_line) ? { power: "2", toughness: "2" } : {},
        def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, ...sized, ...more } });
      defs[def.key] = def;
      return { def: def.key, n, zone: "library" };
    });
  const record = Record.start({ defs, list, tokens: [] }, { seed: 7, options: { hand, draw } }),
    watch = Offers.watch({ modes: true, unsure: true });
  const t = {
    record,
    watch,
    get game() {
      return record.game;
    },
    name: (id) => Game.defOf(t.game, t.game.cards[id]).name,
    zone: (zone) => t.game.seats[0].zones[zone],
    named: (zone) => t.zone(zone).map(t.name),
    find: (name, n = 1) => t.zone("library").filter((id) => t.name(id) === name).slice(0, n),
    life: () => t.game.seats[0].life,
    lives: () => t.game.race.foes.map(({ life }) => life),
    size: (id) => Game.strengthOf(t.game, t.game.cards[id])?.join("/"),
    act(action) {
      const before = t.game,
        told = record.do(action);
      return watch.acted(before, t.game, told, action, record.at);
    },
    put: (ids, zone = "battlefield", more = {}) => t.act({ type: "move", ids: [ids].flat(), zone, cast: false, ...more }),
    // Does all that is offered, with an answer for each question in the order that they come.
    take(offers, ...said) {
      const undone = [];
      let left = [...offers].map((offer) => ({ ...offer }));
      for (let turns = 0; left.length && turns < 40; turns++) {
        const [ask] = Offers.asks(t.game, left[0]);
        if (ask) {
          assert.ok(said.length, "nobody answers " + JSON.stringify(ask));
          const next = said.shift();
          left[0] = ask.x ? { ...left[0], x: next } : { ...left[0], chosen: { ...left[0].chosen, [ask.i]: next } };
          continue;
        }
        const done = Offers.answer(t.game, left, (each) => Offers.tokenFor(Offers.tokenOf(each)));
        if (done.action.then.length) t.more = t.act(done.action);
        undone.push(...done.undone);
        left = done.rest;
      }
      assert.deepEqual(said, [], "all the answers were asked for");
      return undone;
    },
  };
  t.act({ type: "keep" });
  if (foes) t.act({ type: "race", foes, life: 20, at: 1 });
  for (const [name] of cards) t[name] = t.find(name)[0];
  return t;
}

/* ---- X ---- */

test("X is what was paid for the card, kicked, cycled or paid to make it monstrous", () => {
  const X = { x: true };
  assert.deepEqual(one("When this creature enters, draw X cards.", { cost: "{X}{U}" }).does, [{ do: "draw", n: X }]);
  assert.deepEqual(one("When you cast this spell, you gain half X life and draw half X cards. Round down each time.", { cost: "{X}{G}{U}" }).does, [
    { do: "gain", n: { x: true, half: "down" } },
    { do: "draw", n: { x: true, half: "down" } },
  ]);
  assert.ok(one("Cycling {X}{1}{U}\nWhen you cycle this card, draw X cards."));
  assert.ok(one("Kicker {X}\nWhen this creature enters, if it was kicked, put X feather counters on it."));
  assert.ok(one("{X}{G}: Monstrosity X.\nWhen this creature becomes monstrous, draw X cards."));
  // Nobody knows one that was not paid, and when it dies it is nothing any more.
  for (const [text, cost] of [
    ["When this creature enters, draw X cards.", "{2}{U}"],
    ["When this creature dies, draw X cards.", "{X}{U}"],
    ["Kicker {X}\nWhen this creature enters, draw X cards.", "{2}{U}"],
    ["Whenever another creature you control enters, draw X cards.", "{X}{U}"],
  ])
    assert.equal(one(text, { cost }), undefined, text);
});

test("the person says how much X was, and half of it is rounded as the card says", () => {
  const t = table([["Mother", "Creature — Bird", "When this creature enters, create half X Food tokens, rounded up.", { mana_cost: "{X}{G}", cmc: 1 }]]);
  const offers = t.put(t.Mother);
  assert.deepEqual(Offers.asks(t.game, offers[0]), [{ x: true }]);
  assert.deepEqual(t.take(offers, 5), []);
  assert.equal(t.named("battlefield").filter((name) => name === "Food").length, 3);
});

test("a price with X is asked with its number, and the rest goes by it", () => {
  const t = table([["Azor", "Creature — Sphinx", "When this creature enters, you may pay {X}{W}. If you do, you gain X life and draw X cards."]]);
  const offers = t.put(t.Azor);
  assert.equal(offers[0].may, true);
  t.take(offers, 3);
  assert.deepEqual([t.life(), t.zone("hand").length], [23, 3]);
  // Said in the middle it is asked with the mana that it comes to.
  const u = table([["Rider", "Creature — Human", "When this creature enters, draw a card. Then you may pay {X}{R}. If you do, you gain X life."]]),
    [offer] = u.put(u.Rider);
  assert.equal(Offers.asks(u.game, { ...offer, x: 4 }).length, 0);
  const { rest } = Offers.answer(u.game, [{ ...offer, x: 4 }], () => null);
  assert.equal(Offers.asks(u.game, rest[0])[0].mana, "{4}{R}");
});

/* ---- The upkeep ---- */

const BOB = ["Bob", "Creature — Human Wizard", "At the beginning of your upkeep, reveal the top card of your library and put that card into your hand. You lose life equal to its mana value."];
test("what an upkeep does with the library comes before the card of the turn", () => {
  const t = table([BOB], { draw: true });
  t.put(t.Bob);
  assert.equal(Offers.waits(t.game), true);
  const [bear, next] = t.find("Bear", 2);
  t.act({ type: "move", ids: [bear, next], zone: "library", place: "top" });
  const offers = t.act({ type: "turn", hold: true });
  assert.deepEqual(t.zone("hand"), []);
  assert.deepEqual(t.take(offers), []);
  assert.deepEqual([t.zone("hand"), t.life()], [[bear], 18]);
  assert.deepEqual(t.act({ type: "draw", step: true }), []);
  assert.deepEqual(t.zone("hand"), [bear, next]);
  // There is one card of the turn and no more.
  t.act({ type: "draw", step: true });
  assert.equal(t.zone("hand").length, 2);
});

test("who passes the turn at once has it told, as before", () => {
  const t = table([BOB], { draw: true });
  t.put(t.Bob);
  assert.deepEqual(t.act({ type: "turn" }), []);
  assert.deepEqual(t.watch.byHand().map(({ id }) => id), [t.Bob]);
  assert.equal(t.zone("hand").length, 1);
  assert.equal(split(BOB[2]).fires.length, 1);
});

test("the steps after the upkeep wait for the card of the turn, and so does who counts the cards", () => {
  const t = table(
    [
      ["Early", "Creature — Human", "At the beginning of your upkeep, scry 1."],
      ["Dawn", "Enchantment", "At the beginning of your draw step, you gain 1 life."],
      ["First", "Enchantment", "At the beginning of your first main phase, you gain 2 life."],
      ["Count", "Enchantment", "Whenever you draw a card except the first one you draw in each of your draw steps, you gain 4 life."],
    ],
    { draw: true },
  );
  for (const name of ["Early", "Dawn", "First", "Count"]) t.put(t[name]);
  assert.deepEqual(t.act({ type: "turn", hold: true }).map(({ id }) => id), [t.Early]);
  assert.deepEqual(t.act({ type: "draw", step: true }).map(({ id }) => id).sort(), [t.Dawn, t.First].sort());
  assert.equal(Offers.waits(t.game), true);
  t.act({ type: "move", ids: [t.Early], zone: "exile" });
  assert.equal(Offers.waits(t.game), false);
});

/* ---- Who it is about ---- */

const AURA = "Enchantment — Aura",
  ANIMATE =
    'Enchant creature card in a graveyard\nWhen this Aura enters, if it\'s on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this Aura." Return enchanted creature card to the battlefield under your control and attach this Aura to it. When this Aura leaves the battlefield, that creature\'s controller sacrifices it.';

test("an aura that brings a creature back stays on it, and takes it along when it leaves", () => {
  const t = table([["Animator", AURA, ANIMATE]]),
    [bear, other] = t.find("Bear", 2);
  t.put([bear, other], "graveyard");
  t.take(t.put(t.Animator), [bear]);
  assert.ok(t.zone("battlefield").includes(bear));
  assert.equal(t.game.cards[t.Animator].on, bear);
  const offers = t.put(t.Animator, "graveyard");
  assert.equal(offers.length, 1);
  t.take(offers);
  assert.ok(t.zone("graveyard").includes(bear));
  // And when the creature is the one that left first, there is nobody to sacrifice.
  t.take(t.put(t.Animator), [other]);
  t.put(other, "graveyard");
  assert.ok(!t.zone("battlefield").includes(other));
  assert.deepEqual(t.take(t.put(t.Animator, "graveyard")), []);
  assert.ok(one('When this enchantment enters, if it\'s on the battlefield, it becomes an Aura with "enchant creature put onto the battlefield with Tester." Put target creature card from a graveyard onto the battlefield under your control and attach this enchantment to it. When this enchantment leaves the battlefield, that creature\'s controller sacrifices it.'));
});

test("the damage of one goes to all the other opponents", () => {
  const text = "Whenever this creature deals combat damage to an opponent, it deals that much damage to each other opponent.",
    t = table([["Hydra", "Creature — Hydra", text, { power: "8", toughness: "8" }]], { foes: 3 });
  t.put(t.Hydra);
  const offers = t.act({ type: "attack", foe: 1, ids: [t.Hydra], ...Game.attackOf?.(t.game, [t.Hydra]), life: 8 });
  t.take(offers);
  assert.deepEqual(t.lives(), [12, 12, 12]);
  // With only one of them there is nobody else.
  const alone = table([["Hydra", "Creature — Hydra", text, { power: "8", toughness: "8" }]], { foes: 1 });
  alone.put(alone.Hydra);
  assert.deepEqual(alone.act({ type: "attack", foe: 0, ids: [alone.Hydra], life: 8 }), []);
});

test("the cards an opponent of a race mills are heard of, as many as they were", () => {
  const t = table([["Tower", "Creature — Giant", "Whenever a card is put into an opponent's graveyard from anywhere, put a +1/+1 counter on this creature."], ["Memento", "Artifact", "Whenever a creature card is put into an opponent's graveyard from anywhere, you gain 1 life."]], { foes: 2 });
  t.put([t.Tower, t.Memento]);
  const offers = t.act({ type: "hit", foe: 0, mill: 3 });
  assert.equal(offers.find(({ id }) => id === t.Tower).n, 3);
  // Which cards they were nobody knows from here.
  assert.equal(offers.find(({ id }) => id === t.Memento).unsure, true);
  assert.deepEqual(t.put(t.find("Bear"), "graveyard"), []);
});

test("a curse asks whether it was that player who was attacked", () => {
  const t = table([["Curse", AURA + " Curse", "Enchant player\nWhenever enchanted player is attacked, you draw a card. Each opponent attacking that player does the same."], ["Goblin", "Creature — Goblin", ""]], { foes: 2 });
  t.put([t.Curse, t.Goblin]);
  const [offer] = t.act({ type: "attack", foe: 0, ids: [t.Goblin], life: 2 });
  assert.ok(offer.unsure && offer.may);
  assert.deepEqual(offer.does, [{ do: "draw", n: 1 }]);
});

test("a moment with a list of its own ends where the list does", () => {
  const { when, does } = one("Whenever an opponent attacks you with two or more creatures, draws their second card each turn, or casts their second spell each turn, you draw a card.");
  assert.deepEqual(when.map(({ what }) => what), ["attacks", "drawn", "cast"]);
  assert.deepEqual(does, [{ do: "draw", n: 1 }]);
  assert.deepEqual(one("∞ — At the beginning of your end step, draw a card.").if, { told: true });
});
