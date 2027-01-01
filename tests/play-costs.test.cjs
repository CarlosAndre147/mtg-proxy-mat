"use strict";
// What there is to pay for spells and abilities, done at the table, and what the cards on it
// change for the others: the tokens and counters they add, the abilities, types and sizes they give.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Costs = require("../src/play/costs.js"),
  Game = require("../src/play/game.js"),
  Keywords = require("../src/play/keywords.js"),
  Offers = require("../src/play/offers.js");
require("../src/play/race.js");

const body = (size) => ({ power: size.split("/")[0], toughness: size.split("/")[1] });
/* A table with some cards of a library: [name, type, text, more]. `put` takes one of them from the
 * library to a zone, and `run` does what an offer says, with what was chosen by place. */
function table(list, { foes } = {}) {
  const defs = {},
    lines = [["Filler", "Artifact", "", {}, 20], ...list].map(([name, type_line, oracle_text = "", { size, ...more } = {}, n = 6]) => {
      const def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, cmc: 1, ...(size && body(size)), ...more } });
      defs[def.key] = def;
      return { def: def.key, n, zone: "library" };
    }),
    t = { game: Game.apply(Game.start({ defs, list: lines, tokens: [] }, { seed: 5, options: { hand: 0, draw: false } }), { type: "keep" }).game },
    kindOf = (each) => Offers.tokenFor(Offers.tokenOf(each));
  const nameOf = (id) => Game.defOf(t.game, t.game.cards[id]).name;
  Object.assign(t, {
    watch: Offers.watch(),
    act(action) {
      const before = t.game,
        { game, told } = Game.apply(before, action);
      t.game = game;
      t.offers = t.watch.acted(before, game, told, action, (t.at = (t.at || 0) + 1));
      return told;
    },
    put(name, zone = "battlefield", n = 1) {
      const ids = t.game.seats[0].zones.library.filter((id) => nameOf(id) === name).slice(0, n);
      t.act({ type: "move", ids, zone });
      return n === 1 ? ids[0] : ids;
    },
    cast(id, half) {
      t.act({ type: "move", ids: [id], zone: "stack", ...(half != null && { half }) });
      return id;
    },
    names: (zone = "battlefield") => t.game.seats[0].zones[zone].map(nameOf).sort(),
    size: (id) => Game.strengthOf(t.game, t.game.cards[id]).join("/"),
    // Each of the offers in turn, with what is chosen for it by the kind of question.
    run(offers, pick = () => null) {
      let left = [offers].flat();
      const undone = [];
      for (let i = 0; left.length && i < 20; i++) {
        const [first, ...others] = left,
          asked = Offers.asks(t.game, first),
          chosen = { ...first.chosen };
        for (const ask of asked) if (!ask.x) chosen[ask.i] = (pick(ask) || ask.ids).slice(0, ask.n);
        const did = Offers.answer(t.game, [{ ...first, ...(asked.length && { chosen }) }, ...others], kindOf);
        t.act(did.action);
        undone.push(...did.undone);
        left = did.rest;
      }
      assert.deepEqual(Game.problems(t.game), []);
      return undone;
    },
    presses: (id) => Costs.presses(t.game, id),
    press: (id, i = 0, says, pick) => t.run(Costs.press(t.game, id, t.presses(id)[i].press, says), pick),
  });
  if (foes) t.act({ type: "race", foes, life: 20, at: 1 });
  return t;
}
const BEAR = ["Bear", "Creature — Bear", "", { size: "2/2" }],
  ELF = ["Elf", "Creature — Elf", "", { size: "1/1" }],
  GIANT = ["Giant", "Creature — Giant", "", { size: "5/5" }],
  LAND = ["Swamp", "Basic Land — Swamp"];

/* ---- Spells ---- */

test("an additional cost is paid with what is chosen, and the spell knows what it was", () => {
  const t = table([BEAR, GIANT, ["Goods", "Instant", "As an additional cost to cast this spell, sacrifice a creature.\nYou gain life equal to the sacrificed creature's toughness."]]),
    giant = t.put("Giant");
  t.put("Bear");
  const id = t.cast(t.put("Goods", "hand"));
  assert.deepEqual(Costs.questions(t.game, id), []);
  t.run(Costs.resolve(t.game, id), () => [giant]);
  assert.equal(t.game.seats[0].life, 25);
  assert.deepEqual(t.names(), ["Bear"]);
  t.act(Costs.ends(t.game, id));
  assert.deepEqual(t.names("graveyard"), ["Giant", "Goods"]);
});

test("one of two prices is chosen by its words, and one that cannot be paid is told", () => {
  const t = table([BEAR, ["Demand", "Instant", "As an additional cost to cast this spell, sacrifice an artifact or discard a card.\nDraw two cards."]]);
  t.put("Bear", "hand");
  const id = t.cast(t.put("Demand", "hand")),
    [ask] = Costs.questions(t.game, id);
  assert.deepEqual(ask, { what: "price", list: [{ says: "Sacrifice an artifact", can: false }, { says: "Discard a card", can: true }] });
  t.run(Costs.resolve(t.game, id, { price: 1 }));
  assert.deepEqual(t.names("graveyard"), ["Bear"]);
  assert.equal(t.names("hand").length, 2);
});

test("what was paid for besides changes what the spell does", () => {
  const t = table([["Growth", "Sorcery", "Kicker {4}\nYou gain 3 life. If this spell was kicked, you gain 7 life instead."]]),
    id = t.cast(t.put("Growth", "hand")),
    [ask] = Costs.questions(t.game, id);
  assert.deepEqual(ask, { what: "ways", list: [{ way: "kicker", says: "Kicker {4}", can: true }] });
  t.run(Costs.resolve(t.game, id));
  assert.equal(t.game.seats[0].life, 23);
  t.run(Costs.resolve(t.game, id, { ways: ["kicker"] }));
  assert.equal(t.game.seats[0].life, 30);
});

