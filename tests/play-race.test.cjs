// The race: how each opponent falls, the turn it is won in, the book of records, and the same
// opening dealt again after some cards changed.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Ghost, Race, Record, creature, dealt, entry, start, zone, field } = require("./helpers/play-modes.cjs");

const chief = entry(
  "Chief",
  "Legendary Creature — Elf",
  { power: "7", toughness: "7", cmc: 7 },
  { section: "commander" },
);
const deck = [
  entry("Forest", "Basic Land — Forest", {}, { qty: 24 }),
  creature("Bear", 2, 2, 2, "", { qty: 12 }),
  creature("Giant", 6, 6, 6, "", { qty: 8 }),
  creature("Twin", 3, 3, 4, "Double strike"),
  creature("Guard", 4, 4, 4, "Vigilance"),
  creature("Rot", 3, 3, 3, "Infect"),
  creature("Fang", 2, 2, 3, "Toxic 1"),
  creature("Fence", 0, 5, 2, "Defender"),
  entry("Growth", "Sorcery", { cmc: 3 }, { qty: 11 }),
];
function racing({ cards = deck, foes = 1, seed = 5, ...more } = {}) {
  const it = start(cards, { seed });
  it.do({ type: "race", foes, seed, at: 1000, ...more });
  it.do({ type: "keep" });
  return it;
}
const race = (it) => it.game.race,
  lives = (it) => race(it).foes.map((foe) => foe.life);

test("the opponents start with the life of the format", () => {
  assert.deepEqual(lives(racing()), [20]);
  assert.deepEqual(lives(racing({ cards: [chief, ...deck], foes: 3 })), [40, 40, 40]);
  assert.deepEqual(lives(racing({ life: 30 })), [30]);
});

test("an attack taps, adds up what is written on the creatures and is undone at once", () => {
  const it = racing();
  const [bear, twin, guard, rot, fang, fence] = field(it, "Bear", "Twin", "Guard", "Rot", "Fang", "Fence");
  assert.deepEqual(Race.ready(it.game), [], "the ones that just came wait for the next turn");
  it.do({ type: "turn" });
  assert.ok(!Race.ready(it.game).includes(fence) && Race.ready(it.game).includes(bear));
  it.do({ type: "count", ids: [bear], kind: "+1/+1", by: 2 });
  it.do({ type: "attack", ids: [bear, twin, guard, rot, fang] });
  assert.deepEqual([race(it).foes[0].life, race(it).foes[0].poison], [20 - 4 - 6 - 4 - 2, 3 + 1]);
  assert.deepEqual(
    [bear, guard].map((id) => it.game.cards[id].tapped),
    [true, false],
  );
  assert.ok(!Race.ready(it.game).includes(bear));
  it.undo();
  assert.deepEqual([race(it).foes[0].life, it.game.cards[bear].tapped], [20, false]);
  // Somebody blocked: the number is the one the person says.
  it.do({ type: "attack", ids: [bear, twin], life: 3 });
  assert.equal(race(it).foes[0].life, 17);
});

test("it is won when the last opponent falls, in the turn it falls", () => {
  const it = racing({ foes: 3 });
  it.do({ type: "turn" });
  it.do({ type: "hit", foe: 0, life: 20 });
  assert.equal(race(it).over, null);
  it.do({ type: "turn" });
  it.do({ type: "hit", life: 25 });
  assert.deepEqual(lives(it), [0, -5, 20], "without a name, the first one standing");
  it.do({ type: "turn" });
  const told = it.do({ type: "hit", foe: 2, poison: 10 });
  assert.deepEqual(race(it).over, { result: "won", turn: 4, how: "poison" });
  assert.equal(told.at(-1).what, "over");
  assert.equal(it.do({ type: "turn" }).filter((each) => each.what === "over").length, 0, "said once");
  assert.equal(race(it).over.turn, 4);
  it.do({ type: "hit", foe: 2, poison: -1 });
  assert.equal(race(it).over, null, "a wrong number put right takes the end back");
  it.undo();
  it.undo();
  it.undo();
  assert.equal(race(it).over, null);
});

test("the other ways to win: a commander, the library, a combo", () => {
  const it = racing({ cards: [chief, ...deck] });
  const [id] = zone(it, "command");
  it.do({ type: "move", ids: [id], zone: "battlefield" });
  for (let i = 0; i < 3; i++) {
    assert.equal(race(it).over, null);
    it.do({ type: "attack", ids: [id] });
    it.do({ type: "turn" });
  }
  assert.deepEqual(race(it).over, { result: "won", turn: 3, how: "commander" });
  assert.equal(race(it).foes[0].life, 19);

  const mill = racing();
  mill.do({ type: "turn" });
  assert.equal(race(mill).foes[0].library, 52, "it draws too");
  mill.do({ type: "hit", mill: 52 });
  assert.equal(race(mill).over.how, "library");

  const combo = racing({ foes: 3 });
  combo.do({ type: "beat", foe: 1 });
  assert.equal(race(combo).over, null);
  combo.do({ type: "beat" });
  assert.deepEqual(race(combo).over, { result: "won", turn: 1, how: "combo" });
});

