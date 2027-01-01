"use strict";
// What may be played from the exile or from the graveyard, and until when: the card is marked, ends by
// itself, and counts as cast or as the land of the turn.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Costs = require("../src/play/costs.js"),
  Effects = require("../src/play/effects.js"),
  Record = require("../src/play/record.js"),
  Horde = require("./helpers/horde-table.cjs");

const KINDS = [
  ["Filler", "Artifact", "", 1, 20],
  ["Swamp", "Basic Land — Swamp", "", 0, 6],
  ["Bear", "Creature — Bear", "", 2, 6],
  ["Bolt", "Instant", "Bolt deals 3 damage to any target.", 1, 6],
  ["Hunter", "Creature — Pirate", "When this creature enters, exile another target creature until this creature leaves the battlefield. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.", 4, 2],
  ["Source", "Artifact", "", 3, 2],
];
function table() {
  const defs = {},
    list = KINDS.map(([name, type_line, oracle_text, cmc, n]) => {
      const def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, cmc, ...(/Creature/.test(type_line) && { power: "2", toughness: "2" }) } });
      defs[def.key] = def;
      return { def: def.key, n, zone: "library" };
    }),
    t = { game: Game.apply(Game.start({ defs, list, tokens: [] }, { seed: 5, options: { hand: 0, draw: false } }), { type: "keep" }).game, undone: [] },
    kindOf = (each) => Offers.tokenFor(Offers.tokenOf(each));
  let at = 0;
  const watch = Offers.watch(),
    nameOf = (id) => Game.defOf(t.game, t.game.cards[id]).name;
  Object.assign(t, {
    act(action) {
      const before = t.game,
        { game, told } = Game.apply(before, action);
      t.game = game;
      t.offers = watch.acted(before, game, told, action, (at += 1));
      assert.deepEqual(Game.problems(game), []);
      return told;
    },
    zone: (id) => Game.whereIs(t.game, id)?.zone,
    plays: (id) => t.game.cards[id].plays,
    // These on top of the library, in this order.
    top(...names) {
      const taken = [];
      for (const name of names) taken.push(t.game.seats[0].zones.library.find((id) => nameOf(id) === name && !taken.includes(id)));
      for (const id of [...taken].reverse()) t.act({ type: "move", ids: [id], zone: "library", place: "top" });
      return taken;
    },
    put(name, zone = "battlefield") {
      const id = t.game.seats[0].zones.library.find((one) => nameOf(one) === name);
      t.act({ type: "move", ids: [id], zone });
      return id;
    },
    // What an instant with this text does, with the questions answered by `pick`.
    says(text, pick = (ask) => ask.ids.slice(0, ask.n)) {
      const does = Effects.spellOf(text, "Tester", "Instant")?.does;
      assert.ok(does, "not read: " + text);
      t.run([{ id: t.source, def: t.game.cards[t.source].def, side: 0, n: 1, does, says: "words" }], pick);
    },
    run(left, pick = (ask) => ask.ids.slice(0, ask.n)) {
      for (let i = 0; left.length && i < 20; i++) {
        const [first, ...others] = left,
          chosen = { ...first.chosen };
        for (const ask of Offers.asks(t.game, first)) chosen[ask.i] = pick(ask);
        const did = Offers.answer(t.game, [{ ...first, chosen }, ...others], kindOf);
        if (did.action.then.length) t.act(did.action);
        t.undone.push(...did.undone);
        left = did.rest;
      }
    },
  });
  t.source = t.put("Source");
  return t;
}

test("what is played this turn is over with the turn, and the next one has its own end", () => {
  const t = table(),
    [one, two] = t.top("Bear", "Bolt");
  t.says("Exile the top card of your library. You may play that card this turn.");
  t.says("Exile the top card of your library. Until the end of your next turn, you may play that card.");
  assert.deepEqual([t.zone(one), t.plays(one), t.plays(two)], ["exile", { till: true }, { till: { past: t.game.turn + 1 } }]);
  t.act({ type: "turn" });
  assert.deepEqual([t.plays(one), !!t.plays(two)], [undefined, true]);
  t.act({ type: "turn" });
  assert.equal(t.plays(two), undefined);
});

test("until the next end step is this turn, or the next one after that", () => {
  const t = table(),
    [one, two] = t.top("Bear", "Bear"),
    text = "Exile the top card of your library. You may play that card until your next end step.";
  t.says(text);
  assert.equal(t.plays(one).till, true);
  t.act({ type: "phase", to: "end" });
  t.says(text);
  t.act({ type: "turn" });
  assert.deepEqual([t.plays(one), !!t.plays(two)], [undefined, true]);
});

