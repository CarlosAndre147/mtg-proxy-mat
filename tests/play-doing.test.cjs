"use strict";
// What cards do beyond the first few verbs, played on a table: what is asked in the middle, what
// hangs from an answer, copies, the top of the library, and what waits for another moment.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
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

/* ---- In the middle ---- */

test("something optional in the middle is asked when it comes, and what hangs from it goes with the answer", () => {
  const text = "You gain 1 life. You may pay {2}. If you do, draw a card. You gain 2 life.";
  assert.deepEqual(spell(text), [
    { do: "gain", n: 1 },
    { do: "pay", mana: "{2}", may: true, says: "Pay {2}." },
    { do: "draw", n: 1, hang: 1 },
    { do: "gain", n: 2 },
  ]);
  const yes = table();
  yes.run(yes.offer(text), ["yes"]);
  assert.deepEqual([life(yes), hand(yes)], [23, 1]);
  assert.deepEqual(yes.asked[0], { i: 0, ask: "may", says: "Pay {2}.", ids: [], mana: "{2}" });
  const no = table();
  no.run(no.offer(text), []);
  assert.deepEqual([life(no), hand(no)], [23, 0]);
});

test("a choice that is optional is a no when nothing is chosen", () => {
  const text = "You may sacrifice a creature. If you do, draw two cards. If you don't, you lose 1 life.",
    t = table(),
    bear = t.put("Bear");
  t.run(t.offer(text), []);
  assert.deepEqual([life(t), hand(t), t.names("graveyard")], [19, 0, []]);
  t.run(t.offer(text), [bear]);
  assert.deepEqual([life(t), hand(t), t.names("graveyard")], [19, 2, ["Bear"]]);
});

test("optional from beginning to end is one yes for all, as it was", () => {
  const { may, does: all } = does("you may tap target creature. If you do, you gain 2 life.");
  assert.equal(may, true);
  assert.deepEqual(all, [
    { do: "tap", n: 1, on: { target: { types: [["Creature"]] }, side: "any", n: 1 } },
    { do: "gain", n: 2, hang: 0 },
  ]);
  assert.deepEqual(does("you may draw a card. You gain 1 life.").may, undefined);
});

test("unless something is paid, it comes", () => {
  const t = table(),
    text = "Sacrifice a creature unless you pay {3}.";
  assert.deepEqual(spell(text).map((each) => [each.do, each.hang, each.not]), [["pay", undefined, undefined], ["sacrifice", 0, true]]);
  t.run(t.offer(text), ["yes"]);
  assert.deepEqual(t.names(), ["Source"]);
  t.run(t.offer(text), []);
  assert.deepEqual(t.names(), []);
});

test("a condition in the middle is looked at once, and what is done instead takes the place of the other", () => {
  const text = "Draw a card. If you control two or more creatures, draw three cards instead.",
    t = table();
  t.run(t.offer(text));
  assert.equal(hand(t), 1);
  t.put("Bear");
  t.run(t.offer(text));
  assert.equal(hand(t), 4);
  // Both ways are about the same creature, pointed at once.
  const hit = "Tester deals 2 damage to target creature. If you control three or more creatures, it deals 5 damage instead.",
    giant = t.put("Giant");
  t.run(t.offer(hit), [giant]);
  assert.ok(t.names("graveyard").includes("Giant"));
  assert.equal(t.asked.length, 1);
});

test("otherwise goes by the same answer, even when the first part changed it", () => {
  const t = table(),
    text = "If you control no artifacts, create a Treasure token. Otherwise, draw a card.";
  t.run(t.offer(text));
  assert.deepEqual([t.names(), hand(t)], [["Source", "Treasure"], 0]);
  t.run(t.offer(text));
  assert.deepEqual([t.names(), hand(t)], [["Source", "Treasure"], 1]);
});

test("one of two effects is taken, and what comes after goes on", () => {
  const t = table(),
    text = "Create a Food token or a Treasure token. You gain 1 life.";
  t.run(t.offer(text), [1]);
  assert.deepEqual([t.names(), life(t)], [["Source", "Treasure"], 21]);
  assert.deepEqual(t.asked[0].options, ["Create a Food token", "Create a Treasure token"]);
  const bear = t.put("Bear");
  t.run(t.offer("Tap or untap target creature."), [bear], [0]);
  assert.equal(t.game.cards[bear].tapped, true);
});

/* ---- Which ones, and how many ---- */

test("that many are the ones it was done to, and this way the ones that really went", () => {
  const t = table();
  for (const name of ["Bear", "Elf", "Bolt"]) t.put(name, "hand");
  t.run(t.offer("Discard any number of cards, then draw that many cards."), (ask) => ask.ids.slice(0, 2));
  assert.deepEqual([hand(t), t.names("graveyard").length], [3, 2]);
  t.put("Bear");
  t.put("Giant");
  t.run(t.offer("Destroy all creatures. You gain 1 life for each creature destroyed this way."));
  assert.equal(life(t), 23);
});

test("what was milled or shown is asked about, and some of it goes somewhere", () => {
  const t = table();
  const bear = t.put("Bear", "library", "top"),
    plains = t.put("Plains", "library", "top");
  t.run(t.offer("Mill two cards. You may put a creature card from among them into your hand."), (ask) => (assert.deepEqual(ask.ids, [bear]), [bear]));
  assert.deepEqual([t.names("hand"), t.names("graveyard")], [["Bear"], ["Plains"]]);
  t.act({ type: "move", ids: [plains], zone: "library", place: "top" });
  const top = "Reveal the top card of your library. If it's a land card, put it onto the battlefield tapped. Otherwise, put it into your hand.";
  t.run(t.offer(top));
  assert.equal(t.game.cards[plains].tapped, true);
  t.act({ type: "move", ids: [bear], zone: "library", place: "top" });
  t.run(t.offer(top));
  assert.deepEqual(t.names("hand"), ["Bear"]);
});

test("the first cards are looked at, some are taken and the rest goes where it says", () => {
  const t = table(),
    text = "Look at the top four cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
    bear = t.put("Bear", "library", "top");
  t.put("Plains", "library", "top");
  const [top] = t.game.seats[0].zones.library,
    all = t.game.seats[0].zones.library.slice(0, 4);
  t.run(t.offer(text), [bear]);
  const [ask] = t.asked;
  assert.deepEqual([ask.ask, ask.n, ask.upTo, ask.all, ask.to, ask.rest], ["dig", 1, true, all, "hand", "bottom"]);
  assert.deepEqual(t.names("hand"), ["Bear"]);
  assert.ok(t.game.seats[0].zones.library.slice(-3).includes(top));
  assert.deepEqual(spell("Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order."), [
    { do: "until", kind: { types: [["Creature"]] }, to: "hand", rest: "bottom", mixed: true },
  ]);
  t.run(t.offer("Reveal cards from the top of your library until you reveal an instant card. Put that card into your hand and the rest into your graveyard."));
  assert.deepEqual(t.names("hand").sort(), ["Bear", "Bolt"]);
});

test("cards of the hand go on top in the order they are chosen", () => {
  const t = table(),
    [bear, elf] = [t.put("Bear", "hand"), t.put("Elf", "hand")];
  t.run(t.offer("Draw three cards, then put two cards from your hand on top of your library in any order."), [elf, bear]);
  assert.deepEqual(t.game.seats[0].zones.library.slice(0, 2), [elf, bear]);
  assert.equal(hand(t), 3);
});

test("to connive is to draw, to discard, and to grow for what is no land", () => {
  const t = table(),
    bear = t.put("Bear", "hand");
  t.run(t.offer(does("it connives.").does), [bear]);
  assert.equal(t.size(t.source), "3/3");
  const plains = t.put("Plains", "hand");
  t.run(t.offer(does("it connives.").does), [plains]);
  assert.equal(t.size(t.source), "3/3");
});

/* ---- Fights, copies and new shapes ---- */

test("creatures hit each other at the same time, with what each of them has", () => {
  const t = table(),
    [vampire, giant, bear] = [t.put("Vampire"), t.put("Giant"), t.put("Bear")];
  t.run(t.offer("Target creature you control fights another target creature."), [vampire], (ask) => (assert.ok(!ask.ids.includes(vampire)), [giant]));
  // Lifelink counts, the vampire dies of it, and three damage do not kill a giant.
  assert.deepEqual([life(t), t.names("graveyard")], [23, ["Vampire"]]);
  t.run(t.offer("Target creature you control deals damage equal to its power to target creature."), [giant], [bear]);
  assert.deepEqual(t.names("graveyard").sort(), ["Bear", "Vampire"]);
  assert.ok(t.names().includes("Giant"));
});

test("damage is divided as it is told, one point at a time", () => {
  const t = table([], 2),
    [bear, elf] = [t.put("Bear"), t.put("Elf")];
  t.run(t.offer("Tester deals 4 damage divided as you choose among any number of targets."), (ask) => {
    assert.deepEqual([ask.ask, ask.n], ["divide", 4]);
    return [bear, bear, elf, "foe:1"];
  });
  assert.deepEqual(t.names("graveyard").sort(), ["Bear", "Elf"]);
  assert.deepEqual(t.game.race.foes.map((foe) => foe.life), [20, 19]);
});

test("a token is a copy, with what the text gives it besides, and goes when it says", () => {
  const t = table(),
    giant = t.put("Giant");
  t.run(t.offer("Create a token that's a copy of target creature you control, except it has haste. Sacrifice it at the beginning of the next end step."), [giant]);
  const [, , token] = t.game.seats[0].zones.battlefield;
  assert.deepEqual([t.game.cards[token].token, t.size(token), t.game.cards[token].gains], [true, "5/5", { haste: false }]);
  const [end] = t.act({ type: "phase", to: "end" });
  assert.deepEqual(end.does, [{ do: "sacrifice", on: { ids: [token] } }]);
  t.run(end);
  assert.deepEqual([t.names(), t.game.later], [["Source", "Giant"], []]);
});

