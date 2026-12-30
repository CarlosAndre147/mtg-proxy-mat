// The opponent nobody sees: what it may hit, that it is only asked, that all of it is undone,
// and that it answers about as often as the players it was measured on.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const {
    Game,
    Ghost,
    Keywords,
    Record,
    creature,
    entry,
    start,
    zone,
    find,
    field,
  } = require("./helpers/play-modes.cjs"),
  Odds = require("../src/play/ghost-odds.js"),
  Pool = require("../src/play/ghost-cards.js"),
  Place = require("../src/modes/ghost-place.js"),
  Random = require("../src/play/random.js");

const lands = (qty) => entry("Forest", "Basic Land — Forest", {}, { qty });
const chief = entry(
  "Chief",
  "Legendary Creature — Elf",
  { power: "3", toughness: "3", cmc: 4 },
  { section: "commander" },
);
const deck = [
  lands(20),
  creature("Cub", 1, 1, 1, "", { qty: 4 }),
  creature("Bear", 2, 2, 2, "", { qty: 12 }),
  creature("Giant", 6, 6, 6, "", { qty: 6 }),
  creature("Wall", 5, 5, 5, "Indestructible"),
  creature("Shy", 5, 5, 5, "Hexproof"),
  creature("Proud", 5, 5, 5, "Ward {2}"),
  creature("Pious", 5, 5, 5, "Protection from black and from red"),
  creature("Sure", 5, 5, 5, "This spell can't be countered."),
  entry("Boots", "Artifact — Equipment", { cmc: 2, oracle_text: "Equipped creature has haste and shroud.\nEquip {1}" }),
  entry("Shelter", "Enchantment", { cmc: 4, oracle_text: "Other permanents you control have indestructible." }),
  entry("Growth", "Sorcery", { cmc: 3 }, { qty: 6 }),
];
// A game under way with the ghost, and with an ask made to measure.
function playing({ level = "normal", cards = deck, seed = 7, off } = {}) {
  const it = start(cards, { seed });
  it.do({ type: "ghost", level, off });
  it.do({ type: "keep" });
  return it;
}
function asked(it, kind, card, ids, more = {}) {
  const { ghost } = it.game,
    ask = { id: "g" + (ghost.last + 1), kind, card, rival: 0, turn: it.game.turn, ids, ...more };
  const again = Record.open(JSON.parse(JSON.stringify({ ...it.save(), version: -1 })));
  // The same game from here on, with the question on the table.
  const now = { ...again.game, ghost: { ...ghost, last: ghost.last + 1, asks: [...ghost.asks, ask] } };
  return { it: Record.open({ version: -1, last: now }), id: ask.id };
}
const saved = (it, id, name, how) => Ghost.saved(it.game, id, Pool.find(name), how);

test("the cards of the ghost are whole: a price, a picture and something to hit", () => {
  assert.ok(Pool.LIST.length > 100);
  assert.equal(new Set(Pool.LIST.map((card) => card.name)).size, Pool.LIST.length);
  for (const card of Pool.LIST) {
    assert.match(card.id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, card.name);
    assert.ok(Number.isInteger(card.mana) && card.mana >= 0 && card.hits && card.in, card.name);
    assert.ok(Odds.KINDS.includes(card.kind), card.name);
    if (["damage", "shrink"].includes(card.does)) assert.ok(card.n > 0, card.name);
    assert.equal(Pool.defOf(card.name).faces[0].art.normal.includes(card.id), true);
  }
  // Every format has a removal for each colour, and something to counter with in blue.
  for (const format of Object.keys(Odds.FORMATS)) {
    for (const color of "WUBRG")
      assert.ok(
        Pool.LIST.some((card) => card.kind === "spot" && card.hits.includes("c") && Pool.fits(card, format, color)),
        format + color,
      );
    assert.ok(Pool.LIST.some((card) => card.kind === "counter" && Pool.fits(card, format, "U")));
  }
});