test("overload is of each one, and buyback comes back to the hand", () => {
  const t = table([BEAR, ["Rise", "Sorcery", "Tap target creature.\nOverload {6}{U}"], ["Again", "Instant", "Buyback {3}\nYou gain 1 life."]]),
    bears = t.put("Bear", "battlefield", 3),
    rise = t.cast(t.put("Rise", "hand"));
  t.run(Costs.resolve(t.game, rise), ({ ids }) => ids.slice(0, 1));
  assert.equal(bears.filter((id) => t.game.cards[id].tapped).length, 1);
  t.run(Costs.resolve(t.game, rise, { ways: ["overload"] }));
  assert.equal(bears.filter((id) => t.game.cards[id].tapped).length, 3);
  const again = t.cast(t.put("Again", "hand"));
  assert.equal(Costs.ends(t.game, again).zone, "graveyard");
  assert.equal(Costs.ends(t.game, again, { ways: ["buyback"] }).zone, "hand");
});

test("storm is once more for each spell before it, with the price paid only once", () => {
  const t = table([["Tide", "Instant", "Storm\nYou gain 2 life."], ["Bolt", "Instant", "Draw a card."]]);
  for (let i = 0; i < 3; i++) t.cast(t.put("Bolt", "hand"));
  const id = t.cast(t.put("Tide", "hand")),
    offers = Costs.resolve(t.game, id);
  assert.deepEqual(offers.map(({ n }) => n), [1, 3]);
  t.run(offers);
  assert.equal(t.game.seats[0].life, 28);
});

test("a spell with modes says which are known, and one more is for who has a commander", () => {
  const t = table([["Will", "Instant", "Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• You gain 4 life.\n• Search for tomorrow."]]),
    id = t.cast(t.put("Will", "hand"));
  const [ask] = Costs.questions(t.game, id);
  assert.deepEqual([ask.least, ask.most], [1, 1]);
  assert.deepEqual(ask.list.map(({ known }) => known), [true, false]);
  assert.equal(Costs.resolve(t.game, id, { modes: [1] }), null);
  t.run(Costs.resolve(t.game, id, { modes: [0] }));
  assert.equal(t.game.seats[0].life, 24);
});

test("what is so now changes the spell", () => {
  const t = table([["Visions", "Instant", "Draw a card. If there are three or more cards in your graveyard, draw three cards instead."]]),
    id = t.cast(t.put("Visions", "hand"));
  t.run(Costs.resolve(t.game, id));
  assert.equal(t.names("hand").length, 1);
  t.put("Filler", "graveyard", 3);
  t.run(Costs.resolve(t.game, id));
  assert.equal(t.names("hand").length, 4);
});

test("a spell cast from the graveyard pays for that and goes to exile", () => {
  const t = table([BEAR, ["Rites", "Instant", "Draw a card.\nFlashback—Sacrifice a creature."]]),
    id = t.put("Rites", "graveyard");
  assert.equal(Costs.casts(t.game, id)[0].can, false);
  t.put("Bear");
  assert.equal(Costs.casts(t.game, id)[0].can, true);
  t.cast(id);
  t.run(Costs.resolve(t.game, id));
  t.act(Costs.ends(t.game, id));
  assert.deepEqual([t.names(), t.names("graveyard"), t.names("exile"), t.names("hand").length], [[], ["Bear"], ["Rites"], 1]);
});

test("a creature that escapes pays with the graveyard and comes with its counters", () => {
  const t = table([["Phoenix", "Creature — Phoenix", "Escape—{2}{R}{R}, Exile three other cards from your graveyard.\nThis creature escapes with a +1/+1 counter on it.", { size: "2/2" }]]),
    id = t.put("Phoenix", "graveyard");
  t.put("Filler", "graveyard", 2);
  assert.equal(Costs.casts(t.game, id)[0].can, false);
  t.put("Filler", "graveyard");
  t.run(Costs.casts(t.game, id)[0].offer);
  assert.equal(t.size(id), "3/3");
  assert.equal(t.names("exile").length, 3);
});

test("a spell on the stack is countered, but not one that cannot be nor one that is paid for", () => {
  const t = table([
      BEAR,
      ["No", "Instant", "Counter target spell."],
      ["Tax", "Instant", "Counter target spell unless its controller pays {3}."],
      ["Exile", "Instant", "Counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard."],
      ["Sure", "Sorcery", "This spell can't be countered.\nDraw a card."],
      ["Plain", "Sorcery", "Draw a card."],
    ]),
    [sure, plain] = ["Sure", "Plain"].map((name) => t.cast(t.put(name, "hand"))),
    no = t.cast(t.put("No", "hand")),
    zone = (id) => Game.whereIs(t.game, id).zone;
  t.run(Costs.resolve(t.game, no), ({ ids }) => (assert.deepEqual(new Set(ids), new Set([sure, plain])), [sure]));
  assert.equal(zone(sure), "stack");
  t.act({ type: "move", ids: [no], zone: "graveyard" });
  const tax = t.cast(t.put("Tax", "hand"));
  assert.equal(t.run(Costs.resolve(t.game, tax), () => [plain]).length, 1);
  assert.equal(zone(plain), "stack");
  const exile = t.cast(t.put("Exile", "hand"));
  t.run(Costs.resolve(t.game, exile), () => [plain]);
  assert.equal(zone(plain), "exile");
});

/* ---- Abilities ---- */

test("an ability is only for whom can pay for it, and once is once", () => {
  const t = table([
    BEAR,
    ["Altar", "Artifact", "{T}, Sacrifice a creature: Draw a card.\nRemove two charge counters from this artifact: You gain 1 life. Activate only once each turn."],
  ]);
  const id = t.put("Altar");
  assert.deepEqual(t.presses(id).map(({ can }) => can), [false, false]);
  t.put("Bear");
  t.act({ type: "count", ids: [id], kind: "charge", by: 5 });
  assert.deepEqual(t.presses(id).map(({ can }) => can), [true, true]);
  t.press(id, 1);
  assert.deepEqual([t.game.seats[0].life, t.game.cards[id].counters.charge], [21, 3]);
  assert.deepEqual([t.presses(id)[1].can, t.presses(id)[1].used], [false, true]);
  t.press(id, 0);
  assert.deepEqual([t.names(), t.game.cards[id].tapped, t.names("hand").length], [["Altar"], true, 1]);
  t.act({ type: "turn" });
  assert.equal(t.presses(id)[1].can, true);
});

