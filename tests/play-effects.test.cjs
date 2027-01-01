"use strict";
// What abilities and spells do, read from the text of real cards, and done at the table: what is
// counted, what is pointed at, what is chosen, and what is never read.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Effects = require("../src/play/effects.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js");
require("../src/play/race.js");

const CREATURE = { types: [["Creature"]] },
  does = (text, name = "Tester", cost = "") => Answers.read("When this creature enters, " + text, name, "Creature — Human", cost)[0]?.does,
  spell = (text, name = "Tester") => Effects.spellOf(text, name, "Instant"),
  presses = (text, name = "Tester", type = "Artifact") => Effects.pressesOf(text, name, type).map(({ says, ...rest }) => rest);

/* ---- Numbers ---- */

test("a number that is counted is kept as what there is to count", () => {
  const n = (text) => does(text)?.[0].n;
  assert.deepEqual(n("you gain 1 life for each creature you control."), { count: CREATURE, side: "mine" });
  assert.deepEqual(n("you gain 2 life for each Elf on the battlefield."), { count: { types: [["Elf"]] }, side: "any", times: 2 });
  assert.deepEqual(n("draw cards equal to the number of artifacts you control."), { count: { types: [["Artifact"]] }, side: "mine" });
  assert.deepEqual(n("draw a card for each creature card in your graveyard."), { count: CREATURE, side: "mine", zone: "graveyard" });
  assert.deepEqual(n("you gain life equal to this creature's power."), { of: "power", on: "self" });
  assert.deepEqual(n("draw cards equal to the greatest power among creatures you control."), { most: "power", count: CREATURE, side: "mine" });
  assert.deepEqual(n("create X 2/2 black Zombie creature tokens, where X is half the number of Zombies you control, rounded down."), {
    count: { types: [["Zombie"]] },
    side: "mine",
    half: "down",
  });
  assert.deepEqual(n("you gain X life, where X is twice the number of lands you control."), { count: { types: [["Land"]] }, side: "mine", times: 2 });
  assert.deepEqual(n("you gain X life, where X is 1 plus the number of cards in your hand."), { count: {}, side: "mine", zone: "hand", plus: 1 });
});

test("that much is of what happened, and X of what was paid", () => {
  assert.deepEqual(Answers.read("Whenever you gain life, target opponent loses that much life.", "Tester")[0].does, [
    { do: "lose", n: { that: true }, on: { target: "opponent", n: 1 } },
  ]);
  assert.equal(does("draw that many cards."), undefined);
  // Of its own cost when it enters, and of nothing that is known when it attacks.
  assert.equal(does("draw X cards."), undefined);
  assert.deepEqual(does("draw X cards.", "Tester", "{X}{G}"), [{ do: "draw", n: { x: true } }]);
  assert.deepEqual(Answers.read("Whenever this creature attacks, draw X cards.", "Tester"), []);
  assert.deepEqual(spell("Draw X cards.").does, [{ do: "draw", n: { x: true } }]);
  assert.deepEqual(presses("{X}, {T}: Target creature gets -X/+X until end of turn.")[0].does[0].power, { x: true, times: -1 });
  assert.deepEqual(presses("{2}, {T}: Draw X cards."), []);
});

test("whose the power is has to be known", () => {
  // "Its" is of the one that was just named: the card itself is called by its name.
  assert.deepEqual(does("target creature gets +X/+X until end of turn, where X is its power."), [
    { do: "point", on: { target: CREATURE, side: "any", n: 1 } },
    { do: "pump", power: { of: "power", on: { same: 0 } }, toughness: { of: "power", on: { same: 0 } }, on: { same: 0 } },
  ]);
  assert.equal(does("put a number of +1/+1 counters on target creature equal to its power."), undefined);
  // What it had when it left is still known.
  assert.deepEqual(Answers.read("When this creature dies, you gain life equal to its power.", "Tester")[0].does, [{ do: "gain", n: { of: "power", on: "self" } }]);
  assert.deepEqual(presses("Sacrifice this creature: You gain life equal to its power.")[0].does, [{ do: "gain", n: { of: "power", on: "self" } }]);
});

/* ---- Who it is about ---- */

test("what is pointed at keeps every word that says what it may be", () => {
  const on = (text) => does(text)?.[0].on;
  assert.deepEqual(on("destroy target nonland permanent an opponent controls."), { target: { without: ["Land"] }, side: "theirs", n: 1 });
  assert.deepEqual(on("destroy target nonartifact, nonblack creature."), { target: { notColor: ["B"], without: ["Artifact"], ...CREATURE }, side: "any", n: 1 });
  assert.deepEqual(on("exile up to two other target creatures with mana value 3 or less."), { target: { mv: { most: 3 }, ...CREATURE }, side: "any", n: 2, upTo: true, other: true });
  assert.deepEqual(on("destroy target creature with flying."), { target: { has: ["flying"], ...CREATURE }, side: "any", n: 1 });
  // Only the last of them has to fly.
  assert.deepEqual(on("destroy target artifact, enchantment, or creature with flying."), {
    target: { types: [["Artifact"], ["Enchantment"], ["Creature", "flying"]] },
    side: "any",
    n: 1,
  });
  // The size is only of the creature, and the artifact may be of any.
  assert.deepEqual(on("destroy target artifact or creature with power 4 or greater."), { target: { or: [{ types: [["Artifact"]] }, { power: { least: 4 }, ...CREATURE }] }, side: "any", n: 1 });
  assert.deepEqual(on("destroy target tapped creature."), { target: { tapped: true, ...CREATURE }, side: "any", n: 1 });
  assert.deepEqual(on("return target instant or sorcery card from your graveyard to your hand."), {
    target: { types: [["Instant"], ["Sorcery"]] },
    side: "mine",
    zone: "graveyard",
    n: 1,
  });
  assert.deepEqual(on("return target permanent card with mana value 2 or less from your graveyard to the battlefield."), {
    target: { mv: { most: 2 }, without: ["Instant", "Sorcery"] },
    side: "mine",
    zone: "graveyard",
    n: 1,
  });
  assert.deepEqual(on("it deals 2 damage to any target."), { target: "any", n: 1 });
  assert.deepEqual(on("it deals 2 damage to target player or planeswalker."), { target: "player", n: 1, walkers: true });
  // The white one would be only the artifact, or both.
  for (const text of ["destroy target white artifact or creature.", "destroy a creature and a land.", ]) assert.equal(does(text), undefined, text);
  // What the table does not remember is for who points at it to look at.
  assert.deepEqual(on("destroy target creature that was dealt damage this turn."), { target: { loose: ["that was dealt damage this turn"], ...CREATURE }, side: "any", n: 1 });
});