test("the levels go up, in every format, and no deck is made only of answers", () => {
  for (const [format, { decks }] of Object.entries(Odds.FORMATS)) {
    const mean = Odds.LEVELS.map((level) =>
      Object.keys(decks).reduce((sum, colors) => {
        const parts = Odds.deckOf(format, colors, level),
          all = Object.values(parts).reduce((a, b) => a + b);
        assert.ok(all < 1, format + colors + level);
        return sum + decks[colors][0] * (all - parts.land - parts.rock);
      }, 0),
    );
    assert.ok(mean[0] < mean[1] && mean[1] < mean[2], format);
  }
  for (let turn = 2; turn < 20; turn++) {
    const [easy, normal, hard] = Odds.LEVELS.map((level) => {
      const { chance, much } = Odds.pressure(level, turn);
      return chance * much.reduce((a, b) => a + b);
    });
    assert.ok(easy <= normal && normal <= hard, "turn " + turn);
    assert.ok(Odds.pressure("normal", turn).chance <= Odds.pressure("normal", turn + 1).chance);
  }
});

test("what is written on a card is read as keywords", () => {
  const read = (text) => Keywords.read(text);
  assert.deepEqual(read("Flying, first strike, vigilance, trample, haste").own.length, 5);
  assert.deepEqual(read("Trample, hexproof (This creature can't be the target…)").own, ["trample", "hexproof"]);
  assert.deepEqual(read("Ward {2} (Whenever…)\nWhen this enters, draw.").own, ["ward 2"]);
  assert.deepEqual(read("Ward—Pay 3 life.").own, ["ward pay 3 life"]);
  assert.deepEqual(read("Hexproof from black").own, ["hexproof from black"]);
  assert.deepEqual(read("Equipped creature gets +2/+2 and has protection from red and from white.").host, [
    "protection from red and from white",
  ]);
  assert.deepEqual(read("Other creatures you control have hexproof."), {
    team: ["hexproof"],
    others: true,
    all: false,
  });
  // Not always so, or not of the card.
  assert.equal(read("{1}: This creature gains indestructible until end of turn."), null);
  assert.equal(read('Create a token with "Hexproof".'), null);
  assert.equal(read("As long as you control a Forest, this creature has hexproof."), null);
  assert.equal(read(""), null);
});

test("an ability that is not known does not hide the others of its line", () => {
  const own = (text) => Keywords.read(text)?.own;
  assert.deepEqual(own("Flying, prowess"), ["flying"]);
  assert.deepEqual(own("Menace, prowess, haste"), ["menace", "haste"]);
  assert.deepEqual(own("Defender, reach, living weapon"), ["defender", "reach"]);
  assert.deepEqual(own("Flying, vigilance"), ["flying", "vigilance"]);
  // A sentence with a comma is not a list of abilities.
  assert.equal(Keywords.read("When this creature enters, target creature gains flying until end of turn."), null);
  assert.equal(Keywords.read("Prowess, landcycling"), null);
});

test("what cannot be hit is left out", () => {
  const it = playing();
  const [bear, giant, wall, shy, proud, pious] = field(it, "Bear", "Giant", "Wall", "Shy", "Proud", "Pious");
  const aimed = { aimed: true, mana: 0 };
  assert.equal(saved(it, bear, "Murder", aimed), null);
  assert.equal(saved(it, wall, "Murder", aimed), "indestructible");
  assert.equal(saved(it, wall, "Path to Exile", aimed), null);
  assert.equal(saved(it, shy, "Path to Exile", aimed), "hexproof");
  assert.equal(saved(it, shy, "Wrath of God"), null, "it does not point at anything");
  assert.equal(saved(it, proud, "Murder", aimed), "ward");
  assert.equal(saved(it, proud, "Murder", { aimed: true, mana: 2 }), null, "it can pay");
  assert.equal(saved(it, pious, "Murder", aimed), "protection");
  assert.equal(saved(it, pious, "Path to Exile", aimed), null);
  assert.equal(saved(it, pious, "Damnation"), null);
  assert.equal(saved(it, pious, "Blasphemous Act"), "protection");
  assert.equal(saved(it, giant, "Lightning Bolt", aimed), "toughness");
  assert.equal(saved(it, bear, "Lightning Bolt", aimed), null);
  assert.equal(saved(it, wall, "Toxic Deluge"), null, "it dies of having no toughness");
  assert.equal(saved(it, wall, "Diabolic Edict", aimed), null);

  const [boots, shelter] = field(it, "Boots", "Shelter");
  it.do({ type: "attach", ids: [boots], to: bear });
  assert.equal(saved(it, bear, "Path to Exile", aimed), "shroud");
  assert.equal(saved(it, giant, "Wrath of God"), "indestructible");
  assert.equal(saved(it, shelter, "Vindicate", aimed), null, "the others");
  it.do({ type: "count", ids: [shelter], kind: "Hexproof" });
  assert.equal(saved(it, shelter, "Vindicate", aimed), "hexproof", "a counter gives it too");
  it.do({ type: "set", ids: [giant], out: true });
  assert.equal(saved(it, giant, "Farewell"), "out");
});