test("cycling is from the hand, and a kind of cycling looks for that kind", () => {
  const t = table([LAND, ["Rider", "Creature — Human", "Swampcycling {1}\nCycling {2}", { size: "1/1" }]]),
    ids = t.put("Rider", "hand", 2);
  assert.equal(t.presses(t.put("Rider")).length, 0);
  t.press(ids[0], 0, {}, ({ ids }) => ids.slice(0, 1));
  assert.deepEqual([t.names("hand"), t.names("graveyard")], [["Rider", "Swamp"], ["Rider"]]);
  t.press(ids[1], 1);
  assert.equal(t.names("graveyard").length, 2);
  assert.equal(t.names("hand").length, 2);
});

test("a class goes from level to level, and gives what each one says", () => {
  const t = table([BEAR, ["Order", "Enchantment — Class", "Creatures you control get +1/+1.\n{1}: Level 2\nCreatures you control have flying.\n{2}: Level 3\nCreatures you control get +1/+1."]]),
    [bear, id] = [t.put("Bear"), t.put("Order")];
  assert.equal(t.size(bear), "3/3");
  assert.deepEqual(t.presses(id).map(({ can }) => can), [true, false]);
  t.press(id, 0);
  assert.ok(Keywords.on(t.game, bear, Game).has("flying"));
  assert.deepEqual(t.presses(id).map(({ can }) => can), [false, true]);
  assert.equal(t.size(bear), "3/3");
  t.press(id, 1);
  assert.equal(t.size(bear), "4/4");
  assert.deepEqual(t.presses(id).map(({ can }) => can), [false, false]);
});

test("a creature with levels has the size and the words of the one it is at", () => {
  const t = table([["Student", "Creature — Human", "Level up {1}\nLEVEL 1-2\n3/3\nFirst strike\nLEVEL 3+\n5/5\nFlying", { size: "1/1" }]]),
    id = t.put("Student"),
    words = () => [...Keywords.on(t.game, id, Game)];
  assert.deepEqual([t.size(id), words()], ["1/1", []]);
  t.press(id);
  assert.deepEqual([t.size(id), words()], ["3/3", ["first strike"]]);
  t.press(id), t.press(id);
  assert.deepEqual([t.size(id), words()], ["5/5", ["flying"]]);
});

test("a spacecraft is charged with the power of who is tapped, and is a creature by then", () => {
  const t = table([GIANT, ["Ship", "Artifact — Spacecraft", "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 8+.)\nSTATION 8+\nFlying", { size: "6/6" }]]),
    ship = t.put("Ship"),
    giants = t.put("Giant", "battlefield", 2),
    isOne = () => Game.isCreature(t.game, t.game.cards[ship]);
  t.press(ship, 0, {}, () => [giants[0]]);
  assert.deepEqual([t.game.cards[ship].counters.charge, isOne(), t.game.cards[giants[0]].tapped], [5, false, true]);
  t.press(ship, 0, {}, () => [giants[1]]);
  assert.deepEqual([isOne(), Keywords.on(t.game, ship, Game).has("flying")], [true, true]);
});

test("a vehicle needs enough power, counted together", () => {
  const t = table([ELF, ["Cart", "Artifact — Vehicle", "Crew 2", { size: "4/4" }]]),
    id = t.put("Cart");
  t.put("Elf");
  assert.equal(Costs.canPay(t.game, id, Cards.define({ card: { name: "x", id: "x", type_line: "Artifact — Vehicle", oracle_text: "Crew 2" } }).faces[0].presses[0].cost), false);
  t.put("Elf");
  assert.equal(Costs.canPay(t.game, id, Cards.define({ card: { name: "x", id: "x", type_line: "Artifact — Vehicle", oracle_text: "Crew 2" } }).faces[0].presses[0].cost), true);
});

test("an ability that asks for something waits for it, and costs less for what it counts", () => {
  const t = table([
      ELF,
      ["Post", "Artifact", "{T}: Draw a card. Activate only if you control two or more Elves."],
      ["Hall", "Artifact", "{4}: You gain 1 life. This ability costs {1} less to activate for each Elf you control."],
    ]),
    [post, hall] = [t.put("Post"), t.put("Hall")];
  assert.deepEqual([t.presses(post)[0].can, t.presses(hall)[0].less], [false, undefined]);
  t.put("Elf", "battlefield", 2);
  assert.deepEqual([t.presses(post)[0].can, t.presses(hall)[0].less], [true, 2]);
});

/* ---- What others on the table change ---- */

test("twice the tokens and one more counter, and both at once", () => {
  const t = table([
      ["Season", "Enchantment", "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.\nIf an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead."],
      ["Scales", "Enchantment", "If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead."],
      ["Horn", "Artifact", "{T}: Create a 1/1 green Elf creature token.\n{1}: Put a +1/+1 counter on target creature."],
      ["Hydra", "Creature — Hydra", "This creature enters with two +1/+1 counters on it.", { size: "0/0" }],
    ]),
    horn = t.put("Horn");
  t.put("Season");
  t.press(horn, 0);
  assert.equal(t.names().filter((name) => name === "Elf").length, 2);
  t.put("Scales");
  const target = t.game.seats[0].zones.battlefield.find((id) => t.game.cards[id].token);
  t.press(horn, 1, {}, () => [target]);
  assert.equal(t.game.cards[target].counters["+1/+1"], 4);
  const [first, second] = t.put("Hydra", "battlefield", 2);
  assert.deepEqual([first, second].map((id) => t.game.cards[id].counters["+1/+1"]), [6, 6]);
  // One that was saved before this has every step made again as it was.
  t.game = { ...t.game, reads: 5 };
  const older = t.put("Hydra");
  assert.equal(t.game.cards[older].counters["+1/+1"], 2);
});

test("a trigger comes once more for each that says so", () => {
  const t = table([
    ["Double", "Artifact", "If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."],
    ["Guide", "Creature — Human", "When this creature enters, draw a card.", { size: "1/1" }],
  ]);
  t.put("Guide");
  assert.deepEqual(t.offers.map(({ n }) => n), [1]);
  t.put("Double");
  t.put("Guide");
  assert.deepEqual(t.offers.map(({ n }) => n), [2]);
});