test("a choice without target, all of them, and the one from before", () => {
  assert.deepEqual(does("return a land you control to its owner's hand."), [{ do: "bounce", on: { choose: { types: [["Land"]] }, side: "mine", n: 1 } }]);
  assert.equal(does("sacrifice a creature and a land."), undefined);
  assert.deepEqual(does("sacrifice another creature."), [{ do: "sacrifice", on: { choose: CREATURE, side: "mine", n: 1, other: true } }]);
  assert.deepEqual(does("tap all creatures your opponents control."), [{ do: "tap", n: 1, on: { all: CREATURE, side: "theirs" } }]);
  assert.deepEqual(does("creatures you control get +1/+1 and gain trample until end of turn."), [
    { do: "pump", power: 1, toughness: 1, on: "each" },
    { do: "give", words: ["trample"], on: "each" },
  ]);
  assert.deepEqual(does("tap target creature an opponent controls and put a stun counter on it."), [
    { do: "tap", n: 1, on: { target: CREATURE, side: "theirs", n: 1 } },
    { do: "count", n: 1, kind: "stun", on: { same: 0 } },
  ]);
  assert.deepEqual(does("exile target creature you control, then return that card to the battlefield under its owner's control."), [
    { do: "exileIt", on: { target: CREATURE, side: "mine", n: 1 } },
    { do: "raise", on: { same: 0 }, owner: true },
  ]);
  // The one it is after two of them is nobody.
  assert.equal(does("tap two target creatures. Put a stun counter on it."), undefined);
});

test("a player who is told to do something is not the person", () => {
  assert.deepEqual(does("each player discards their hand, then draws seven cards."), [
    { do: "discard", how: "all", who: "each" },
    { do: "draw", n: 7, who: "each" },
  ]);
  assert.deepEqual(spell("Target player draws two cards and loses 2 life.").does, [
    { do: "draw", n: 2, on: { target: "player", n: 1 } },
    { do: "lose", n: 2, on: { same: 0 } },
  ]);
  assert.deepEqual(spell("Exile target creature. Its controller gains life equal to its power.", "Swords to Plowshares").does, [
    { do: "exileIt", on: { target: CREATURE, side: "any", n: 1 } },
    { do: "gain", n: { of: "power", on: { same: 0 } }, who: { same: 0 } },
  ]);
  assert.deepEqual(spell("Target opponent sacrifices a creature of their choice.").does, [
    { do: "sacrifice", on: { choose: CREATURE, side: "mine", n: 1 }, who: { target: "opponent", n: 1 } },
  ]);
});

test("looking in the library, with all it says to do with what was found", () => {
  const basic = { types: [["Basic", "Land"]] };
  assert.deepEqual(does("you may search your library for a basic land card, reveal it, put it into your hand, then shuffle."), [{ do: "search", kind: basic, n: 1, to: "hand" }]);
  assert.deepEqual(spell("Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.", "Cultivate").does, [
    { do: "search", kind: basic, n: 2, upTo: true, to: "battlefield", tapped: true, rest: "hand" },
  ]);
  assert.deepEqual(spell("Search your library for an artifact or enchantment card, reveal it, then shuffle and put that card on top.", "Enlightened Tutor").does[0].to, "top");
  for (const text of [
    "search target opponent's library for a card, exile it, then that player shuffles.",
    "search your library for a basic land card, attach it, then shuffle.",
  ])
    assert.equal(does(text), undefined, text);
});

test("if you do hangs from what was done before it", () => {
  const [ability] = Answers.read("When this creature enters, you may discard a card. If you do, draw a card.", "Tester");
  assert.deepEqual(ability.does, [{ do: "discard", n: 1, how: "choose", must: true }, { do: "draw", n: 1 }]);
  assert.equal(ability.may, true);
  // How much X is the person says as it is paid, and the rest goes by it.
  assert.deepEqual(does("you may pay {X}. If you do, draw X cards."), [{ do: "pay", mana: "{X}", n: { x: true, says: "{X}" } }, { do: "draw", n: { x: true }, hang: 0 }]);
  for (const text of ["you may pay {2}.", "you may win the game. If you do, draw a card."])
    assert.equal(does(text), undefined, text);
});

test("what would be done in another way, later or not at all is never read", () => {
  for (const text of [
    "Exile target creature until this enchantment leaves the battlefield.",
    "Target creature gets +2/+2 until the start of the feast.",
    "Target creature gets +2/+2.",
    "Prevent the next 3 damage that would be dealt to target creature this turn instead.",
    "You gain life equal to the damage dealt this way.",
    "Target opponent takes an extra turn after this one.",
    // What is said of "it" may be of what the condition speaks of.
    "Destroy target creature. If an opponent sacrificed a creature, exile it.",
    "Destroy target creature and target land. If you do, draw a card.",
    // Somebody else would choose.
    "Each opponent sacrifices a creature or discards a card.",
  ])
    assert.equal(spell(text), null, text);
});

/* ---- Spells ---- */

test("a spell is read whole, and what only matters before it resolves is told apart", () => {
  assert.deepEqual(spell("As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards.\nFlashback {3}{B}"), {
    spell: true,
    does: [{ do: "draw", n: 2 }],
    price: { sacrifice: { choose: CREATURE, side: "mine", n: 1 } },
    asides: ["Flashback {3}{B}"],
  });
  assert.deepEqual(spell("Target creature gets +2/+2 until end of turn.\nDraw a card.").does.length, 2);
  assert.deepEqual(spell("Draw X cards.\nExile Tester.").does[1], { do: "exileIt", on: "self" });
  for (const text of [
    "As an additional cost to cast this spell, reveal a creature card from your hand.\nDestroy target creature with that name.",
    "Kicker {W} and/or {R}\nDraw a card. If this spell was kicked, draw two cards instead.",
    "Destroy target creature. Its controller may sing a song.\nOverload {6}{U}",
    "Flying",
  ])
    assert.equal(spell(text), null, text);
  assert.equal(Effects.spellOf("Draw a card.", "Tester", "Artifact"), null);
});