test("a question waits without stopping the game, and yes, no or some are answers", () => {
  const base = playing();
  const [bear, giant] = field(base, "Bear", "Giant");
  const { it, id } = asked(base, "wipe", "Wrath of God", [bear, giant], { safe: {} });
  assert.ok(zone(it, "battlefield").includes(bear), "nothing happened yet");
  it.do({ type: "life", by: 2 });
  assert.equal(it.game.ghost.asks.length, 1);

  it.do({ type: "answer", id });
  assert.deepEqual(zone(it, "graveyard").slice(-2).sort(), [bear, giant].sort());
  assert.equal(it.game.ghost.asks.length, 0);
  it.undo();
  assert.ok(zone(it, "battlefield").includes(bear) && it.game.ghost.asks.length === 1, "one step back");

  it.do({ type: "answer", id, ok: false });
  assert.ok(zone(it, "battlefield").includes(bear) && zone(it, "battlefield").includes(giant));
  assert.equal(it.game.ghost.asks.length, 0);
  it.undo();

  it.do({ type: "answer", id, ids: [giant] });
  assert.ok(zone(it, "battlefield").includes(bear) && zone(it, "graveyard").includes(giant));
  assert.equal(it.do({ type: "answer", id }).length, 0, "there is nothing left to answer");
});

test("the next turn takes yes for an answer, and is still one step", () => {
  const base = playing();
  const [bear, giant] = field(base, "Bear", "Giant");
  const { it } = asked(base, "spot", "Murder", [giant]);
  const before = JSON.stringify(it.game);
  it.do({ type: "turn" });
  assert.ok(zone(it, "graveyard").includes(giant) && zone(it, "battlefield").includes(bear));
  assert.equal(JSON.stringify(it.undo()), before);
});

test("each answer goes where it should", () => {
  const cases = [
    ["spot", "Path to Exile", "exile"],
    ["spot", "Unsubstantiate", "hand"],
    ["spot", "Murder", "graveyard"],
    ["spot", "Chaos Warp", "library"],
  ];
  for (const [kind, card, to] of cases) {
    const base = playing(),
      [bear] = field(base, "Bear"),
      { it, id } = asked(base, kind, card, [bear]);
    it.do({ type: "answer", id });
    assert.equal(Game.whereIs(it.game, bear).zone, to, card);
    assert.deepEqual(Game.problems(it.game), []);
  }
  // The commander goes home, but for the hand.
  for (const [card, to] of [
    ["Path to Exile", "command"],
    ["Unsubstantiate", "hand"],
  ]) {
    const base = playing({ cards: [chief, ...deck] }),
      id = zone(base, "command")[0];
    base.do({ type: "move", ids: [id], zone: "battlefield" });
    const { it, id: ask } = asked(base, "spot", card, [id]);
    it.do({ type: "answer", id: ask });
    assert.equal(Game.whereIs(it.game, id).zone, to);
  }
  // A shield counter goes instead of the card.
  const base = playing(),
    [bear] = field(base, "Bear");
  base.do({ type: "count", ids: [bear], kind: "shield" });
  const { it, id } = asked(base, "spot", "Murder", [bear]);
  it.do({ type: "answer", id });
  assert.equal(Game.whereIs(it.game, bear).zone, "battlefield");
  assert.equal(it.game.cards[bear].counters.shield, undefined);
  // The attack takes life, all of it or what got past the blockers.
  const hit = asked(playing(), "attack", undefined, undefined, { by: 5 });
  hit.it.do({ type: "answer", id: hit.id, by: 2 });
  assert.equal(hit.it.game.seats[0].life, 18);
  hit.it.undo();
  hit.it.do({ type: "answer", id: hit.id });
  assert.equal(hit.it.game.seats[0].life, 15);
});

