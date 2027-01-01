"use strict";
// More of what spells and abilities do, played on a table: several creatures that deal damage at
// once, what was paid as a number, piles, and the cards that something exiled.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Costs = require("../src/play/costs.js"),
  Effects = require("../src/play/effects.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");
require("../src/play/horde.js");

const spell = (text, name = "Tester") => Effects.spellOf(text, name, "Instant")?.does,
  does = (text, name = "Source", cost = "") => Answers.read("When this creature enters, " + text, name, "Creature — Human", cost)[0],
  body = (power, toughness = power) => ({ power: String(power), toughness: String(toughness) });
const LIST = [
  ["Plains", "Basic Land — Plains", "", {}, 12],
  ["Forest", "Basic Land — Forest", "", {}, 4],
  ["Bear", "Creature — Bear", "", { ...body(2), mana_cost: "{1}{G}", cmc: 2 }, 4],
  ["Giant", "Creature — Giant", "", { ...body(5), mana_cost: "{4}{R}", cmc: 5 }, 2],
  ["Vampire", "Creature — Vampire", "Lifelink", { ...body(3), mana_cost: "{B}{B}", cmc: 2 }, 1],
  ["Elf", "Creature — Elf", "", { ...body(1), mana_cost: "{G}", cmc: 1 }, 3],
  ["Bolt", "Instant", "Draw a card.", { mana_cost: "{R}", cmc: 1 }, 3],
  ["Source", "Creature — Human", "", body(2), 1],
];
function table(more = [], foes = 0) {
  const defs = {},
    list = [...LIST, ...more].map(([name, type_line, oracle_text, more, n = 1]) => {
      const def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, ...more } });
      defs[def.key] = def;
      return { def: def.key, n, zone: "library" };
    });
  const kindOf = (each) => Offers.tokenFor(Offers.tokenOf(each));
  const t = {
    record: Record.start({ defs, list, tokens: [] }, { seed: 5, options: { hand: 0 } }),
    watch: Offers.watch(),
    offers: [],
    get game() {
      return t.record.game;
    },
    act(action) {
      const before = t.game,
        told = t.record.do(action);
      t.offers = t.watch.acted(before, t.game, told, action, t.record.at);
      return t.offers;
    },
    find: (name, zone = "library") => t.game.seats[0].zones[zone].filter((id) => Game.defOf(t.game, t.game.cards[id]).name === name),
    put(name, zone = "battlefield", place) {
      const [id] = t.find(name, zone === "library" ? "library" : "library");
      t.act({ type: "move", ids: [id], zone, place });
      return id;
    },
    names: (zone = "battlefield") => t.game.seats[0].zones[zone].map((id) => Game.defOf(t.game, t.game.cards[id]).name),
    size: (id) => Game.strengthOf(t.game, t.game.cards[id]).join("/"),
    offer: (what, more) => ({ id: t.source, def: t.game.cards[t.source].def, side: 0, n: 1, does: typeof what === "string" ? spell(what) : what, says: "words", ...more }),
    // Does it, with an answer for each question in the order they come.
    run(offer, ...said) {
      let left = [offer],
        last;
      for (let turns = 0; left.length && turns < 30; turns++) {
        const [ask] = Offers.asks(t.game, left[0]);
        if (ask) {
          t.asked.push(ask);
          assert.ok(said.length, "nobody answers " + JSON.stringify(ask));
          const next = said.shift(),
            answer = typeof next === "function" ? next(ask) : next;
          left[0] = ask.x ? { ...left[0], x: answer } : { ...left[0], chosen: { ...left[0].chosen, [ask.i]: answer } };
          continue;
        }
        last = Offers.answer(t.game, left, kindOf);
        t.undone.push(...last.undone);
        const { rest } = last;
        if (last.action.then.length) t.act(last.action);
        assert.deepEqual(Game.problems(t.game), []);
        left = rest;
      }
      assert.deepEqual(said, [], "an answer that nobody asked for");
      return last;
    },
    asked: [],
    undone: [],
  };
  t.act({ type: "keep" });
  t.source = t.put("Source");
  if (foes) t.act({ type: "race", foes, life: 20, at: 1 });
  return t;
}
const life = (t) => t.game.seats[0].life,
  hand = (t) => t.game.seats[0].zones.hand.length;