test("of a spell with modes the ones that are known are read, and the others keep their words", () => {
  const { modes, does } = spell("Choose one or both —\n• Destroy target artifact.\n• Search for tomorrow.");
  assert.deepEqual(does, []);
  assert.deepEqual([modes.least, modes.most], [1, 2]);
  assert.deepEqual(modes.list[0].does, [{ do: "destroy", on: { target: { types: [["Artifact"]] }, side: "any", n: 1 } }]);
  assert.deepEqual(modes.list[1], { says: "Search for tomorrow.", does: null });
  const led = spell("Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• Draw a card.\n• You gain 3 life.").modes;
  assert.deepEqual([led.least, led.most, led.led], [1, 1, 2]);
  // One that may be chosen again is there as many times as it can be.
  const again = spell("Choose three. You may choose the same mode more than once.\n• Draw a card.\n• You gain 3 life.").modes;
  assert.deepEqual([again.least, again.most, again.list.map(({ says }) => says[0]).join("")], [3, 3, "DDDYYY"]);
  assert.equal(spell("Choose one —\n• Search for tomorrow.\n• Draw a card for each year of your life."), null);
  // Two modes one after the other still point each at its own.
  const tap = spell("Tap target creature. Put a stun counter on it.").does;
  assert.deepEqual(Effects.joined([[{ do: "draw", n: 1 }], tap])[2].on, { same: 1 });
});

/* ---- Abilities with a cost ---- */

test("an ability with a cost is read with all that is paid for it", () => {
  assert.deepEqual(presses("{2}{B}, {T}, Pay 2 life, Sacrifice another creature: Draw a card. Activate only as a sorcery."), [
    {
      cost: { mana: "{2}{B}", tap: true, life: 2, sacrifice: { choose: CREATURE, side: "mine", n: 1, other: true } },
      does: [{ do: "draw", n: 1 }],
      sorcery: true,
    },
  ]);
  assert.deepEqual(presses("Remove two charge counters from this artifact: Draw a card. Activate only once each turn.")[0], {
    cost: { counters: { kind: "charge", n: 2 } },
    does: [{ do: "draw", n: 1 }],
    once: true,
  });
  assert.deepEqual(presses("Discard a land card: Draw a card.")[0].cost, { discard: { choose: { types: [["Land"]] }, side: "mine", zone: "hand", n: 1 } });
  assert.deepEqual(presses("{1}{W}, Exile this card from your graveyard: Create a 1/1 white Spirit creature token with flying.", "Tester", "Creature — Spirit")[0].zone, "graveyard");
  assert.deepEqual(presses("Equip Knight {1}\nEquip {3}"), [
    { cost: { mana: "{1}" }, does: [{ do: "attach", on: { target: { types: [["Knight", "Creature"]] }, side: "mine", n: 1 } }], sorcery: true },
    { cost: { mana: "{3}" }, does: [{ do: "attach", on: { target: CREATURE, side: "mine", n: 1 } }], sorcery: true },
  ]);
});

test("a planeswalker pays with its loyalty", () => {
  const all = presses("+1: You gain 2 life.\n−3: Destroy target creature.\n−X: Draw X cards.\n0: Scry 1.\n−7: You get an emblem with \"Creatures you control have flying.\"", "Tester", "Legendary Planeswalker — Tester");
  assert.deepEqual(all.map(({ cost }) => cost.loyalty), [1, -3, { x: true, times: -1 }, 0, -7]);
  assert.deepEqual(all[4].does, [{ do: "create", n: 1, token: { name: "Emblem", emblem: true, text: "Creatures you control have flying." } }]);
});

test("a cost or a limit that is not known leaves the ability alone, and mana is not here", () => {
  for (const text of [
    "{T}: Add {G}.",
    "{1}, {T}, Sacrifice this artifact: Add one mana of any color.",
    "Tap an untapped creature an opponent controls: Draw a card.",
    "Remove a counter from a creature: Draw a card.",
    "{1}: Regenerate the chosen creature.",
    "Reveal the player you chose: Draw a card.",
    "Pay life equal to the sunrise: Draw a card.",
    'Equipped creature has "{T}: Draw a card."',
  ])
    assert.deepEqual(presses(text), [], text);
});

test("a kind of card keeps what it does as a spell and what can be pressed, and most keep nothing", () => {
  const face = (type_line, oracle_text) => Cards.define({ card: { id: "x", name: "Tester", type_line, oracle_text } }).faces[0];
  assert.equal(face("Sorcery", "Draw two cards.").spell.does[0].n, 2);
  assert.equal(face("Artifact", "{T}: Draw a card.").presses.length, 1);
  assert.deepEqual(Object.keys(face("Creature — Bear", "Trample")).filter((key) => key === "spell" || key === "presses"), []);
});

/* ---- At the table ---- */