test("a creature that is exiled comes back at the end, and with an enchantment when it leaves", () => {
  const t = table(),
    bear = t.put("Bear");
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 1 });
  t.run(t.offer("Exile target creature. Return it to the battlefield under its owner's control at the beginning of the next end step."), [bear]);
  assert.deepEqual(t.names("exile"), ["Bear"]);
  // Another turn does not bring back what was left undone.
  const [back] = t.act({ type: "phase", to: "end" });
  t.run(back);
  assert.deepEqual([t.names("exile"), t.size(bear)], [[], "2/2"]);
  t.run(t.offer(does("exile target creature until this creature leaves the battlefield.").does), [bear]);
  assert.deepEqual(t.names("exile"), ["Bear"]);
  const [again] = t.act({ type: "move", ids: [t.source], zone: "graveyard" });
  t.run(again);
  assert.deepEqual(t.names(), ["Bear"]);
});

test("a land becomes a creature for the turn and is only a land after it", () => {
  const t = table(),
    land = t.put("Forest"),
    kind = () => Game.faceOf(t.game, t.game.cards[land]).type;
  const [press] = Effects.pressesOf("{2}{G}: Until end of turn, this land becomes a 3/3 green Elemental creature with trample. It's still a land.", "Forest", "Land");
  assert.deepEqual(press.does, [
    { do: "become", on: "self", types: ["Elemental", "Creature"], pt: ["3", "3"], colors: ["G"], turn: true },
    { do: "give", words: ["trample"], on: "self" },
  ]);
  t.run(t.offer(press.does, { id: land }));
  assert.deepEqual([kind(), t.size(land), Game.isCreature(t.game, t.game.cards[land])], ["Basic Land Creature — Forest Elemental", "3/3", true]);
  t.act({ type: "turn" });
  assert.deepEqual([kind(), Game.isCreature(t.game, t.game.cards[land])], ["Basic Land — Forest", false]);
  // For good, with counters, and back tapped when it dies.
  t.run(t.offer("Earthbend 2."), [land]);
  assert.equal(t.size(land), "2/2");
  t.act({ type: "turn" });
  assert.equal(t.size(land), "2/2");
  const [back] = t.act({ type: "move", ids: [land], zone: "graveyard" });
  t.run(back);
  assert.deepEqual([t.game.cards[land].tapped, kind()], [true, "Basic Land — Forest"]);
});

test("counters are doubled, taken away and put for as long as they last", () => {
  const t = table(),
    bear = t.put("Bear");
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 2 });
  t.run(t.offer("Double the number of +1/+1 counters on target creature."), [bear]);
  assert.equal(t.size(bear), "6/6");
  t.run(t.offer("Double target creature's power until end of turn."), [bear]);
  assert.equal(t.size(bear), "12/6");
  t.run(t.offer("Remove all counters from target creature."), [bear]);
  assert.deepEqual(t.game.cards[bear].counters, {});
});

/* ---- The card of the moment ---- */

test("it is the card that the moment was about, and keeps what it had when it left", () => {
  const t = table([
    ["Shaman", "Enchantment", "Whenever another creature you control enters, it gains haste until end of turn and you gain life equal to its toughness.", {}],
    ["Mourner", "Enchantment", "Whenever a creature you control dies, you gain life equal to its power.", {}],
  ]);
  t.put("Shaman");
  t.put("Mourner");
  const giant = t.put("Giant");
  assert.equal(t.offers.length, 1);
  t.run(t.offers[0]);
  assert.deepEqual([t.game.cards[giant].gains, life(t)], [{ haste: true }, 25]);
  t.act({ type: "count", ids: [giant], kind: "+1/+1", by: 1 });
  const [mourn] = t.act({ type: "move", ids: [giant], zone: "graveyard" });
  t.run(mourn);
  assert.equal(life(t), 31);
});

test("what the table cannot do is said, and the rest is done", () => {
  const t = table(),
    bear = t.put("Bear");
  t.run(t.offer("Tap target creature. It doesn't untap during its controller's next untap step. Draw a card."), [bear]);
  assert.deepEqual([t.game.cards[bear].tapped, hand(t)], [true, 1]);
  assert.deepEqual(t.undone.map(({ says }) => says), ["It doesn't untap during its controller's next untap step."]);
});

test("one color is chosen, and once each turn is once", () => {
  const t = table([["Sage", "Creature — Human", "Whenever a creature you control enters, you may draw a card. Do this only once each turn.", body(1)]]),
    bear = t.put("Bear");
  t.run(t.offer("Target creature you control gains protection from the color of your choice until end of turn."), ["R"], [bear]);
  assert.deepEqual(t.game.cards[bear].gains, { "protection from R": true });
  t.put("Sage");
  t.put("Elf");
  t.run(t.offers.at(-1));
  assert.equal(hand(t), 1);
  t.put("Elf");
  assert.deepEqual(t.offers, []);
  t.act({ type: "turn" });
  t.put("Elf");
  assert.equal(t.offers.length, 1);
});

test("a game with all of it is told again as it was", () => {
  const t = table(),
    giant = t.put("Giant");
  t.run(t.offer("Exile target creature. Return it to the battlefield under its owner's control at the beginning of the next end step."), [giant]);
  t.run(t.act({ type: "phase", to: "end" })[0]);
  const again = Record.open(JSON.parse(JSON.stringify(t.record.save())));
  assert.deepEqual(JSON.parse(JSON.stringify(again.game)), JSON.parse(JSON.stringify(t.game)));
});

/* ---- What is less common ---- */

test("a creature is made monstrous only once", () => {
  const t = table(),
    [press] = Effects.pressesOf("{3}{R}: Monstrosity 2.", "Source", "Creature — Human");
  t.run(t.offer(press.does));
  assert.equal(t.size(t.source), "4/4");
  t.run(t.offer(press.does));
  assert.equal(t.size(t.source), "4/4");
});

test("a spell is copied by doing what it does before it, with its own things to choose", () => {
  const t = table(),
    bolt = t.put("Bolt", "hand");
  t.act({ type: "move", ids: [bolt], zone: "stack" });
  t.run(t.offer("Copy target instant or sorcery spell you control twice. You may choose new targets for the copies."), [bolt]);
  assert.equal(hand(t), 2);
  assert.deepEqual(t.names("stack"), ["Bolt"]);
});

test("counters go from one creature to another, also from one that died", () => {
  const t = table([["Heir", "Creature — Human", "When this creature dies, put its counters on target creature you control.", body(1)]]),
    [bear, elf, heir] = [t.put("Bear"), t.put("Elf"), t.put("Heir")];
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 2 });
  t.run(t.offer("Move a +1/+1 counter from target creature onto another target creature."), [bear], (ask) => (assert.ok(!ask.ids.includes(bear)), [elf]));
  assert.deepEqual([t.size(bear), t.size(elf)], ["3/3", "2/2"]);
  t.act({ type: "count", ids: [heir], kind: "flying", by: 1 });
  const [offer] = t.act({ type: "move", ids: [heir], zone: "graveyard" });
  t.run(offer, [elf]);
  assert.deepEqual(t.game.cards[elf].counters, { "+1/+1": 1, flying: 1 });
});

test("power and toughness are switched, and come back", () => {
  const t = table([["Wall", "Creature — Wall", "", { power: "1", toughness: "4" }]]),
    wall = t.put("Wall");
  t.run(t.offer("Switch target creature's power and toughness until end of turn."), [wall]);
  assert.equal(t.size(wall), "4/1");
  t.act({ type: "turn" });
  assert.equal(t.size(wall), "1/4");
});

test("its controller looks for a land when that is the person, and nobody does for the others", () => {
  const t = table(),
    bear = t.put("Bear"),
    text = "Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
    [plains] = t.find("Plains");
  t.run(t.offer(text), [bear], [plains]);
  assert.deepEqual([t.names("exile"), t.game.cards[plains].tapped], [["Bear"], true]);
  t.run(t.offer(text), []);
  assert.deepEqual(t.names(), ["Source", "Plains"]);
});

test("another target creature is any but the first", () => {
  const t = table(),
    [bear, elf] = [t.put("Bear"), t.put("Elf")];
  t.run(t.offer("Target creature gets +1/+1 until end of turn. Another target creature gets -1/-1 until end of turn."), [bear], [elf]);
  assert.deepEqual([t.size(bear), t.names("graveyard")], ["3/3", ["Elf"]]);
});

test("all of the hand and the graveyard go into the library before seven are drawn", () => {
  const t = table();
  for (const name of ["Bear", "Elf"]) t.put(name, "hand");
  t.put("Giant", "graveyard");
  t.run(t.offer("Each player shuffles their hand and graveyard into their library, then draws seven cards."));
  assert.deepEqual([hand(t), t.names("graveyard")], [7, []]);
});

test("a permanent comes with counters, and a vehicle is a creature with its own size", () => {
  const t = table([["Wagon", "Artifact — Vehicle", "", body(4)]]),
    giant = t.put("Giant", "graveyard"),
    wagon = t.put("Wagon");
  t.run(t.offer("Return target creature card from your graveyard to the battlefield with a finality counter on it."), [giant]);
  assert.deepEqual(t.game.cards[giant].counters, { finality: 1 });
  const [press] = Effects.pressesOf("{2}: This Vehicle becomes an artifact creature until end of turn.", "Wagon", "Artifact — Vehicle");
  t.run(t.offer(press.does, { id: wagon }));
  assert.deepEqual([t.size(wagon), Game.isCreature(t.game, t.game.cards[wagon])], ["4/4", true]);
});

test("what is done otherwise comes also when the person says no", () => {
  const t = table([["Reshaper", "Creature — Eldrazi", "When this creature dies, reveal the top card of your library. You may put that card onto the battlefield if it's a permanent card with mana value 3 or less. Otherwise, put that card into your hand.", body(1)]]),
    shaper = t.put("Reshaper"),
    bear = t.put("Bear", "library", "top");
  const [offer] = t.act({ type: "move", ids: [shaper], zone: "graveyard" });
  t.run(offer, []);
  assert.deepEqual([t.names("hand"), t.asked[0].ids], [["Bear"], [bear]]);
  t.act({ type: "move", ids: [shaper], zone: "battlefield" });
  const bolt = t.put("Bolt", "library", "top");
  t.run(t.act({ type: "move", ids: [shaper], zone: "graveyard" })[0]);
  assert.ok(t.game.seats[0].zones.hand.includes(bolt));
});