test("a land gives more with what is on it, and hurts only for the colors that hurt", () => {
  const t = table([
      LAND,
      ["Growth", "Enchantment — Aura", "Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}."],
      ["Mirari", "Enchantment", "Whenever you tap a land for mana, add one mana of any type that land produced."],
      ["Shore", "Land", "{T}: Add {C}.\n{T}: Add {W} or {U}. This land deals 1 damage to you."],
    ]),
    [land, growth, shore] = [t.put("Swamp"), t.put("Growth"), t.put("Shore")];
  t.act({ type: "attach", ids: [growth], to: land });
  assert.deepEqual(Costs.makes(t.game, [land]), ["BG"]);
  t.put("Mirari");
  assert.deepEqual(Costs.makes(t.game, [land]), ["BBG"]);
  assert.deepEqual(Costs.makes(t.game, [shore]).map((mana) => [mana, Costs.pain(t.game, [shore], mana)]), [["CC", 0], ["WW", 1], ["UU", 1]]);
});

test("an ability in quotes is as one of the card that gets it", () => {
  const t = table([
      BEAR,
      ["Drum", "Artifact — Equipment", 'Equipped creature has "{T}: You gain 1 life" and "Whenever this creature deals combat damage to a player, draw a card."\nEquip {1}'],
      ["Chorus", "Enchantment", 'Creatures you control have "When this creature enters, you gain 2 life."'],
    ]),
    [bear, drum] = [t.put("Bear"), t.put("Drum")];
  assert.equal(t.presses(bear).length, 0);
  t.press(drum, 0, {}, () => [bear]);
  assert.equal(t.game.cards[drum].on, bear);
  t.act({ type: "settle", ids: [bear] });
  t.press(bear, 0);
  assert.equal(t.game.seats[0].life, 21);
  t.put("Chorus");
  t.put("Bear");
  assert.equal(t.offers.length, 1);
  t.run(t.offers);
  assert.equal(t.game.seats[0].life, 23);
});

test("types that are given count for whoever asks for them", () => {
  const t = table([
      LAND,
      BEAR,
      ["Urborg", "Legendary Land", "Each land is a Swamp in addition to its other land types."],
      ["Waste", "Land", "{T}: Add {C}."],
      ["Lord", "Creature — Elf", "Other Elves you control get +1/+1.", { size: "1/1" }],
      ["Nexus", "Artifact", "Creatures you control are every creature type."],
      ["Post", "Artifact", "{T}: You gain 1 life for each Swamp you control."],
    ]),
    [bear, waste, post] = [t.put("Bear"), t.put("Waste"), t.put("Post")];
  t.put("Lord");
  assert.equal(t.size(bear), "2/2");
  t.put("Nexus");
  assert.equal(t.size(bear), "3/3");
  assert.deepEqual(Costs.makes(t.game, [waste]), ["C"]);
  t.put("Urborg");
  assert.deepEqual(Costs.makes(t.game, [waste]), ["C", "B"]);
  t.press(post);
  assert.equal(t.game.seats[0].life, 22);
});

test("a size in place of the printed one, and what is a creature because of another", () => {
  const t = table([
      GIANT,
      ["Song", "Enchantment — Aura", "Enchant creature\nEnchanted creature loses all abilities and is a green Elk creature with base power and toughness 3/3."],
      ["Soul", "Enchantment — Aura", "Enchant artifact\nEnchanted artifact is a creature with base power and toughness 5/5 in addition to its other types."],
      ["Lord", "Creature — Giant", "Other Giants you control get +1/+1.", { size: "1/1" }],
      ["God", "Legendary Enchantment Creature — God", "Indestructible\nAs long as your devotion to green is less than five, God isn't a creature.", { size: "7/7" }],
      ["Pip", "Enchantment", "", { mana_cost: "{G}{G}{G}{G}{G}" }],
    ]),
    [giant, song, soul, filler, god] = ["Giant", "Song", "Soul", "Filler", "God"].map((name) => t.put(name));
  t.act({ type: "attach", ids: [song], to: giant });
  t.act({ type: "attach", ids: [soul], to: filler });
  assert.deepEqual([t.size(giant), t.size(filler)], ["3/3", "5/5"]);
  // It is no Giant any more.
  t.put("Lord");
  assert.equal(t.size(giant), "3/3");
  assert.deepEqual([filler, god].map((id) => Game.isCreature(t.game, t.game.cards[id])), [true, false]);
  t.put("Pip");
  assert.equal(Game.isCreature(t.game, t.game.cards[god]), true);
  assert.equal(Game.isCreature({ ...t.game, reads: 5 }, t.game.cards[filler]), false);
});

test("what the cards change for the player is told", () => {
  const t = table([
    BEAR,
    ["Oracle", "Creature — Elf", "You may play an additional land on each of your turns.", { size: "1/1" }],
    ["Spire", "Artifact", "You have no maximum hand size."],
    ["Medal", "Artifact", "Creature spells you cast cost {1} less to cast."],
  ]);
  assert.deepEqual([Costs.landsAllowed(t.game), Costs.handLimit(t.game)], [1, 7]);
  for (const name of ["Oracle", "Spire", "Medal"]) t.put(name);
  assert.deepEqual([Costs.landsAllowed(t.game), Costs.handLimit(t.game)], [2, Infinity]);
  assert.deepEqual(Costs.priced(t.game, t.put("Bear", "hand")), { less: 1, more: 0 });
});

/* ---- Cards with more than one spell, and odd prices ---- */

const halves = (layout, ...list) => ({ layout, card_faces: list.map(([name, type_line, mana_cost, oracle_text, size]) => ({ name, type_line, mana_cost, oracle_text, ...(size && body(size)) })) });

