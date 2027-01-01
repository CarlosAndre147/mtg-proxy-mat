// The game with no page: every action, that no card is lost or made twice whatever is
// done, undoing back to the first hand, and saving.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Random = require("../src/play/random.js"),
  Record = require("../src/play/record.js");

const scan = (id) => ({ image_uris: { normal: `n/${id}`, large: `l/${id}` } });
function entry(name, type, more = {}, line = {}) {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, ...scan(name), ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
}
const turnsInto = (name, front, back) =>
  entry(name, `${front} // ${back}`, {
    layout: "transform",
    image_uris: undefined,
    card_faces: [
      { name: name.split(" // ")[0], type_line: front, power: "1", toughness: "1", ...scan(name + "-a") },
      { name: name.split(" // ")[1], type_line: back, loyalty: "4", ...scan(name + "-b") },
    ],
  });
const deckOf = (more = []) => ({
  cards: [
    entry("Forest", "Basic Land — Forest", {}, { qty: 20 }),
    entry("Bear", "Creature — Bear", { power: "2", toughness: "2", cmc: 2 }, { qty: 12 }),
    entry("Bolt", "Instant", { cmc: 1 }, { qty: 6 }),
    entry("Sword", "Artifact — Equipment", { cmc: 3 }, { qty: 4 }),
    entry("Teferi", "Legendary Planeswalker — Teferi", { loyalty: "4" }),
    entry("Saga", "Enchantment — Saga", {}),
    entry("Goyf", "Creature — Lhurgoyf", { power: "*", toughness: "1+*" }),
    turnsInto("Kytheon // Gideon", "Legendary Creature — Human", "Legendary Planeswalker — Gideon"),
    entry("Beast", "Token Creature — Beast", { layout: "token", power: "3", toughness: "3" }, { section: "tokens" }),
    ...more,
  ],
});
const commander = entry("Chief", "Legendary Creature — Elf", { power: "3", toughness: "3" }, { section: "commander" });
const play = (deck = deckOf(), options, seed = 7) => Record.start(Cards.fromDeck(deck), { seed, options });
const zone = (it, name) => it.game.seats[0].zones[name];
const find = (it, name, where) =>
  (where ? zone(it, where) : Object.keys(it.game.cards)).find(
    (id) => Game.defOf(it.game, it.game.cards[id]).name === name,
  );
const field = (it, ...names) =>
  names.map((name) => {
    const id = find(it, name, "library") || find(it, name, "hand");
    it.do({ type: "move", ids: [id], zone: "battlefield" });
    return id;
  });
const card = (it, id) => it.game.cards[id];

test("a deck becomes kinds of card, with the zone each one starts in", () => {
  const { defs, list, tokens } = Cards.fromDeck(
    deckOf([
      commander,
      entry("Out", "Instant", {}, { section: "sideboard", qty: 2 }),
      entry("Maybe", "Instant", {}, { section: "maybeboard" }),
    ]),
  );
  assert.deepEqual(list.map((line) => [line.n, line.zone]).at(-2), [1, "command"]);
  assert.deepEqual(list.at(-1).zone, "sideboard");
  assert.equal(list.length, 10);
  assert.equal(tokens.length, 1);
  const two = Object.values(defs).find((def) => def.plain.startsWith("Kytheon"));
  assert.deepEqual(
    two.faces.map((face) => face.name),
    ["Kytheon", "Gideon"],
  );
  assert.equal(two.faces[1].art.normal, "n/Kytheon // Gideon-b");
});

test("an aura says what it enchants, and nothing else does", () => {
  const aura = (name, oracle_text, type = "Enchantment — Aura") => entry(name, type, { oracle_text }),
    { defs } = Cards.fromDeck(
      deckOf([
        aura("Wings", "Flash\nEnchant creature you control\nEnchanted creature has flying."),
        aura("Growth", "Enchant land (Target a land as you cast this.)\nWhenever a creature dies, draw a card."),
        aura("Arrest", "Enchant creature or planeswalker\nIt can't attack."),
        aura("Curse", "Enchant player\nThat creature's player loses 1 life."),
        aura("Glory", "Enchant creature", "Enchantment"),
      ]),
    ),
    of = (name) => Object.values(defs).find((def) => def.plain === name || def.name === name).faces[0];
  assert.deepEqual(of("Wings").enchants, ["creature"]);
  assert.equal(of("Wings").enchantsOwn, true);
  assert.deepEqual(of("Growth").enchants, ["land"]);
  assert.deepEqual(of("Arrest").enchants, ["creature", "planeswalker"]);
  for (const name of ["Growth", "Arrest"]) assert.equal(of(name).enchantsOwn, undefined);
  for (const name of ["Curse", "Glory"]) assert.equal(of(name).enchants, undefined);
});

test("lands left out of the PDF are still in the deck that is played", () => {
  const deck = deckOf();
  deck.deferredEntries = [
    {
      name: "Island",
      qty: 5,
      section: "mainboard",
      card: { oracle_id: "i", id: "i1", name: "Island", type_line: "Basic Land — Island", ...scan("i") },
    },
  ];
  const it = play(deck);
  assert.equal(Object.values(it.game.cards).filter((c) => it.game.defs[c.def].name === "Island").length, 5);
});

test("the names the person wrote are the ones on the table", () => {
  const own = entry("Bear", "Creature — Bear", {}, { customArt: [{ name: "Rex" }] });
  const { defs } = Cards.fromDeck(
    { cards: [own, entry("Bear", "Creature — Bear")] },
    { nameOf: (c) => c.customArt?.[0]?.name || c.name, mark: (c) => JSON.stringify(c.customArt || "") },
  );
  assert.deepEqual(
    Object.values(defs)
      .map((def) => def.name)
      .sort(),
    ["Bear", "Rex"],
  );
});