test("what a card was, of the one that died, and the same creatures of the other way", () => {
  const t = table([["Taborax", "Creature — Demon", "Whenever another nontoken creature you control dies, put a +1/+1 counter on Taborax. If that creature was an Elf, you may draw a card. If you do, you lose 1 life.", body(2)]]),
    [bear, elf, own] = [t.put("Bear"), t.put("Elf"), t.put("Taborax")];
  t.run(t.act({ type: "move", ids: [bear], zone: "graveyard" })[0]);
  assert.deepEqual([t.size(own), hand(t)], ["3/3", 0]);
  t.run(t.act({ type: "move", ids: [elf], zone: "graveyard" })[0], ["yes"]);
  assert.deepEqual([t.size(own), hand(t), life(t)], ["4/4", 1, 19]);
  t.run(t.offer("Creatures you control get +1/+1 until end of turn. If you control two or more creatures, those creatures get +2/+2 until end of turn instead."));
  assert.equal(t.size(own), "6/6");
});

test("the hand of somebody else is for the person to ask for, and the rest is done", () => {
  const t = table([], 1);
  t.run(t.offer("Target player reveals their hand. You choose a nonland card from it. That player discards that card. You lose 2 life."));
  assert.equal(life(t), 18);
  assert.equal(t.undone[0].says, "Target player reveals their hand. You choose a nonland card from it. That player discards that card.");
});

test("a number that nothing reads, or that a row says something unknown of, is not for the table: the roll is not done", () => {
  assert.equal(spell("Roll a d20."), undefined);
  assert.deepEqual(Effects.pressesOf("{4}, Sacrifice this artifact: Roll a d20.\n1 | Open the chest.", "Chest", "Artifact"), []);
  const t = table();
  t.run(t.offer("Roll a d6. You gain life equal to the result."));
  assert.equal(life(t), 20 + t.game.rolled.results[0]);
});

test("the card that another ability of the same one exiled comes back, and none that it did not", () => {
  const t = table([
      ["Stalker", "Creature — Horror", "When this creature enters, exile target creature.\nWhen this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control.", body(2)],
    ]),
    [bear, elf] = [t.put("Bear"), t.put("Elf")];
  const away = t.put("Giant", "exile"),
    stalker = t.find("Stalker")[0];
  t.run(t.act({ type: "move", ids: [stalker], zone: "battlefield" })[0], [bear]);
  assert.deepEqual(t.names("exile").sort(), ["Bear", "Giant"]);
  t.run(t.act({ type: "move", ids: [stalker], zone: "graveyard" })[0]);
  assert.deepEqual([t.names("exile"), t.names().sort()], [["Giant"], ["Bear", "Elf", "Source"].sort()]);
  // It was sent away by hand this time, and who plays has to say which one it was.
  t.act({ type: "move", ids: [stalker], zone: "battlefield" });
  t.act({ type: "move", ids: [elf], zone: "exile" });
  t.run(t.act({ type: "move", ids: [stalker], zone: "graveyard" })[0]);
  assert.ok(t.undone.length === 1 && t.game.seats[0].zones.exile.includes(elf) && t.game.seats[0].zones.exile.includes(away));
});

test("the owner puts it on the top or on the bottom", () => {
  const t = table(),
    [bear, elf] = [t.put("Bear"), t.put("Elf")],
    offer = t.offer("Target creature's owner puts it on their choice of the top or bottom of their library.");
  t.run(offer, [bear], [0]);
  assert.equal(t.game.seats[0].zones.library[0], bear);
  t.run(offer, [elf], [1]);
  assert.equal(t.game.seats[0].zones.library.at(-1), elf);
});

test("a type that is chosen, for one creature, for a land and for all of a kind", () => {
  const t = table(),
    [bear, plains, elf] = [t.put("Bear"), t.put("Plains"), t.put("Elf")],
    typeOf = (id) => Game.faceOf(t.game, t.game.cards[id]).type;
  t.run(t.offer("Target creature becomes the creature type of your choice until end of turn."), ["Goblin"], [bear]);
  assert.equal(typeOf(bear), "Creature — Goblin");
  t.run(t.offer("Target land becomes the basic land type of your choice until end of turn."), [plains], [1]);
  assert.equal(typeOf(plains), "Basic Land — Island");
  t.run(t.offer("Creatures of the creature type of your choice get +2/+2 until end of turn."), ["Elf"]);
  assert.deepEqual([t.size(elf), t.size(bear)], ["3/3", "2/2"]);
  t.act({ type: "turn" });
  assert.deepEqual([typeOf(bear), typeOf(plains)], ["Creature — Bear", "Basic Land — Plains"]);
});

test("two that were chosen fight, and one of any two targets is not the other", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.run(t.offer("Choose target creature you control and target creature. Then those creatures fight each other."), [bear], [giant]);
  assert.deepEqual([t.names("graveyard"), t.names().includes("Giant")], [["Bear"], true]);
  const offer = t.offer("Tester deals 2 damage to any target and 1 damage to any other target."),
    [, asked] = Offers.asks(t.game, { ...offer, chosen: { 0: ["you"] } });
  assert.ok(!(asked || Offers.asks(t.game, { ...offer, chosen: { 0: ["you"] } })[0]).ids.includes("you"));
});

test("a color for the turn, that is said or chosen", () => {
  const t = table(),
    bear = t.put("Bear"),
    tint = () => Game.faceOf(t.game, t.game.cards[bear]).tint;
  t.run(t.offer("Target creature becomes blue until end of turn."), [bear]);
  assert.deepEqual(tint(), ["U"]);
  t.run(t.offer("Target creature becomes the color of your choice until end of turn."), ["R"], [bear]);
  assert.deepEqual(tint(), ["R"]);
  t.act({ type: "turn" });
  assert.equal(tint(), undefined);
});

test("one size or the other, the hand for another one, and damage to itself", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.run(t.offer("Target creature gets +1/-1 or -1/+1 until end of turn."), [bear], [1]);
  assert.equal(t.size(bear), "1/3");
  t.put("Elf", "hand");
  t.put("Bolt", "hand");
  t.run(t.offer("Shuffle the cards from your hand into your library, then draw that many cards."));
  assert.equal(hand(t), 2);
  t.run(t.offer("Target creature deals damage to itself equal to its power."), [giant]);
  assert.deepEqual(t.names("graveyard"), ["Giant"]);
});

test("a card to take may be told by its color, and shown only when there is one", () => {
  const t = table();
  t.put("Elf", "library", "top");
  const [elf] = t.find("Elf").filter((id) => t.game.seats[0].zones.library[0] === id);
  t.run(t.offer("Look at the top card of your library. If it's a creature card, you may reveal it and put it into your hand."), ["yes"]);
  assert.ok(t.game.seats[0].zones.hand.includes(elf));
});

/* ---- Tokens, Roles and the rest of the verbs ---- */

test("a token with the size of an amount gets it as it comes", () => {
  const t = table();
  t.put("Forest");
  t.put("Forest");
  t.run(t.offer("Create an X/X green Ooze creature token, where X is the number of lands you control."));
  const ooze = t.game.seats[0].zones.battlefield.at(-1);
  assert.equal(t.size(ooze), "2/2");
  // With nothing to count it does not live.
  const none = table();
  none.run(none.offer("Create an X/X green Ooze creature token, where X is the number of lands you control."));
  assert.deepEqual(none.names(), ["Source"]);
});

test("a token that is no creature has the type and the text that it is given", () => {
  const t = table();
  t.run(t.offer('Create a tapped colorless artifact token named Meteorite with "{T}: Add one mana of any color."'));
  const [id] = t.find("Meteorite", "battlefield"),
    [face] = Game.defOf(t.game, t.game.cards[id]).faces,
    text = JSON.stringify(Game.defOf(t.game, t.game.cards[id]));
  assert.deepEqual([face.type, t.game.cards[id].tapped], ["Token Artifact", true]);
  assert.match(text, /T\}: Add one mana of any color/);
});

test("a Role goes on the creature, and takes the place of the one that was there", () => {
  const t = table(),
    bear = t.put("Bear");
  t.run(t.offer("Create a Monster Role token attached to target creature you control."), [bear]);
  const on = () => Game.attachedTo(t.game, bear).map((card) => Game.defOf(t.game, card).name);
  assert.deepEqual([on(), t.size(bear)], [["Monster Role"], "3/3"]);
  t.run(t.offer("Create a Cursed Role token attached to target creature you control."), [bear]);
  assert.deepEqual([on(), t.size(bear)], [["Cursed Role"], "1/1"]);
});

test("an Equipment that is pointed at goes on a creature that is too", () => {
  const t = table([["Sword", "Artifact — Equipment", "Equipped creature gets +2/+0.\nEquip {2}"]]),
    sword = t.put("Sword"),
    bear = t.put("Bear");
  t.run(t.offer("Attach target Equipment you control to target creature you control."), [sword], [bear]);
  assert.equal(t.size(bear), "4/2");
});

test("a creature that is pointed at explores", () => {
  const t = table(),
    bear = t.put("Bear");
  t.put("Giant", "library", "top");
  t.run(t.offer("Target creature you control explores."), [bear]);
  assert.deepEqual([t.size(bear), t.size(t.source)], ["3/3", "2/2"]);
});

test("a life total becomes a number, also the one of an opponent of the race", () => {
  const t = table([], 1);
  t.run(t.offer("Your life total becomes 10."));
  assert.equal(life(t), 10);
  t.run(t.offer("Target opponent's life total becomes 7."));
  assert.equal(t.game.race.foes[0].life, 7);
  t.run(t.offer("Double your life total."));
  assert.equal(life(t), 20);
});

test("a card at random is not asked for", () => {
  const t = table();
  t.put("Bear", "graveyard");
  t.put("Giant", "graveyard");
  t.run(t.offer("Return a creature card at random from your graveyard to your hand."));
  assert.deepEqual([t.names("graveyard").length, hand(t)], [1, 1]);
});

test("a counter of one of two kinds is chosen by its name", () => {
  const t = table();
  t.run(t.offer("Put your choice of a flying or lifelink counter on target creature."), [t.source], [1]);
  assert.deepEqual(t.game.cards[t.source].counters, { lifelink: 1 });
});