test("a card that is no longer there is left alone", () => {
  const base = playing(),
    [bear] = field(base, "Bear"),
    { it, id } = asked(base, "spot", "Murder", [bear]);
  it.do({ type: "move", ids: [bear], zone: "hand" });
  it.do({ type: "answer", id });
  assert.ok(zone(it, "hand").includes(bear));
});

/* ---- Many games ---- */

// Plays by a simple rule: a land and the dearest things there is mana for.
function playTurn(it) {
  const type = (id) => Game.faceOf(it.game, it.game.cards[id]).type,
    cost = (id) => Game.defOf(it.game, it.game.cards[id]).cmc,
    land = zone(it, "hand").find((id) => /Land/.test(type(id)));
  if (land) it.do({ type: "move", ids: [land], zone: "battlefield" });
  let mana = zone(it, "battlefield").filter((id) => /Land/.test(type(id))).length;
  for (;;) {
    const id = zone(it, "hand")
      .filter((each) => !/Land/.test(type(each)) && cost(each) <= mana)
      .sort((a, b) => cost(b) - cost(a))[0];
    if (!id) return;
    mana -= cost(id);
    const sorcery = /Sorcery/.test(type(id));
    it.do({ type: "move", ids: [id], zone: sorcery ? "stack" : "battlefield" });
    if (sorcery && zone(it, "stack").includes(id)) it.do({ type: "move", ids: [id], zone: "graveyard" });
  }
}
const asksOf = (it) =>
  Array.from({ length: it.length }, (_, n) => it.toldAt(n))
    .flat()
    .filter((each) => each.what === "ask");

test("the same seed brings the same ghost, and it does not touch the shuffles", () => {
  const run = (seed, level) => {
    const it = start(deck, { seed });
    if (level) it.do({ type: "ghost", level });
    it.do({ type: "keep" });
    for (let turn = 0; turn < 8; turn++) {
      playTurn(it);
      it.do({ type: "turn" });
    }
    return it;
  };
  assert.deepEqual(asksOf(run(3, "hard")), asksOf(run(3, "hard")));
  assert.notDeepEqual(asksOf(run(3, "hard")), asksOf(run(4, "hard")));
  assert.equal(run(3).game.luck, run(3, "hard").game.luck);
  const plain = start(deck, { seed: 3 }),
    haunted = start(deck, { seed: 3 });
  haunted.do({ type: "ghost", level: "hard" });
  assert.deepEqual(zone(plain, "library"), zone(haunted, "library"));
});

test("undone to the first hand and played again, saved and opened, it is the same game", () => {
  const it = playing({ level: "hard", seed: 11 });
  for (let turn = 0; turn < 12; turn++) {
    playTurn(it);
    const [ask] = it.game.ghost.asks;
    if (ask) it.do({ type: "answer", id: ask.id, ok: turn % 3 > 0 });
    it.do({ type: "turn" });
  }
  assert.ok(asksOf(it).length > 5);
  const last = JSON.stringify(it.game),
    n = it.length;
  while (it.canUndo) {
    it.undo();
    assert.deepEqual(Game.problems(it.game), []);
  }
  assert.equal(it.game.ghost, undefined);
  it.goTo(n);
  assert.equal(JSON.stringify(it.game), last);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.equal(JSON.stringify(again.game), last);
  again.goTo(0);
  again.goTo(n);
  assert.equal(JSON.stringify(again.game), last);
});