/* ---- Several that deal damage ---- */

test("each of several creatures deals its own damage at once", () => {
  const text = "Up to two target creatures you control each deal damage equal to their power to another target creature.",
    t = table(),
    [bear, other, giant] = [t.put("Bear"), t.put("Vampire"), t.put("Giant")];
  t.run(t.offer(text), [bear, other], (ask) => (assert.deepEqual(ask.ids.includes(bear), false), [giant]));
  // Two and three kill a 5/5, and the one with lifelink gives the life of its own.
  assert.deepEqual([t.names("graveyard"), life(t)], [["Giant"], 23]);
  const u = table(),
    [one, big] = [u.put("Bear"), u.put("Giant")];
  u.run(u.offer(text), [one], [big]);
  assert.deepEqual(u.names("graveyard"), []);
});

test("what prevents only some of the damage is spent once by all that deal it together", () => {
  const text = "Up to two target creatures you control each deal damage equal to their power to another target creature.",
    left = (n) => {
      const t = table(),
        [bear, other, giant] = [t.put("Bear"), t.put("Vampire"), t.put("Giant")];
      t.act({ type: "fog", rule: { to: [giant], left: n } });
      t.run(t.offer(text), [bear, other], [giant]);
      return [t.names("graveyard"), life(t), t.game.fog?.[0].left];
    };
  // Two and three are five: with one of them stopped the 5/5 lives, and the lifelink has all of its own.
  assert.deepEqual(left(1), [[], 23, undefined]);
  // The two of the first, and two of the three of the other.
  assert.deepEqual(left(4), [[], 21, undefined]);
  assert.deepEqual(left(9), [[], 20, 4]);
});

test("each creature deals damage to itself, and one of two that are pointed at may be left out", () => {
  const t = table();
  t.put("Giant");
  t.run(t.offer("Each creature deals damage to itself equal to its power."));
  assert.deepEqual([t.names("graveyard").sort(), t.names()], [["Giant", "Source"], []]);
  const list = spell("Target creature you control and up to one other target legendary creature you control each deal damage equal to their power to target creature you don't control.");
  assert.deepEqual(list[2].by, [{ same: 0 }, { same: 1 }]);
  assert.equal(spell("Target creature you control and target land each deal damage equal to their toughness to you."), undefined);
});

test("damage goes to any target but the ones it leaves out", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.run(t.offer("~ deals 5 damage to any target that isn't a Giant."), (ask) => (assert.deepEqual([ask.ids.includes(giant), ask.ids.includes(bear)], [false, true]), [bear]));
  assert.deepEqual(t.names("graveyard"), ["Bear"]);
});

/* ---- What was done, as a number ---- */

const press = (text, name = "Source") => Effects.pressesOf(text, name, "Creature — Human")[0];

test("the damage over what was enough is counted", () => {
  const t = table();
  const bear = t.put("Bear");
  t.run(t.offer("~ deals 5 damage to target creature. You gain life equal to the excess damage dealt this way."), [bear]);
  assert.deepEqual([t.names("graveyard"), life(t)], [["Bear"], 23]);
  const giant = t.put("Giant");
  t.run(t.offer("~ deals 5 damage to target creature. If excess damage was dealt this way, draw a card."), [giant]);
  assert.equal(hand(t), 0);
  t.run(t.offer("~ deals 3 damage to target creature. If excess damage was dealt this way, draw a card."), [t.put("Elf")]);
  assert.equal(hand(t), 1);
  // A player has nothing that is enough.
  t.run(t.offer("~ deals 3 damage to any target. You gain life equal to the excess damage dealt this way."), ["you"]);
  assert.equal(life(t), 20);
});