test("the numbers the person wrote are the ones the card starts from, on each side", () => {
  const own = (name, type, more, ...stats) =>
      entry(name, type, more, { customArt: stats.map((text) => text && { name: "", stats: text }) }),
    face = (name, type, more) => ({ name, type_line: type, image_uris: scan(name).image_uris, ...more });
  const two = own(
      "Kytheon // Gideon",
      "Creature // Planeswalker",
      {
        layout: "transform",
        card_faces: [
          face("Kytheon", "Creature", { power: "2", toughness: "1" }),
          face("Gideon", "Planeswalker", { loyalty: "4" }),
        ],
      },
      "*/1½",
      "7",
    ),
    { defs } = Cards.fromDeck({
      cards: [
        own("Bear", "Creature — Bear", { power: "2", toughness: "2" }, "7/9"),
        own("Jace", "Planeswalker — Jace", { loyalty: "3" }, "X"),
        own("Siege", "Battle — Siege", { defense: "5" }, "8"),
        own("Cub", "Creature — Bear", { power: "1", toughness: "1" }, null),
        two,
      ],
    }),
    of = (name) => Object.values(defs).find((def) => def.plain.startsWith(name)).faces;
  assert.deepEqual([of("Bear")[0].power, of("Bear")[0].toughness], ["7", "9"]);
  assert.deepEqual([of("Cub")[0].power, of("Cub")[0].toughness], ["1", "1"]);
  assert.deepEqual(Cards.startsWith(of("Jace")[0]), {}, "X is chosen by who plays");
  assert.deepEqual(Cards.startsWith(of("Siege")[0]), { defense: 8 });
  assert.deepEqual([of("Kytheon")[0].power, of("Kytheon")[0].toughness], ["*", "1½"]);
  assert.deepEqual(Cards.startsWith(of("Kytheon")[1]), { loyalty: 7 });

  const it = play({ cards: [two] }),
    [id] = zone(it, "hand");
  it.do({ type: "move", ids: [id], zone: "battlefield" });
  it.do({ type: "count", ids: [id], kind: "+1/+1", by: 2 });
  assert.deepEqual(Game.strengthOf(it.game, it.game.cards[id]), ["*+2", "3½"]);
  it.do({ type: "flip", ids: [id] });
  assert.equal(it.game.cards[id].counters.loyalty, 7);
});

test("the opening follows the kind of deck", () => {
  const it = play();
  assert.deepEqual([it.game.seats[0].life, zone(it, "hand").length, it.game.step], [20, 7, "opening"]);
  const chief = play(deckOf([commander]));
  assert.equal(chief.game.seats[0].life, 40);
  assert.equal(zone(chief, "command").length, 1);
  assert.equal(chief.game.options.freeMulligan, true);
  it.do({ type: "options", set: { hand: 5, life: 25 } });
  assert.deepEqual([it.game.seats[0].life, zone(it, "hand").length, zone(it, "library").length], [25, 5, 41]);
});

test("the mulligan draws a whole hand again and is paid for when it is kept", () => {
  const it = play();
  it.do({ type: "mulligan" });
  it.do({ type: "mulligan" });
  assert.equal(zone(it, "hand").length, 7);
  assert.equal(Game.owedOf(it.game.seats[0], it.game.options), 2);
  const bottom = zone(it, "hand").slice(1, 3);
  it.do({ type: "keep", bottom });
  assert.equal(zone(it, "hand").length, 5);
  assert.deepEqual(zone(it, "library").slice(-2), bottom);
  assert.deepEqual([it.game.turn, it.game.step], [1, "play"]);
  const free = play(deckOf([commander]));
  free.do({ type: "mulligan" });
  assert.equal(Game.owedOf(free.game.seats[0], free.game.options), 0);
  free.do({ type: "keep" });
  assert.equal(zone(free, "hand").length, 8, "with a commander turn one draws");
});

test("the same seed deals the same game", () => {
  const hands = [play(deckOf(), {}, 3), play(deckOf(), {}, 3), play(deckOf(), {}, 4)].map((it) =>
    zone(it, "hand").join(),
  );
  assert.equal(hands[0], hands[1]);
  assert.notEqual(hands[0], hands[2]);
});

test("a game knows its seed, and starting again with it deals the same opening", () => {
  const it = play(deckOf(), {}, 3),
    hand = zone(it, "hand").join(),
    { seed } = it.game;
  it.do({ type: "mulligan" });
  assert.equal(it.game.seed, seed, "a mulligan is of the same game");
  it.do({ type: "restart" });
  assert.notEqual(it.game.seed, seed);
  assert.notEqual(zone(it, "hand").join(), hand);
  it.do({ type: "restart", seed });
  assert.deepEqual([it.game.seed, zone(it, "hand").join()], [seed, hand]);
});

test("a shuffle puts every card anywhere", () => {
  let luck = 1,
    mixed;
  const first = Array(5).fill(0);
  for (let i = 0; i < 5000; i++) {
    [mixed, luck] = Random.shuffle([0, 1, 2, 3, 4], luck);
    first[mixed[0]]++;
  }
  for (const n of first) assert.ok(Math.abs(n - 1000) < 130, first.join());
});

test("drawing takes from the top, or the bottom, and stops with the library", () => {
  const it = play();
  const [top, second] = zone(it, "library"),
    last = zone(it, "library").at(-1);
  it.do({ type: "draw", n: 2 });
  it.do({ type: "draw", from: "bottom" });
  assert.deepEqual([top, second, last].filter((id) => !zone(it, "hand").includes(id)), []);
  const told = it.do({ type: "draw", n: 500 });
  assert.equal(zone(it, "library").length, 0);
  assert.ok(told.some((line) => line.what === "empty"));
  it.do({ type: "turn" });
  assert.deepEqual(Game.problems(it.game), []);
});

