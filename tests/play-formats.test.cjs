// The ways of playing: which one a deck is, what each one starts with, the companion,
// changing cards with the sideboard, the numbers that end a game, and more than one seat.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Formats = require("../src/play/formats.js"),
  Game = require("../src/play/game.js"),
  Record = require("../src/play/record.js");

function entry(name, type, line = {}, more = {}) {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, rarity: "rare", ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
}
const boss = (name, type, more) => entry(name, type, { section: "commander" }, more),
  side = (name, qty = 1, more) => entry(name, "Sorcery", { section: "sideboard", qty }, more),
  lands = (qty) => entry("Forest", "Basic Land — Forest", { qty }),
  others = (n, more) => Array.from({ length: n }, (_, i) => entry("Card " + i, "Creature — Bear", {}, more)),
  joins = { oracle_text: "Companion — Each permanent card has mana value 2 or less.\nLifelink" },
  chief = boss("Chief", "Legendary Creature — Elf");
const deal = (cards, more) => Cards.fromDeck({ cards, ...more }),
  start = (cards, more) => Record.start(deal(cards, more), { seed: 5 }),
  seat = (it) => it.game.seats[0],
  names = (it, zone) => seat(it).zones[zone].map((id) => Game.defOf(it.game, it.game.cards[id]).name);

test("the format comes from the commander and the size of the deck", () => {
  const is = (cards, more) => deal(cards, more).format;
  assert.equal(is([chief, lands(36), ...others(63)]), "commander");
  assert.equal(is([chief, lands(24), ...others(35)]), "brawl");
  assert.equal(is([boss("Jace", "Legendary Planeswalker — Jace"), boss("Opt", "Instant"), lands(58)]), "oathbreaker");
  assert.equal(is([boss("Wolf", "Creature — Wolf"), lands(99)]), "pauper");
  assert.equal(is([chief, lands(36), ...others(63, { rarity: "common" })]), "pauper");
  assert.equal(is([lands(24), ...others(36), side("Out", 15)]), "constructed");
  assert.equal(is([lands(17), ...others(23), side("Out", 20)]), "limited");
  // A list that forgot to say which one is the commander.
  assert.equal(is([lands(37), ...others(63)]), "commander");
  assert.equal(is([]), "constructed");
});

test("what the site of the deck says comes before what the cards say", () => {
  assert.equal(deal([chief, lands(99)], { playFormat: 20 }).format, "brawl");
  assert.equal(deal([chief, lands(99)], { playFormat: 17 }).format, "pauper");
  assert.equal(deal([lands(40)], { playFormat: 1 }).format, "constructed");
  assert.equal(deal([lands(40)], { playFormat: 7 }).format, "limited");
});

test("each format starts with its own life, first mulligan and first turn", () => {
  const seen = (playFormat) => {
    const it = start([chief, lands(99)], { playFormat }),
      { life, freeMulligan, limit } = it.game.options;
    it.do({ type: "mulligan" });
    const owed = Game.owedOf(seat(it), it.game.options);
    it.do({ type: "keep" });
    return [life, seat(it).life, freeMulligan, owed, seat(it).zones.hand.length, limit];
  };
  assert.deepEqual(seen(3), [40, 40, true, 0, 8, 21]);
  assert.deepEqual(seen(13), [25, 25, true, 0, 7, 0]);
  assert.deepEqual(seen(14), [20, 20, true, 0, 8, 0]);
  assert.deepEqual(seen(17), [30, 30, true, 0, 8, 16]);
  assert.deepEqual(seen(1), [20, 20, false, 1, 7, 0]);
});

test("another format in the opening changes the life and keeps the hand", () => {
  const it = start([chief, lands(99)]),
    hand = [...seat(it).zones.hand];
  it.do({ type: "options", set: Formats.optionsOf("pauper") });
  assert.equal(seat(it).life, 30);
  assert.deepEqual(seat(it).zones.hand, hand);
  it.do({ type: "restart", options: it.game.options });
  assert.deepEqual([seat(it).life, it.game.options.format], [30, "pauper"]);
});

test("the companion waits out of the deck and comes to the hand", () => {
  const friend = boss("Lurrus", "Legendary Creature — Cat", joins);
  let it = start([chief, friend, lands(99)]);
  assert.deepEqual(names(it, "command"), ["Chief"]);
  assert.deepEqual(names(it, "sideboard"), ["Lurrus"]);
  const id = seat(it).zones.sideboard[0];
  assert.ok(it.game.cards[id].companion);
  it.do({ type: "move", ids: [id], zone: "hand" });
  assert.ok(names(it, "hand").includes("Lurrus"));
  // Alone, it is the commander of the deck.
  it = start([friend, lands(99)]);
  assert.deepEqual([names(it, "command"), names(it, "sideboard")], [["Lurrus"], []]);
  // In a deck of sixty it is one of the cards of the sideboard.
  const { list } = deal([lands(60), side("Out", 2), side("Kaheera", 1, joins)]);
  assert.deepEqual(
    list.filter((line) => line.zone === "sideboard").map((line) => [line.n, !!line.companion]),
    [
      [2, false],
      [1, true],
    ],
  );
});