test("the sizes of what was discarded, exiled or destroyed are added or compared", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear", "graveyard"), t.put("Giant", "graveyard")];
  t.run(t.offer("Exile up to two target creature cards from your graveyard. You gain life equal to the total mana value of cards exiled this way."), [bear, giant]);
  assert.equal(life(t), 27);
  const all = spell("Destroy target artifact and target land. You gain life equal to the total mana value of permanents destroyed this way.");
  if (all) assert.deepEqual(all.at(-1).n, { made: 1, size: "mv", also: { made: 0, size: "mv" } });
  const u = table();
  u.put("Bear");
  u.run(u.offer("Destroy all creatures. Draw a card for each creature you controlled that was destroyed this way."));
  assert.equal(hand(u), 2);
});

test("what was paid with is counted", () => {
  const { cost, does: list } = press("Remove all charge counters from this creature: You gain 2 life for each charge counter removed this way.");
  assert.deepEqual(cost, { clear: "charge" });
  const t = table();
  t.act({ type: "count", ids: [t.source], kind: "charge", by: 3 });
  t.run(t.offer(Effects.joined([Effects.priceOf(cost), list])));
  assert.deepEqual([life(t), t.game.cards[t.source].counters.charge || 0], [26, 0]);
  const other = press("Exile any number of cards from your graveyard: You gain life equal to the number of cards exiled this way.");
  const u = table(),
    all = [u.put("Bear", "graveyard"), u.put("Elf", "graveyard")];
  u.run(u.offer(Effects.joined([Effects.priceOf(other.cost), other.does])), all);
  assert.equal(life(u), 22);
  // Each of them would be paid for by itself.
  assert.equal(spell("Remove all counters from target permanent. For each counter removed this way, you lose 1 life unless you pay {1}."), undefined);
});

test("what the others reveal is asked for, and nobody asks who plays alone", () => {
  const text = "Parley — Each player reveals the top card of their library. For each nonland card revealed this way, you gain 1 life. Then each player draws a card.";
  const t = table();
  const top = t.game.seats[0].zones.library[0],
    isLand = /Land/.test(Game.defOf(t.game, t.game.cards[top]).faces[0].type);
  const offer = t.offer(text);
  t.run({ ...offer, does: Offers.partOf(t.game, t.source, offer.does) });
  assert.deepEqual([life(t), hand(t)], [isLand ? 20 : 21, 1]);
  const u = table([], 2),
    other = u.offer(text);
  u.run({ ...other, does: Offers.partOf(u.game, u.source, other.does) }, 2);
  assert.deepEqual([life(u), u.asked[0].says], [isLand ? 22 : 23, "nonland cards that the others reveal"]);
});

test("every card that was shown until the last goes to the same place", () => {
  const t = table();
  const before = t.game.seats[0].zones.library.length;
  t.run(t.offer("Reveal cards from the top of your library until you reveal a creature card, then put all cards revealed this way into your hand."));
  const found = t.names("hand");
  assert.equal(found.length, before - t.game.seats[0].zones.library.length);
  assert.ok(found.length && !/Plains|Forest|Bolt/.test(found.at(-1)));
});

test("a card that this one exiled is chosen among those, and not among any other in exile", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.put("Elf", "exile");
  t.act({ type: "move", ids: [bear, giant], zone: "exile", by: t.source });
  const { cost, does: list } = press("{2}: Put a creature card exiled with this creature onto the battlefield under your control with a finality counter on it.");
  assert.deepEqual(cost, { mana: "{2}" });
  t.run(t.offer(list), [giant]);
  assert.deepEqual([t.names("exile").sort(), t.game.cards[giant].counters.finality], [["Bear", "Elf"], 1]);
  const paid = press("Put a card exiled with this creature into its owner's graveyard: You gain 2 life.");
  assert.ok(Costs.canPay(t.game, t.source, paid.cost));
  t.run(t.offer(Effects.joined([Effects.priceOf(paid.cost), paid.does])));
  assert.deepEqual([t.names("graveyard"), life(t)], [["Bear"], 22]);
  assert.ok(!Costs.canPay(t.game, t.source, paid.cost));
});