test("what nobody can count is answered with a number", () => {
  const t = table();
  t.run(t.offer("You gain life equal to the number of attacking creatures."), 3);
  assert.deepEqual([t.asked[0], life(t)], [{ x: true, says: "the number of attacking creatures" }, 23]);
});

test("recruiting makes a Soldier when what is discarded is no land", () => {
  for (const [name, more] of [["Bear", ["Source", "Human Soldier"]], ["Forest", ["Source"]]]) {
    const t = table(),
      card = t.put(name, "hand");
    t.run(t.offer("Recruit."), [card]);
    assert.deepEqual(t.names(), more, name);
  }
});

test("Jace is made when there is none, and gets the loyalty when there is", () => {
  const t = table(),
    jaces = () => t.find("Jace", "battlefield").map((id) => t.game.cards[id].counters.loyalty);
  t.run(t.offer("Empower Jace 2."));
  assert.deepEqual(jaces(), [2]);
  t.run(t.offer("Empower Jace 3."));
  assert.deepEqual(jaces(), [5]);
});

test("only the row of what the die shows is done", () => {
  const t = table();
  t.run(t.offer("Roll a d20.\n1—10 | You gain 1 life.\n11—20 | You gain 2 life."));
  const [rolled] = t.game.rolled.results;
  assert.equal(life(t), rolled <= 10 ? 21 : 22);
});

test("a yes about a player is said with who it is", () => {
  const t = table([], 2),
    offer = (chosen) => t.offer("You may have target player lose 3 life. You gain 1 life.", chosen);
  t.run(offer(), ["foe:1"]);
  assert.deepEqual([t.game.race.foes.map((foe) => foe.life), life(t)], [[20, 17], 21]);
  t.run(offer(), []);
  assert.deepEqual([t.game.race.foes.map((foe) => foe.life), life(t)], [[20, 17], 22]);
});

test("a counter that only comes to a creature of a color looks at the one that wears it", () => {
  const t = table([["Ring", "Artifact — Equipment", "Equip {1}"]]),
    ring = t.put("Ring"),
    text = "Put a +1/+1 counter on equipped creature if it's green.",
    elf = t.put("Elf"),
    vampire = t.put("Vampire"),
    [read] = Answers.read("At the beginning of your upkeep, " + text.toLowerCase(), "Ring", "Artifact — Equipment");
  for (const on of [vampire, elf]) {
    t.act({ type: "attach", ids: [ring], to: on });
    t.run(t.offer(read.does, { id: ring }));
  }
  assert.deepEqual([t.game.cards[vampire].counters, t.game.cards[elf].counters], [{}, { "+1/+1": 1 }]);
});

test("all the others are any but the ones that the same text made or pointed at", () => {
  const text = "Create X 1/1 white Soldier creature tokens. If X is 5 or more, destroy all other creatures.",
    { does } = Effects.spellOf(text, "Coup", "Sorcery");
  for (const [x, left] of [[4, 1], [5, 0]]) {
    const u = table(),
      bear = u.put("Bear");
    u.run({ ...u.offer(does), x });
    assert.equal(u.find("Bear", "battlefield").filter((id) => id === bear).length, left, String(x));
    assert.equal(u.find("Soldier", "battlefield").length, x);
  }
});

test("nobody is 'not of the chosen type' before a type is chosen", () => {
  const Aims = require("../src/play/aims.js"),
    t = table(),
    elf = t.put("Elf"),
    kind = { types: [["Creature"]], not: { chosen: { what: "type", pick: 0 } } };
  assert.equal(Aims.suits(t.game, elf, kind, { about: {} }), false);
  assert.equal(Aims.suits(t.game, elf, kind, { about: { 0: ["Elf"] } }), false);
  assert.equal(Aims.suits(t.game, elf, kind, { about: { 0: ["Goblin"] } }), true);
});

test("mana of a chosen color is as much as there is of that color", () => {
  const t = table();
  t.put("Elf");
  const { does } = Effects.pressesOf("{T}: Choose a color. Add one mana of that color for each creature you control.", "Lotus", "Artifact")[0];
  assert.deepEqual(does[0].list.map(({ says, does: [each] }) => [says, each.colors[0], each.n]).at(-1), ["Green", "G", { count: { types: [["Creature"]] }, side: "mine" }]);
});

test("a copy that goes away at the end of the turn takes itself, not what it is a copy of", () => {
  const { does } = Effects.spellOf('Create a token that\'s a copy of target creature, except it has haste and "At the beginning of the end step, exile this token."', "Shimmer", "Sorcery"),
    t = table(),
    elf = t.put("Elf");
  t.run(t.offer(does), [elf]);
  assert.equal(t.find("Elf", "battlefield").length, 2);
  for (const end of t.act({ type: "phase", to: "end" })) t.run(end);
  assert.deepEqual(t.find("Elf", "battlefield"), [elf]);
});

/* ---- More of what cards say ---- */

test("the others with the same name go with the one that is pointed at", () => {
  const t = table();
  const [one] = [t.put("Bear"), t.put("Bear"), t.put("Giant")];
  t.run(t.offer("Destroy target creature and all other creatures with the same name as that creature."), [one]);
  assert.deepEqual(t.names("graveyard"), ["Bear", "Bear"]);
  assert.ok(t.names().includes("Giant"));
  const [bear] = t.find("Bear", "graveyard");
  t.run(t.offer("Return target creature card and all other cards with the same name as that card from your graveyard to your hand."), [bear]);
  assert.deepEqual(t.names("hand"), ["Bear", "Bear"]);
});

test("a copy is made of each one", () => {
  const t = table();
  t.act({ type: "move", ids: [t.source], zone: "exile" });
  t.put("Bear");
  t.put("Giant");
  t.run(t.offer("For each creature you control, create a token that's a copy of that creature."));
  assert.deepEqual(t.names().sort(), ["Bear", "Bear", "Giant", "Giant"]);
});

test("the hand is changed for as many cards, and the others are told to", () => {
  const t = table();
  ["Bear", "Giant", "Bolt"].forEach((name) => t.put(name, "hand"));
  const text = "Each player shuffles the cards from their hand into their library, then draws that many cards.",
    before = t.game.seats[0].zones.library.length;
  t.run(t.offer(text));
  assert.deepEqual([hand(t), t.game.seats[0].zones.library.length], [3, before]);
  assert.equal(spell(text)[2].says, text.replace("Each player", "Each other player"));
  t.run(t.offer("Each player discards all the cards in their hand, then draws that many cards minus one."));
  assert.deepEqual([hand(t), t.names("graveyard").length], [2, 3]);
});

test("half of the library is counted when it is milled", () => {
  const t = table();
  if (t.game.seats[0].zones.library.length % 2 === 0) t.put("Bear", "hand");
  const before = t.game.seats[0].zones.library.length;
  t.run(t.offer("Target player mills half their library, rounded up."), ["you"]);
  assert.equal(t.game.seats[0].zones.library.length, Math.floor(before / 2));
  // Of somebody whose cards are not here nobody knows.
  const race = table([], 2),
    all = race.game.seats[0].zones.library.length;
  race.run(race.offer("Target player mills half their library, rounded up."), ["foe:0"]);
  assert.equal(race.game.seats[0].zones.library.length, all);
});

test("a token whose size is said in its own words has that size", () => {
  const t = table();
  t.put("Plains");
  t.put("Forest");
  t.run(t.offer(`Create a green Treefolk creature token with reach and "This token's power and toughness are each equal to the number of lands you control."`));
  const [token] = t.find("Treefolk", "battlefield");
  assert.equal(t.size(token), "2/2");
  t.put("Plains");
  assert.equal(t.size(token), "3/3");
  // The name in the words of a token is of the card that made it.
  const [{ token: ooze }] = spell(`Create a green Ooze creature token with "This token's power and toughness are each equal to the number of slime counters on Tester."`);
  assert.match(ooze.text, /on Tester\.$/);
});

test("what is found is put on the table with a counter, or on somebody", () => {
  const t = table([["Sword", "Artifact — Equipment", "Equipped creature gets +1/+1.\nEquip {1}", {}]]);
  t.run(t.offer("Search your library for a creature card, put that card onto the battlefield with an additional +1/+1 counter on it, then shuffle."), ({ ids }) => ids.filter((id) => t.find("Bear").includes(id)).slice(0, 1));
  const [bear] = t.find("Bear", "battlefield");
  assert.equal(t.size(bear), "3/3");
  t.run(t.offer("Search your library for an Equipment card, put it onto the battlefield, attach it to a creature you control, then shuffle."), ({ ids }) => ids, [bear]);
  assert.equal(t.size(bear), "4/4");
});

test("'if you do' after what waits for another moment waits with it", () => {
  const text = "Exile target creature. At the beginning of your next upkeep, return that card to the battlefield under its owner's control. If you do, discard cards equal to that creature's toughness.",
    [, later] = spell(text);
  assert.deepEqual([spell(text).length, later.does.map((each) => each.do)], [2, ["raise", "discard"]]);
  const t = table(),
    bear = t.put("Bear");
  ["Plains", "Plains", "Bolt"].forEach((name) => t.put(name, "hand"));
  t.run(t.offer(text), [bear]);
  assert.deepEqual([t.names("exile"), hand(t)], [["Bear"], 3]);
  t.act({ type: "turn" });
  const [due] = t.offers.filter((each) => each.does.some(({ do: what }) => what === "raise")),
    before = hand(t);
  t.run(due, ({ ids }) => ids.slice(0, 2));
  assert.deepEqual([t.names("exile"), t.names().includes("Bear"), hand(t)], [[], true, before - 2]);
});

test("a token as big as what was destroyed, and copies that are gone at the end", () => {
  const t = table();
  t.put("Bear");
  t.put("Giant");
  t.run(t.offer("Destroy all creatures, then create an X/X colorless Phyrexian Horror artifact creature token, where X is the number of creatures destroyed this way."));
  const [horror] = t.find("Phyrexian Horror", "battlefield");
  assert.equal(t.size(horror), "3/3"); // the source was one of them
  t.run(t.offer("Choose any number of target creatures you control. For each of them, create a token that's a copy of that creature, except it has haste. Exile those tokens at the beginning of the next end step."), [horror]);
  assert.equal(t.find("Phyrexian Horror", "battlefield").length, 2);
  assert.equal(t.game.later.length, 1);
});

