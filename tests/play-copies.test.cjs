"use strict";
// Cards that become a copy of another: for good or for the turn, with what the text changes in it.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");

const body = (power, toughness = power) => ({ power: String(power), toughness: String(toughness) });
const STAGE = "{T}: Add {C}.\n{2}, {T}: This land becomes a copy of target land, except it has this ability.",
  PLASM = "At the beginning of your upkeep, you may have this creature become a copy of another target creature, except it has this ability.";
const LIST = [
  ["Bear", "Creature — Bear", "", { ...body(2), mana_cost: "{1}{G}", cmc: 2 }],
  ["Queen", "Legendary Creature — Elf Noble", "Trample", { ...body(5), mana_cost: "{3}{G}", cmc: 4 }],
  ["Elf", "Creature — Elf", "", { ...body(1), mana_cost: "{G}", cmc: 1 }],
  ["Forest", "Basic Land — Forest", ""],
  ["Mirror", "Artifact", "{2}: This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn.", { mana_cost: "{3}", cmc: 3 }],
  ["Stage", "Land", STAGE],
  ["Plasm", "Creature — Shapeshifter", PLASM, { ...body(2), mana_cost: "{1}{U}{U}", cmc: 3 }],
  ["Hulk, Young", "Legendary Creature — Hero", "{1}: Hulk becomes a copy of up to one other target creature until end of turn, except his name is Hulk, Young, he's 4/4, and he has flying and this ability.", { ...body(1), mana_cost: "{G}", cmc: 1 }],
  ["Equation", "Sorcery", "Choose target creature you control. Each other creature you control becomes a copy of it until end of turn, except those creatures aren't legendary.", { mana_cost: "{3}{U}", cmc: 4 }],
  ["Polymorph", "Instant", "Target artifact or creature becomes a copy of another target artifact or creature.", { mana_cost: "{4}{U}", cmc: 5 }],
  ["Thief", "Creature — Shapeshifter", "{1}: Exile target creature card from a graveyard. This creature becomes a copy of that card, except it has this ability.", { ...body(1), mana_cost: "{U}", cmc: 1 }],
  ["Absorb", "Instant", "Return target creature to its owner's hand. You may have Bears you control become copies of that creature until end of turn.", { mana_cost: "{U}", cmc: 1 }],
];
function table() {
  const defs = {},
    list = LIST.map(([name, type_line, oracle_text, more]) => {
      const def = Cards.define({ card: { id: name, name, layout: "normal", type_line, oracle_text, ...more } });
      defs[def.key] = def;
      return { def: def.key, n: 1, zone: "library" };
    });
  const t = {
    record: Record.start({ defs, list, tokens: [] }, { seed: 5, options: { hand: 0 } }),
    get game() {
      return t.record.game;
    },
    act: (action) => t.record.do(action),
    id: {},
    face: (name) => Game.faceOf(t.game, t.game.cards[t.id[name]]),
    size: (name) => Game.strengthOf(t.game, t.game.cards[t.id[name]])?.join("/"),
    words: (name) => [...require("../src/play/aims.js").wordsOf(t.game, t.id[name])],
    // Does what a card says now, with an answer for each question in the order they come.
    use(name, ...said) {
      const id = t.id[name],
        card = t.game.cards[id],
        face = Game.faceOf(t.game, card),
        one = face.presses?.at(-1) || (face.answers ? { ...face.answers[0], says: face.says[0] } : { ...face.spell, says: "spell" });
      let left = [{ id, def: card.copy || card.def, side: card.side, n: 1, does: one.does, says: one.says }];
      const undone = [];
      for (let turns = 0; left.length && turns < 20; turns++) {
        const [ask] = Offers.asks(t.game, left[0]);
        if (ask) {
          const next = said.shift();
          assert.notEqual(next, undefined, "nobody answers " + JSON.stringify(ask));
          left[0] = { ...left[0], chosen: { ...left[0].chosen, [ask.i]: Array.isArray(next) ? next.map((each) => t.id[each] || each) : next } };
          continue;
        }
        const done = Offers.answer(t.game, left, (each) => Offers.tokenFor(Offers.tokenOf(each)));
        if (done.action) t.act(done.action);
        undone.push(...(done.undone || []));
        left = done.rest || [];
      }
      return undone;
    },
  };
  t.act({ type: "keep" });
  for (const id of [...t.game.seats[0].zones.library, ...t.game.seats[0].zones.hand]) t.id[t.game.defs[t.game.cards[id].def].name] = id;
  t.put = (...names) => names.forEach((name) => t.act({ type: "move", ids: [t.id[name]], zone: "battlefield" }));
  return t;
}

test("a copy for the turn goes back to what it was", () => {
  const t = table();
  t.put("Mirror", "Queen", "Forest");
  assert.deepEqual(t.use("Mirror", ["Queen"]), []);
  assert.deepEqual([t.face("Mirror").name, t.size("Mirror")], ["Queen", "5/5"]);
  assert.ok(t.words("Mirror").includes("trample"));
  t.act({ type: "turn" });
  assert.deepEqual([t.face("Mirror").name, t.face("Mirror").type], ["Mirror", "Artifact"]);
  assert.ok(!t.words("Mirror").includes("trample"));
});