test("the hand comes in order: the lands, then by cost, color and name", () => {
  const cards = [
      entry("Angel", "Creature — Angel", { cmc: 5, color_identity: ["W"] }),
      entry("Rock", "Artifact", { cmc: 2 }),
      entry("Duel", "Sorcery", { cmc: 2, color_identity: ["R", "W"] }),
      entry("Elf", "Creature — Elf", { cmc: 2, color_identity: ["G"] }),
      entry("Bat", "Creature — Bat", { cmc: 2, color_identity: ["B"] }),
      entry("Ape", "Creature — Ape", { cmc: 2, color_identity: ["G"] }),
      entry("Swamp", "Basic Land — Swamp", { color_identity: ["B"] }),
      entry("Plains", "Basic Land — Plains", { color_identity: ["W"] }),
    ],
    it = Record.start(Cards.fromDeck({ cards }), { seed: 3, options: { hand: 5 } }),
    names = (one = it) => zone(one, "hand").map((id) => Game.defOf(one.game, card(one, id)).name),
    all = ["Plains", "Swamp", "Bat", "Ape", "Elf", "Duel", "Rock", "Angel"];
  assert.deepEqual(names(), all.filter((name) => names().includes(name)));
  it.do({ type: "keep" });
  it.do({ type: "draw", n: 3 });
  assert.deepEqual(names(), all);
  // Moved by hand, a card stays where it was left, and one that comes back finds its place.
  it.do({ type: "move", ids: [find(it, "Angel")], zone: "hand", place: 0 });
  it.do({ type: "move", ids: [find(it, "Bat")], zone: "battlefield" });
  it.do({ type: "move", ids: [find(it, "Bat")], zone: "hand" });
  assert.equal(names()[0], "Angel");
  assert.deepEqual(names().filter((name) => name !== "Angel"), all.slice(0, -1));
  // A game that began before this takes them as they are drawn.
  const saved = it.save(),
    old = Record.open({ ...saved, first: { ...saved.first, reads: 2 }, records: [] });
  const [next] = zone(old, "library");
  if (next) {
    old.do({ type: "draw" });
    assert.equal(zone(old, "hand").at(-1), next);
  }
});

test("a turn untaps, draws and forgets what lasted until the end of the last one", () => {
  const it = play();
  const [bear, land, sword] = field(it, "Bear", "Forest", "Sword");
  it.do({ type: "tap", ids: [bear, land, sword], on: true });
  it.do({ type: "strength", ids: [bear], until: [3, 3] });
  it.do({ type: "count", ids: [land], kind: "stun" });
  it.do({ type: "set", ids: [sword], stay: true });
  assert.deepEqual(Game.strengthOf(it.game, card(it, bear)), ["5", "5"]);
  const hand = zone(it, "hand").length;
  it.do({ type: "turn" });
  assert.equal(zone(it, "hand").length, hand + 1);
  assert.deepEqual(
    [bear, land, sword].map((id) => card(it, id).tapped),
    [false, true, true],
  );
  assert.equal(card(it, land).counters.stun, undefined);
  assert.deepEqual(Game.strengthOf(it.game, card(it, bear)), ["2", "2"]);
  it.do({ type: "options", set: { draw: false, untap: false } });
  it.do({ type: "tap", ids: [bear] });
  it.do({ type: "turn" });
  assert.equal(zone(it, "hand").length, hand + 1);
  assert.equal(card(it, bear).tapped, true);
  it.do({ type: "untap" });
  assert.ok(zone(it, "battlefield").every((id) => !card(it, id).tapped));
});

test("cards enter with what is printed on them, and leave clean", () => {
  const it = play();
  const [walker, saga, bear] = field(it, "Teferi", "Saga", "Bear");
  assert.deepEqual(card(it, walker).counters, { loyalty: 4 });
  assert.deepEqual(card(it, saga).counters, { lore: 1 });
  it.do({ type: "count", ids: [bear], kind: "+1/+1", by: 2 });
  it.do({ type: "count", ids: [bear], kind: "-1/-1", by: 1 });
  assert.deepEqual(Game.strengthOf(it.game, card(it, bear)), ["3", "3"]);
  it.do({ type: "double", ids: [bear], kind: "+1/+1" });
  it.do({ type: "proliferate", ids: [bear, walker] });
  assert.deepEqual(card(it, bear).counters, { "+1/+1": 5, "-1/-1": 2 });
  assert.equal(card(it, walker).counters.loyalty, 5);
  it.do({ type: "tap", ids: [bear] });
  it.do({ type: "move", ids: [bear], zone: "graveyard" });
  assert.deepEqual([card(it, bear).tapped, card(it, bear).counters], [false, {}]);
  const [goyf] = field(it, "Goyf");
  it.do({ type: "count", ids: [goyf], kind: "+1/+1" });
  assert.deepEqual(Game.strengthOf(it.game, card(it, goyf)), ["*+1", "1+*+1"]);
  it.do({ type: "strength", ids: [goyf], pt: [6, 7] });
  assert.deepEqual(Game.strengthOf(it.game, card(it, goyf)), ["7", "8"]);
  // Written as it is seen on the table, with what the counters already give.
  it.do({ type: "strength", ids: [goyf], size: [3, 4] });
  assert.deepEqual(Game.strengthOf(it.game, card(it, goyf)), ["3", "4"]);
  it.do({ type: "count", ids: [goyf], kind: "+1/+1", by: 1 });
  assert.deepEqual(Game.strengthOf(it.game, card(it, goyf)), ["4", "5"]);
});

test("two faces, and the face chosen in the hand", () => {
  const it = play();
  const [id] = field(it, "Kytheon");
  it.do({ type: "flip", ids: [id] });
  assert.equal(Game.faceOf(it.game, card(it, id)).name, "Gideon");
  assert.equal(card(it, id).counters.loyalty, 4);
  it.do({ type: "move", ids: [id], zone: "hand" });
  assert.equal(card(it, id).side, 0);
  it.do({ type: "flip", ids: [id] });
  it.do({ type: "move", ids: [id], zone: "battlefield" });
  assert.equal(card(it, id).side, 1);
  it.do({ type: "down", ids: [id], on: true });
  assert.deepEqual(Game.strengthOf(it.game, card(it, id)), ["2", "2"]);
});

test("what is attached follows its host and lets go when it leaves", () => {
  const it = play();
  const [bear, sword] = field(it, "Bear", "Sword");
  it.do({ type: "attach", ids: [sword], to: bear });
  assert.equal(card(it, sword).on, bear);
  it.do({ type: "attach", ids: [bear], to: sword });
  assert.equal(card(it, bear).on, null, "not in a circle");
  it.do({ type: "move", ids: [bear], zone: "exile" });
  assert.equal(card(it, sword).on, null);
  assert.ok(zone(it, "battlefield").includes(sword));
});