test("creatures that came this turn are known by when they came", () => {
  const t = table();
  t.put("Elf");
  t.act({ type: "turn" });
  t.put("Bear");
  t.run(t.offer("Put a +1/+1 counter on each creature you control that entered this turn."));
  assert.deepEqual([t.size(t.find("Bear", "battlefield")[0]), t.size(t.find("Elf", "battlefield")[0])], ["3/3", "1/1"]);
});

test("a counter moves by itself only when there is one kind of them", () => {
  const t = table(),
    [bear, giant] = [t.put("Bear"), t.put("Giant")],
    text = "Move a counter from target creature onto a second target creature.";
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 2 });
  t.run(t.offer(text), [bear], [giant]);
  assert.deepEqual([t.size(bear), t.size(giant)], ["3/3", "6/6"]);
  t.act({ type: "count", ids: [bear], kind: "charge", by: 1 });
  t.run(t.offer(text), [bear], [giant]);
  assert.deepEqual([t.size(bear), t.size(giant)], ["3/3", "6/6"]);
});

test("the counters of a card that was its own price still say which ones go", () => {
  const t = table([["Keg", "Artifact", "{T}, Sacrifice this artifact: Destroy each nonland permanent with mana value equal to the number of charge counters on this artifact.", {}]]),
    keg = t.put("Keg");
  t.put("Bear");
  t.put("Elf");
  t.act({ type: "count", ids: [keg], kind: "charge", by: 2 });
  const [{ cost, does: list }] = Effects.pressesOf ? Effects.pressesOf("{T}, Sacrifice this artifact: Destroy each nonland permanent with mana value equal to the number of charge counters on this artifact.", "Keg", "Artifact") : Game.defOf(t.game, t.game.cards[keg]).faces[0].presses;
  assert.equal(cost.sacrifice, "self");
  t.run({ ...t.offer(list), id: keg, def: t.game.cards[keg].def });
  assert.deepEqual(t.names("graveyard"), ["Bear"]);
});

test("what was chosen among the cards of a graveyard comes back after the price", () => {
  const t = table();
  const [elf, bear, giant] = [t.put("Elf", "graveyard"), t.put("Bear", "graveyard"), t.put("Giant")];
  t.run(t.offer("Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped."), [elf, bear], [giant]);
  assert.deepEqual([t.names("graveyard"), t.game.cards[elf].tapped, t.names().includes("Bear")], [["Giant"], true, true]);
});

test("any number of cards of the hand go to the bottom, and as many are drawn", () => {
  const t = table();
  ["Bear", "Giant", "Bolt"].forEach((name) => t.put(name, "hand"));
  t.run(t.offer("Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one."), ({ ids }) => ids.slice(0, 2));
  assert.equal(hand(t), 4);
});

test("each player sacrifices: the person does it here, and the others are told", () => {
  const list = spell("Each player sacrifices all permanents they control that are one or more colors.");
  assert.deepEqual(list, [
    { do: "sacrifice", on: { all: { color: ["W", "U", "B", "R", "G"] }, side: "mine" } },
    { do: "hand", says: "Each other player sacrifices all permanents they control that are one or more colors." },
  ]);
  assert.deepEqual(spell("You and permanents you control gain hexproof until end of turn."), [
    { do: "give", words: ["hexproof"], on: { all: {}, side: "mine" } },
    { do: "hand", says: "You gain hexproof until end of turn." },
  ]);
});

test("a planeswalker that is pointed at stands for who has it", () => {
  const t = table([["Walker", "Legendary Planeswalker — Walker", "", { loyalty: "5" }]]),
    walker = t.put("Walker"),
    text = "Tester deals 2 damage to target player or planeswalker and each creature that player or that planeswalker's controller controls.";
  t.put("Bear");
  t.put("Giant");
  t.run(t.offer(text), [walker]);
  assert.equal(t.game.cards[walker].counters.loyalty, 3);
  assert.ok(t.names("graveyard").includes("Bear") && t.names().includes("Giant"));
  assert.equal(life(t), 20);
});

test("what a spell does from the hand or the graveyard does not keep the spell from being read", () => {
  const read = (text) => Effects.spellOf(text, "Tester", "Sorcery");
  for (const line of ["Basic landcycling {2}", "{U/R}{U/R}, Discard this card: Create a Treasure token.", "You may cast this card from your graveyard.", "When you cast this spell, copy it for each time you've cast your commander from the command zone this game. You may choose new targets for the copies."]) {
    const { does, asides } = read("Draw two cards.\n" + line);
    assert.deepEqual([does, asides], [[{ do: "draw", n: 2 }], [line]]);
  }
  assert.equal(Effects.pressesOf("Draw two cards.\n{1}, Discard this card: Create a Treasure token.", "Tester", "Sorcery").length, 1);
});

test("a token that is a copy has what the words say it has besides", () => {
  const as = (text) => spell(`Create a token that's a copy of target permanent, except ${text}.`)?.[0].as;
  assert.deepEqual(as("it's legendary"), { types: ["Legendary"] });
  assert.deepEqual(as("it's an enchantment and loses all other card types"), { types: ["Enchantment"], set: true });
  assert.deepEqual(as("it's 1/1 and can't block"), undefined);
  const t = table();
  t.put("Plains");
  t.run(t.offer("Create two tokens that are copies of target noncreature permanent, except they're 4/4 Dragon creatures with flying in addition to their other types, and they have haste."), (ask) => ask.ids.slice(0, 1));
  const made = t.find("Plains", "battlefield").filter((id) => t.game.cards[id].token);
  assert.deepEqual(made.map(t.size), ["4/4", "4/4"]);
  for (const id of made) {
    assert.ok(Game.isCreature(t.game, t.game.cards[id]) && Cards.has(Game.faceOf(t.game, t.game.cards[id]).type, "Land"));
    assert.ok(["flying", "haste"].every((word) => require("../src/play/keywords.js").on(t.game, id, Game).has(word)));
  }
});

test("what each player does is done here for the person, and told for the others", () => {
  const dead = "Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield.";
  const t = table();
  t.put("Giant", "graveyard");
  t.put("Bolt", "graveyard");
  t.put("Bear");
  t.run(t.offer(dead));
  assert.deepEqual(t.names().sort(), ["Giant"]);
  assert.deepEqual(t.names("graveyard").sort(), ["Bear", "Bolt", "Source"]);
  assert.equal(t.undone.length, 1);
  const show = table();
  const bear = show.put("Bear", "hand");
  show.put("Bolt", "hand");
  show.run(show.offer("Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield."), [bear]);
  assert.ok(show.names().includes("Bear"));
  assert.equal(show.undone[0].says, "Each other player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.");
  // What is counted of everybody afterwards is not counted from the person alone.
  assert.equal(spell("Each player puts a creature card from their graveyard onto the battlefield. Draw a card for each card returned this way."), undefined);
});

test("only who sacrificed has the rest, and it is another card that comes back", () => {
  const text = "Each player sacrifices a creature of their choice. If you sacrificed a creature this way, you may return another permanent card from your graveyard to the battlefield.",
    t = table([], 2),
    bear = t.put("Bear");
  t.put("Forest", "graveyard");
  t.run(t.offer(text), [bear], ({ ids, kind }) => (assert.deepEqual(kind.loose, ["other than the one you sacrificed"]), ids.filter((id) => id !== bear).slice(0, 1)));
  assert.ok(t.names().includes("Forest") && t.names("graveyard").includes("Bear"));
  const none = table([], 2);
  none.act({ type: "move", ids: [none.source], zone: "hand" });
  none.put("Forest", "graveyard");
  none.run(none.offer(text));
  assert.ok(!none.names().includes("Forest"));
});

test("damage for what each player has is counted only for the person", () => {
  const t = table();
  t.put("Plains");
  t.put("Forest");
  t.run(t.offer("Tester deals damage to each player equal to twice the number of lands that player controls."));
  assert.deepEqual([life(t), t.undone[0].says], [16, "Tester deals damage to each other player equal to twice the number of lands that player controls."]);
});

test("a spell or a permanent: the one of the table goes back, and the spell is told", () => {
  const text = "Return target spell or nonland permanent to its owner's hand.",
    t = table(),
    bear = t.put("Bear");
  t.run(t.offer(text), [0], [bear]);
  assert.deepEqual([t.names("hand"), t.undone], [["Bear"], []]);
  t.run(t.offer(text), [1]);
  assert.equal(t.undone[0].says, "Return target spell to its owner's hand.");
});

test("cards that only the person can tell are as many as they say, with the place said first", () => {
  const t = table();
  const [bear, elf] = [t.put("Bear", "graveyard"), t.put("Elf", "graveyard")];
  t.run(t.offer("Return to your hand all creature cards in your graveyard that were put there from the battlefield this turn."), ({ ids, upTo, kind }) => {
    assert.deepEqual([ids.sort(), upTo, kind.loose], [[bear, elf].sort(), true, ["that were put there from the battlefield this turn"]]);
    return [elf];
  });
  assert.deepEqual(t.names("hand"), ["Elf"]);
  const [{ on }] = spell("Return from your graveyard to the battlefield any number of target creature cards that each have a different mana value X or less.");
  assert.deepEqual([on.target, on.zone, on.n], [{ mv: { most: { x: true } }, types: [["Creature"]], loose: ["with different mana values"] }, "graveyard", 99]);
});

test("several cards on top of the library lie in the order that is asked for", () => {
  const t = table(),
    ids = [t.put("Bear", "graveyard"), t.put("Elf", "graveyard")],
    last = t.run(t.offer("Put any number of target creature cards from your graveyard on top of your library."), ids);
  assert.equal(last.look, 2);
  assert.deepEqual(t.game.seats[0].zones.library.slice(0, 2).sort(), [...ids].sort());
  const search = spell("Search your library for up to three creature cards, reveal them, then shuffle and put those cards on top in any order.");
  assert.deepEqual(search[1], { do: "look", how: "order", n: { made: 0 } });
});