test("it is lost with no life, given up on purpose, and neither is a win", () => {
  const it = racing();
  it.do({ type: "life", by: -20 });
  assert.equal(race(it).over.result, "lost");
  it.do({ type: "life", by: 5 });
  assert.equal(race(it).over, null);
  it.do({ type: "giveUp" });
  assert.deepEqual(race(it).over, { result: "gave", turn: 1, how: null });
  it.do({ type: "hit", life: 40 });
  assert.equal(race(it).over.result, "gave");
  it.undo();
  it.undo();
  assert.equal(race(it).over, null);
});

test("dealt again it is another race, with the same rules", () => {
  const it = racing({ foes: 2, life: 25 });
  it.do({ type: "hit", life: 9 });
  assert.equal(Race.left(it.game), false, "nobody gives up on the first turn");
  it.do({ type: "turn" });
  assert.equal(Race.left(it.game), true);
  it.do({ type: "restart" });
  assert.deepEqual([lives(it), race(it).over, race(it).deal], [[25, 25], null, 2]);
  assert.equal(Race.left(it.game), false);
  assert.equal(race(it).seed, it.game.seed, "it can be dealt again");
  it.do({ type: "race", foes: 0 });
  assert.equal(it.game.race, null);
  it.do({ type: "hit", life: 3 });
  it.do({ type: "attack", ids: [] });
});

/* ---- The book ---- */

function won(turn, { cards, seed = 5, at = turn * 1000, foes, ghost } = {}) {
  const it = racing({ cards, seed, at, foes });
  if (ghost) it.do({ type: "ghost", ...ghost });
  while (it.game.turn < turn) it.do({ type: "turn" });
  it.do({ type: "beat" });
  return Race.runOf(it.game, { when: at });
}

test("the book has the best turn, the average and how many of each", () => {
  let book = Race.empty();
  const plays = [won(7), won(5), won(9), won(5, { at: 99000 })];
  for (const run of plays) ({ book } = Race.add(book, run));
  const quit = racing({ at: 77 });
  quit.do({ type: "turn" });
  quit.do({ type: "giveUp" });
  ({ book } = Race.add(book, Race.runOf(quit.game)));
  const [kind] = Race.kinds(book.runs),
    seen = Race.read(book, kind);
  assert.deepEqual([seen.won, seen.gave, seen.lost, seen.average], [4, 1, 0, 6.5]);
  assert.deepEqual(seen.turns, { 5: 2, 7: 1, 9: 1 });
  assert.equal(seen.best.id, plays[1].id, "the first to get there keeps it");
  assert.equal(Object.keys(book.lists).length, 1, "the list is kept once");
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(book))), JSON.stringify(book));
});

test("races that are not alike are not compared", () => {
  let book = Race.empty();
  for (const run of [won(6), won(8, { foes: 3 }), won(9, { ghost: { level: "hard", off: ["wipe"] } })])
    ({ book } = Race.add(book, run));
  assert.equal(Race.kinds(book.runs).length, 3);
  assert.equal(Race.read(book, Race.kinds(book.runs)[1]).average, 8);
});

test("the same race won again after an undo takes the place of the first line", () => {
  let { book } = Race.add(Race.empty(), won(5, { at: 1 }));
  ({ book } = Race.add(book, won(6, { at: 1 })));
  assert.deepEqual(
    book.runs.map((run) => run.turn),
    [6],
  );
  assert.equal(Race.drop(book, book.runs[0].id).runs.length, 0);
});

test("a race that began in the middle of a game is played and not recorded", () => {
  const it = start(deck);
  it.do({ type: "keep" });
  it.do({ type: "turn" });
  it.do({ type: "turn" });
  it.do({ type: "race", foes: 1 });
  it.do({ type: "beat" });
  assert.equal(race(it).over.result, "won");
  assert.equal(Race.runOf(it.game), null);
  assert.equal(Race.runOf(racing().game), null, "nor one that did not end");
});

test("the records stay when the deck changes and say which list they were made with", () => {
  const other = deck
    .map((line) => (line.name === "Growth" ? { ...line, qty: 8 } : line))
    .concat(creature("Ox", 4, 4, 4, "", { qty: 3 }));
  let { book } = Race.add(Race.empty(), won(7));
  ({ book } = Race.add(book, won(6, { cards: other })));
  const [a, b] = book.runs,
    seen = Race.read(book, Race.kinds(book.runs)[0]);
  assert.deepEqual([seen.won, seen.versions.length], [2, 2]);
  assert.equal(Race.read(book, Race.kindOf(a), a.version).won, 1);
  assert.deepEqual(Race.changes(book.lists[a.list], book.lists[b.list]), {
    in: [{ name: "Ox", n: 3 }],
    out: [{ name: "Growth", n: 3 }],
  });
  // Another order, or another edition, is not another version.
  assert.equal(Race.versionOf([...book.lists[a.list]].reverse()), a.version);
});