test("a token leaves the game with the battlefield, and undo brings it back", () => {
  const it = play();
  it.do({ type: "create", key: it.game.tokens[0], n: 3 });
  const [one] = zone(it, "battlefield");
  const told = it.do({ type: "move", ids: [one], zone: "graveyard" });
  assert.deepEqual(told[0], { what: "gone", id: one, from: "battlefield", zone: "graveyard", seat: 0 });
  assert.equal(zone(it, "graveyard").length, 0);
  assert.equal(card(it, one), undefined);
  it.undo();
  assert.equal(zone(it, "battlefield").length, 3);
  const [bear] = field(it, "Bear");
  it.do({ type: "create", of: bear });
  const copy = zone(it, "battlefield").at(-1);
  assert.ok(card(it, copy).token);
  assert.deepEqual(Game.strengthOf(it.game, card(it, copy)), ["2", "2"]);
  it.do({ type: "copy", ids: [zone(it, "battlefield")[0]], of: bear });
  assert.equal(Game.defOf(it.game, card(it, zone(it, "battlefield")[0])).name, "Bear");
});

test("the commander costs more each time it leaves its zone", () => {
  const it = play(deckOf([commander]));
  const id = zone(it, "command")[0];
  for (const n of [1, 2]) {
    it.do({ type: "move", ids: [id], zone: "stack" });
    it.do({ type: "move", ids: [id], zone: "battlefield" });
    assert.equal(it.game.seats[0].tax[id], n);
    it.do({ type: "move", ids: [id], zone: "command" });
  }
  assert.equal(it.game.spells, 2, "through the stack it counts once");
});

test("cards go to any place of the library", () => {
  const it = play();
  const [a, b] = zone(it, "hand");
  it.do({ type: "move", ids: [a, b], zone: "library", place: "top" });
  assert.deepEqual(zone(it, "library").slice(0, 2), [a, b]);
  it.do({ type: "move", ids: [a], zone: "library", place: 3 });
  assert.equal(zone(it, "library").indexOf(a), 3);
  it.do({ type: "move", ids: [a, b], zone: "library", place: "bottom" });
  assert.deepEqual(zone(it, "library").slice(-2), [a, b]);
  const before = zone(it, "library").length;
  it.do({ type: "move", ids: [zone(it, "hand")[0]], zone: "library", tuck: true });
  assert.equal(zone(it, "library").length, before + 1);
});

test("looking at the top sends each card where it was told", () => {
  const it = play();
  const [a, b, c, d, e, f] = zone(it, "library");
  it.do({ type: "arrange", top: [c, a], bottom: [b], graveyard: [d], hand: [e] });
  assert.deepEqual(zone(it, "library").slice(0, 3), [c, a, f]);
  assert.equal(zone(it, "library").at(-1), b);
  assert.deepEqual([zone(it, "graveyard"), zone(it, "hand").includes(e)], [[d], true]);
  const next = zone(it, "library").slice(0, 3);
  it.do({ type: "mill", n: 2 });
  it.do({ type: "mill", n: 1, zone: "exile", down: true });
  assert.deepEqual(
    [zone(it, "graveyard").slice(-2), zone(it, "exile"), card(it, next[2]).down],
    [next.slice(0, 2), [next[2]], true],
  );
});

test("revealing until a card that fits", () => {
  const it = play();
  const { ids, found } = Game.untilFound(it.game, 0, (def) => /Land/.test(def.faces[0].type));
  assert.equal(found, true);
  const types = ids.map((id) => /Land/.test(it.game.defs[card(it, id).def].faces[0].type));
  assert.deepEqual(types, [...Array(ids.length - 1).fill(false), true]);
  assert.equal(Game.untilFound(it.game, 0, () => false).ids.length, zone(it, "library").length);
});

test("the player: life, counters, damage from a commander, mana, dice", () => {
  const it = play(deckOf([commander]));
  it.do({ type: "life", by: -3 });
  it.do({ type: "damage", from: "x", by: 4 });
  it.do({ type: "player", kind: "poison", by: 2 });
  it.do({ type: "mana", color: "G", by: 3 });
  it.do({ type: "mana", color: "X" });
  const { life, damage, counters } = it.game.seats[0];
  assert.deepEqual([life, damage.x, counters.poison, it.game.mana], [33, 4, 2, { G: 3 }]);
  it.do({ type: "phase", to: "combat" });
  assert.deepEqual([it.game.phase, it.game.mana], ["combat", {}]);
  for (let i = 0; i < 200; i++) {
    const [{ results }] = it.do({ type: "roll", sides: 6, n: 2 });
    assert.ok(results.every((n) => n >= 1 && n <= 6));
  }
  it.do({ type: "life", to: 12 });
  assert.equal(it.game.seats[0].life, 12);
});

test("every counter with a size counts in the size", () => {
  const it = play(),
    [bear] = field(it, "Bear"),
    size = () => Game.strengthOf(it.game, card(it, bear)).map(Number),
    [power, toughness] = size();
  it.do({ type: "count", ids: [bear], kind: "+1/+0", by: 3 });
  it.do({ type: "count", ids: [bear], kind: "-0/-1", by: 1 });
  it.do({ type: "count", ids: [bear], kind: "charge", by: 4 });
  assert.deepEqual(size(), [power + 3, toughness - 1]);
});