test("a card comes back attached to a creature, and an Equipment goes where it is sent", () => {
  const t = table([["Boon", "Enchantment — Aura", "Enchant creature", {}], ["Sword", "Artifact — Equipment", "Equip {1}", {}]]),
    bear = t.put("Bear"),
    boon = t.put("Boon", "graveyard"),
    sword = t.put("Sword");
  const [{ does: list }] = Effects.pressesOf("{3}{W}: Return this card from your graveyard to the battlefield attached to target creature.", "Boon", "Enchantment — Aura");
  t.run({ ...t.offer(list), id: boon, def: t.game.cards[boon].def }, [bear]);
  assert.equal(t.game.cards[boon].on, bear);
  t.run(t.offer(does("you may attach an Equipment you control to this creature.").does, { may: false }));
  assert.equal(t.game.cards[sword].on, t.source);
  t.run(t.offer(does("attach up to one target Equipment you control to target creature you control.").does), [sword], [bear]);
  assert.equal(t.game.cards[sword].on, bear);
  const both = Answers.read("Whenever another creature you control enters, attach up to one target Equipment you control to that creature.", "Source", "Creature — Human")[0].does;
  assert.deepEqual(both[1].on, { came: "card" });
});

test("a token for each opponent comes attacking, and its words are of all of them", () => {
  const list = Answers.read("Whenever this creature attacks, for each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control.", "Source", "Creature — Human")[0].does;
  assert.equal(list[0].attacking, true);
  const t = table([], 3);
  t.run(t.offer(list));
  assert.equal(t.names().filter((name) => name === "Human").length, 3);
});

test("a creature gains one of a few words, and a commander comes to the hand from its zone", () => {
  const t = table(),
    bear = t.put("Bear");
  t.run(t.offer("Target creature gains your choice of flying, vigilance, or haste until end of turn."), [bear], [2]);
  const words = require("../src/play/keywords.js").on(t.game, bear, Game);
  assert.deepEqual(["flying", "haste"].map((word) => words.has(word)), [false, true]);
  const def = Cards.define({ card: { id: "Boss", name: "Boss", layout: "normal", type_line: "Legendary Creature — Cat", oracle_text: "", ...body(3) } }),
    filler = Cards.define({ card: { id: "Plains", name: "Plains", layout: "normal", type_line: "Basic Land — Plains", oracle_text: "" } });
  let { game } = Game.apply(Game.start({ defs: { [def.key]: def, [filler.key]: filler }, list: [{ def: def.key, n: 1, zone: "command" }, { def: filler.key, n: 20, zone: "library" }], tokens: [] }, { seed: 2, options: { hand: 0 } }), { type: "keep" });
  const held = game.seats[0].zones.hand.length,
    offer = { id: game.seats[0].zones.library[0], def: filler.key, side: 0, n: 1, gone: true, does: spell("Put your commander into your hand from the command zone.") };
  for (const act of Offers.answer(game, [offer], () => null).action.then) game = Game.apply(game, act).game;
  assert.deepEqual([game.seats[0].zones.command.length, game.seats[0].zones.hand.length - held], [0, 1]);
});

test("one may have damage dealt to a player or to a planeswalker", () => {
  const list = does("you may have it deal 2 damage to target player or planeswalker."),
    t = table([["Walker", "Legendary Planeswalker — Walker", "", { loyalty: "5" }]]),
    walker = t.put("Walker");
  assert.equal(list.may, true);
  t.run(t.offer(list.does), [walker]);
  assert.equal(t.game.cards[walker].counters.loyalty, 3);
  const middle = spell("Draw a card. You may have Tester deal 2 damage to target player or planeswalker.");
  t.run(t.offer(middle), ["you"]);
  assert.equal(life(t), 18);
});

test("the first cards go one to each place, and what the person is asked says which place it is for", () => {
  for (const [text, places] of [
    ["Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn.", (t, [one, two, three]) => t.game.seats[0].zones.exile.includes(two) && t.game.seats[0].zones.library.at(-1) === three],
    ["Look at the top three cards of your library. Put one of those cards into your hand, one on top of your library, and one on the bottom of your library.", (t, [one, two, three]) => t.game.seats[0].zones.library[0] === two && t.game.seats[0].zones.library.at(-1) === three],
    ["Look at the top three cards of your library. Put one of those cards into your hand, one into your graveyard, and one on the bottom of your library.", (t, [one, two, three]) => t.game.seats[0].zones.graveyard.includes(two) && t.game.seats[0].zones.library.at(-1) === three],
  ]) {
    const t = table(),
      top = t.game.seats[0].zones.library.slice(0, 3),
      size = t.game.seats[0].zones.library.length;
    t.run(t.offer(text), ({ all, kind }) => (assert.deepEqual([all, kind.loose], [top, ["into your hand"]]), [top[0]]), ({ all }) => (assert.deepEqual(all, top.slice(1)), [top[1]]));
    assert.ok(t.game.seats[0].zones.hand.includes(top[0]) && places(t, top), text);
    assert.equal(t.game.seats[0].zones.library.length, size - (/one on top/.test(text) ? 1 : 2));
  }
});

test("the piles are somebody else's to make, and the person takes one", () => {
  const t = table(),
    top = t.game.seats[0].zones.library.slice(0, 5);
  t.run(t.offer("Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard."), top.slice(0, 2));
  assert.deepEqual([t.undone[0].says, hand(t), t.names("graveyard").length], ["An opponent separates those cards into two piles.", 2, 3]);
});

test("a spell among the first cards is cast, and lands come down before the shuffle", () => {
  const t = table();
  t.put("Plains", "library", "top");
  t.put("Bolt", "library", "top");
  const [bolt] = t.game.seats[0].zones.library;
  t.run(t.offer("Look at the top two cards of your library. You may cast a spell from among them without paying its mana cost. Put the rest on the bottom of your library in a random order."), ({ ids }) => (assert.deepEqual(ids, [bolt]), ids));
  assert.deepEqual(t.names("stack"), ["Bolt"]);
  const lands = table(),
    before = lands.names().length;
  let many = 0;
  lands.run(lands.offer("Look at the top twenty cards of your library, put any number of land cards from among them onto the battlefield tapped, then shuffle."), ({ ids }) => ((many = ids.length), ids));
  assert.ok(many > 3 && lands.names().length === before + many);
});

test("looking at the first cards waits for what has to be done before it", () => {
  const text = "You may sacrifice a creature. If you do, look at the top X cards of your library, where X is that creature's mana value. You may put a creature card from among them onto the battlefield with a shield counter on it. Put the rest on the bottom of your library in a random order.",
    list = does(text.replace(/^Y/, "y")),
    t = table(),
    giant = t.put("Giant");
  const elf = t.put("Elf", "library", "top");
  assert.equal(list.may, true);
  t.run(t.offer(list.does), [giant], ({ all, ids }) => (assert.equal(all.length, 5), assert.ok(ids.includes(elf)), [elf]));
  assert.equal(t.game.cards[elf].counters.shield, 1);
  assert.ok(t.names("graveyard").includes("Giant"));
  const plain = spell("You may look at the top four cards of your library. If you do, reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom in a random order.");
  assert.deepEqual([plain.length, plain[0].to, plain[0].rest], [1, "library", "bottom"]);
  const lost = table();
  lost.run(lost.offer("Look at the top five cards of your library. You may put any number of them into your hand and the rest into your graveyard. You lose 3 life for each card you put into your hand this way."), ({ ids }) => ids.slice(0, 2));
  assert.equal(life(lost), 14);
  // Of what was put somewhere else there is no count.
  assert.equal(spell("Look at the top five cards of your library. Put one of them into your graveyard and the rest on the bottom of your library in any order. You lose 3 life for each card you put into your hand this way."), undefined);
});

test("any number of Equipment goes where it is sent, and what a player would have is told", () => {
  const more = [["Boon", "Enchantment — Aura", "Enchant creature", {}], ["Sword", "Artifact — Equipment", "Equip {1}", {}, 2]],
    t = table(more),
    bear = t.put("Bear"),
    all = [t.put("Boon"), t.put("Sword"), t.put("Sword")],
    on = () => all.map((id) => t.game.cards[id].on ?? null);
  const attach = does("you may attach any number of Auras and Equipment you control to target permanent or player.");
  assert.equal(attach.may, true);
  t.run(t.offer(attach.does), [0], ({ ids, upTo }) => (assert.deepEqual([ids.length, upTo], [3, true]), all.slice(0, 2)), [bear]);
  assert.deepEqual(on(), [bear, bear, null]);
  t.run(t.offer(attach.does), [1]);
  assert.deepEqual([on(), t.undone[0].says], [[bear, bear, null], "Attach any number of Auras and Equipment you control to target player."]);
  t.run(t.offer(does("attach all Equipment you control to Source.").does));
  assert.deepEqual(on(), [bear, t.source, t.source]);
  // What is sent to itself stays as it was.
  t.run(t.offer(does("attach any number of target Equipment you control to target permanent.").does), all.slice(1), [all[1]]);
  assert.deepEqual(on(), [bear, t.source, all[1]]);
});

test("a token said to come attacking in a sentence of its own, and one that is still it after its words", () => {
  const list = Answers.read("Whenever Kari attacks, create Ragavan, a legendary 2/1 red Monkey creature token. Ragavan enters tapped and attacking. Exile that token at end of combat.", "Kari", "Creature — Human")[0].does;
  assert.deepEqual(list.map(({ do: what, tapped, attacking }) => [what, tapped, attacking]), [["create", true, true], ["hand", undefined, true], ["later", undefined, undefined]]);
  const t = table(),
    bear = t.put("Bear");
  t.run(t.offer('Create a token that\'s a copy of target creature you control. It gains haste and "When this token dies, draw a card." Sacrifice it at the beginning of the next end step.'), [bear]);
  assert.equal(t.names().filter((name) => name === "Bear").length, 2);
  assert.equal(t.undone[0].says, 'It has "When this token dies, draw a card."');
  assert.equal(t.game.later.length, 1);
  // Another one by that name did not just come.
  assert.equal(spell("Draw a card. Ragavan enters tapped and attacking."), undefined);
});