test("the book keeps to a size and never loses a record", () => {
  let book = Race.empty(),
    keep;
  const run = won(4),
    line = (i) => ({ ...run, id: "r" + i, when: i, turn: i === 3 ? 2 : 8 });
  for (let i = 0; i < 340; i++) ({ book, keep } = Race.add(book, line(i)));
  assert.equal(book.runs.length, 300);
  assert.equal(Race.read(book, Race.kindOf(run)).best.id, "r3");
  assert.deepEqual(keep.sort(), ["r3", "r337", "r338", "r339"]);
});

/* ---- The same opening ---- */

const names = (it, where) => zone(it, where).map((id) => Game.defOf(it.game, it.game.cards[id]).name);

test("the same seed deals the same opening after some cards changed", () => {
  const run = won(5, { seed: 77 }),
    before = start(deck, { seed: 77 });
  // Three out and three in, somewhere else in the list, which is also in another order.
  const next = [
      creature("Ox", 4, 4, 4, "", { qty: 3 }),
      ...deck.map((line) => (line.name === "Growth" ? { ...line, qty: 8 } : line)).reverse(),
    ],
    { deck: again, same } = Race.aligned(dealt(next), run.list),
    after = Record.start(again, { seed: run.seed });
  assert.equal(same, true);
  assert.deepEqual(Game.problems(after.game), []);
  const old = [...names(before, "hand"), ...names(before, "library")],
    now = [...names(after, "hand"), ...names(after, "library")];
  assert.equal(now.filter((name) => name === "Ox").length, 3);
  now.forEach((name, i) => assert.equal(old[i], name === "Ox" ? "Growth" : name, `card ${i}`));
  // Through a mulligan too.
  before.do({ type: "mulligan" });
  after.do({ type: "mulligan" });
  names(after, "hand").forEach((name, i) => assert.equal(names(before, "hand")[i], name === "Ox" ? "Growth" : name));
});

test("with more or fewer cards it says that the opening is another", () => {
  const { list } = won(5);
  for (const cards of [deck.slice(1), [...deck, creature("Ox", 4, 4, 4)]]) {
    const { deck: again, same } = Race.aligned(dealt(cards), list),
      count = (lines) => lines.reduce((n, line) => n + line.n, 0);
    assert.equal(same, false);
    assert.equal(count(again.list), count(dealt(cards).list), "and no card is lost");
  }
});

test("against the ghost: its attacks can win, it is said once, and it can all be played again", () => {
  const run = (options) => {
    const it = racing(options);
    it.do({ type: "ghost", level: "hard", ...options });
    const told = [];
    while (!race(it).over && it.game.turn < 60) told.push(...it.do({ type: "turn" }));
    return { it, told };
  };
  const { it, told } = run({ seed: 9 });
  assert.equal(race(it).over.result, "lost");
  assert.equal(told.filter((each) => each.what === "over").length, 1);
  const asks = it.game.ghost.asks.length;
  it.do({ type: "turn" });
  assert.equal(it.game.ghost.asks.length, asks, "it is over for the ghost too");
  const line = Race.runOf(it.game);
  assert.deepEqual([line.ghost.level, line.result], ["hard", "lost"]);
  assert.equal(it.game.ghost.format, "constructed");
  assert.ok(Ghost.KINDS.includes("attack"));
  // The seeds of the race bring the same deck and the same ghost.
  const again = run({ seed: line.seed, ghost: line.ghost });
  assert.deepEqual(again.it.game.ghost, it.game.ghost);
  // The blow that ends it, answered by hand, is also said once.
  it.undo();
  it.undo();
  const last = it.game.ghost.asks.find((ask) => ask.kind === "attack"),
    end = it.do({ type: "answer", id: last.id, by: 99 });
  assert.equal(end.filter((each) => each.what === "over").length, 1);
});

test("one that just came may be sent, and only sending all of them leaves it behind", () => {
  const it = racing(),
    [bear] = field(it, "Bear"),
    [fence] = field(it, "Fence");
  assert.deepEqual(Race.able(it.game), [bear], "a defender stays");
  assert.deepEqual(Race.ready(it.game), []);
  it.do({ type: "phase", to: "combat" });
  it.do({ type: "attack", at: { 0: [bear] } });
  assert.equal(it.game.phase, "second", "the combat is over with the blows");
  assert.deepEqual(Race.able(it.game), []);
  assert.ok(fence);
});