test("two copies in a turn still go back to the card, and one for good stays", () => {
  const t = table(),
    { id } = t;
  t.put("Mirror", "Queen", "Bear", "Elf");
  t.act({ type: "copy", ids: [id.Mirror], of: id.Queen, brief: true });
  t.act({ type: "copy", ids: [id.Mirror], of: id.Bear, brief: true });
  t.act({ type: "turn" });
  assert.equal(t.face("Mirror").name, "Mirror");
  t.act({ type: "copy", ids: [id.Mirror], of: id.Elf });
  t.act({ type: "copy", ids: [id.Mirror], of: id.Queen, brief: true });
  t.act({ type: "turn" });
  assert.equal(t.face("Mirror").name, "Elf");
  t.act({ type: "copy", ids: [id.Mirror], of: id.Queen, brief: true });
  t.act({ type: "copy", ids: [id.Mirror], of: id.Bear });
  t.act({ type: "turn" });
  assert.equal(t.face("Mirror").name, "Bear");
  // And one that leaves comes back as itself.
  t.act({ type: "copy", ids: [id.Mirror], of: id.Queen, brief: true });
  t.act({ type: "move", ids: [id.Mirror], zone: "graveyard" });
  t.put("Mirror");
  t.act({ type: "turn" });
  assert.equal(t.face("Mirror").name, "Mirror");
});

test("a copy keeps the ability that made it, which works again from there", () => {
  const t = table();
  t.put("Stage", "Forest", "Plasm", "Queen", "Bear");
  assert.deepEqual(t.use("Stage", ["Forest"]), []);
  assert.deepEqual([t.face("Stage").name, t.face("Stage").type, t.face("Stage").makes], ["Forest", "Basic Land — Forest", ["G"]]);
  assert.equal(t.face("Stage").presses.length, 1);
  t.act({ type: "turn" });
  assert.equal(t.face("Stage").name, "Forest");
  assert.deepEqual(t.use("Plasm", ["Queen"]), []);
  assert.equal(t.face("Plasm").name, "Queen");
  assert.deepEqual(t.use("Plasm", ["Bear"]), []);
  assert.deepEqual([t.face("Plasm").name, t.size("Plasm"), t.face("Plasm").says.length], ["Bear", "2/2", 1]);
  // The bear itself has nothing of that.
  assert.ok(!t.face("Bear").says);
});

test("the name, the size and the words that the text keeps", () => {
  const t = table();
  t.put("Hulk, Young", "Bear");
  assert.deepEqual(t.use("Hulk, Young", ["Bear"]), []);
  const face = t.face("Hulk, Young");
  assert.deepEqual([face.name, face.type, t.size("Hulk, Young")], ["Hulk, Young", "Creature — Bear", "4/4"]);
  assert.ok(t.words("Hulk, Young").includes("flying") && face.presses.length === 1);
  t.act({ type: "turn" });
  assert.deepEqual([t.size("Hulk, Young"), t.words("Hulk, Young").includes("flying")], ["1/1", false]);
  // Nobody has to be chosen.
  assert.deepEqual(t.use("Hulk, Young", []), []);
  assert.equal(t.size("Hulk, Young"), "1/1");
});

test("each other creature becomes the chosen one, which stays as it is", () => {
  const t = table();
  t.put("Queen", "Bear", "Elf", "Mirror");
  assert.deepEqual(t.use("Equation", ["Queen"]), []);
  assert.deepEqual(["Queen", "Bear", "Elf", "Mirror"].map((name) => t.face(name).type), ["Legendary Creature — Elf Noble", "Creature — Elf Noble", "Creature — Elf Noble", "Artifact"]);
  t.act({ type: "turn" });
  assert.deepEqual(["Bear", "Elf"].map((name) => t.face(name).name), ["Bear", "Elf"]);
});

test("the first of two targets is the one that changes", () => {
  const t = table();
  t.put("Queen", "Bear");
  assert.deepEqual(t.use("Polymorph", ["Bear"], ["Queen"]), []);
  assert.deepEqual([t.face("Bear").name, t.face("Queen").name], ["Queen", "Queen"]);
});

test("a card that is exiled is copied as printed, and one that left the table as it was there", () => {
  const t = table(),
    { id } = t;
  t.put("Thief", "Bear", "Elf", "Queen");
  t.act({ type: "move", ids: [id.Elf], zone: "graveyard" });
  assert.deepEqual(t.use("Thief", ["Elf"]), []);
  assert.deepEqual([t.face("Thief").name, t.face("Thief").presses.length], ["Elf", 1]);
  // The thief is an elf by now, and that is what the bear becomes.
  assert.deepEqual(t.use("Absorb", ["Thief"], ["yes"]), []);
  assert.equal(t.face("Bear").name, "Elf");
});

test("what is face down is left to the person", () => {
  const t = table();
  t.put("Mirror");
  t.act({ type: "move", ids: [t.id.Queen], zone: "battlefield", down: true });
  assert.ok(t.game.cards[t.id.Queen].down);
  assert.equal(t.use("Mirror", ["Queen"]).length, 1);
  assert.equal(t.face("Mirror").name, "Mirror");
});

test("a copy is drawn with the picture of the card that it copies", () => {
  const def = Cards.define({ card: { id: "x", name: "X", layout: "normal", type_line: "Legendary Creature — Cat", oracle_text: "" } }),
    once = Cards.varied(def, 0, { nonlegendary: true }),
    twice = Cards.varied(once, 0, { types: ["Artifact"] });
  assert.equal(once.look, def.key);
  assert.equal(twice.look, def.key);
  assert.equal(twice.faces[0].type, "Creature Artifact — Cat");
  assert.equal(new Set([def.key, once.key, twice.key]).size, 3);
  assert.equal(Cards.varied(def, 0, { nonlegendary: true }).key, once.key);
  assert.equal(def.faces[0].type, "Legendary Creature — Cat");
});