const body = (power, toughness = power) => ({ power: String(power), toughness: String(toughness) });
const LIST = [
  ["Plains", "Basic Land — Plains", "", {}, 12],
  ["Bear", "Creature — Bear", "", body(2), 4],
  ["Giant", "Creature — Giant", "", body(5), 2],
  ["God", "Creature — God", "Indestructible", body(4), 1],
  ["Elf", "Creature — Elf", "", { ...body(1), colors: ["G"], mana_cost: "{G}" }, 3],
  ["Shapeshifter", "Creature — Shapeshifter", "Changeling", body(1), 1],
  ["Walker", "Legendary Planeswalker — Walker", "", { loyalty: "3" }, 1],
  ["Shade", "Creature — Shade", "Shroud", body(1), 1],
  ["Source", "Artifact", "", {}, 1],
];
function table({ foes } = {}) {
  const defs = {},
    list = LIST.map(([name, type_line, oracle_text, more, n]) => {
      const def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, cmc: Number(more.power) || 0, ...more } });
      defs[def.key] = def;
      return { def: def.key, n, zone: "library" };
    });
  const t = { game: Game.apply(Game.start({ defs, list, tokens: [] }, { seed: 5, options: { hand: 0 } }), { type: "keep" }).game };
  const kindOf = (each) => Offers.tokenFor(Offers.tokenOf(each));
  Object.assign(t, {
    act: (action) => (t.game = Game.apply(t.game, action).game),
    find: (name, zone = "library") => t.game.seats[0].zones[zone].filter((id) => Game.defOf(t.game, t.game.cards[id]).name === name),
    put: (name, zone = "battlefield", n = 1) => {
      const ids = t.find(name).slice(0, n);
      t.act({ type: "move", ids, zone });
      return n === 1 ? ids[0] : ids;
    },
    names: (zone = "battlefield") => t.game.seats[0].zones[zone].map((id) => Game.defOf(t.game, t.game.cards[id]).name),
    offer: (text, more) => ({ id: t.source, def: t.game.cards[t.source].def, side: 0, n: 1, does: typeof text === "string" ? spell(text).does : text, ...more }),
    ask: (offer) => Offers.asks(t.game, offer),
    done: (...offers) => {
      const all = Offers.answer(t.game, offers, kindOf);
      t.act(all.action);
      assert.deepEqual(Game.problems(t.game), []);
      return all;
    },
  });
  t.source = t.put("Source");
  if (foes) t.act({ type: "race", foes, life: 20, at: 1 });
  return t;
}
const size = (t, id) => Game.strengthOf(t.game, t.game.cards[id]).join("/");

test("a number is counted when it is asked for", () => {
  const t = table(),
    n = (what, ctx) => Offers.amount(t.game, what, ctx);
  t.put("Elf", "battlefield", 2);
  t.put("Shapeshifter");
  t.put("Bear", "graveyard", 3);
  const giant = t.put("Giant");
  assert.equal(n(4), 4);
  assert.equal(n({ count: { types: [["Elf"]] }, side: "mine" }), 3); // a changeling is one too
  assert.equal(n({ count: CREATURE, side: "mine", zone: "graveyard", half: "up" }), 2);
  assert.equal(n({ count: CREATURE, side: "mine", zone: "graveyard", half: "down", plus: 5 }), 6);
  assert.equal(n({ of: "power", on: "self", times: 2 }, { id: giant }), 10);
  assert.equal(n({ most: "power", count: CREATURE, side: "mine" }), 5);
  assert.equal(n({ sum: "power", count: CREATURE, side: "mine" }), 8);
  assert.deepEqual([n({ x: true }), n({ x: true }, { x: 3 }), n({ that: true }), n({ that: true }, { news: 2 })], [null, 3, null, 2]);
  // Nobody knows from here how many the others have.
  assert.equal(n({ count: CREATURE, side: "theirs" }), null);
});

test("what is pointed at is asked for, with the cards that fit, and done with what was chosen", () => {
  const t = table();
  const [bear, giant] = [t.put("Bear"), t.put("Giant")];
  t.put("Shade");
  const offer = t.offer("Destroy target creature. You gain life equal to its toughness."),
    [ask] = t.ask(offer);
  // Shroud keeps everybody away.
  assert.deepEqual({ ...ask, ids: [...ask.ids].sort() }, { i: 0, n: 1, upTo: false, ids: [bear, giant].sort(), kind: CREATURE });
  const waits = t.done(offer);
  assert.deepEqual([waits.action.then, waits.rest.length], [[], 1]);
  const ready = { ...offer, chosen: { 0: [giant] } };
  assert.deepEqual(t.ask(ready), []);
  t.done(ready);
  assert.deepEqual(t.names("graveyard"), ["Giant"]);
  // Its toughness is the one it had on the table.
  assert.equal(t.game.seats[0].life, 25);
  // Somebody who is not here: the rest is done all the same.
  t.done(t.offer("Destroy target creature. Draw a card.", { chosen: { 0: [] } }));
  assert.equal(t.names("hand").length, 1);
});

test("an ability asked of one kind is not asked of the others", () => {
  const t = table();
  const [god] = [t.put("God"), t.put("Bear")];
  const [ask] = t.ask(t.offer([{ do: "exileIt", on: { target: { types: [["Artifact"], ["Creature", "indestructible"]] }, side: "any", n: 1 } }]));
  assert.deepEqual([...ask.ids].sort(), [god, t.source].sort());
});

test("what cannot be destroyed stays, and only what is small enough dies of damage", () => {
  const t = table();
  for (const name of ["Bear", "God", "Giant"]) t.put(name);
  t.done(t.offer("Tester deals 3 damage to each creature."));
  assert.deepEqual(t.names().sort(), ["Giant", "God", "Source"]);
  t.done(t.offer("Destroy all creatures."));
  assert.deepEqual(t.names().sort(), ["God", "Source"]);
  const walker = t.put("Walker");
  t.done(t.offer("Tester deals 2 damage to any target.", { chosen: { 0: [walker] } }));
  assert.equal(t.game.cards[walker].counters.loyalty, 1);
  t.done(t.offer("Tester deals 2 damage to any target.", { chosen: { 0: [walker] } }));
  assert.ok(!t.names().includes("Walker"));
});

test("a size and an ability last for the turn, and no toughness is death", () => {
  const t = table(),
    [bear, god] = [t.put("Bear"), t.put("God")];
  t.done(t.offer("Target creature gets +2/+2 and gains trample until end of turn.", { chosen: { 0: [bear] } }));
  assert.equal(size(t, bear), "4/4");
  assert.deepEqual(t.game.cards[bear].gains, { trample: true });
  t.act({ type: "turn" });
  assert.equal(size(t, bear), "2/2");
  t.done(t.offer("Creatures you control get -4/-4 until end of turn."));
  assert.deepEqual(t.names(), ["Source"]);
  assert.ok(t.names("graveyard").includes("God"), god);
});

