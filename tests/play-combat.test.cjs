// What a combat leads to: each keyword by itself and with the others, and the numbers that
// have to be asked for.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Abilities, Game, Record, entry, read } = require("./helpers/horde-table.cjs"),
  Combat = require("../src/play/combat.js");

// fight({ a: ["3/3", "Trample"] }, { b: ["2/2"] }, { a: ["b"] })
function scene(attackers, blockers, change) {
  const cards = Object.entries({ ...attackers, ...blockers }).map(([name, [pt, text, type, more]]) =>
    entry(name, type || "Creature — Beast", pt, text, more),
  );
  const it = Record.start(read(cards), { seed: 1, options: { hand: 0 } });
  const of = Object.fromEntries(Object.values(it.game.cards).map((card) => [Game.defOf(it.game, card).plain, card.id]));
  it.do({ type: "move", ids: Object.values(of), zone: "battlefield" });
  change?.(it, of);
  return { it, of, name: Object.fromEntries(Object.entries(of).map(([name, id]) => [id, name])) };
}
function fight(attackers, blockers = {}, blocks = {}, change) {
  const { it, of, name } = scene(attackers, blockers, change);
  const out = Combat.predict(
    it.game,
    Object.keys(attackers).map((each) => of[each]),
    Object.fromEntries(Object.entries(blocks).map(([to, by]) => [of[to], by.map((each) => of[each])])),
  );
  return { ...out, dies: out.dies.map((id) => name[id]).sort(), of };
}

test("the keywords are read from the text, and what is given to others is not", () => {
  const cases = [
    ["Flying, vigilance", ["flying", "vigilance"]],
    [
      "Flying (This creature can't be blocked except by creatures with flying or reach.)\nTrample",
      ["flying", "trample"],
    ],
    ["First strike, protection from red and from white", ["first strike", "protection from R", "protection from W"]],
    ["Protection from black", ["protection from B"]],
    ["Protection from Zombies", ["protection from Zombies"]],
    ["Creatures you control have flying.", []],
    ["{T}: Target creature gains trample until end of turn.", []],
    ["Flying\nWhen this creature enters, draw a card.", ["flying"]],
    ["This creature can't block.", ["can't block"]],
    ["This creature can't be blocked.", ["unblockable"]],
    ["Whenever this creature deals combat damage to a player, draw a card.", ["text"]],
    ["Deathtouch, ward {2}", ["deathtouch"]],
    ["", []],
    [undefined, []],
  ];
  for (const [text, words] of cases) assert.deepEqual(Abilities.read(text), words, text);
});

test("damage that nobody stops, and creatures that trade or do not", () => {
  const open = fight({ a: ["3/3"], b: ["2/1"] });
  assert.deepEqual([open.life, open.dies], [5, []]);
  assert.deepEqual(open.hits, { [open.of.a]: 3, [open.of.b]: 2 });
  assert.deepEqual(fight({ a: ["2/2"] }, { x: ["2/2"] }, { a: ["x"] }).dies, ["a", "x"]);
  assert.deepEqual(fight({ a: ["2/3"] }, { x: ["2/2"] }, { a: ["x"] }).dies, ["x"]);
  const held = fight({ a: ["1/1"] }, { x: ["0/4"] }, { a: ["x"] });
  assert.deepEqual([held.life, held.dies], [0, []]);
  assert.equal(fight({ a: ["0/4"], b: ["-1/2"] }).life, 0);
});

test("two or more against one: it kills as many as it can", () => {
  assert.deepEqual(fight({ a: ["3/3"] }, { x: ["1/3"], y: ["1/1"], z: ["1/2"] }, { a: ["x", "y", "z"] }).dies, [
    "a",
    "y",
    "z",
  ]);
  assert.deepEqual(fight({ a: ["1/5"] }, { x: ["2/2"], y: ["2/2"] }, { a: ["x", "y"] }).dies, []);
  // One that cannot die is no waste of damage.
  const sure = fight({ a: ["2/2"] }, { x: ["1/1", "Indestructible"], y: ["0/2"] }, { a: ["x", "y"] });
  assert.deepEqual(sure.dies, ["y"]);
});

test("first strike and double strike", () => {
  assert.deepEqual(fight({ a: ["2/2", "First strike"] }, { x: ["2/2"] }, { a: ["x"] }).dies, ["x"]);
  assert.deepEqual(fight({ a: ["2/2"] }, { x: ["2/2", "First strike"] }, { a: ["x"] }).dies, ["a"]);
  assert.deepEqual(fight({ a: ["2/2", "First strike"] }, { x: ["2/2", "First strike"] }, { a: ["x"] }).dies, [
    "a",
    "x",
  ]);
  assert.equal(fight({ a: ["3/3", "Double strike"] }).life, 6);
  assert.deepEqual(fight({ a: ["2/2", "Double strike"] }, { x: ["3/4"] }, { a: ["x"] }).dies, ["a", "x"]);
  // Who blocked died before the second blow, which still goes nowhere, unless it tramples.
  assert.equal(fight({ a: ["2/2", "Double strike"] }, { x: ["1/1"] }, { a: ["x"] }).life, 0);
  assert.equal(fight({ a: ["2/2", "Double strike, trample"] }, { x: ["1/1"] }, { a: ["x"] }).life, 1 + 2);
});