test("the signature spell pays its own tax", () => {
  const it = start([boss("Jace", "Legendary Planeswalker — Jace"), boss("Opt", "Instant"), lands(58)]),
    [jace, opt] = seat(it).zones.command;
  for (let i = 0; i < 2; i++) {
    it.do({ type: "move", ids: [opt], zone: "stack" });
    it.do({ type: "move", ids: [opt], zone: "command" });
  }
  it.do({ type: "move", ids: [jace], zone: "battlefield" });
  assert.deepEqual(seat(it).tax, { [opt]: 2, [jace]: 1 });
});

test("cards change places with the sideboard for the next game and the list stays", () => {
  const it = start([entry("Bolt", "Instant", { qty: 4 }), lands(56), side("Out", 3), side("Bolt", 1)]),
    { list, defs } = it.game,
    kind = (name) => Object.keys(it.game.defs).find((key) => it.game.defs[key].name === name),
    count = (name) => ["library", "hand"].flatMap((zone) => names(it, zone)).filter((each) => each === name).length;
  it.do({ type: "swap", swaps: { [kind("Bolt")]: -3, [kind("Out")]: 3 } });
  assert.deepEqual([count("Bolt"), count("Out"), seat(it).zones.sideboard.length], [1, 3, 4]);
  assert.equal(it.game.list, list);
  assert.deepEqual([it.game.step, seat(it).mulligans, it.game.turn], ["opening", 0, 0]);
  assert.deepEqual(Game.problems(it.game), []);
  // Another game goes on with the changed deck, and it can be put back.
  it.do({ type: "keep" });
  it.do({ type: "restart", deck: { defs, list, tokens: [] }, options: it.game.options });
  assert.equal(count("Out"), 3);
  it.do({ type: "swap", swaps: {} });
  assert.deepEqual([count("Bolt"), count("Out")], [4, 0]);
  // More than there is moves what there is.
  assert.equal(
    Game.swapped(list, { [kind("Out")]: 9 }).reduce((n, line) => n + (line.zone === "library" ? line.n : 0), 0),
    63,
  );
});

test("a sideboard that comes later joins the game that is on, and undo still works", () => {
  const it = start([lands(60)]);
  it.do({ type: "keep" });
  it.do({ type: "draw", n: 2 });
  const hand = names(it, "hand"),
    ids = [...seat(it).zones.hand];
  it.amend((game) => Game.withSide(game, deal([side("Out", 3), side("Kaheera", 1, joins)])));
  assert.deepEqual([names(it, "hand"), seat(it).zones.hand], [hand, ids]);
  assert.equal(seat(it).zones.sideboard.length, 4);
  assert.deepEqual(Game.problems(it.game), []);
  it.undo();
  it.undo();
  assert.deepEqual([seat(it).zones.hand.length, seat(it).zones.sideboard.length], [7, 4]);
  it.redo();
  assert.equal(it.game.list.length, 3);
  assert.deepEqual(Record.open(JSON.parse(JSON.stringify(it.save()))).game, it.game);
});

test("the numbers that end a game are said once, and the game goes on", () => {
  const it = start([chief, lands(99)]),
    said = (action) =>
      it
        .do(action)
        .filter((each) => each.what === "limit")
        .map(({ kind, n, from }) => [kind, n, from]);
  assert.deepEqual(said({ type: "damage", from: 1, by: 20 }), []);
  assert.deepEqual(said({ type: "damage", from: 2, by: 7 }), []);
  assert.deepEqual(said({ type: "damage", from: 1 }), [["damage", 21, 1]]);
  assert.deepEqual(said({ type: "damage", from: 1 }), []);
  assert.equal(seat(it).life, 40 - 29);
  // Taking it back gives the life back, and never more than there was.
  it.do({ type: "damage", from: 2, by: -9 });
  assert.deepEqual([seat(it).damage[2], seat(it).life], [0, 40 - 22]);
  assert.deepEqual(said({ type: "player", kind: "poison", by: 9 }), []);
  assert.deepEqual(said({ type: "proliferate", player: true }), [["poison", 10, undefined]]);
  assert.deepEqual(said({ type: "player", kind: "energy", by: 30 }), []);
  it.do({ type: "options", set: Formats.optionsOf("brawl") });
  assert.deepEqual(said({ type: "damage", from: 3, by: 30 }), []);
});

test("another seat has its own cards, and the turn goes around", () => {
  const horde = deal([lands(30), entry("Zombie", "Creature — Zombie", { qty: 60 })]),
    first = Game.start(deal([chief, lands(99)]), { seed: 3 }),
    step = (game, action) => Game.apply(game, action).game;
  let game = step(first, { type: "restart", others: [{ deck: horde, options: { life: 0, hand: 0 } }] });
  assert.deepEqual(
    game.seats.map((each) => [each.life, each.zones.hand.length, each.zones.library.length]),
    [
      [40, 7, 92],
      [0, 0, 90],
    ],
  );
  game = step(game, { type: "keep" });
  game = step(game, { type: "turn" });
  assert.deepEqual([game.active, game.turn, game.seats[1].zones.hand.length], [1, 1, 1]);
  const [top] = game.seats[1].zones.library;
  game = step(game, { type: "move", ids: [top], zone: "battlefield" });
  assert.deepEqual([game.seats[0].zones.battlefield.length, game.seats[1].zones.battlefield], [0, [top]]);
  game = step(game, { type: "mill", n: 5, seat: 1 });
  assert.equal(game.seats[1].zones.graveyard.length, 5);
  game = step(game, { type: "turn" });
  assert.deepEqual([game.active, game.turn, game.seats[0].zones.hand.length], [0, 2, 9]);
  assert.deepEqual(Game.problems(game), []);
});
