"use strict";
// More of what spells and abilities do, played on a table: several creatures that deal damage at
// once, what was paid as a number, piles, and the cards that something exiled.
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