test("what the others did of the sentence before is asked with the words of the card", () => {
  const t = table();
  t.run(t.offer("Each other player discards a card. You draw a card for each card discarded this way."), ({ x, says }) => (assert.deepEqual([x, says], [true, "card discarded this way"]), 3));
  assert.equal(hand(t), 3);
  const tempt = table(),
    plains = tempt.names().length;
  tempt.run(
    tempt.offer("Tempting offer — Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield. For each opponent who searches a library this way, search your library for a land card and put it onto the battlefield. Then each player who searched a library this way shuffles."),
    2,
    ({ ids }) => ids.slice(0, 1),
    ({ ids, n }) => (assert.equal(n, 2), ids.slice(0, 2)),
  );
  assert.equal(tempt.names().length, plains + 3);
  // What everybody did, the person too, and what nobody knows before it is milled, are not asked.
  for (const text of ["Each player discards a card. Draw a card for each card discarded this way.", "Each opponent mills three cards. You gain 1 life for each creature card milled this way.", "Draw a card. Each opponent discards a card. You gain 1 life for each card discarded this way."]) assert.equal(spell(text), undefined, text);
  const join = table();
  join.run(join.offer("Join forces — Starting with you, each player may pay any amount of mana. Each player draws X cards, where X is the total amount of mana paid this way."), 4);
  assert.equal(hand(join), 4);
});

test("two cards said to come back together come back one after the other", () => {
  const t = table(),
    bear = t.put("Bear");
  t.act({ type: "count", ids: [bear], kind: "+1/+1" });
  t.run(t.offer("Exile up to one target creature you own, then search your library for a basic land card. Put both cards onto the battlefield under your control, then shuffle."), [bear], ({ ids }) => ids.slice(0, 1));
  assert.deepEqual([t.game.cards[bear].counters["+1/+1"] || 0, t.names().length], [0, 3]);
});

test("the X of what a permanent cost is asked when it enters, and so is the X that one pays", () => {
  const t = table(),
    x = (n) => (ask) => (assert.equal(ask.x, true), n);
  t.run(t.offer(does("put X +1/+1 counters on it. Then draw half X cards, rounded down.", "Source", "{X}{U}").does), x(5));
  assert.deepEqual([t.game.cards[t.source].counters["+1/+1"], hand(t)], [5, 2]);
  const cast = Answers.read("When you cast this spell, you gain half X life and draw half X cards. Round down each time.", "Source", "Creature — Human", "{X}{U}")[0].does;
  assert.deepEqual(cast, [{ do: "gain", n: { x: true, half: "down" } }, { do: "draw", n: { x: true, half: "down" } }]);
  t.run(t.offer(does("create half X Food tokens, rounded up.", "Source", "{X}{U}").does), x(5));
  assert.equal(t.names().filter((name) => name === "Food").length, 3);
  const pay = does("you may pay {X}. If you do, draw X cards.");
  assert.equal(pay.may, true);
  assert.deepEqual(pay.does, [{ do: "pay", mana: "{X}", n: { x: true, says: "{X}" } }, { do: "draw", n: { x: true }, hang: 0 }]);
  // How much it may be is said before it is paid.
  const upTo = does("you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn.");
  assert.deepEqual(upTo.does.map((each) => each.do), ["hand", "pay", "draw"]);
  assert.equal(upTo.does[2].hang, 1);
  // An X that is not of its own cost is not known.
  for (const text of ["Whenever this creature attacks, draw X cards.", "When this creature enters or attacks, draw X cards."])
    assert.deepEqual(Answers.read(text, "Source", "Creature — Human"), [], text);
});

test("several cards are looked for from the top, and the others go where it says", () => {
  const t = table(),
    { library } = t.game.seats[0].zones,
    type = (id) => Game.defOf(t.game, t.game.cards[id]).faces[0].type,
    lands = library.filter((id) => /Land/.test(type(id))).slice(0, 2),
    over = library.slice(0, library.indexOf(lands[1])).filter((id) => id !== lands[0]);
  t.run(t.offer("Reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in any order."));
  assert.ok(lands.every((id) => t.game.seats[0].zones.battlefield.includes(id) && t.game.cards[id].tapped));
  assert.deepEqual(t.game.seats[0].zones.library.slice(t.game.seats[0].zones.library.length - over.length).sort(), [...over].sort());
  const none = table(),
    size = none.game.seats[0].zones.library.length;
  none.act({ type: "move", ids: [none.source], zone: "hand" });
  none.run(none.offer("Exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards. Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library."));
  assert.deepEqual([none.game.seats[0].zones.library.length, none.names()], [size, []]);
  const wait = table();
  const first = wait.game.seats[0].zones.library.find((id) => !/Land/.test(type(id)));
  wait.run(wait.offer("Exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost. Put the rest on the bottom of your library in a random order."));
  assert.deepEqual([wait.game.seats[0].zones.exile, wait.undone[0].says], [[first], "You may cast that card without paying its mana cost."]);
});

test("looking for a card goes by the condition that is said before it", () => {
  const text = "If you control a Giant, reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.",
    t = table();
  t.run(t.offer(text));
  assert.equal(hand(t), 0);
  t.put("Giant");
  t.run(t.offer(text));
  assert.equal(hand(t), 1);
});

test("energy paid is asked once, and what follows goes by how much it was", () => {
  const text = "You get {E}{E}{E}, then you may pay one or more {E}. If you do, draw that many cards.",
    energy = (t) => t.game.seats[0].counters.energy || 0,
    t = table();
  t.run(t.offer(text), ({ x, says }) => (assert.deepEqual([x, says], [true, "one or more {E}"]), 2));
  assert.deepEqual([energy(t), hand(t)], [1, 2]);
  const none = table();
  none.run(none.offer(text), 0);
  assert.deepEqual([energy(none), hand(none)], [3, 0]);
  const more = table();
  more.run(more.offer(text), 9);
  assert.ok(energy(more) >= 0);
});

test("experience counters are counted, and some of the counters are moved", () => {
  const t = table(),
    [bear, elf] = [t.put("Bear"), t.put("Elf")];
  t.run(t.offer("Draw a card for each experience counter you have."));
  assert.equal(hand(t), 0);
  t.act({ type: "player", kind: "experience", by: 2 });
  t.run(t.offer("Draw a card for each experience counter you have."));
  assert.equal(hand(t), 2);
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 3 });
  const text = "Move any number of +1/+1 counters from target creature onto a second target creature.",
    on = (id) => t.game.cards[id].counters["+1/+1"] || 0;
  t.run(t.offer(text), 2, [bear], [elf]);
  assert.deepEqual([on(bear), on(elf)], [1, 2]);
  t.run(t.offer(text), 0, [bear], [elf]);
  assert.deepEqual([on(bear), on(elf)], [1, 2]);
});

test("control that lasts while a permanent is there, every creature type, and attackers for each", () => {
  assert.deepEqual(does("gain control of target creature for as long as this creature remains on the battlefield.").does, [{ do: "control", on: { target: { types: [["Creature"]] }, side: "any", n: 1 }, until: "leaves" }]);
  assert.equal(does("gain control of target creature for as long as an Elf remains on the battlefield."), undefined);
  const t = table();
  t.put("Bear", "graveyard");
  t.put("Elf", "graveyard");
  t.run(t.offer(does("create a 2/2 green Wolf creature token that's tapped and attacking for each creature card in your graveyard.").does));
  assert.equal(t.names().filter((name) => name === "Wolf").length, 2);
});

test("a number below none stays below it, except where something is taken from a number", () => {
  const t = table(),
    giant = t.put("Giant");
  t.run(t.offer("Target creature gets -X/-X until end of turn."), 2, [giant]);
  assert.equal(t.size(giant), "3/3");
  const few = table();
  few.run(few.offer("If you have fewer than three cards in hand, draw cards equal to the difference."));
  assert.equal(hand(few), 3);
  few.put("Bear", "hand");
  few.run(few.offer("If you have fewer than three cards in hand, draw cards equal to the difference."));
  assert.equal(hand(few), 4);
});

test("a card put onto the battlefield attacking comes tapped, and that it attacks is told", () => {
  const read = (text) => Answers.read("Whenever this creature attacks, " + text, "Source", "Creature — Human")[0]?.does,
    told = "It enters tapped and attacking that opponent.",
    t = table(),
    [bear] = [t.put("Bear", "hand"), t.put("Elf", "hand")],
    does = read("you may put a creature card from your hand onto the battlefield tapped and attacking that opponent.");
  t.run(t.offer(does), [bear]);
  assert.ok(t.names().includes("Bear") && t.game.cards[bear].tapped);
  assert.deepEqual(t.undone.map(({ says }) => says), [told]);
  // With nothing put there is nothing to tell.
  const none = table();
  none.put("Bear", "library", "top");
  none.run(none.offer(read("look at the top three cards of your library. You may put a creature card from among them onto the battlefield tapped and attacking. Put the rest on the bottom of your library in any order.")), []);
  assert.deepEqual([none.names(), none.undone], [["Source"], []]);
  assert.equal(read("exile it. Return it to the battlefield under your control tapped and attacking at the beginning of the declare attackers step on your next turn."), undefined);
});

test("what a card has between quotes is told with its words, and one full stop", () => {
  const list = does('each player may create a tapped land token named Sanctum with "{T}: Add one mana of any color."').does;
  assert.deepEqual(list.map(({ says }) => says), ['Create a tapped land token named Sanctum with "{T}: Add one mana of any color."', 'Each other player may create a tapped land token named Sanctum with "{T}: Add one mana of any color."']);
});

test("the size of an X/X token that comes attacking is of the token, and not of what is told before it", () => {
  const t = table(),
    [answer] = Answers.read("Whenever this creature attacks, create a tapped and attacking X/X green Dinosaur creature token with trample, where X is the number of creatures you control.", "Source", "Creature — Human");
  t.put("Bear");
  t.run(t.offer(answer.does));
  assert.equal(t.size(t.game.seats[0].zones.battlefield.find((id) => Game.defOf(t.game, t.game.cards[id]).name === "Dinosaur")), "3/3");
});

test("the other target of an ability is not its own creature when what came before is of another kind", () => {
  const others = (text) => does(text).does.map(({ on }) => [on.other, on.apart]).at(-1);
  assert.deepEqual(others("attach up to one target Equipment to it. Then up to one other target creature gets +1/+0 until end of turn."), [true, undefined]);
  assert.deepEqual(others("tap target creature. Another target creature gets +1/+0 until end of turn."), [undefined, 0]);
});

/* ---- The seventh round of words ---- */