test("as long as it stays exiled there is no end, and it is forgotten when it leaves", () => {
  const t = table(),
    [one] = t.top("Bear");
  t.says("Exile the top card of your library. You may play that card for as long as it remains exiled.");
  for (let i = 0; i < 3; i++) t.act({ type: "turn" });
  assert.deepEqual(t.plays(one), { till: false });
  t.act({ type: "move", ids: [one], zone: "graveyard" });
  t.act({ type: "move", ids: [one], zone: "exile" });
  assert.equal(t.plays(one), undefined);
});

test("for as long as a card is there ends with that card", () => {
  const t = table(),
    [one] = t.top("Bear");
  t.act({ type: "move", ids: [one], zone: "exile" });
  t.act({ type: "allow", ids: [one], by: t.source });
  assert.deepEqual(t.plays(one), { till: { while: t.source } });
  t.act({ type: "move", ids: [t.source], zone: "graveyard" });
  assert.equal(t.plays(one), undefined);
  // And it is nothing when that one is gone already.
  t.act({ type: "allow", ids: [one], by: t.source });
  assert.equal(t.plays(one), undefined);
});

test("one of them may be played, and then none of the others", () => {
  const t = table(),
    ids = t.top("Bear", "Bolt", "Swamp");
  t.says("Exile the top three cards of your library. Until end of turn, you may play one of those cards.");
  assert.deepEqual(ids.map((id) => t.plays(id).left), [1, 1, 1]);
  t.act({ type: "move", ids: [ids[1]], zone: "stack" });
  assert.deepEqual(ids.map(t.plays), [undefined, undefined, undefined]);
  const two = table(),
    more = two.top("Bear", "Bolt", "Swamp");
  two.says("Exile the top three cards of your library. Until end of turn, you may play up to two of those cards.");
  // To put it in the graveyard is not to play it.
  two.act({ type: "move", ids: [more[0]], zone: "graveyard" });
  assert.equal(two.plays(more[1]).left, 2);
  two.act({ type: "move", ids: [more[2]], zone: "battlefield" });
  assert.equal(two.plays(more[1]).left, 1);
});

test("a land played from there is the one of the turn, and a spell is one that was cast", () => {
  const t = table(),
    [land, bear] = t.top("Swamp", "Bear");
  t.says("Exile the top two cards of your library. You may play those cards this turn.");
  t.act({ type: "move", ids: [land], zone: "battlefield" });
  t.act({ type: "move", ids: [bear], zone: "stack" });
  assert.equal(t.game.played, 1);
  assert.deepEqual(t.game.past.cast.map(({ id, from }) => [id, from]), [[bear, "exile"]]);
  // One that an effect puts there was not played.
  const [other] = t.top("Swamp");
  t.says("Exile the top card of your library. You may play that card this turn.");
  t.act({ type: "move", ids: [other], zone: "battlefield", cast: false });
  assert.equal(t.game.played, 1);
});

test("nobody casts a land, and nothing but a spell is offered without paying", () => {
  const t = table(),
    [land, bolt] = t.top("Swamp", "Bolt");
  t.says("Exile the top two cards of your library. Until end of turn, you may cast spells from among those exiled cards.");
  assert.deepEqual([t.plays(land), t.plays(bolt)], [undefined, { cast: true, till: true }]);
  const now = table(),
    ids = now.top("Swamp", "Bolt", "Bear"),
    asked = [];
  now.says("Exile the top three cards of your library. You may cast any number of spells from among them without paying their mana costs. Put the rest on the bottom of your library in a random order.", (ask) => (asked.push(ask.ids), [ids[1]]));
  assert.deepEqual(asked, [[ids[1], ids[2]]]);
  assert.deepEqual(ids.map(now.zone), ["library", "stack", "library"]);
  assert.deepEqual(now.undone, []);
});