test("deathtouch, trample, and the two together", () => {
  assert.deepEqual(fight({ a: ["1/1", "Deathtouch"] }, { x: ["5/5"] }, { a: ["x"] }).dies, ["a", "x"]);
  assert.deepEqual(
    fight({ a: ["3/3", "Deathtouch"] }, { x: ["0/5"], y: ["0/6"], z: ["0/7"] }, { a: ["x", "y", "z"] }).dies,
    ["x", "y", "z"],
  );
  assert.equal(fight({ a: ["6/6", "Trample"] }, { x: ["2/2"], y: ["1/1"] }, { a: ["x", "y"] }).life, 3);
  assert.equal(fight({ a: ["6/6", "Trample, deathtouch"] }, { x: ["2/9"] }, { a: ["x"] }).life, 5);
  assert.equal(fight({ a: ["2/2", "Trample"] }, { x: ["2/9"] }, { a: ["x"] }).life, 0);
  assert.deepEqual(fight({ a: ["0/4", "Deathtouch"] }, { x: ["1/1"] }, { a: ["x"] }).dies, []);
});

test("lifelink, indestructible, infect, wither and a shield", () => {
  assert.equal(fight({ a: ["4/4"] }, { x: ["3/3", "Lifelink"] }, { a: ["x"] }).gain, 3);
  assert.deepEqual(fight({ a: ["9/9", "Deathtouch"] }, { x: ["1/1", "Indestructible"] }, { a: ["x"] }).dies, []);
  const infect = fight({ a: ["2/2", "Infect"], b: ["1/1", "Infect"] }, { x: ["1/3"] }, { a: ["x"] });
  assert.deepEqual([infect.life, infect.poison, infect.dies], [0, 1, []]);
  assert.deepEqual(infect.counters, { [infect.of.x]: { "-1/-1": 2 } });
  // Toughness that is gone kills what damage does not.
  assert.deepEqual(fight({ a: ["2/2", "Wither"] }, { x: ["1/2", "Indestructible"] }, { a: ["x"] }).dies, ["x"]);
  const shield = fight({ a: ["5/5"] }, { x: ["1/1"] }, { a: ["x"] }, (it, of) =>
    it.do({ type: "count", ids: [of.x], kind: "shield" }),
  );
  assert.deepEqual([shield.dies, shield.counters], [[], { [shield.of.x]: { shield: -1 } }]);
  const twice = fight({ a: ["5/5", "Double strike"] }, { x: ["1/1"] }, { a: ["x"] }, (it, of) =>
    it.do({ type: "count", ids: [of.x], kind: "shield" }),
  );
  assert.deepEqual(twice.dies, ["x"]);
});

test("protection stops the damage, by color and by type", () => {
  const black = { color_identity: ["B"] },
    out = fight({ a: ["5/5", "", "Creature — Zombie", black] }, { x: ["1/1", "Protection from black"] }, { a: ["x"] });
  assert.deepEqual(out.dies, []);
  const type = fight({ a: ["5/5", "", "Creature — Zombie"] }, { x: ["1/1", "Protection from Zombies"] }, { a: ["x"] });
  assert.deepEqual(type.dies, []);
  const other = fight({ a: ["5/5", "", "Creature — Elf", black] }, { x: ["1/1", "Protection from red"] }, { a: ["x"] });
  assert.deepEqual(other.dies, ["x"]);
});

test("counters, numbers written by hand and what lasts for the turn are all in the sum", () => {
  const out = fight({ a: ["2/2"] }, { x: ["1/1"] }, { a: ["x"] }, (it, of) => {
    it.do({ type: "count", ids: [of.a], kind: "+1/+1", by: 2 });
    it.do({ type: "strength", ids: [of.x], pt: [4, 4] });
    it.do({ type: "strength", ids: [of.x], until: [0, 1] });
    it.do({ type: "count", ids: [of.x], kind: "-1/-1" });
  });
  assert.deepEqual(out.dies, ["x"], "4/4 against 3/4");
  const flies = scene({ a: ["2/2"] }, { x: ["1/1"] }, (it, of) =>
    it.do({ type: "count", ids: [of.a], kind: "flying" }),
  );
  assert.equal(Combat.canBlock(flies.it.game, flies.of.x, flies.of.a), false);
  const down = fight({ a: ["9/9", "Trample"] }, {}, {}, (it, of) => it.do({ type: "down", ids: [of.a], on: true }));
  assert.equal(down.life, 2);
});