test("proliferating all at once leaves out what nobody wants, and is one step to undo", () => {
  const it = play();
  const [bear, walker] = field(it, "Bear", "Teferi");
  it.do({ type: "count", ids: [bear], kind: "+1/+1", by: 1 });
  it.do({ type: "count", ids: [bear], kind: "-1/-1", by: 1 });
  it.do({ type: "count", ids: [walker], kind: "stun", by: 2 });
  for (const kind of ["poison", "rad", "energy"]) it.do({ type: "player", kind, by: 2 });
  it.do({ type: "player", kind: "experience", by: 0 });
  const [told] = it.do({
    type: "proliferate",
    ids: [bear, walker],
    player: true,
    not: ["-1/-1", "stun", "poison", "rad"],
  });
  assert.deepEqual(card(it, bear).counters, { "+1/+1": 2, "-1/-1": 1 });
  assert.deepEqual(card(it, walker).counters, { loyalty: 5, stun: 2 });
  assert.deepEqual(it.game.seats[0].counters, { poison: 2, rad: 2, energy: 3, experience: 0 });
  assert.deepEqual(told.mine, [["energy", 3]]);
  it.undo();
  assert.deepEqual([card(it, walker).counters.loyalty, it.game.seats[0].counters.energy], [4, 2]);
  // An old record, with no `not`, does what it did.
  it.do({ type: "proliferate", ids: [bear, walker], player: true });
  assert.deepEqual(card(it, walker).counters, { loyalty: 5, stun: 3 });
  assert.deepEqual(it.game.seats[0].counters, { poison: 3, rad: 3, energy: 3, experience: 0 });
});

test("a counter may have any name", () => {
  const it = play();
  const [bear] = field(it, "Bear");
  for (const kind of ["constructor", "__proto__", "toString"]) {
    it.do({ type: "player", kind, by: 1 });
    it.do({ type: "player", kind, by: 1 });
    it.do({ type: "count", ids: [bear], kind, by: 2 });
  }
  const mine = it.game.seats[0].counters;
  assert.deepEqual(Object.entries(mine), [["constructor", 2], ["__proto__", 2], ["toString", 2]]);
  assert.equal(Object.getPrototypeOf(mine), Object.prototype);
  it.do({ type: "proliferate", ids: [bear], player: true });
  for (const counters of [it.game.seats[0].counters, card(it, bear).counters])
    assert.deepEqual(Object.values(counters), [3, 3, 3]);
  const again = Record.open(structuredClone(it.save()));
  assert.deepEqual(again.game.seats[0].counters, it.game.seats[0].counters);
  it.do({ type: "count", ids: [bear], kind: "__proto__", by: -3 });
  assert.deepEqual(Object.keys(card(it, bear).counters), ["constructor", "toString"]);
});

test("undo goes back to the first hand and redo to the last action", () => {
  const it = play(deckOf([commander]));
  const steps = [JSON.stringify(it.game)];
  it.do({ type: "keep" });
  steps.push(JSON.stringify(it.game));
  for (let i = 0; i < 600; i++) {
    it.do(i % 3 ? { type: "life", by: -1 } : { type: "shuffle" });
    steps.push(JSON.stringify(it.game));
  }
  for (let i = steps.length - 2; i >= 0; i--) assert.equal(JSON.stringify(it.undo()), steps[i], `step ${i}`);
  assert.equal(it.canUndo, false);
  it.undo();
  for (let i = 1; i < steps.length; i++) assert.equal(JSON.stringify(it.redo()), steps[i]);
  assert.equal(it.canRedo, false);
  it.goTo(10);
  it.do({ type: "life", to: 1 });
  assert.equal(it.length, 11, "what was undone is gone once something else is done");
  it.do({ type: "restart" });
  assert.deepEqual([it.game.step, it.game.turn], ["opening", 0]);
  it.undo();
  assert.equal(it.game.seats[0].life, 1);
});

/* ---- Anything, thousands of times ---- */

function anything(it, pick) {
  const game = it.game,
    all = Object.keys(game.cards),
    some = () =>
      Array.from({ length: 1 + pick(3) }, () => all[pick(all.length)]).filter((id, i, list) => list.indexOf(id) === i),
    place = Game.ZONES[pick(Game.ZONES.length)],
    top = game.seats[0].zones.library.slice(0, 4);
  const acts = [
    () => ({ type: "move", ids: some(), zone: place }),
    () => ({ type: "move", ids: some(), zone: "battlefield", tapped: !!pick(2), down: !pick(4) }),
    () => ({ type: "move", ids: some(), zone: "library", place: ["top", "bottom", pick(60)][pick(3)], tuck: !pick(3) }),
    () => ({ type: "draw", n: 1 + pick(4), from: pick(4) ? "top" : "bottom" }),
    () => ({ type: "mill", n: pick(4), zone: pick(2) ? "graveyard" : "exile" }),
    () => ({
      type: "arrange",
      top: top.slice(0, 1),
      bottom: top.slice(1, 2),
      graveyard: top.slice(2, 3),
      hand: top.slice(3),
    }),
    () => ({ type: "tap", ids: some() }),
    () => ({ type: "flip", ids: some() }),
    () => ({ type: "down", ids: some() }),
    () => ({ type: "attach", ids: some(), to: all[pick(all.length)] }),
    () => ({ type: "place", ids: some(), row: pick(3), before: all[pick(all.length)] }),
    () => ({ type: "count", ids: some(), kind: "+1/+1", by: pick(5) - 2 }),
    () => ({ type: "create", key: game.tokens[0], n: 1 + pick(3) }),
    () => ({ type: "create", of: all[pick(all.length)] }),
    () => ({ type: "copy", ids: some(), of: all[pick(all.length)] }),
    () => ({ type: "proliferate", ids: some(), player: true }),
    () => ({ type: "turn" }),
    () => ({ type: "shuffle" }),
    () => ({ type: "untap" }),
    () => ({ type: "order", zone: "hand", ids: [...game.seats[0].zones.hand].reverse() }),
    () => (pick(40) ? { type: "life", by: pick(9) - 4 } : { type: "restart" }),
  ];
  return acts[pick(acts.length)]();
}