test("it aims at what it can hit, rests after a sweeper, and never asks for what is turned off", () => {
  let sweeps = 0,
    asks = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const it = playing({ level: "hard", cards: [chief, ...deck], seed, off: ["hand"] });
    let swept = -9;
    for (let turn = 0; turn < 14; turn++) {
      playTurn(it);
      const before = it.game.turn;
      it.do({ type: "turn" });
      const now = it.game.ghost.asks;
      assert.ok(now.filter((ask) => ask.kind === "wipe").length <= 1);
      assert.ok(now.filter((ask) => !["wipe", "attack"].includes(ask.kind)).length <= 2);
      for (const ask of now) {
        asks++;
        assert.notEqual(ask.kind, "hand");
        if (ask.kind === "attack") {
          assert.ok(ask.by > 0);
          continue;
        }
        const card = Pool.find(ask.card),
          rival = it.game.ghost.rivals[ask.rival];
        assert.ok(Pool.fits(card, "commander", rival.colors) || it.game.ghost.format !== "commander");
        for (const id of ask.ids) assert.ok(Game.whereIs(it.game, id));
        if (ask.kind === "spot") {
          assert.equal(Ghost.saved(it.game, ask.ids[0], card, { aimed: true, mana: 99 }), null);
          assert.ok(!/Land/.test(Game.faceOf(it.game, it.game.cards[ask.ids[0]]).type));
        }
        if (ask.kind === "wipe") {
          sweeps++;
          assert.ok(before - swept > 3, `turns ${swept} and ${before}`);
          swept = before;
          for (const id of ask.ids) assert.equal(ask.safe[id], undefined);
        }
      }
    }
    assert.deepEqual(Game.problems(it.game), []);
  }
  assert.ok(sweeps > 20 && asks > 200);
});

test("only a spell that was cast is countered: not a land, a token, a blink, nor what cannot be", () => {
  const loud = (it) => {
    // A rival with nothing but counterspells.
    const rivals = it.game.ghost.rivals.map((rival) => ({
      ...rival,
      mana: 9,
      spent: 0,
      hand: Array(30).fill("Counterspell"),
    }));
    return Record.open({ version: -1, last: { ...it.game, ghost: { ...it.game.ghost, rivals } } });
  };
  const seen = { cast: 0, other: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    const base = playing({ seed }),
      ids = ["Giant", "Forest", "Sure", "Bear"].map((name) => find(base, name));
    base.do({ type: "move", ids: ids.slice(0, 3), zone: "hand" });
    base.do({ type: "move", ids: [ids[3]], zone: "exile" });
    const it = loud(base),
      count = () => it.game.ghost.asks.filter((ask) => ask.kind === "counter").length;
    it.do({ type: "move", ids: [ids[1]], zone: "battlefield" });
    it.do({ type: "move", ids: [ids[2]], zone: "battlefield" });
    it.do({ type: "move", ids: [ids[3]], zone: "battlefield" });
    it.do({ type: "create", of: ids[2] });
    seen.other += count();
    it.do({ type: "move", ids: [ids[0]], zone: "battlefield" });
    seen.cast += count();
    const [ask] = it.game.ghost.asks;
    if (!ask) continue;
    assert.deepEqual(ask.ids, [ids[0]]);
    it.do({ type: "answer", id: ask.id });
    assert.equal(Game.whereIs(it.game, ids[0]).zone, "graveyard");
  }
  assert.deepEqual(seen, { cast: 12, other: 0 });
});

test("it can come in the middle of a game, change its mind and go away", () => {
  const it = start(deck);
  it.do({ type: "keep" });
  for (let i = 0; i < 6; i++) it.do({ type: "turn" });
  it.do({ type: "ghost" });
  assert.equal(it.game.ghost.level, "normal");
  assert.ok(it.game.ghost.rivals.every((rival) => rival.mana > 1 && rival.hand.length <= 3));
  assert.equal(it.game.ghost.asks.length, 0);
  const { rivals } = it.game.ghost;
  it.do({ type: "ghost", off: ["wipe"] });
  assert.equal(it.game.ghost.rivals, rivals, "the same one, with less to say");
  it.do({ type: "restart" });
  assert.deepEqual([it.game.ghost.level, it.game.ghost.off], ["normal", ["wipe"]]);
  assert.ok(it.game.ghost.rivals.every((rival) => rival.mana === 0));
  it.do({ type: "ghost", level: null });
  assert.equal(it.game.ghost, null);
  it.do({ type: "keep" });
  it.do({ type: "turn" });
});