test("a split card asks which part it is, and two are one when they are fused", () => {
  const t = table([
      ["Pair", "Instant // Instant", "", halves("split", ["Boon", "Instant", "{1}", "You gain 3 life.\nFuse"], ["Study", "Instant", "{2}", "Draw two cards.\nFuse"])],
      ["Late", "Instant // Sorcery", "", halves("split", ["Now", "Instant", "{1}", "You gain 1 life."], ["Then", "Sorcery", "{2}", "Aftermath\nDraw a card."])],
    ]),
    id = t.cast(t.put("Pair", "hand")),
    [ask] = Costs.questions(t.game, id);
  assert.deepEqual([ask.what, ask.list.map(({ says, half, known }) => [says, half, known])], ["half", [["Boon", 0, true], ["Study", 1, true], ["Boon // Study", "both", true]]]);
  assert.equal(Costs.resolve(t.game, id), null);
  t.run(Costs.resolve(t.game, id, { half: 1 }));
  assert.deepEqual([t.game.seats[0].life, t.names("hand").length], [20, 2]);
  t.run(Costs.resolve(t.game, id, { half: "both" }));
  assert.deepEqual([t.game.seats[0].life, t.names("hand").length], [23, 4]);
  // Aftermath is all that there is in the graveyard, and nothing of it before.
  const late = t.cast(t.put("Late", "hand"));
  assert.deepEqual([Costs.questions(t.game, late), Costs.casts(t.game, late)], [[], []]);
  t.run(Costs.resolve(t.game, late));
  assert.equal(t.game.seats[0].life, 24);
  t.act(Costs.ends(t.game, late));
  assert.equal(Costs.casts(t.game, late).length, 1);
  t.cast(late);
  t.run(Costs.resolve(t.game, late));
  assert.deepEqual([t.game.seats[0].life, t.names("hand").length, Costs.ends(t.game, late).zone], [24, 5, "exile"]);
});

test("an adventure waits in exile, an omen goes to the library, and a prepared one stays", () => {
  const two = (layout, type, text) => halves(layout, ["Who", "Creature — Elf", "{G}", "", "1/1"], ["Trip", type, "{1}", text]),
    t = table([
      ["Quest", "Creature — Elf", "", two("adventure", "Sorcery — Adventure", "You gain 2 life. (Then exile this card.)")],
      ["Sign", "Creature — Elf", "", two("adventure", "Sorcery — Omen", "You gain 4 life. (Then shuffle this card into its owner's library.)")],
      ["Ready", "Creature — Elf", "", two("prepare", "Sorcery", "You gain 8 life.")],
    ]),
    [quest, sign] = ["Quest", "Sign"].map((name) => t.cast(t.put(name, "hand"), 0)),
    whole = t.cast(t.put("Quest", "hand")),
    ready = t.put("Ready"),
    zone = (id) => Game.whereIs(t.game, id).zone;
  for (const id of [quest, sign]) {
    t.run(Costs.resolve(t.game, id));
    t.act(Costs.ends(t.game, id));
  }
  assert.deepEqual([t.game.seats[0].life, zone(quest), zone(sign)], [26, "exile", "library"]);
  // The creature itself is not its adventure, and what is on the stack has the name of what was cast.
  assert.deepEqual([Costs.nameOf(t.game, whole), Costs.resolve(t.game, whole), Costs.ends(t.game, whole).zone], ["Quest", null, "battlefield"]);
  t.press(ready);
  assert.deepEqual([t.game.seats[0].life, zone(ready)], [34, "battlefield"]);
});

test("a card at random is taken by the table, and a counter that weakens is a price", () => {
  const t = table([
      BEAR,
      ["Storm", "Enchantment", "Discard a card at random: You gain 1 life."],
      ["Ember", "Artifact", "{T}, Blight 1: Draw a card."],
    ]),
    [storm, ember] = [t.put("Storm"), t.put("Ember")];
  assert.deepEqual([t.presses(storm)[0].can, t.presses(ember)[0].can], [false, false]);
  const bear = t.put("Bear");
  t.put("Filler", "hand", 3);
  t.press(storm);
  assert.deepEqual([t.names("hand").length, t.names("graveyard").length, t.game.seats[0].life], [2, 1, 21]);
  t.press(ember, 0, {}, () => [bear]);
  assert.equal(t.size(bear), "1/1");
});

test("a size that is instead of the one before does not add to it", () => {
  const t = table([BEAR, ["Blade", "Artifact — Equipment", "Equipped creature gets +1/+0. It gets +3/+1 instead as long as you control three or more artifacts.\nEquip {1}"]]),
    [bear, blade] = [t.put("Bear"), t.put("Blade")];
  t.act({ type: "attach", ids: [blade], to: bear });
  assert.equal(t.size(bear), "3/2");
  t.put("Filler", "battlefield", 2);
  assert.equal(t.size(bear), "5/3");
});

test("words that only some of them have are not of all", () => {
  const t = table([BEAR, ["Zombie", "Creature — Zombie", "", { size: "2/2" }], ["Wings", "Enchantment", "Creatures you control that are Zombies get +1/+1 and have flying."]]),
    [bear, zombie] = [t.put("Bear"), t.put("Zombie")];
  t.put("Wings");
  assert.deepEqual([bear, zombie].map((id) => Keywords.on(t.game, id, Game).has("flying")), [false, true]);
  assert.deepEqual([bear, zombie].map(t.size), ["2/2", "3/3"]);
});

test("what untaps with the others untaps in the turn of the horde", () => {
  const { DECK } = require("./helpers/horde-table.cjs"),
    t = table([BEAR, ["Muse", "Creature — Spirit", "Untap all permanents you control during each other player's untap step.", { size: "3/3" }], ["Held", "Artifact", ""]]),
    [bear, held] = [t.put("Bear"), t.put("Held")];
  t.act({ type: "horde", do: "sit", deck: DECK });
  t.act({ type: "tap", ids: [bear, held] });
  t.put("Muse");
  t.act({ type: "horde", do: "wake" });
  assert.deepEqual([bear, held].map((id) => t.game.cards[id].tapped), [false, false]);
});