test("a choice waits for what comes before it", () => {
  const t = table(),
    offer = t.offer("Draw two cards, then discard a card. You gain 1 life.");
  assert.deepEqual(t.ask(offer), []);
  const { rest } = t.done(offer);
  assert.equal(t.names("hand").length, 2);
  const [ask] = t.ask(rest[0]);
  assert.deepEqual([ask.i, ask.n, ask.ids.length], [0, 1, 2]);
  assert.equal(t.done({ ...rest[0], chosen: { 0: [ask.ids[1]] } }).rest.length, 0);
  assert.deepEqual([t.names("hand").length, t.names("graveyard").length, t.game.seats[0].life], [1, 1, 21]);
  // With one card there is nothing to choose.
  assert.deepEqual(t.ask(t.offer("Discard a card.")), []);
  t.done(t.offer("Discard a card."));
  assert.equal(t.names("hand").length, 0);
});

test("what hangs from a price is offered only when it can be paid", () => {
  const t = table(),
    offer = t.offer(does("you may discard a card. If you do, draw a card."), { may: true });
  assert.deepEqual(Offers.parts(t.game, offer), []);
  t.put("Bear", "hand");
  assert.equal(Offers.parts(t.game, offer).length, 2);
  t.done(offer);
  assert.deepEqual([t.names("graveyard"), t.names("hand").length], [["Bear"], 1]);
});

test("a token that was just made is the one that gets the rest", () => {
  const t = table();
  t.put("Bear");
  t.done(t.offer("Create two 1/1 red Goblin creature tokens. They gain haste until end of turn. Put a +1/+1 counter on each creature you control."));
  const goblins = t.find("Goblin", "battlefield");
  assert.equal(goblins.length, 2);
  for (const id of goblins) assert.deepEqual([t.game.cards[id].gains, size(t, id)], [{ haste: true }, "2/2"]);
  assert.equal(t.game.cards[t.find("Bear", "battlefield")[0]].gains, null);
});

test("cards come back from the graveyard, go to the hand, and go away and return as new", () => {
  const t = table(),
    bear = t.put("Bear", "graveyard"),
    elf = t.put("Elf", "graveyard");
  t.done(t.offer("Return target creature card from your graveyard to the battlefield tapped.", { chosen: { 0: [bear] } }));
  assert.equal(t.game.cards[bear].tapped, true);
  t.done(t.offer("Return target creature card from your graveyard to your hand.", { chosen: { 0: [elf] } }));
  assert.deepEqual(t.names("hand"), ["Elf"]);
  t.act({ type: "count", ids: [bear], kind: "+1/+1", by: 1 });
  t.done(t.offer("Exile target creature you control, then return that card to the battlefield under its owner's control.", { chosen: { 0: [bear] } }));
  assert.deepEqual(t.game.cards[bear].counters, {});
  assert.ok(t.names().includes("Bear"));
});

test("a library is searched, and shuffled after", () => {
  const t = table(),
    offer = t.offer("Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle."),
    [ask] = t.ask(offer);
  assert.deepEqual([ask.ids.length, ask.n, ask.upTo], [12, 2, true]);
  const { action } = t.done({ ...offer, chosen: { 0: ask.ids.slice(0, 2) } });
  assert.deepEqual(action.then.map(({ type }) => type), ["move", "move", "shuffle"]);
  assert.equal(t.game.cards[ask.ids[0]].tapped, true);
  assert.deepEqual(t.names("hand"), ["Plains"]);
  const top = t.offer("Search your library for a creature card, reveal it, then shuffle and put that card on top."),
    [id] = t.find("Giant");
  t.done({ ...top, chosen: { 0: [id] } });
  assert.equal(t.game.seats[0].zones.library[0], id);
});

test("an opponent of a race has only numbers, and the person is chosen like them", () => {
  const t = table({ foes: 2 }),
    offer = t.offer("Tester deals 3 damage to any target."),
    life = () => t.game.race.foes.map((foe) => foe.life);
  assert.deepEqual(t.ask(offer)[0].ids, ["you", "foe:0", "foe:1"]);
  t.done({ ...offer, chosen: { 0: ["foe:1"] } });
  assert.deepEqual(life(), [20, 17]);
  t.done({ ...offer, chosen: { 0: ["you"] } });
  assert.equal(t.game.seats[0].life, 17);
  const library = t.game.race.foes[0].library;
  t.put("Bear", "hand");
  t.done(t.offer("Each player discards their hand, then draws seven cards."));
  assert.deepEqual([t.names("graveyard"), t.names("hand").length, t.game.race.foes[0].library], [["Bear"], 7, library - 7]);
  // The only opponent there is needs no pointing at.
  const one = table({ foes: 1 }),
    drain = one.offer("Target opponent loses 2 life and you gain 2 life.");
  assert.deepEqual(one.ask(drain), []);
  one.done(drain);
  assert.deepEqual([one.game.race.foes[0].life, one.game.seats[0].life], [18, 22]);
});

test("whoever is pointed at does the rest of it, and the person chooses their own card", () => {
  const t = table({ foes: 1 }),
    offer = t.offer("Target player draws a card, then discards a card.");
  t.put("Bear", "hand");
  const { rest } = t.done({ ...offer, chosen: { 0: ["you"] } });
  assert.equal(t.names("hand").length, 2);
  const [ask] = t.ask(rest[0]);
  assert.equal(ask.ids.length, 2);
  t.done({ ...rest[0], chosen: { 0: [ask.ids[0]] } });
  assert.equal(t.names("hand").length, 1);
  assert.equal(t.done({ ...offer, chosen: { 0: ["foe:0"] } }).rest.length, 0);
  assert.equal(t.names("hand").length, 1);
});

test("what is only about somebody who is not here is left out, and the rest still points at its own", () => {
  const t = table(),
    part = (text) => Offers.partOf(t.game, t.source, spell(text).does);
  assert.deepEqual(part("Destroy target creature an opponent controls."), []);
  assert.deepEqual(part("Each opponent discards a card. Tap target creature. Put a stun counter on it.").map(({ on }) => on.same ?? null), [null, 0]);
  assert.equal(part("Destroy target creature an opponent controls. You gain life equal to its power."), null);
  assert.equal(part("You gain 1 life for each creature your opponents control."), null);
  const race = table({ foes: 2 });
  assert.deepEqual(Offers.partOf(race.game, race.source, spell("Destroy target creature an opponent controls. Its controller loses 2 life.").does), [
    { do: "lose", n: 2, on: { target: "opponent", n: 1 } },
  ]);
});