test("one of two words is chosen, and the rest is read with it", () => {
  const text = "Choose odd or even. Destroy each creature with mana value of the chosen quality.",
    [{ list }] = spell(text);
  assert.deepEqual(list.map(({ says }) => says), ["Odd", "Even"]);
  const t = table();
  t.put("Bear");
  t.put("Giant");
  t.run(t.offer(text), [0]);
  assert.deepEqual(t.names("graveyard"), ["Giant"]);
  assert.equal(spell("Choose odd or even. Destroy each creature with the chosen quality."), undefined);
});

test("each row of a die is read by itself, and the unknown ones are told", () => {
  const rows = "Roll a d20.\n1—9 | Create a 1/1 green Elf Warrior creature token.\n10—19 | Create two of those tokens.\n20 | Something nobody knows. You gain 3 life.",
    list = press("{1}, Sacrifice this creature: " + rows).does;
  assert.deepEqual(list.map((each) => [each.do, each.n, each.if?.rolled]), [["roll", 1, undefined], ["create", 1, [1, 9]], ["create", 2, [10, 19]], ["hand", undefined, [20, 20]]]);
  assert.equal(list[3].says, "Something nobody knows. You gain 3 life.");
  const [roll] = spell("Roll a d20 and add the number of cards in your hand.\n1—14 | Draw a card.\n15+ | Draw two cards.");
  assert.deepEqual(roll.add, { count: {}, side: "mine", zone: "hand" });
});

test("of two dice one is taken for each thing", () => {
  const t = table();
  t.run(t.offer("Roll two d4 and choose one result. You gain life equal to that result. Then you lose life equal to the other result."), [0]);
  assert.ok(life(t) >= 20 && life(t) <= 23);
  assert.equal(t.watch && t.undone.length, 0);
});

test("a price that may be paid besides is as a kicker", () => {
  const read = Effects.spellOf("As an additional cost to cast this spell, you may blight 1.\nYou gain 2 life. If this spell's additional cost was paid, you gain 4 life instead.", "Tester", "Instant");
  assert.deepEqual([read.does[0].n, read.kicker.does[0].n, read.kicker.cost], [2, 4, { blight: 1 }]);
});

test("a card of the hand on top of the library is a price", () => {
  const { cost, does: list } = press("Put a card from your hand on top of your library: You gain 1 life."),
    t = table();
  assert.ok(!Costs.canPay(t.game, t.source, cost));
  const bear = t.put("Bear", "hand");
  assert.ok(Costs.canPay(t.game, t.source, cost));
  t.run(t.offer(Effects.joined([Effects.priceOf(cost), list])));
  assert.deepEqual([life(t), t.game.seats[0].zones.library[0]], [21, bear]);
});

test("modes that are worth something are chosen up to what there is", () => {
  const text = "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — You gain 2 life.\n{P}{P} — Draw a card.\n{P}{P}{P} — Destroy target creature.",
    { list, worth } = Effects.spellOf(text, "Tester", "Instant").modes,
    t = table([["Season", "Sorcery", text, { mana_cost: "{G}", cmc: 1 }]]),
    id = t.put("Season", "hand"),
    at = (n) => list.findIndex((each) => each.worth === n);
  assert.deepEqual([worth, list.filter((each) => each.worth === 1).length, list.filter((each) => each.worth === 2).length, list.filter((each) => each.worth === 3).length], [5, 5, 2, 1]);
  const [offer] = Costs.resolve(t.game, id, { modes: [at(2), at(3)] });
  assert.deepEqual(offer.does.map((each) => each.do), ["draw", "destroy"]);
  assert.equal(Costs.resolve(t.game, id, { modes: [at(1), at(2), at(3)] }), null);
});