test("a star is asked for, and only when it matters", () => {
  const out = fight({ a: ["*/3"] }, { x: ["X/4"] }, { a: ["x"] });
  assert.deepEqual(
    out.unknown.map(({ id, which }) => [id, which]),
    [
      [out.of.a, "power"],
      [out.of.x, "power"],
    ],
  );
  assert.deepEqual([out.life, out.dies], [0, []]);
  assert.deepEqual(fight({ a: ["3/*"] }).unknown, []);
  assert.equal(fight({ a: ["3/*"] }).life, 3);
  const told = fight({ a: ["*/*"] }, { x: ["2/2"] }, { a: ["x"] }, (it, of) =>
    it.do({ type: "strength", ids: [of.a], pt: [3, 3] }),
  );
  assert.deepEqual([told.unknown, told.dies], [[], ["x"]]);
});

test("a card whose text changes a combat is pointed at", () => {
  const out = fight(
    { a: ["2/2"] },
    { x: ["1/4", "Prevent all combat damage that would be dealt to this creature."] },
    { a: ["x"] },
  );
  assert.deepEqual(out.doubts, [out.of.x]);
  assert.deepEqual(fight({ a: ["2/2"] }, { x: ["1/4", "Flying"] }, { a: ["x"] }).doubts, []);
});

test("who can stop whom", () => {
  const { it, of } = scene(
    {
      plain: ["2/2"],
      flier: ["2/2", "Flying"],
      menace: ["2/2", "Menace"],
      sneak: ["2/2", "This creature can't be blocked."],
      dark: ["2/2", "Shadow"],
    },
    {
      bear: ["2/2"],
      bird: ["1/1", "Flying"],
      spider: ["1/3", "Reach"],
      coward: ["2/2", "This creature can't block."],
      tired: ["2/2"],
      relic: [undefined, "", "Artifact"],
      car: ["3/3", "", "Artifact — Vehicle"],
    },
    (it, of) => it.do({ type: "tap", ids: [of.tired] }),
  );
  const all = ["bear", "bird", "spider", "coward", "tired", "relic", "car"],
    attackers = ["plain", "flier", "menace", "sneak", "dark"],
    can = Combat.blockersOf(
      it.game,
      attackers.map((name) => of[name]),
      all.map((name) => of[name]),
    ),
    who = (name) => all.filter((each) => can[of[name]].includes(of[each]));
  assert.deepEqual(who("plain"), ["bear", "bird", "spider", "car"]);
  assert.deepEqual(who("flier"), ["bird", "spider"]);
  assert.deepEqual(who("menace"), ["bear", "bird", "spider", "car"]);
  assert.deepEqual([who("sneak"), who("dark")], [[], []]);
  assert.deepEqual(Combat.blockersOf(it.game, [of.menace], [of.bear]), { [of.menace]: [] }, "menace needs two");
  assert.deepEqual(Combat.wrongBlocks(it.game, { [of.menace]: [of.bear], [of.flier]: [of.bear], [of.plain]: [] }), [
    { attacker: of.menace, why: "menace" },
    { attacker: of.flier, id: of.bear, why: "cannot" },
  ]);
  assert.equal(Combat.canAttack(it.game, of.tired), false);
  assert.equal(Combat.canAttack(it.game, of.car), false);
});

test("one that stops two shares its damage, and one blocked by nobody left stays blocked", () => {
  const { it, of } = scene({ a: ["2/2"], b: ["2/2"] }, { x: ["4/5"] });
  const out = Combat.predict(it.game, [of.a, of.b], { [of.a]: [of.x], [of.b]: [of.x] });
  assert.deepEqual(out.dies.sort(), [of.a, of.b].sort());
  assert.equal(Combat.predict(it.game, [of.a], { [of.a]: [] }).life, 0);
});

test("the damage of the creatures sent at the horde", () => {
  const { it, of } = scene(
    { a: ["3/3", "Double strike"], b: ["2/2", "Lifelink"], c: ["-1/4"], d: [undefined, "", "Land"] },
    { x: ["*/2"], y: ["2/2", "Infect"], z: ["3/3", "Toxic 1"] },
  );
  // Infect gives poison and not damage, and toxic gives it besides.
  assert.deepEqual(Combat.force(it.game, [of.y, of.z]), { n: 3, gain: 0, poison: 3, unknown: [] });
  assert.deepEqual(Combat.force(it.game, [of.a, of.b, of.c, of.d]), { n: 8, gain: 2, poison: 0, unknown: [] });
  assert.deepEqual(Combat.force(it.game, [of.x]).unknown, [{ id: of.x, which: "power" }]);
});