test("X is asked for, colors are chosen, and a number that nobody can tell is not made up", () => {
  const t = table(),
    draw = t.offer("Draw X cards.");
  assert.deepEqual(t.ask(draw), [{ x: true }]);
  t.done({ ...draw, x: 3 });
  assert.equal(t.names("hand").length, 3);
  const mana = t.offer("Add two mana of any one color.");
  assert.deepEqual(t.ask(mana)[0].ids, ["W", "U", "B", "R", "G"]);
  t.done({ ...mana, chosen: { 0: ["R"] } });
  t.done(t.offer("Add {B}{B}{G}."));
  assert.deepEqual([t.game.mana.R, t.game.mana.B, t.game.mana.G], [2, 2, 1]);
  const star = t.put("Bear");
  t.act({ type: "resize", ids: [star], wrote: [{ by: 0 }, null] });
  t.act({ type: "strength", ids: [star], pt: ["*", "2"] });
  assert.equal(t.done(t.offer([{ do: "gain", n: { of: "power", on: "self" } }], { id: star })).undone.length, 1);
  assert.equal(t.game.seats[0].life, 20);
});

test("a card on the table that changes it is told before anything is done", () => {
  const t = table();
  assert.equal(Offers.changed(t.game, spell("Draw a card.").does), false);
  const def = Cards.define({ card: { id: "thief", name: "Thief", type_line: "Enchantment", oracle_text: "If you would draw a card, exile the top card of your library instead." } });
  t.act({ type: "create", def });
  assert.equal(Offers.changed(t.game, spell("Draw a card.").does), true);
  assert.equal(Offers.changed(t.game, spell("You gain 1 life.").does), false);
});

/* ---- A price and what it buys ---- */

test("a price is paid in the same step as what it buys, with what is chosen for it first", () => {
  const buys = (text, name, type) => {
    const [{ cost, does }] = presses(text, name, type);
    return Effects.joined([Effects.priceOf(cost), does]);
  };
  assert.deepEqual(
    buys("{T}, Pay 1 life, Sacrifice this land: Search your library for an Island card, put it onto the battlefield, then shuffle.", "Tester", "Land").map((each) => each.do),
    ["tap", "lose", "sacrifice", "search"],
  );
  const meal = buys("{1}, {T}, Sacrifice a creature: Draw a card.");
  assert.deepEqual(meal.map((each) => each.do), ["sacrifice", "tap", "draw"]);
  assert.equal(meal[0].must, true);
  // What points back at the effect still points at it, with the price before.
  const [tap, strike, gain] = buys("{T}: Exile target creature. Its controller gains life equal to its power.");
  assert.equal(tap.do, "tap");
  assert.equal(strike.do, "exileIt");
  assert.deepEqual(gain.n.on, { same: 1 });
  assert.deepEqual(Effects.priceOf({ loyalty: -3 }), [{ do: "count", n: -3, kind: "loyalty", on: "self", price: true }]);
});

/* ---- What the person knows better ---- */

test("an amount that nobody can count from here is asked for as X, with its words", () => {
  assert.deepEqual(does("you gain life equal to the number of attacking creatures."), [{ do: "gain", n: { x: true, says: "the number of attacking creatures" } }]);
  // It has to be known before anything is done, and it cannot be of something that was just done.
  assert.equal(does("draw a card, then you gain life equal to the number of attacking creatures."), undefined);
  assert.equal(does("each player sacrifices a creature. You gain life equal to the total power of creatures sacrificed this way."), undefined);
});

test("what a target has to be, and is written nowhere on the table, is kept in words", () => {
  const on = (text) => does(text)?.[0].on;
  assert.deepEqual(on("destroy target creature blocking this creature."), { target: { loose: ["blocking this creature"], ...CREATURE }, side: "any", n: 1 });
  assert.deepEqual(on("exile target monocolored creature."), { target: { hues: { least: 1, most: 1 }, ...CREATURE }, side: "any", n: 1 });
  assert.deepEqual(on("tap target creature that's white or blue."), { target: { color: ["W", "U"], ...CREATURE }, side: "any", n: 1 });
  // Of all of them, the person says which ones those are.
  assert.deepEqual(on("destroy all creatures that were dealt damage this turn."), { choose: { loose: ["that were dealt damage this turn"], ...CREATURE }, side: "any", n: 99, upTo: true });
});

test("what leaves no trace on the table is told together with the rest", () => {
  assert.deepEqual(does("target creature gets +1/+1 until end of turn. Target creature attacks this turn if able."), [
    { do: "pump", power: 1, toughness: 1, on: { target: CREATURE, side: "any", n: 1 } },
    { do: "hand", says: "Target creature attacks this turn if able." },
  ]);
  assert.deepEqual(spell("Draw a card. Prevent all damage that would be dealt this turn by red and green sources.").does[1], {
    do: "hand",
    says: "Prevent all damage that would be dealt this turn by red and green sources.",
  });
  // Something that is done does not go by as if it were only told.
  assert.equal(does("draw a card. Target opponent chooses a creature you control and sacrifices the rest."), undefined);
});

test("flipping a coin is not turning a card over", () => {
  assert.deepEqual(does("flip a coin. If you win the flip, draw a card."), [
    { do: "roll", n: 1, sides: 2 },
    { do: "draw", n: 1, if: { rolled: 1, on: { same: 0 } } },
  ]);
  assert.deepEqual(does("transform target creature you control."), [{ do: "flip", on: { target: CREATURE, side: "mine", n: 1 } }]);
});