test("what was put into a graveyard this way is chosen among those, and only there", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.put("Elf", "graveyard");
  t.run(t.offer("Destroy all creatures. Then return a creature card put into your graveyard this way to the battlefield."), (ask) => {
    assert.deepEqual(new Set(ask.ids || ask.from || [bear, giant, t.source]), new Set([bear, giant, t.source]));
    return [giant];
  });
  assert.deepEqual([t.names(), t.names("graveyard").sort()], [["Giant"], ["Bear", "Elf", "Source"]]);
});

test("each part that hangs from the mana that was spent is asked by itself", () => {
  const text = "You gain 2 life if {W} was spent to cast this spell and draw a card if {U} was spent to cast this spell.",
    t = table();
  t.run(t.offer(text), ["yes"], []);
  assert.deepEqual([life(t), hand(t)], [22, 0]);
});

test("X tokens of size X have the size that was said", () => {
  const t = table();
  t.run(t.offer("Create X X/1 red Elemental creature tokens."), 3);
  const made = t.game.seats[0].zones.battlefield.filter((id) => id !== t.source);
  assert.deepEqual(made.map(t.size), ["3/1", "3/1", "3/1"]);
});

test("the cards that another person divides are told, and then looked for", () => {
  const list = spell("Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.");
  assert.deepEqual(list.map((each) => [each.do, each.n, each.to]), [["hand", undefined, undefined], ["search", 2, "graveyard"], ["search", 2, "hand"]]);
});

test("the cards shown until one is found are counted, and that one with them", () => {
  const t = table(),
    before = t.game.seats[0].zones.library.length,
    { zones } = t.game.seats[0],
    at = zones.library.findIndex((id) => /Creature/.test(Game.defOf(t.game, t.game.cards[id]).faces?.[0]?.type || Game.faceOf(t.game, t.game.cards[id]).type));
  t.run(t.offer("Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order. Tester deals damage to you equal to the number of cards revealed this way."));
  assert.deepEqual([life(t), t.game.seats[0].zones.library.length], [20 - at - 1, before - 1]);
});

/* ---- What waits for the turn, and what is left of several ---- */

test("what a creature was given for when it dies comes only if it dies in that turn", () => {
  const text = 'Until end of turn, target creature gets +2/+0 and gains "When this creature dies, return it to the battlefield tapped under its owner\'s control."',
    t = table(),
    bear = t.put("Bear");
  t.run(t.offer(text), [bear]);
  assert.equal(t.size(bear), "4/2");
  const [back] = t.act({ type: "move", ids: [bear], zone: "graveyard" });
  t.run(back);
  assert.ok(t.names().includes("Bear") && t.game.cards[bear].tapped);
  // Put into exile it did not die.
  const u = table(),
    other = u.put("Bear");
  u.run(u.offer(text), [other]);
  assert.deepEqual(u.act({ type: "move", ids: [other], zone: "exile" }), []);
  // And the next turn it is a creature like any other.
  const v = table(),
    last = v.put("Bear");
  v.run(v.offer(text), [last]);
  assert.equal(v.game.later.length, 1);
  v.act({ type: "turn" });
  assert.deepEqual([v.game.later, v.act({ type: "move", ids: [last], zone: "graveyard" })], [[], []]);
});

test("a token that dies pays what was said of it, as it never comes back itself", () => {
  const t = table();
  t.run(t.offer("Create a 1/1 green Elf creature token."));
  const token = t.game.seats[0].zones.battlefield.at(-1);
  t.run(t.offer("Target creature gains deathtouch until end of turn. When that creature dies this turn, draw a card."), [token]);
  const [offer] = t.act({ type: "move", ids: [token], zone: "graveyard" });
  t.run(offer);
  assert.equal(hand(t), 1);
});

test("the exiled card comes to the hand when the token is gone, wherever it went", () => {
  const t = table(),
    [top] = t.game.seats[0].zones.library;
  t.run(t.offer("Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the battlefield, put the exiled card into your hand."));
  const token = t.game.seats[0].zones.battlefield.at(-1);
  assert.deepEqual(t.game.seats[0].zones.exile, [top]);
  t.act({ type: "turn" });
  const offers = t.act({ type: "move", ids: [token], zone: "exile" });
  t.run(offers.find((each) => each.later));
  assert.ok(t.game.seats[0].zones.hand.includes(top));
});