test("a process is repeated whole, for as long as the person wants or as many times as it says", () => {
  const text = "Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times.",
    t = table();
  for (const name of ["Giant", "Bear", "Elf"]) t.put(name, "library", "top");
  t.run(t.offer(text), ["yes"], []);
  assert.deepEqual([t.names("hand"), life(t)], [["Elf", "Bear"], 17]);
  const u = table(),
    bear = u.put("Bear");
  u.run({ ...u.offer("Exile any number of creatures you control, then return them to the battlefield under their owner's control. Then repeat this process X more times."), x: 2 }, [bear], [bear], [bear, u.source]);
  assert.equal(u.names().length, 2);
  const lands = table(),
    [once] = [Effects.spellOf("Draw a card. If you control two or more lands, repeat this process once.", "Tester", "Sorcery").does];
  lands.run(lands.offer(once));
  assert.equal(hand(lands), 1);
  lands.put("Plains");
  lands.put("Plains");
  lands.run(lands.offer(once));
  assert.equal(hand(lands), 3);
  // Without an end it is not known.
  assert.equal(spell("Draw a card. Repeat this process."), undefined);
});

test("the only opponent there is is the one that was chosen", () => {
  const t = table([], 1);
  t.run(t.offer("Choose target opponent. Target player draws two cards. That player loses 3 life."), ["you"]);
  assert.equal(hand(t), 2);
  const u = table([], 1);
  u.run(u.offer("Choose an opponent. You and that player each draw three cards."));
  assert.equal(hand(u), 3);
});

test("either of two kinds has each its own size", () => {
  const [{ on }] = spell("Destroy target land or creature with power 4 or greater."),
    t = table(),
    [bear, giant, plains] = ["Bear", "Giant", "Plains"].map((name) => t.put(name)),
    [ask] = Offers.asks(t.game, t.offer([{ do: "destroy", on }]));
  assert.deepEqual([...ask.ids].sort(), [giant, plains].sort());
  assert.ok(!ask.ids.includes(bear));
});

test("an enchanted, equipped or modified creature is known by what it wears", () => {
  const t = table([["Sword", "Artifact — Equipment", "Equip {1}"], ["Cloak", "Enchantment — Aura", "Enchant creature"]]),
    [bear, giant, elf] = ["Bear", "Giant", "Elf"].map((name) => t.put(name)),
    open = (text) => [...Offers.asks(t.game, t.offer(text))[0].ids].sort();
  t.act({ type: "attach", ids: [t.put("Sword")], to: bear });
  t.act({ type: "attach", ids: [t.put("Cloak")], to: giant });
  t.act({ type: "count", ids: [elf], kind: "+1/+1", by: 1 });
  assert.deepEqual(open("Tap target equipped creature."), [bear]);
  assert.deepEqual(open("Tap target enchanted creature."), [giant]);
  assert.deepEqual(open("Tap target modified creature."), [bear, giant, elf].sort());
});

test("two numbers are added up before anything is done with them", () => {
  const t = table();
  for (const [name, zone] of [["Bear", "graveyard"], ["Elf", "graveyard"], ["Giant", "battlefield"]]) t.put(name, zone);
  t.run(t.offer("You gain life equal to the number of creatures you control plus the number of creature cards in your graveyard."));
  assert.equal(life(t), 24);
});

test("half of it is rounded as the text says at the end", () => {
  const t = table();
  for (let n = 0; n < 3; n++) t.put("Plains", "hand");
  const does = spell("You lose half your life, then discard half the cards in your hand. Round down each time.");
  if (does) {
    const held = t.game.seats[0].zones.hand;
    t.run(t.offer(does), [held[0]]);
    assert.deepEqual([life(t), hand(t)], [10, 2]);
  }
  assert.ok(does);
});

test("what one controls is kept by who chooses it, and the others go", () => {
  const does = spell("Choose up to two creatures. Destroy the rest."),
    t = table(),
    [bear, giant] = ["Bear", "Giant"].map((name) => t.put(name));
  t.run(t.offer(does), [bear, t.source]);
  assert.deepEqual([t.names().sort(), t.names("graveyard")], [["Bear", "Source"], ["Giant"]]);
  assert.ok(giant);
});

test("a creature that connives X draws and discards as many, and grows for what is no land", () => {
  const t = table(),
    bear = t.put("Bear");
  t.put("Plains", "hand");
  for (const name of ["Giant", "Elf"]) t.put(name, "library", "top");
  const does = spell("Target creature you control connives X, where X is the number of creatures you control."),
    held = () => t.game.seats[0].zones.hand;
  t.run(t.offer(does), [bear], () => held().filter((id) => Game.defOf(t.game, t.game.cards[id]).name !== "Plains"));
  assert.deepEqual([t.game.cards[bear].counters, t.names("graveyard").length], [{ "+1/+1": 2 }, 2]);
});

test("an exiled card that was not cast is asked about, and the rest is for when it was not", () => {
  const does = spell("Exile the top card of your library. You may cast that card. If you don't, you gain 2 life."),
    yes = table(),
    no = table();
  yes.run(yes.offer(does), ["yes"]);
  no.run(no.offer(does), []);
  assert.deepEqual([life(yes), life(no), yes.names("exile").length], [20, 22, 1]);
});

test("one is discarded of those that were drawn, and the person knows which those are", () => {
  const [, { on }] = spell("Draw three cards, then discard one of them.");
  assert.deepEqual(on, { choose: { loose: ["drawn this way"] }, side: "mine", zone: "hand", n: 1 });
});

test("a cost with two ways is paid in either of them", () => {
  const presses = Effects.pressesOf?.("{3}, {T}, Sacrifice an artifact or discard a nonland card: Draw a card.", "Source", "Creature — Human") || [];
  assert.deepEqual(presses.map(({ cost }) => Object.keys(cost)), [["mana", "tap", "sacrifice"], ["mana", "tap", "discard"]]);
});

test("a spell that is only told still asks for its price, when that is more than mana", () => {
  const read = (text) => Effects.spellOf(text, "Tester", "Instant"),
    told = "Change the target of target spell with a single target.";
  assert.equal(read(told), null);
  assert.deepEqual(read("You may exile a blue card from your hand rather than pay this spell's mana cost.\n" + told).instead.cost, { exile: { choose: { color: ["U"] }, side: "mine", zone: "hand", n: 1 } });
  assert.equal(read("You may pay {1}{B} rather than pay this spell's mana cost.\n" + told), null);
});

test("what comes otherwise hangs from a condition that only tells", () => {
  const text = "If this spell was cast from your hand and you've cast another spell named Tester this game, you win the game. Otherwise, put Tester into its owner's library seventh from the top and you gain 7 life.",
    t = table();
  t.run(t.offer(text), []);
  assert.equal(life(t), 27);
  assert.equal(t.game.seats[0].zones.library.indexOf(t.source), 6);
});

test("one of each is not one of either", () => {
  assert.equal(spell("You may put a creature card and/or a land card from your hand onto the battlefield."), undefined);
  assert.deepEqual(spell("Sacrifice any number of artifacts and/or creatures.")[0].on.choose, { types: [["Artifact"], ["Creature"]] });
});

test("three times as much is twice as much besides", () => {
  const t = table(),
    bear = t.put("Bear");
  t.run(t.offer("Triple target creature's power and toughness until end of turn."), [bear]);
  assert.equal(t.size(bear), "6/6");
});

test("what is done again with a yes is asked for each time, and stops with a no", () => {
  const { does: list, may } = does("you may put a land card from your hand onto the battlefield tapped. If you do, draw a card and repeat this process."),
    t = table();
  assert.equal(may, undefined);
  const [plains, forest] = ["Plains", "Forest"].map((name) => t.put(name, "hand"));
  t.put("Bear", "library", "top");
  t.put("Elf", "library", "top");
  t.run(t.offer(list), [plains], [forest]);
  assert.deepEqual([t.names().sort(), t.names("hand").sort()], [["Forest", "Plains", "Source"], ["Bear", "Elf"]]);
  const u = table();
  u.put("Plains", "hand");
  u.run(u.offer(list), []);
  assert.deepEqual(u.names("hand"), ["Plains"]);
  // What one may pay for to do it again is not what it asks for.
  assert.equal(spell("Flip a coin. If you lose the flip, sacrifice a creature unless you pay {3} and repeat this process."), undefined);
});

test("what is prevented of a creature leaves it as the one that is meant", () => {
  const list = spell("Prevent all combat damage that would be dealt by target creature this turn. That creature gets +0/+X until end of turn, where X is its mana value.");
  assert.deepEqual(list.map((each) => each.do), ["fog", "pump"]);
  assert.deepEqual(list[1].on, { same: 0 });
  // What is prevented to the person is of no creature.
  const other = spell("Untap target creature. Prevent all combat damage that would be dealt to you this turn. It gets +0/+1 until end of turn.");
  assert.ok(!other || other.at(-1).on.same === 0);
});

test("two targets go back together, each of its own side", () => {
  assert.deepEqual(spell("Return target creature you control and target creature you don't control to their owners' hands.").map((each) => [each.do, each.on.side]), [["bounce", "mine"], ["bounce", "theirs"]]);
});

test("a card that is put away from the graveyard is used from there", () => {
  const [press] = Effects.pressesOf("{2}{G}: Put this card from your graveyard into your library third from the top.", "Source", "Creature — Human");
  assert.equal(press.zone, "graveyard");
  assert.deepEqual(press.does, [{ do: "send", n: 1, to: 2, on: "self" }]);
});

test("what is told of a creature that was only chosen if they did goes with that choice", () => {
  const list = does("you may discard a card. If you do, choose a creature. Whenever that creature deals combat damage to a player this turn, you draw two cards.").does;
  assert.deepEqual(list.map((each) => [each.do, each.hang]), [["discard", undefined], ["point", 0], ["hand", 0]]);
});

test("what is exiled with counters has them there", () => {
  const t = table();
  t.put("Bear", "graveyard");
  t.run(t.offer("Exile target card from your graveyard. Put a discovery counter on it."), t.find("Bear", "graveyard"));
  const [bear] = t.find("Bear", "exile");
  assert.deepEqual(t.game.cards[bear].counters, { discovery: 1 });
});