test("what goes to a graveyard goes to another place while something says so", () => {
  const t = table([
      BEAR,
      ["Peace", "Enchantment", "If a card or token would be put into a graveyard from anywhere, exile it instead."],
      ["Colossus", "Artifact Creature — Golem", "If this creature would be put into a graveyard from anywhere, reveal this creature and shuffle it into its owner's library instead.", { size: "11/11" }, 1],
      ["Bringer", "Creature — Demon", "When this creature or another creature dies, you gain 1 life.", { size: "1/1" }],
      ["Ban", "Artifact", "Players can't gain life."],
      ["Cup", "Artifact", "{T}: You gain 3 life."],
    ]),
    colossus = t.put("Colossus"),
    [first, second] = t.put("Bear", "battlefield", 2),
    zone = (id) => Game.whereIs(t.game, id).zone;
  t.put("Bringer");
  t.act({ type: "move", ids: [colossus], zone: "graveyard" });
  assert.equal(zone(colossus), "library");
  t.act({ type: "move", ids: [first], zone: "graveyard" });
  assert.deepEqual([zone(first), t.offers.length], ["graveyard", 1]);
  const peace = t.put("Peace");
  t.act({ type: "move", ids: [second], zone: "graveyard" });
  assert.deepEqual([zone(second), t.offers.length], ["exile", 0]);
  t.act({ type: "move", ids: [peace], zone: "graveyard" });
  assert.equal(zone(peace), "exile");
  t.put("Ban");
  const cup = t.put("Cup");
  t.press(cup);
  assert.equal(t.game.seats[0].life, 20);
  // A game that was saved before goes on as it was.
  t.game = { ...t.game, reads: 5 };
  t.act({ type: "move", ids: [t.put("Colossus")].filter(Boolean).concat(colossus), zone: "graveyard" });
  assert.equal(zone(colossus), "graveyard");
});

test("a banner counts the creatures of the type that is chosen for it as it comes", () => {
  const t = table([
    BEAR,
    ELF,
    ["Banner", "Artifact", "As this artifact enters, choose a creature type. This artifact enters with a fellowship counter on it for each creature you control of the chosen type.\nCreatures you control of the chosen type get +1/+1 for each fellowship counter on this artifact."],
  ]);
  const [bear] = t.put("Bear", "battlefield", 2),
    elf = t.put("Elf"),
    banner = t.put("Banner");
  t.act({ type: "choose", ids: [banner], what: "type", value: "Bear" });
  assert.equal(t.game.cards[banner].counters.fellowship, 2);
  assert.deepEqual([t.size(bear), t.size(elf)], ["4/4", "1/1"]);
});

test("what is made into a land is no creature, and has only what that land has", () => {
  const t = table([
      ["Rock", "Artifact Creature — Golem", "{T}: You gain 1 life.", { size: "3/3" }],
      ["Song", "Enchantment — Aura", "Enchant permanent\nEnchanted permanent is a colorless Forest land."],
      ["Sea", "Enchantment — Aura", "Enchant land\nEnchanted land is an Island."],
      ["Post", "Artifact", "{T}: You gain 1 life for each Swamp you control."],
      ["Tomb", "Land — Swamp", ""],
    ]),
    [rock, song, sea, post, tomb] = ["Rock", "Song", "Sea", "Post", "Tomb"].map((name) => t.put(name));
  t.act({ type: "attach", ids: [song], to: rock });
  assert.deepEqual([Game.isCreature(t.game, t.game.cards[rock]), t.presses(rock).length, Costs.makes(t.game, [rock])], [false, 0, ["G"]]);
  t.act({ type: "attach", ids: [sea], to: tomb });
  assert.deepEqual(Costs.makes(t.game, [tomb]), ["U"]);
  t.press(post);
  assert.equal(t.game.seats[0].life, 20);
});

test("what hears of a card that was cycled hears of it, and not of one that was only discarded", () => {
  const t = table([["Rider", "Creature — Human", "Cycling {2}", { size: "1/1" }], ["Shrine", "Enchantment", "Whenever you cycle a card, you gain 1 life."], ["Pit", "Artifact", "Discard a card: Draw a card."]]);
  t.put("Shrine");
  const pit = t.put("Pit"),
    [one, two] = t.put("Rider", "hand", 2);
  t.press(one);
  t.run(t.offers || []);
  assert.equal(t.game.seats[0].life, 21);
  t.press(pit, 0, {}, () => [two]);
  t.run(t.offers || []);
  assert.equal(t.game.seats[0].life, 21);
});

test("the tokens that come attacking are in the attack that brought them, and are not sent", () => {
  const t = table([["Hero", "Creature — Knight", "Battle cry\nWhenever this creature attacks, create two 1/1 white Soldier creature tokens that are tapped and attacking.", { size: "3/4" }]], { foes: 1 }),
    hero = t.put("Hero"),
    offers = t.watch.attacking({ 0: [hero] }, t.game, t.at);
  assert.deepEqual(offers.map(({ coming, does }) => [coming, does.at(-1).do]), [[true, "create"], [true, "pump"]]);
  const { action, undone } = Offers.answer(t.game, offers, (each) => Offers.tokenFor(Offers.tokenOf(each)));
  assert.deepEqual(undone, []);
  const { ids, attacking } = t.act(action).find(({ what }) => what === "create");
  assert.deepEqual([ids.length, attacking], [2, hero]);
  t.act({ type: "attack", at: { 0: [hero] }, also: { 0: ids } });
  // Three of its own, and one each with the one more of the battle cry.
  assert.equal(t.game.race.foes[0].life, 13);
  assert.deepEqual([t.offers, t.watch.byHand(), t.game.past.attacked], [[], [], [hero]]);
});

test("a keyword that stands for something later does it, and one that is not understood is told", () => {
  const Answers = require("../src/play/answers.js"),
    read = (text) => Answers.split(text, "Zed", "Creature — Human");
  const t = table([["Monk", "Creature — Monk", "Flying, prowess", { size: "1/1" }], ["Spark", "Instant", "Draw a card."], ["Ghost", "Creature — Spirit", "Afterlife 1", { size: "1/1" }]]),
    monk = t.put("Monk");
  t.cast(t.put("Spark", "hand"));
  t.run(t.offers);
  assert.equal(t.size(monk), "2/2");
  const ghost = t.put("Ghost");
  t.act({ type: "move", ids: [ghost], zone: "graveyard" });
  t.run(t.offers);
  assert.ok(t.names().includes("Spirit"));
  assert.deepEqual(read("Evolve").answers[0].if, { outgrown: true });
  assert.deepEqual(read("Ingest").answers, []);
  assert.match(read("Ingest").hand[0].says, /exiles the top card/);
  assert.match(read("Cumulative upkeep—Pay 1 life.").hand[0].says, /unless you pay 1 life for each/);
  assert.match(read("Trample\nAnnihilator 2").says[0], /sacrifices two permanents/);
  assert.deepEqual(read("Flying, trample"), { answers: [], says: [], hand: [], fires: [] });
});