test("the rows of a die are sentences with their own numbers, and the ones of a level are not", () => {
  const [{ does: list }] = Answers.read(Effects.rolledIn("When this creature enters, roll a d20.\n1—9 | You gain 1 life.\n10—19 | Draw a card. You gain 2 life.\n20 | Draw two cards."), "Tester");
  assert.deepEqual(list.map((each) => each.if?.rolled), [undefined, [1, 9], [10, 19], [10, 19], [20, 20]]);
  const levels = "Station\n8+ | Flying\n12+ | Vigilance";
  assert.equal(Effects.rolledIn(levels), levels);
});

test("a land of two kinds is searched for as either of them", () => {
  assert.deepEqual(does("search your library for a basic land card or a Gate card, reveal it, put it into your hand, then shuffle.")[0].kind, { types: [["Basic", "Land"], ["Gate"]] });
  // One of each is not one of either: they are looked for one after the other.
  assert.deepEqual(
    does("search your library for an Aura card and/or an Equipment card, reveal them, put them into your hand, then shuffle.").map(({ do: what, kind, n }) => [what, kind.types, n]),
    [["search", [["Aura"]], 1], ["search", [["Equipment"]], 1]],
  );
});

test("a condition said last is of the one that was named", () => {
  const list = spell("Choose target creature you control and target creature you don't control. Put a +1/+1 counter on the creature you control if it has power 4 or greater. Then those creatures fight each other.").does;
  assert.deepEqual(list[2], { do: "count", n: 1, kind: "+1/+1", on: { same: 0 }, if: { fits: { power: { least: 4 } }, on: { same: 0 } } });
  assert.deepEqual(list[3], { do: "fight", on: { same: 0 }, with: { same: 1 } });
});

test("the one who controls what is counted is not who controls the target", () => {
  assert.deepEqual(does("exile target creature with mana value less than or equal to the number of Plains you control.")[0].on, {
    target: { mv: { most: { count: { types: [["Plains"]] }, side: "mine" } }, ...CREATURE },
    side: "any",
    n: 1,
  });
  // How long it lasts is not a part of what is counted.
  assert.equal(does("gain control of target creature with power less than or equal to the number of Islands you control for as long as this artifact remains tapped."), undefined);
});

test("a token has the name it is given, and what it can do in lines of their own", () => {
  const token = (text) => does(text)[0].token;
  assert.deepEqual(token("create a tapped colorless land token named Everywhere that is every basic land type."), {
    name: "Everywhere",
    colors: [],
    kinds: ["Plains", "Island", "Swamp", "Mountain", "Forest"],
    types: ["Land"],
  });
  assert.equal(token('create a colorless Equipment artifact token named Axe with "Equipped creature gets +1/+0" and equip {2}.').text, "Equip {2}\nEquipped creature gets +1/+0.");
  assert.equal(token("create a 5/5 colorless Vehicle artifact token named Zeppelin with flying and crew 3.").text, "Flying\nCrew 3");
});

/* ---- What was begun already ---- */

test("casting it says yes to what may be done, and not to what the card asks for", () => {
  const asked = [
    spell("Target player discards two cards unless they discard an artifact card."),
    spell("Destroy target creature if it has the least power among creatures."),
    ...presses("{T}: Destroy target creature if it shares a color with the most common color among all permanents."),
  ];
  for (const each of asked) {
    assert.equal(each.may, undefined);
    assert.equal(each.does[0].do, "ask");
    assert.equal(each.does[0].may, true);
    assert.ok(each.does[0].says);
    assert.equal(each.does[1].hang, 0);
  }
  assert.equal(spell("You may discard a card. If you do, draw two cards.").may, true);
});

test("the last words of a target that nobody here knows go with it, when nothing else hides in them", () => {
  const on = (text) => does(text)?.[0].on;
  assert.deepEqual(on("destroy target creature with the greatest power."), { target: { ...CREATURE, loose: ["with the greatest power"] }, side: "any", n: 1 });
  assert.deepEqual(on("put a +1/+1 counter on target creature that crewed it this turn."), { target: { ...CREATURE, loose: ["that crewed it this turn"] }, side: "any", n: 1 });
  assert.deepEqual(on("tap target creature you control with toxic."), { target: { ...CREATURE, loose: ["with toxic"] }, side: "mine", n: 1 });
  for (const text of [
    // Whose are they, the target or what is counted?
    "destroy target creature with mana value less than or equal to the number of counters among permanents you control.",
    // It may be a creature too, and the table would only show planeswalkers.
    "destroy target planeswalker that was activated this turn or tapped creature.",
    "destroy target creature with that name.",
  ])
    assert.equal(does(text), undefined, text);
});

test("what is searched for with words of its own shows them beside the cards", () => {
  const kind = (text) => does("search your library for " + text + ", then shuffle.")?.[0].kind;
  assert.deepEqual(kind("any number of creature cards with total mana value 6 or less, put them onto the battlefield"), { ...CREATURE, loose: ["with total mana value 6 or less"] });
  // The land is not one of the artifacts, so all of the library is there.
  assert.deepEqual(kind("an artifact card with a mana ability or a basic land card, reveal it, put it into your hand"), { loose: ["artifact card with a mana ability or a basic land card"] });
  assert.equal(kind("a card named Alpha and/or a card named Omega, reveal them, put them into your hand"), undefined);
});

test("one of each opponent is as many targets as there are opponents", () => {
  assert.deepEqual(does("for each opponent, exile up to one target creature that player controls.")[0].on, {
    target: { ...CREATURE, loose: ["each controlled by another player"] },
    side: "theirs",
    n: { foes: true },
    upTo: true,
  });
  // The person is one of the players.
  assert.deepEqual(does("for each player, put a +1/+1 counter on up to one target creature that player controls.")[0].on.n, { foes: true, plus: 1 });
});

