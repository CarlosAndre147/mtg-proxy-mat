// The size that cards give to creatures while they are on the table: what is read in the text,
// what never is, and the numbers it makes.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Boosts = require("../src/play/boosts.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Record = require("../src/play/record.js"),
  { Horde, entry: person, table: horde } = require("./helpers/horde-table.cjs");

const read = (text, name = "Tester", type = "Creature — Human") => Boosts.read(text, name, type);
const entry = (name, type_line, oracle_text = "", size, more = {}) => {
  const [power, toughness] = size ? size.split("/") : [],
    english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line, oracle_text, ...(size && { power, toughness }), ...more };
  return { name, qty: 1, section: /^Token/.test(type_line) ? "tokens" : "mainboard", english, prints: [english], printIndex: 0 };
};
// The cards on the battlefield, by name, and what each one shows.
function table(...entries) {
  const land = { ...entry("Waste", "Land"), qty: 20 },
    it = Record.start(Cards.fromDeck({ cards: [...entries, land] }), { seed: 4, options: { hand: 0 } });
  it.do({ type: "keep" });
  const find = (name) => Object.keys(it.game.cards).find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
    ids = entries.map(({ name }) => find(name)).filter(Boolean);
  it.do({ type: "move", ids, zone: "battlefield" });
  return { it, find, size: (name) => Game.strengthOf(it.game, it.game.cards[find(name)]).join("/") };
}
const BEAR = entry("Bear", "Creature — Bear", "", "2/2", { mana_cost: "{1}{G}" });

test("only what is so all the time is read", () => {
  for (const text of [
    "Creatures you control get +1/+1 until end of turn.",
    "Target creature gets +1/+1 until end of turn.",
    "For every seven Foods you control, Squirrels you control get +3/+3.",
    "Attacking creatures you control get +1/+0.",
    "Max speed — This creature gets +1/+1 and has menace.",
    "Whenever this creature attacks, it gets +1/+1 until end of turn.",
    "Equipped creature gets +1/+1 for each creature you control with power 4 or greater.",
    "{2}{W}: Level 2\nCreatures you control get +1/+1.",
  ])
    assert.deepEqual(read(text), [], text);
  assert.deepEqual(read("Creatures you control get +1/+1.", "Path", "Sorcery"), []);
  // What only the newer games count is marked as theirs.
  assert.deepEqual(read("As long as you control an artifact, this creature gets +2/+0."), [
    { to: "self", if: { has: { kinds: [["artifact"]], side: "mine" }, least: 1 }, pt: [2, 0], v: 5 },
  ]);
  // The keyword of the host is already given by keywords.js, and is not read twice.
  assert.deepEqual(read("Equipped creature gets +2/+2 and has first strike."), [{ to: "host", pt: [2, 2] }]);
  assert.deepEqual(read("Equipped creature gets +X/+1, where X is the number of artifacts you control."), [
    { to: "host", pt: [1, 0], per: { kinds: [["artifact"]], count: "battlefield" } },
    { to: "host", pt: [0, 1] },
  ]);
});

test("experience counters count for each creature, and it all goes with the card", () => {
  const minthara = "Creatures you control get +1/+0 for each experience counter you have.",
    { it, find, size } = table(entry("Minthara, Merciless Soul", "Legendary Creature — Elf Cleric", minthara, "2/2"), BEAR);
  assert.equal(size("Bear"), "2/2");
  it.do({ type: "player", kind: "experience", by: 3 });
  assert.deepEqual([size("Bear"), size("Minthara, Merciless Soul")], ["5/2", "5/2"]);
  // What the person writes is what is seen, and it still follows the counters.
  it.do({ type: "resize", ids: [find("Bear")], wrote: [{ to: 9 }, { to: 9 }] });
  assert.equal(size("Bear"), "9/9");
  it.do({ type: "player", kind: "experience", by: 1 });
  assert.equal(size("Bear"), "10/9");
  it.do({ type: "resize", ids: [find("Bear")], wrote: [{ to: 1 }, null], brief: true });
  assert.equal(size("Bear"), "1/9");
  it.do({ type: "move", ids: [find("Minthara, Merciless Soul")], zone: "graveyard" });
  assert.equal(size("Bear"), "-3/9");
});

test("who is given it: the host, the others of a kind, a color, a token", () => {
  const { it, find, size } = table(
    BEAR,
    entry("Elf", "Creature — Elf", "Other Elves you control get +1/+1.", "1/1", { mana_cost: "{G}" }),
    entry("Shifter", "Creature — Shapeshifter", "Changeling (This card is every creature type.)", "1/1", { mana_cost: "{U}" }),
    entry("Devoid", "Creature — Drone", "Devoid", "1/1", { mana_cost: "{G}", colors: [] }),
    entry("Canopy", "Enchantment", "Green creatures you control get +0/+1."),
    entry("Sword", "Artifact — Equipment", "Equipped creature gets +2/+0."),
  );
  assert.deepEqual(["Bear", "Elf", "Shifter", "Devoid"].map(size), ["2/3", "1/2", "2/2", "1/1"]);
  it.do({ type: "attach", ids: [find("Sword")], to: find("Bear") });
  assert.equal(size("Bear"), "4/3");
  // Face down it is no longer green, and phased out it gives nothing.
  it.do({ type: "down", ids: [find("Bear")] });
  assert.equal(size("Bear"), "4/2");
  it.do({ type: "set", ids: [find("Elf")], out: true });
  assert.equal(size("Shifter"), "1/1");
});

test("what there is to count", () => {
  const { it, find, size } = table(
    entry("Smith", "Creature — Dwarf", "This creature gets +1/+0 for each other artifact you control.", "1/1"),
    entry("Mask", "Enchantment — Aura", "Enchant creature\nEnchanted creature gets +2/+2 for each other enchantment on the battlefield."),
    entry("Web", "Enchantment", ""),
    entry("Rock", "Artifact", ""),
    entry("Ghoul", "Creature — Zombie", "This creature gets +1/+1 for each creature card in your graveyard.", "0/1"),
    BEAR,
  );
  assert.deepEqual([size("Smith"), size("Ghoul")], ["2/1", "0/1"]);
  it.do({ type: "attach", ids: [find("Mask")], to: find("Smith") });
  assert.equal(size("Smith"), "4/3");
  it.do({ type: "move", ids: [find("Bear")], zone: "graveyard" });
  assert.equal(size("Ghoul"), "1/2");
});

test("the rules of the horde are not counted twice, and the person reaches its creatures", () => {
  const it = horde({
    mine: [person("Night", "Enchantment", null, "Creatures your opponents control get -1/-0."), person("Bear", "Creature — Bear", "2/2")],
    field: ["Lord of the Accursed", "Diregraf Ghoul"],
  });
  const size = (id) => Horde.strengthOf(it.game, it.game.cards[id]).join("/");
  assert.deepEqual(it.ids.field.map(size), ["1/3", "2/3"]);
  assert.equal(size(it.ids.mine[1]), "2/2");
});

test("a game from before this keeps the numbers the person wrote for it", () => {
  const { it, size } = table(entry("Captain", "Creature — Human", "Creatures you control get +1/+1.", "2/2"), BEAR);
  assert.equal(size("Bear"), "3/3");
  assert.deepEqual(Game.strengthOf({ ...it.game, reads: 3 }, Object.values(it.game.cards).find((card) => Game.defOf(it.game, card).name === "Bear")), ["2", "2"]);
});