test("a counter of whichever kind is taken away as a cost, when there is only one kind", () => {
  const t = table([BEAR, ["Drain", "Artifact", "Remove a counter from a permanent you control: Draw a card."]]),
    bear = t.put("Bear"),
    drain = t.put("Drain");
  assert.equal(t.presses(drain)[0].can, false);
  t.act({ type: "count", ids: [bear], kind: "charge", by: 2 });
  t.press(drain);
  assert.deepEqual([t.game.cards[bear].counters, t.names("hand").length], [{ charge: 1 }, 1]);
});

test("overload is of each one also when the text begins with the target", () => {
  const t = table([BEAR, ["Skin", "Instant", "Target creature you control gets +1/+1 until end of turn.\nOverload {1}{U}"]]),
    bears = t.put("Bear", "battlefield", 2),
    id = t.cast(t.put("Skin", "hand"));
  t.run(Costs.resolve(t.game, id, { ways: ["overload"] }));
  assert.deepEqual(bears.map(t.size), ["3/3", "3/3"]);
});

test("cleave is the same text without the words in brackets", () => {
  const t = table([BEAR, ELF, ["Cut", "Instant", "Cleave {5}{W}\nDestroy target [green] creature."]].map((each) => (each === ELF ? ["Elf", "Creature — Elf", "", { size: "1/1", colors: ["G"], mana_cost: "{G}" }] : each))),
    bear = t.put("Bear"),
    elf = t.put("Elf"),
    id = t.cast(t.put("Cut", "hand")),
    whom = (says) => Offers.asks(t.game, Costs.resolve(t.game, id, says)[0])[0].ids;
  assert.deepEqual(whom(), [elf]);
  assert.deepEqual(whom({ ways: ["cleave"] }).sort(), [bear, elf].sort());
});

test("two things are sacrificed, and the same one is not both of them", () => {
  const t = table([BEAR, LAND, ["Grave", "Artifact", "Sacrifice a creature and a Swamp: Draw a card."], ["Pair", "Artifact", "Sacrifice this artifact and an artifact: Draw a card."]]),
    grave = t.put("Grave");
  t.put("Bear");
  assert.equal(t.presses(grave)[0].can, false);
  t.put("Swamp");
  t.press(grave);
  assert.deepEqual([t.names(), t.names("graveyard"), t.names("hand").length], [["Grave"], ["Bear", "Swamp"], 1]);
  const pair = t.put("Pair");
  assert.equal(t.presses(pair)[0].can, true);
  t.act({ type: "move", ids: [grave], zone: "graveyard" });
  assert.equal(t.presses(pair)[0].can, false);
});

test("teamwork taps creatures with enough power between them, and changes what the spell does", () => {
  const t = table([BEAR, ["Rally", "Sorcery", "Teamwork 3\nYou gain 1 life. If this spell was cast using teamwork, draw a card."]]),
    bears = t.put("Bear", "battlefield", 1),
    id = t.cast(t.put("Rally", "hand"));
  assert.equal(Costs.questions(t.game, id)[0].list[0].can, false);
  const more = t.put("Bear");
  assert.deepEqual(Costs.questions(t.game, id)[0].list[0], { way: "teamwork", says: "Teamwork 3", can: true });
  t.run(Costs.resolve(t.game, id, { ways: ["teamwork"] }));
  assert.deepEqual([[bears, more].map((each) => t.game.cards[each].tapped), t.game.seats[0].life, t.names("hand").length], [[true, true], 21, 1]);
});

test("a land that becomes a creature with an ability in quotes tells the ability", () => {
  const t = table([["Ravine", "Land", '{2}{R}{G}: Until end of turn, this land becomes a 3/3 red and green Elemental creature with "Whenever this creature attacks, put a +1/+1 counter on it." It\'s still a land.']]),
    id = t.put("Ravine");
  const undone = t.press(id);
  assert.equal(t.size(id), "3/3");
  assert.match(JSON.stringify(undone), /It gains .*Whenever this creature attacks.* until end of turn/);
});

test("what is said in the next line in place of the one before is one thing with it", () => {
  const read = (text) => Cards.define({ card: { id: "Tester", name: "Tester", layout: "normal", type_line: "Instant", oracle_text: text, cmc: 1 } }).faces[0].spell;
  // The spell itself deals the damage, and only the number is another.
  const blast = read("Tester deals 2 damage to any target.\nMetalcraft — Tester deals 4 damage instead if you control three or more artifacts.");
  assert.deepEqual(blast.does.map((each) => [each.do, each.n]), [["point", undefined], ["damage", 2], ["damage", 4]]);
  // One that may be paid for, and then may not.
  const denial = read("Counter target noncreature spell unless its controller pays {1}.\nFerocious — If you control a creature with power 4 or greater, counter that spell instead.");
  assert.deepEqual([denial.does[0].unless, denial.so.does[0].unless], ["{1}", undefined]);
  assert.equal(read("Counter target spell unless its controller pays {2}. If you control a Bird, counter that spell unless its controller pays {4} instead.").so.does[0].unless, "{4}");
  assert.equal(read("Copy target instant or sorcery spell. If this spell was cast from a graveyard, copy that spell twice instead. You may choose new targets for the copies.").so.does[0].n, 2);
  const slip = read("Destroy target creature if it has mana value 2 or less.\nRevolt — Destroy that creature if it has mana value 4 or less instead if a permanent left the battlefield under your control this turn.");
  assert.deepEqual([slip.so.if, slip.so.does[0].says], ["left", "Destroy target creature if it has mana value 4 or less."]);
  // "Instead" of a line that does another thing is not known.
  assert.equal(read("Draw a card.\nThreshold — That creature gets -13/-13 until end of turn instead if there are seven or more cards in your graveyard."), undefined);
});