test("no card is lost or made twice, whatever is done", () => {
  for (let seed = 1; seed <= 6; seed++) {
    let luck = seed;
    const pick = (n) => {
      const [at, after] = Random.below(n, luck);
      luck = after;
      return at;
    };
    const it = play(deckOf([commander, entry("Out", "Instant", {}, { section: "sideboard", qty: 15 })]), {}, seed),
      own = Object.keys(it.game.cards).sort().join();
    it.do({ type: "keep" });
    for (let i = 0; i < 1500; i++) {
      const action = anything(it, pick),
        before = JSON.stringify(it.game);
      it.do(action);
      assert.deepEqual(Game.problems(it.game), [], JSON.stringify(action));
      const mine = Object.values(it.game.cards)
        .filter((c) => !c.token)
        .map((c) => c.id);
      assert.equal(mine.length, own.split(",").length, JSON.stringify(action));
      if (!(i % 7)) {
        assert.equal(JSON.stringify(it.undo()), before, JSON.stringify(action));
        it.redo();
      }
    }
    const last = JSON.stringify(it.game);
    // Saved, read again, and undone to the first hand.
    const again = Record.open(JSON.parse(JSON.stringify(it.save())));
    assert.equal(JSON.stringify(again.game), last);
    assert.equal(again.length, it.length);
    again.goTo(0);
    assert.equal(Object.keys(again.game.cards).sort().join(), own);
    assert.equal(again.game.step, "opening");
    again.goTo(again.length);
    assert.equal(JSON.stringify(again.game), last);
  }
});

test("a game saved by another version opens as it was left, and junk does not", () => {
  const it = play();
  it.do({ type: "keep" });
  it.do({ type: "life", by: -5 });
  const saved = JSON.parse(JSON.stringify(it.save()));
  const old = Record.open({ ...saved, version: 0 });
  assert.equal(old.game.seats[0].life, 15);
  assert.equal(old.canUndo, false);
  const kept = console.error;
  console.error = () => {};
  assert.equal(Record.open({}), null);
  assert.equal(Record.open({ ...saved, first: null, last: { seats: [] } }), null);
  console.error = kept;
});

test("a deck with one card, or none, can be played", () => {
  for (const cards of [[], [entry("Bear", "Creature — Bear")]]) {
    const it = play({ cards });
    assert.equal(zone(it, "hand").length, cards.length);
    for (const type of ["mulligan", "keep", "turn", "draw", "shuffle", "untap", "mill", "pick"]) it.do({ type });
    assert.deepEqual(Game.problems(it.game), []);
  }
});

test("one step of undo covers a whole group, whatever is done to it", () => {
  const it = play();
  it.do({ type: "keep" });
  const [bear, sword] = field(it, "Bear", "Sword"),
    before = zone(it, "battlefield").length,
    at = it.at;
  it.do({ type: "tap", ids: [bear, sword] });
  assert.ok(card(it, bear).tapped && card(it, sword).tapped);
  it.undo();
  assert.ok(!card(it, bear).tapped && !card(it, sword).tapped);

  const [{ ids }] = it.do({ type: "create", of: [bear, sword], n: 2 });
  assert.deepEqual(
    ids.map((id) => Game.defOf(it.game, card(it, id)).name),
    ["Bear", "Sword", "Bear", "Sword"],
  );
  assert.ok(ids.every((id) => card(it, id).token));
  assert.equal(it.at, at + 1);
  it.undo();
  assert.equal(zone(it, "battlefield").length, before);
  // One card, as it was before there were groups.
  assert.equal(it.do({ type: "create", of: bear })[0].ids.length, 1);
  assert.deepEqual(Game.problems(it.game), []);
});

test("the history goes through every step, also the undone ones, and changes nothing", () => {
  const it = play();
  for (const type of ["keep", "draw", "turn"]) it.do({ type });
  it.do({ type: "life", by: -3 });
  it.undo();
  const kept = JSON.stringify(it.save()),
    lives = [];
  it.each((told, after, before) => {
    assert.ok(Array.isArray(told));
    lives.push(after.seats[0].life - before.seats[0].life);
  });
  assert.deepEqual(lives, [0, 0, 0, -3]);
  assert.equal(JSON.stringify(it.save()), kept);
});

// Runs last: a mode stays in the engine once it is there.
test("a mode adds actions and a say after each one, all in one step to undo", () => {
  const plays = (it) => {
    for (const type of ["mulligan", "keep", "turn", "draw", "untap", "mill"]) it.do({ type });
    return JSON.stringify(it.save());
  };
  const before = plays(play()),
    seen = [];
  Game.extend({
    actions: { attack: (game, { n }) => ({ game: { ...game, foe: { life: 20 - n } }, told: [{ type: "attack", n }] }) },
    after(step, record, from) {
      if (!step.game.foe) return step;
      seen.push([record.type, from.foe?.life]);
      const foe = { ...step.game.foe, life: step.game.foe.life - 1 };
      return { game: { ...step.game, foe }, told: [...step.told, { type: "burn" }] };
    },
  });
  // Whoever did not turn it on has the same game, to the last letter.
  assert.equal(plays(play()), before);

  const it = play();
  it.do({ type: "keep" });
  assert.deepEqual(it.do({ type: "attack", n: 3 }), [{ type: "attack", n: 3 }, { type: "burn" }]);
  assert.equal(it.game.foe.life, 16);
  assert.equal(it.do({ type: "draw" }).at(-1).type, "burn");
  assert.equal(it.game.foe.life, 15);
  assert.deepEqual(seen, [
    ["attack", undefined],
    ["draw", 16],
  ]);
  const hand = zone(it, "hand").length;
  it.undo();
  assert.deepEqual([it.game.foe.life, zone(it, "hand").length], [16, hand - 1]);
  it.undo();
  assert.equal(it.game.foe, undefined);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  again.goTo(again.length);
  assert.equal(again.game.foe.life, 15);
  assert.throws(() => it.do({ type: "nothing like it" }), /Unknown action/);
});