test("what waits for something of the turn is told whole, besides what is done", () => {
  assert.deepEqual(spell("Create a Treasure token. Whenever a creature dies this turn, you gain 1 life.").does[1], { do: "hand", says: "Whenever a creature dies this turn, you gain 1 life." });
  // It says "them" of the tokens that will come, which nobody has yet, and is told with them.
  assert.deepEqual(spell("Draw a card. Whenever you attack this turn, create a Treasure token. Sacrifice them at the beginning of the next end step.").does, [
    { do: "draw", n: 1 },
    { do: "hand", says: "Whenever you attack this turn, create a Treasure token. Sacrifice them at the beginning of the next end step." },
  ]);
  assert.equal(spell("Draw a card. Whenever you attack this turn, you gain 1 life. Sacrifice them at the beginning of the next end step."), null);
  assert.deepEqual(spell("Counter target spell.\nAt the beginning of your next upkeep, pay {3}{U}{U}. If you don't, you lose the game.").does[1], {
    do: "hand",
    says: "At the beginning of your next upkeep, pay {3}{U}{U}. If you don't, you lose the game.",
  });
});

test("a type that a card gets besides its own stays with it, unless it is still to come back", () => {
  assert.deepEqual(does("return target creature card from your graveyard to the battlefield. That creature is a black Zombie in addition to its other colors and types.")[1], {
    do: "become",
    on: { same: 0 },
    types: ["Zombie"],
    colors: ["B"],
    more: true,
  });
  assert.equal(does("exile target creature you control. Return it to the battlefield under your control at the beginning of the next end step. It's a Zombie in addition to its other types."), undefined);
});

test("'it also deals' in a spell is said of the spell", () => {
  const { kicker } = spell("Kicker {2}\n~ deals 4 damage to target creature. If this spell was kicked, it also deals 4 damage to target player.".replaceAll("~", "Tester"));
  assert.deepEqual(kicker.does.map(({ do: what, by }) => [what, by]), [["damage", undefined], ["damage", undefined]]);
});

test("the words that are told have the name of the card", () => {
  assert.equal(spell("Draw a card. Whenever a creature dies this turn, Tester deals 1 damage to you.").does[1].says, "Whenever a creature dies this turn, Tester deals 1 damage to you.");
});

test("a line that says 'instead' after the word of an ability is of the line before", () => {
  const { does: list } = spell("Tester deals 2 damage to any target.\nMetalcraft — Tester deals 4 damage instead if you control three or more artifacts."),
    three = { control: { types: [["Artifact"]] }, least: 3 };
  assert.deepEqual(list, [
    { do: "point", on: { target: "any", n: 1 } },
    { do: "damage", n: 2, on: { same: 0 }, if: { not: three } },
    { do: "damage", n: 4, on: { same: 0 }, if: three },
  ]);
});

test("the ones that are left out of 'all' are said by their types, never by a name", () => {
  const all = spell("Return all creatures to their owners' hands except for Krakens, Merfolk, and Serpents.").does[0];
  assert.deepEqual(all, { do: "bounce", on: { all: { without: ["Kraken", "Merfolk", "Serpent"], types: [["Creature"]] }, side: "any" } });
  assert.equal(spell("Destroy all creatures except for Mageta."), null);
  assert.deepEqual(does("exile target noncreature artifact or noncreature enchantment.")[0].on.target, { without: ["Creature"], types: [["Artifact"], ["Enchantment"]] });
});

test("what is of the controller of a target is told, but not when it has a condition", () => {
  assert.deepEqual(spell("Exile target creature. Its controller manifests the top card of their library.").does[1], { do: "hand", says: "Its controller manifests the top card of their library." });
  assert.deepEqual(spell("Destroy target creature. Its controller loses 3 life if you've cast another black spell this turn.").does.map((each) => each.do), ["destroy", "ask", "lose"]);
});

test("all the types of a creature are told, besides its new size", () => {
  const [read] = presses("{1}: This land becomes a 2/2 creature with all creature types until end of turn. It's still a land.", "Tester", "Land");
  assert.deepEqual(read.does, [
    { do: "become", on: "self", types: ["Creature"], pt: ["2", "2"], turn: true },
    { do: "hand", says: "It has all creature types until end of turn." },
  ]);
});

test("'otherwise' after what the controller of a target may do is only of the condition", () => {
  const [, first, second] = spell(
      "Destroy target permanent. If a land was destroyed this way, its controller may search their library for a basic land card, put it onto the battlefield, then shuffle. Otherwise, its controller draws a card.",
    ).does,
    land = { fits: { types: [["Land"]] }, on: { same: 0 } };
  assert.deepEqual([first.if, second.if, second.hang], [land, { not: land }, undefined]);
});

/* ---- What the ninth round reads ---- */

test("a spell or an ability may be countered, and only the spell is on the table", () => {
  const [{ do: what, list }] = spell("Counter target spell, activated ability, or triggered ability.").does;
  assert.deepEqual([what, list.map((each) => each.says), list[0].does[0].do, list[1].does[0].do], ["either", ["Spell", "Ability"], "counter", "hand"]);
  // Of an ability alone there is nothing here to counter.
  assert.equal(spell("Counter target activated or triggered ability."), null);
});

test("what one may be pointed at for stays one that may be left out", () => {
  const list = spell("Draw a card. Up to one target land you control becomes a 3/3 Elemental creature with haste until your next turn. It's still a land.")?.does;
  assert.ok(!list || !/one that land/.test(JSON.stringify(list)));
});

test("damage that is twice as much above a number is divided in its own way", () => {
  const list = spell("Tester deals X damage divided as you choose among up to two target creatures and/or planeswalkers. If X is 6 or more, Tester deals twice X damage divided as you choose among them instead.").does;
  assert.deepEqual(list.map(({ do: what, n, divide }) => [what, n, divide]), [["damage", { x: true }, true], ["damage", { x: true, times: 2 }, true]]);
  assert.deepEqual(list[0].if, { not: list[1].if });
});

test("a whole graveyard that may be played this turn goes to exile after, and what else would go there is told", () => {
  const [allow, told] = spell("Until end of turn, you may play lands and cast spells from your graveyard. If a card would be put into your graveyard from anywhere this turn, exile that card instead.").does;
  assert.deepEqual([allow.do, allow.till, allow.ends, allow.on.zone, told.do], ["allow", true, "exile", "graveyard", "hand"]);
});

test("the spell that was paid for with its own price says what was spent", () => {
  assert.deepEqual(spell("You gain 1 life for each {S} spent to cast this spell.").does, [{ do: "gain", n: { x: true, says: "{S} spent to cast this spell" } }]);
});