test("in a draft it answers about as often as the players of 17Lands did", () => {
  const cards = [
    lands(17),
    ...[1, 2, 2, 3, 3, 4, 4, 5, 6].map((n, i) => creature("Beast " + i, n, n, n, "", { qty: 2 })),
    entry("Growth", "Sorcery", { cmc: 2 }, { qty: 5 }),
  ];
  const games = 500,
    seen = {};
  for (let seed = 1; seed <= games; seed++) {
    const it = start(cards, { seed: seed * 7919, options: { format: "limited" } });
    it.do({ type: "ghost" });
    it.do({ type: "keep" });
    for (let turn = 0; turn < 9; turn++) {
      playTurn(it);
      it.do({ type: "turn" });
    }
    for (const { kind, by } of asksOf(it)) {
      seen[kind] = (seen[kind] || 0) + 1 / games;
      if (by) seen.damage = (seen.damage || 0) + by / games;
    }
  }
  // Measured in their games, of nine turns on average: 2.07 removals, 0.12 sweepers, 0.17
  // counterspells and 0.19 of discard cast by a player, and 9.9 damage taken.
  const near = (value, least, most) => assert.ok(value > least && value < most, JSON.stringify(seen));
  near(seen.spot, 1.7, 2.5);
  near(seen.wipe, 0.03, 0.2);
  near(seen.counter, 0.08, 0.28);
  near(seen.hand, 0.08, 0.3);
  near(seen.damage, 8, 12);
});

test("its luck does not follow that of the deck", () => {
  const it = start(deck, { seed: 21 });
  it.do({ type: "ghost" });
  let { luck } = it.game;
  // Where the shuffles of the deck will go by.
  for (let i = 0; i < 2000; i++) {
    assert.notEqual(luck, it.game.ghost.luck);
    [, luck] = Random.next(luck);
  }
});

test("a card touched in a question goes out and comes back, or takes the place of another", () => {
  const it = playing();
  const [a, b, c, wall, land] = field(it, "Bear", "Bear", "Bear", "Wall", "Forest");
  const sweep = { kind: "wipe", card: "Wrath of God", ids: [a, b], safe: { [wall]: "indestructible" } };
  assert.deepEqual(Ghost.choices(it.game, sweep).sort(), [a, b, wall].sort(), "what it left alone can be put in");
  assert.deepEqual(Ghost.touched(sweep, [a, b], a), [b]);
  assert.deepEqual(Ghost.touched(sweep, [b], a), [b, a]);
  const edict = { kind: "spot", card: "Diabolic Edict", ids: [a], among: "battlefield" },
    may = Ghost.choices(it.game, edict);
  assert.ok([a, b, c, wall].every((id) => may.includes(id)) && !may.includes(land), "any creature, and no land");
  assert.deepEqual(Ghost.touched(edict, [a], c), [c], "one is given up all the same");
  assert.deepEqual(Ghost.touched(edict, [c], c), [c]);
});

test("the answer lies off its target, inside the table", () => {
  const area = { x: 0, y: 0, w: 380, h: 420 };
  for (const near of [
    { x: 10, y: 10, w: 90, h: 126 },
    { x: 145, y: 147, w: 90, h: 126 },
    { x: 280, y: 280, w: 90, h: 126 },
  ]) {
    const box = { ...Place.find({ area, w: 104, h: 145, near, targets: [near] }), w: 104, h: 145 };
    assert.equal(Place.shared(box, near), 0);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= area.w && box.y + box.h <= area.h);
  }
  // With no room at all it is still on the table.
  const small = Place.find({ area: { x: 5, y: 5, w: 60, h: 60 }, w: 104, h: 145, near: { x: 0, y: 0, w: 60, h: 60 } });
  assert.deepEqual(small, { x: 5, y: 5 });
});

test("the number of an attack goes near the life, and over no card", () => {
  const area = { x: 6, y: 6, w: 378, h: 600 },
    want = { x: 40, y: 52 },
    size = { w: 150, h: 44 },
    row = [0, 1, 2, 3].map((i) => ({ x: 20 + i * 88, y: 60, w: 74, h: 103 })),
    free = Place.aside({ area, want, ...size });
  assert.deepEqual([free.x, free.y, free.clear], [40, 52, true], "where it is wanted, with nothing there");
  const at = Place.aside({ area, want, ...size, others: row });
  assert.ok(at.clear && row.every((box) => !Place.shared(box, { ...at, ...size })));
  assert.ok(at.y < 200, "and no farther than it has to be");
  const full = Place.aside({ area: { x: 0, y: 0, w: 100, h: 60 }, want, ...size, others: [{ x: 0, y: 0, w: 100, h: 60 }] });
  assert.deepEqual([full.x, full.y, full.clear], [0, 16, false], "there is always one");
});