test("a card enters tapped and with its counters when the text leaves nothing to decide", () => {
  const text = (name, type, oracle_text) => entry(name, type, { oracle_text });
  const it = play(
    deckOf([
      text("Grove", "Land", "This land enters tapped. As it enters, choose a color other than green.\n{T}: Add {G}."),
      text("Marsh", "Land", "This land enters tapped with two charge counters on it."),
      text("Yorvo, Lord", "Legendary Creature — Giant", "Yorvo enters with four +1/+1 counters on it."),
      text("Vale", "Land", "This land enters tapped unless you control two or more other lands."),
      text("Crypt", "Land", "As this land enters, you may pay 2 life. If you don't, it enters tapped."),
      text("Hydra", "Creature — Hydra", "This creature enters with X +1/+1 counters on it."),
      text("Raider", "Creature — Orc", "This creature enters with a +1/+1 counter on it if you attacked this turn."),
      text("Kari", "Creature — Human", "Create Ragavan, a 2/1 Monkey token. Ragavan enters tapped and attacking."),
    ]),
  );
  it.do({ type: "keep" });
  const seen = (name) => {
    const [id] = field(it, name);
    return [card(it, id).tapped, card(it, id).counters];
  };
  assert.deepEqual(seen("Grove"), [true, {}]);
  assert.deepEqual(seen("Marsh"), [true, { charge: 2 }]);
  assert.deepEqual(seen("Yorvo, Lord"), [false, { "+1/+1": 4 }]);
  for (const name of ["Vale", "Crypt", "Hydra", "Raider", "Kari"]) assert.deepEqual(seen(name), [false, {}], name);
  // A copy enters as the card does.
  const [marsh] = zone(it, "battlefield").filter((id) => Game.defOf(it.game, card(it, id)).name === "Marsh");
  it.do({ type: "create", of: marsh });
  const copy = card(it, zone(it, "battlefield").at(-1));
  assert.deepEqual([copy.token, copy.tapped, copy.counters], [true, true, { charge: 2 }]);
});

test("a land counts what the person controls to know whether it enters tapped", () => {
  const text = (name, type, oracle_text) => entry(name, type, { oracle_text }),
    it = play(
      deckOf([
        text("Fast", "Land", "This land enters tapped unless you control two or fewer other lands."),
        text("Slow", "Land", "This land enters tapped unless you control two or more other lands."),
        text("Check", "Land", "This land enters tapped unless you control a Plains or an Island."),
        text("Den", "Land", "If you control two or more other lands, this land enters tapped."),
        text("Battle", "Land — Plains Island", "({T}: Add {W} or {U}.)\nThis land enters tapped unless you control two or more basic lands."),
        text("Hall", "Land", "This land enters tapped unless you control a legendary green creature."),
        text("Early", "Land", "This land enters tapped unless a player has 13 or less life."),
      ]),
    ),
    saved = it.save();
  it.do({ type: "keep" });
  const enters = (name) => {
    const [id] = field(it, name),
      { tapped } = card(it, id);
    return tapped;
  };
  assert.deepEqual(["Slow", "Fast", "Check"].map(enters), [true, false, true]);
  // Three lands are out: the same ones would enter the other way around, and it does not count itself.
  assert.deepEqual(["Den", "Battle"].map(enters), [true, true]);
  // The newer games also count a color, and what still cannot be counted is left to the person.
  assert.deepEqual(["Hall", "Early"].map(enters), [true, false]);
  const again = (name) => {
    const id = zone(it, "battlefield").find((one) => Game.defOf(it.game, card(it, one)).name === name);
    it.do({ type: "move", ids: [id], zone: "hand" });
    it.do({ type: "move", ids: [id], zone: "battlefield" });
    return card(it, id).tapped;
  };
  // Battle is a Plains, and there are more than two others now.
  assert.deepEqual(["Slow", "Fast", "Check"].map(again), [false, true, false]);
  // A game that began before the lands were counted goes on without it.
  const old = Record.open({ ...saved, first: { ...saved.first, reads: true } });
  old.do({ type: "keep" });
  assert.equal(card(old, field(old, "Slow")[0]).tapped, false);
});

test("a game from before the texts were read goes on as it was", () => {
  const it = play(deckOf([entry("Marsh", "Land", { oracle_text: "This land enters tapped." })])),
    saved = it.save(),
    old = Record.open({ ...saved, first: { ...saved.first, reads: undefined } });
  old.do({ type: "keep" });
  assert.equal(card(old, field(old, "Marsh")[0]).tapped, false);
});

test("a size may be for the turn or for good, written or added to", () => {
  const it = play();
  it.do({ type: "keep" });
  const [bear, goyf, forest] = field(it, "Bear", "Goyf", "Forest"),
    size = (id) => Game.strengthOf(it.game, card(it, id))?.join("/"),
    write = (ids, wrote, brief) => it.do({ type: "resize", ids: [ids].flat(), wrote, brief });
  write(bear, [{ by: 3 }, { by: 3 }], true);
  it.do({ type: "count", ids: [bear], kind: "+1/+1", by: 1 });
  assert.equal(size(bear), "6/6");
  write(bear, [{ to: 1 }, null], true);
  assert.equal(size(bear), "1/6");
  // A land that is a creature for the turn, and a star that got a number.
  write(forest, [{ to: 3 }, { to: 3 }], true);
  write(goyf, [{ to: 4 }, { to: 5 }], true);
  write([forest, goyf], [{ by: 1 }, { by: 1 }], true);
  assert.deepEqual([size(forest), size(goyf)], ["4/4", "5/6"]);
  it.do({ type: "turn" });
  assert.deepEqual([size(bear), size(forest), size(goyf)], ["3/3", undefined, "*/1+*"]);
  assert.equal(card(it, forest).pt, null);
  // For good it stays, and what has no size is not given one by a sum.
  write([bear, forest], [{ by: 2 }, null]);
  write(goyf, [{ to: 4 }, { to: 5 }]);
  it.do({ type: "turn" });
  assert.deepEqual([size(bear), size(forest), size(goyf)], ["5/3", undefined, "4/5"]);
});

test("an ability it was given counts, and goes with the turn when it was for the turn", () => {
  const it = play();
  it.do({ type: "keep" });
  const [bear] = field(it, "Bear"),
    words = () => [...require("../src/play/keywords.js").on(it.game, bear, Game)];
  assert.equal(Game.sick(it.game, bear), true);
  it.do({ type: "gain", ids: [bear], word: "haste", brief: true });
  it.do({ type: "gain", ids: [bear], word: "flying" });
  assert.equal(Game.sick(it.game, bear), false);
  assert.deepEqual(words(), ["haste", "flying"]);
  it.do({ type: "turn" });
  assert.deepEqual(words(), ["flying"]);
  it.do({ type: "gain", ids: [bear], word: "flying", on: false });
  assert.equal(card(it, bear).gains, null);
});