test("of what each player keeps, the rest of the person's goes and the others are told", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.run(t.offer("Each player chooses a creature they control. Destroy the rest."), [giant]);
  assert.deepEqual([t.names(), t.names("graveyard").sort()], [["Giant"], ["Bear", "Source"]]);
  assert.match(spell("Each player chooses a creature they control. Destroy the rest.").at(-1).says, /^Each other player /);
  const u = table();
  u.put("Bear", "graveyard");
  u.put("Giant", "graveyard");
  u.run(u.offer("Each player chooses a creature type. Each player returns all creature cards of a type chosen this way from their graveyard to the battlefield."), ["Giant"]);
  assert.deepEqual([u.names().sort(), u.names("graveyard")], [["Giant", "Source"], ["Bear"]]);
});

test("a flashback that is given lets the card be cast this turn, and then it is exiled", () => {
  const t = table(),
    bolt = t.put("Bolt", "graveyard");
  t.run(t.offer("Target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost."), [bolt]);
  assert.equal(t.game.cards[bolt].plays?.ends, "exile");
});

test("cards one after another go to exile until one is taken", () => {
  const text = "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first.",
    t = table(),
    [one, two, three] = t.game.seats[0].zones.library;
  t.run(t.offer(text), [], ["yes"], [], ["yes"], ["yes"]);
  assert.deepEqual([t.game.seats[0].zones.exile, t.game.seats[0].zones.hand], [[one, two], [three]]);
});

test("the cards of the hand that go to exile change places with the top", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear", "hand"), t.put("Giant", "hand")],
    [one, two] = t.game.seats[0].zones.library;
  t.run(t.offer("Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order."), [bear, giant]);
  assert.deepEqual([new Set(t.game.seats[0].zones.hand), new Set(t.game.seats[0].zones.library.slice(0, 2))], [new Set([one, two]), new Set([bear, giant])]);
});

test("two to the power of X cards are drawn", () => {
  const t = table();
  t.run(t.offer("Target player draws 2ˣ cards."), 3, ["you"]);
  assert.equal(hand(t), 8);
});

test("what was not enough of ten comes as Treasures", () => {
  const t = table();
  t.run(t.offer("Discover 10. If the discovered card's mana value is less than 10, create a number of tapped Treasure tokens equal to the difference."), ["hand"]);
  // A Bear, which costs two.
  assert.deepEqual([t.names("hand"), t.names().filter((name) => name === "Treasure").length], [["Bear"], 8]);
});

test("X lands come from the hand and the graveyard, as many as X between the two", () => {
  const t = table(),
    [one, , two] = [t.put("Plains", "hand"), t.put("Plains", "hand"), t.put("Forest", "graveyard")];
  t.run(t.offer("Tester deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped."), 2, ["you"], [two], (ask) => (assert.equal(ask.n, 1), [one]));
  assert.deepEqual([t.names().sort(), life(t)], [["Forest", "Plains", "Source"], 18]);
});

test("one and another are tapped or untapped, each in its way", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.act({ type: "tap", ids: [giant], tapped: true });
  t.run(t.offer("You may tap or untap target permanent, then you may tap or untap another target permanent."), [bear], (ask) => (assert.ok(!ask.ids.includes(bear)), [giant]), [0], [1]);
  assert.deepEqual([!!t.game.cards[bear].tapped, !!t.game.cards[giant].tapped], [true, false]);
});

test("each creature changes places with one of the graveyard", () => {
  const t = table(),
    bear = t.put("Bear"),
    elf = t.put("Elf", "graveyard");
  t.run(t.offer("Choose target creature a player controls and target creature card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the creature and returns the creature card to the battlefield."), [bear], [elf]);
  assert.deepEqual([t.names().sort(), t.names("graveyard")], [["Elf", "Source"], ["Bear"]]);
});