test("a spell that would go to the graveyard goes to the exile when the permission says so", () => {
  const t = table(),
    bolt = t.put("Bolt", "graveyard");
  t.says("You may cast target instant or sorcery card from your graveyard this turn. If that spell would be put into your graveyard, exile it instead.");
  assert.deepEqual(t.plays(bolt), { cast: true, ends: "exile", till: true });
  t.act({ type: "move", ids: [bolt], zone: "stack" });
  assert.equal(Costs.ends(t.game, bolt).zone, "exile");
  const now = table(),
    other = now.put("Bolt", "graveyard");
  now.says("You may cast target instant card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, put it on the bottom of its owner's library instead.");
  assert.deepEqual([now.zone(other), Costs.ends(now.game, other).place], ["stack", "bottom"]);
});

test("what was exiled until a card leaves comes back from the exile and from nowhere else", () => {
  for (const dies of [false, true]) {
    const t = table(),
      bear = t.put("Bear"),
      hunter = t.put("Hunter");
    t.run(t.offers, () => [bear]);
    assert.deepEqual([t.zone(bear), t.plays(bear)], ["exile", { cast: true, till: false }]);
    // It was cast, and is over.
    if (dies) for (const zone of ["stack", "battlefield", "graveyard"]) t.act({ type: "move", ids: [bear], zone });
    t.act({ type: "move", ids: [hunter], zone: "graveyard" });
    t.run(t.offers);
    assert.equal(t.zone(bear), dies ? "graveyard" : "battlefield");
  }
});

test("the turn of the horde goes by, and an undo brings the permission back", () => {
  const it = Horde.table({ library: ["Zombie"], life: 500 }),
    id = it.game.seats[0].zones.library[0];
  it.do({ type: "move", ids: [id], zone: "exile" });
  it.do({ type: "allow", ids: [id], till: "nextEnd" });
  it.do({ type: "horde", do: "wake" });
  Horde.run(it, true);
  assert.ok(it.game.cards[id].plays);
  it.do({ type: "turn" });
  assert.equal(it.game.cards[id].plays, undefined);
  it.undo();
  assert.ok(it.game.cards[id].plays);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.deepEqual(again.game.cards[id].plays, it.game.cards[id].plays);
});

test("one of them is chosen before it may be played", () => {
  const t = table(),
    [bear, bolt] = t.top("Bear", "Bolt");
  t.says("Exile the top two cards of your library, then choose one of them. Until the end of your next turn, you may play that card.", () => [bolt]);
  assert.deepEqual([t.plays(bear), !!t.plays(bolt)], [undefined, true]);
});

test("what comes when it is not cast, and what the table does not know of it is for the person", () => {
  const text = "Reveal the top card of your library. You may cast it without paying its mana cost if its mana value is odd. If you don't cast it, draw a card.";
  for (const yes of [true, false]) {
    const t = table(),
      [bolt] = t.top("Bolt"),
      asked = [];
    t.says(text, (ask) => (asked.push(ask), yes ? ask.ids : []));
    assert.deepEqual([asked[0].ids, asked[0].kind.loose], [[bolt], ["its mana value is odd"]]);
    assert.deepEqual([t.zone(bolt), t.undone], [yes ? "stack" : "hand", []]);
  }
  const t = table(),
    [swamp, bear] = t.top("Swamp", "Bear");
  t.says("Exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost if the spell's mana value is 1 or less. If you don't, put that card into your hand.", (ask) => assert.fail(JSON.stringify(ask)));
  assert.deepEqual([t.zone(swamp), t.zone(bear)], ["exile", "hand"]);
});

test("who a card is of may play it, for the price that is said", () => {
  const t = table(),
    bear = t.put("Bear");
  t.says("Airbend target creature.", () => [bear]);
  assert.deepEqual(t.plays(bear), { cast: true, cost: "{2}", till: false });
  const it = Horde.table({ field: ["Zombie"], library: ["Zombie"] }),
    [zombie] = it.ids.field;
  const does = Effects.spellOf("Exile target creature. For as long as that card remains exiled, its owner may play it.", "Tester", "Instant").does,
    did = Offers.answer(it.game, [{ id: null, side: 0, n: 1, does, chosen: { 0: [zombie] }, says: "words" }], () => null);
  assert.deepEqual(did.action.then.map(({ type }) => type), ["move"]);
});

test("a copy of a card that was exiled is told, and the card is exiled", () => {
  const t = table(),
    bolt = t.put("Bolt", "graveyard");
  t.says("Exile target instant or sorcery card from a graveyard and copy it. You may cast the copy without paying its mana cost.", () => [bolt]);
  assert.deepEqual([t.zone(bolt), t.undone.map(({ says }) => says)], ["exile", ["Copy it. You may cast the copy without paying its mana cost."]]);
});