test("what is attached goes out of phase with its card, and both come back as the turn begins", () => {
  const it = play();
  it.do({ type: "keep" });
  const [bear, sword] = field(it, "Bear", "Sword"),
    out = () => [card(it, bear).out, card(it, sword).out];
  it.do({ type: "attach", ids: [sword], to: bear });
  it.do({ type: "set", ids: [bear], out: true });
  assert.deepEqual(out(), [true, true]);
  it.do({ type: "turn" });
  assert.deepEqual(out(), [false, false]);
  assert.equal(card(it, sword).on, bear);
});

test("what a card makes is read from its text, and what is paid for is not guessed", () => {
  const { defs } = Cards.fromDeck(
      deckOf([
        entry("Taiga", "Land — Mountain Forest", { oracle_text: "({T}: Add {R} or {G}.)" }),
        entry("Ring", "Artifact", { oracle_text: "{T}: Add {C}{C}." }),
        entry("Birds", "Creature — Bird", { oracle_text: "Flying\n{T}: Add one mana of any color." }),
        entry("Tower", "Land", { oracle_text: "{T}: Add one mana of any color in your commander's color identity." }),
        entry("Triome", "Land", { oracle_text: "{T}: Add {W}, {U}, or {B}." }),
        entry("Pain", "Land", { oracle_text: "{T}: Add {C}.\n{T}: Add {R} or {W}. This land deals 1 damage to you." }),
        entry("Signet", "Artifact", { oracle_text: "{1}, {T}: Add {U}{B}." }),
        entry("Cradle", "Land", { oracle_text: "{T}: Add {G} for each creature you control." }),
      ]),
    ),
    of = (name) => Object.values(defs).find((def) => def.name === name).faces[0].makes;
  assert.deepEqual(of("Forest"), ["G"]);
  assert.deepEqual(of("Taiga"), ["R", "G"]);
  assert.deepEqual(of("Ring"), ["CC"]);
  assert.deepEqual(of("Birds"), ["W", "U", "B", "R", "G"]);
  assert.deepEqual(of("Tower"), ["id"]);
  assert.deepEqual(of("Triome"), ["W", "U", "B"]);
  assert.deepEqual(of("Pain"), ["C", "R", "W"]);
  for (const name of ["Signet", "Cradle", "Bear"]) assert.equal(of(name), undefined, name);
});

test("mana comes with the tap, is undone with it and goes away with the step", () => {
  const it = play(),
    lands = [...zone(it, "hand"), ...zone(it, "library")]
      .filter((id) => it.game.defs[it.game.cards[id].def].name === "Forest")
      .slice(0, 3);
  it.do({ type: "keep" });
  it.do({ type: "move", ids: lands, zone: "battlefield" });
  it.do({ type: "tapFor", ids: lands, mana: "G" });
  assert.equal(it.game.mana.G, 3);
  assert.ok(lands.every((id) => it.game.cards[id].tapped));
  // What is already tapped makes nothing more.
  it.do({ type: "tapFor", ids: lands, mana: "G" });
  assert.equal(it.game.mana.G, 3);
  it.do({ type: "mana", color: "G", by: -1 });
  assert.equal(it.game.mana.G, 2);
  for (let i = 0; i < 3; i++) it.undo();
  assert.ok(!it.game.mana.G && lands.every((id) => !it.game.cards[id].tapped));
  it.redo();
  it.do({ type: "phase", to: "combat" });
  assert.ok(!it.game.mana.G);
});

test("a card goes to the place counted from the top of the library", () => {
  const it = play(),
    [id] = zone(it, "hand"),
    above = zone(it, "library").slice(0, 2);
  it.do({ type: "move", ids: [id], zone: "library", place: 2 });
  assert.deepEqual(zone(it, "library").slice(0, 3), [...above, id]);
});

test("a card becomes a copy of another and goes back to being itself", () => {
  const it = play(),
    all = [...zone(it, "hand"), ...zone(it, "library")],
    named = (name) => all.find((id) => it.game.defs[it.game.cards[id].def].name === name),
    [bear, goyf] = [named("Bear"), named("Goyf")],
    seen = () => Game.defOf(it.game, it.game.cards[bear]).name;
  it.do({ type: "move", ids: [bear, goyf], zone: "battlefield" });
  it.do({ type: "copy", ids: [bear], of: goyf });
  assert.equal(seen(), "Goyf");
  it.do({ type: "copy", ids: [bear] });
  assert.equal(seen(), "Bear");
});

test("a token copy can be made of a card that is not on the battlefield", () => {
  const it = play(),
    id = [...zone(it, "hand"), ...zone(it, "library")].find((each) => it.game.defs[it.game.cards[each].def].name === "Bear");
  it.do({ type: "move", ids: [id], zone: "graveyard" });
  it.do({ type: "create", of: [id] });
  const [copy] = zone(it, "battlefield");
  assert.equal(Game.defOf(it.game, it.game.cards[copy]).name, "Bear");
  assert.ok(it.game.cards[copy].token && !it.game.cards[id].token);
  assert.deepEqual(zone(it, "graveyard"), [id]);
});

test("a land is played from the hand, and from anywhere else when the person says so", () => {
  const it = play();
  it.do({ type: "keep" });
  const { hand, library } = it.game.seats[0].zones,
    lands = [...hand, ...library].filter((id) => Cards.has(it.game.defs[it.game.cards[id].def].faces[0].type, "Land"));
  it.do({ type: "move", ids: lands.slice(0, 3), zone: "hand" });
  it.do({ type: "move", ids: [lands[3]], zone: "library" });
  it.do({ type: "move", ids: [lands[3]], zone: "battlefield" });
  assert.equal(it.game.played, 0);
  it.do({ type: "move", ids: [lands[1]], zone: "battlefield" });
  assert.equal(it.game.played, 1);
  it.do({ type: "move", ids: [lands[0]], zone: "graveyard" });
  it.do({ type: "move", ids: [lands[0]], zone: "battlefield", played: true });
  assert.equal(it.game.played, 2);
  it.undo();
  it.undo();
  it.undo();
  assert.equal(it.game.played, 0);
  it.redo();
  it.do({ type: "turn" });
  assert.equal(it.game.played, 0);
});