test("a spell that was cast from the graveyard does more", () => {
  const t = table([["Omen", "Sorcery", "Create a 1/1 white Human creature token. If this spell was cast from a graveyard, create three of those tokens instead.\nFlashback {W}"]]),
    humans = () => t.names().filter((name) => name === "Human").length,
    id = t.put("Omen", "hand");
  t.cast(id);
  t.run(Costs.resolve(t.game, id));
  assert.equal(humans(), 1);
  t.act({ type: "move", ids: [id], zone: "graveyard" });
  t.cast(id);
  t.run(Costs.resolve(t.game, id));
  assert.equal(humans(), 4);
});

test("all the others are the ones that the spell did not make or point at", () => {
  const t = table([
    ["Coup", "Sorcery", "Create X 1/1 white Soldier creature tokens. If X is 5 or more, destroy all other creatures."],
    ["Bear", "Creature — Bear", "", { size: "2/2" }],
  ]);
  t.put("Bear", "battlefield", 2);
  const [small, great] = t.put("Coup", "hand", 2);
  t.cast(small);
  t.run(Costs.resolve(t.game, small, { x: 2 }));
  assert.equal(t.names().filter((name) => name === "Bear").length, 2);
  t.cast(great);
  t.run(Costs.resolve(t.game, great, { x: 5 }));
  assert.deepEqual(t.names(), Array(5).fill("Soldier"));
});

test("the same mode may be chosen more than once, and more of them when something is so", () => {
  const t = table([
      ["Meeting", "Instant", "Choose three. You may choose the same mode more than once.\n• Draw a card.\n• You gain 5 life."],
      ["Anor", "Instant", "Choose one. If you control a Wizard as you cast this spell, you may choose two instead.\n• Draw a card.\n• You gain 5 life."],
      ["Mage", "Creature — Human Wizard", "", { size: "1/1" }],
    ]),
    id = t.put("Meeting", "hand"),
    anor = t.put("Anor", "hand"),
    [ask] = Costs.questions(t.game, id),
    { life } = t.game.seats[0];
  assert.deepEqual([ask.least, ask.most, ask.list.map(({ says }) => says[0]).join("")], [3, 3, "DDDYYY"]);
  t.cast(id);
  t.run(Costs.resolve(t.game, id, { modes: [0, 3, 4] }));
  assert.equal(t.game.seats[0].life, life + 10);
  assert.equal(Costs.questions(t.game, anor)[0].most, 1);
  t.put("Mage");
  assert.equal(Costs.questions(t.game, anor)[0].most, 2);
});

test("counters are paid from among several creatures, one at a time", () => {
  const t = table([BEAR, GIANT, ["Initiate", "Creature — Human", "{2}, Remove two +1/+1 counters from among creatures you control: Draw a card.", { size: "1/1" }]]),
    id = t.put("Initiate"),
    [bear, giant] = [t.put("Bear"), t.put("Giant")],
    plus = (id, by) => t.act({ type: "count", ids: [id], kind: "+1/+1", by });
  plus(bear, 1);
  assert.equal(t.presses(id)[0].can, false);
  plus(giant, 1);
  assert.equal(t.presses(id)[0].can, true);
  assert.deepEqual(t.press(id), []);
  assert.deepEqual([t.size(bear), t.size(giant), t.names("hand").length], ["2/2", "5/5", 1]);
  // Both may come from the same one.
  plus(giant, 2);
  assert.deepEqual(t.press(id), []);
  assert.deepEqual([t.size(giant), t.names("hand").length], ["5/5", 2]);
});

test("what an Aura is on pays for its ability", () => {
  const t = table([BEAR, ["Lore", "Enchantment — Aura", "Enchant creature\nTap enchanted creature: You gain 2 life."], ["Fire", "Enchantment — Aura", "Enchant creature\nSacrifice enchanted creature: You gain 3 life."]]),
    [bear, lore, fire] = [t.put("Bear"), t.put("Lore"), t.put("Fire")];
  assert.deepEqual([t.presses(lore)[0].can, t.presses(fire)[0].can], [false, false]);
  for (const id of [lore, fire]) t.act({ type: "attach", ids: [id], to: bear });
  assert.deepEqual(t.press(lore), []);
  assert.deepEqual([t.game.cards[bear].tapped, t.game.seats[0].life, t.presses(lore)[0].can], [true, t.game.seats[0].life, false]);
  const { life } = t.game.seats[0];
  assert.deepEqual(t.press(fire), []);
  assert.deepEqual([t.names("graveyard").includes("Bear"), t.game.seats[0].life], [true, life + 3]);
});

test("the words of a price that the table does not know are shown where it is chosen", () => {
  const cost = (text) => require("../src/play/effects.js").pressesOf(text + ": Draw a card.", "Tester", "Artifact")[0]?.cost;
  assert.deepEqual(cost("Sacrifice three artifact tokens with different names").sacrifice.choose, { token: true, types: [["Artifact"]], loose: ["with different names"] });
  assert.deepEqual(cost("Discard a land card or Shrine card").discard.choose, { types: [["Land"], ["Shrine"]] });
  assert.deepEqual(cost("Sacrifice an artifact or another creature").sacrifice, { choose: { types: [["Artifact"], ["Creature"]] }, side: "mine", n: 1, other: true });
  assert.deepEqual(cost("Pay half your life, rounded up"), { life: { life: true, half: "up" } });
  assert.deepEqual(cost("Reveal X white cards from your hand"), { shown: true });
  // These say how much they paid in words that are not read.
  for (const text of ["Remove X +1/+1 counters from among creatures you control", "Sacrifice one or more artifacts"]) assert.equal(cost(text), undefined);
});

test("what only a suspended card does is done from exile", () => {
  const t = table([BEAR, ["Slowpoke", "Creature — Beast", "Sacrifice an artifact, creature, or land: Remove a time counter from this card. Activate only if this card is suspended.", { size: "9/7" }, 2]]),
    [away, here] = [t.put("Slowpoke", "exile"), t.put("Slowpoke")],
    bear = t.put("Bear");
  t.act({ type: "count", ids: [away], kind: "time", by: 3 });
  assert.equal(t.presses(here).length, 0);
  t.press(away, 0, undefined, () => [bear]);
  assert.equal(t.game.cards[away].counters.time, 2);
  assert.deepEqual(t.names(), ["Slowpoke"]);
});
