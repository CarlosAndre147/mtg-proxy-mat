// What is always so while a card is on the table: conditions, counted sizes, abilities that are
// given, facts of the player, how a card enters and the mana it makes.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Boosts = require("../src/play/boosts.js"),
  Cards = require("../src/play/cards.js"),
  Combat = require("../src/play/combat.js"),
  Game = require("../src/play/game.js"),
  Keywords = require("../src/play/keywords.js"),
  Record = require("../src/play/record.js");

const entry = (name, type_line, oracle_text = "", size, more = {}) => {
  const [power, toughness] = size ? size.split("/") : [],
    english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line, oracle_text, ...(size && { power, toughness }), ...more };
  return { name, qty: 1, section: /^Token/.test(type_line) ? "tokens" : "mainboard", english, prints: [english], printIndex: 0 };
};
// The cards on the battlefield, by name, and what each one shows. `later` stay in the library.
function table(entries, later = []) {
  const land = { ...entry("Waste", "Land"), qty: 20 },
    it = Record.start(Cards.fromDeck({ cards: [...entries, ...later, land] }), { seed: 4, options: { hand: 0 } });
  it.do({ type: "keep" });
  const find = (name) => Object.keys(it.game.cards).find((id) => Game.defOf(it.game, it.game.cards[id]).name === name),
    put = (...names) => it.do({ type: "move", ids: names.map(find), zone: "battlefield" });
  if (entries.length) put(...entries.map(({ name }) => name));
  const card = (name) => it.game.cards[find(name)],
    words = (name, reads = it.game.reads) => [...Keywords.on({ ...it.game, reads }, find(name), Game)].sort(),
    size = (name, reads = it.game.reads) => Game.strengthOf({ ...it.game, reads }, card(name)).join("/");
  return { it, find, put, card, words, size };
}
const BEAR = entry("Bear", "Creature — Bear", "", "2/2", { mana_cost: "{1}{G}" });
const read = (text, name = "Tester", type = "Creature — Human") => Boosts.read(text, name, type);

test("what is not all known is left to the person", () => {
  for (const text of [
    "As long as your opponent is sad, creatures you control get +1/+0.",
    "As long as this creature is attacking, it gets +2/+0.",
    "As long as you control an Island and a Swamp, this creature gets +1/+1.",
    "Attacking creatures you control get +1/+0 and have trample.",
    "Creatures you control have hexproof from each of their colors.",
    "This creature can't be blocked by creatures with power 2 or less.",
    "This creature can't be blocked except by two or more creatures.",
    "Creatures you control get +1/+1 unless it's your turn.",
    "Creature spells you cast have convoke.",
    "Creature cards in your hand have flash.",
    "Crash's power and toughness are each equal to the greatest mana value among cards in exile.",
    "Target creature has flying.",
    "{2}{W}: Level 2\nCreatures you control have flying.",
  ])
    assert.deepEqual(read(text, "Crash"), [], text);
});

test("a condition of the table turns the size and the keywords on and off", () => {
  const { it, find, size, words, put } = table(
    [entry("Ape", "Creature — Ape", "Ape gets +1/+2 and has trample as long as you control a Forest.", "1/1"), BEAR],
    [entry("Grove", "Basic Land — Forest")],
  );
  assert.deepEqual([size("Ape"), words("Ape")], ["1/1", []]);
  put("Grove");
  assert.deepEqual([size("Ape"), words("Ape")], ["2/3", ["trample"]]);
  // A game from before goes on as it went.
  assert.deepEqual([size("Ape", 4), words("Ape", 4)], ["1/1", []]);
  it.do({ type: "move", ids: [find("Grove")], zone: "graveyard" });
  assert.equal(size("Ape"), "1/1");
});

test("the turn, the life, the graveyard, the counters and the commander", () => {
  const { it, find, size, words, put } = table(
    [
      entry("Radha", "Creature — Elf", "During your turn, Radha has first strike.", "2/2"),
      entry("Divinity", "Creature — Spirit", "This creature gets +4/+4 as long as you have 25 or more life.", "4/4"),
      entry("Zealot", "Creature — Human", "Threshold — As long as there are two or more cards in your graveyard, this creature gets +1/+1 and has flying.", "2/4"),
      entry("Pelt", "Creature — Wolf", "As long as this creature has three or more +1/+1 counters on it, it has trample.", "1/1"),
      entry("Marshal", "Creature — Angel", "Lieutenant — As long as you control your commander, this creature gets +2/+2 and creatures you control have vigilance.", "3/3"),
      BEAR,
    ],
    [entry("Boss", "Legendary Creature — Human", "", "1/1"), entry("Anger", "Creature — Incarnation", "Haste\nAs long as this card is in your graveyard and you control a Mountain, creatures you control have haste.", "2/2"), entry("Peak", "Basic Land — Mountain")],
  );
  assert.deepEqual(words("Radha"), ["first strike"]);
  assert.equal(size("Divinity"), "4/4");
  it.do({ type: "life", by: 5 });
  assert.equal(size("Divinity"), "8/8");
  it.do({ type: "count", ids: [find("Pelt")], kind: "+1/+1", by: 3 });
  assert.deepEqual(words("Pelt"), ["trample"]);
  assert.deepEqual(words("Bear"), []);
  put("Boss");
  it.game.cards[find("Boss")].commander = true;
  assert.deepEqual([size("Marshal"), words("Bear")], ["5/5", ["vigilance"]]);
  put("Peak");
  assert.ok(!words("Bear").includes("haste"));
  it.do({ type: "move", ids: [find("Anger"), find("Bear")], zone: "graveyard" });
  assert.equal(size("Zealot"), "3/5");
  assert.ok(words("Zealot").includes("flying") && words("Zealot").includes("haste"));
});

test("who is given an ability, and the combat that follows", () => {
  const { it, find, words } = table([
    BEAR,
    entry("Hollow", "Creature — Human", "This creature can't block and can't be blocked.", "1/1"),
    entry("Lord", "Creature — Sliver", "All Sliver creatures have exalted.\nProwess", "1/1"),
    entry("Sliver", "Creature — Sliver", "", "1/1"),
    entry("Legacy", "Enchantment", "Creatures you control with +1/+1 counters on them have reach and trample."),
    entry("Boots", "Artifact — Equipment", "During your turn, equipped creature has hexproof and can't be blocked."),
    entry("Wall", "Creature — Wall", "Defender\nAs long as this creature has a +1/+1 counter on it, it can attack as though it didn't have defender.", "0/4"),
  ]);
  assert.deepEqual(words("Sliver"), ["exalted"]);
  assert.deepEqual(words("Lord"), ["exalted", "prowess"]);
  assert.deepEqual(words("Hollow"), ["can't block", "unblockable"]);
  it.do({ type: "attach", ids: [find("Boots")], to: find("Bear") });
  assert.deepEqual(words("Bear"), ["hexproof", "unblockable"]);
  assert.equal(Combat.canBlock(it.game, find("Sliver"), find("Bear")), false);
  assert.equal(Combat.canAttack(it.game, find("Wall")), false);
  it.do({ type: "count", ids: [find("Wall")], kind: "+1/+1", by: 1 });
  assert.equal(Combat.canAttack(it.game, find("Wall")), true);
  assert.ok(words("Wall").includes("reach"));
});

test("the chosen type and color, once something was chosen", () => {
  const { it, find, size, words } = table([
    BEAR,
    entry("Banner", "Artifact", "As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +2/+2."),
    entry("Resolve", "Enchantment", "Creatures of the chosen type have shroud."),
  ]);
  assert.equal(size("Bear"), "2/2");
  it.do({ type: "choose", ids: [find("Banner"), find("Resolve")], value: "Bear", what: "type" });
  assert.deepEqual([size("Bear"), words("Bear")], ["4/4", ["shroud"]]);
  it.do({ type: "set", ids: [find("Banner")], out: true });
  assert.equal(size("Bear"), "2/2");
  it.do({ type: "set", ids: [find("Banner")], out: false });
  it.do({ type: "move", ids: [find("Banner")], zone: "hand" });
  it.do({ type: "move", ids: [find("Banner")], zone: "battlefield" });
  assert.equal(size("Bear"), "2/2");
});

test("a star is counted while the card is on the table", () => {
  const { it, find, size, put } = table(
    [
      entry("Goyf", "Creature — Lhurgoyf", "Goyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.", "*/1+*"),
      entry("Maro", "Creature — Elemental", "Maro's power and toughness are each equal to the number of cards in your hand.", "*/*"),
    ],
    [BEAR],
  );
  assert.deepEqual([size("Goyf"), size("Maro")], ["0/1", "0/0"]);
  it.do({ type: "move", ids: [find("Bear")], zone: "graveyard" });
  assert.equal(size("Goyf"), "1/2");
  it.do({ type: "draw", n: 2 });
  assert.equal(size("Maro"), "2/2");
  it.do({ type: "count", ids: [find("Goyf")], kind: "+1/+1", by: 2 });
  assert.equal(size("Goyf"), "3/4");
  assert.equal(size("Goyf", 4), "*+2/1+*+2");
});

test("mana that others give is told, and nothing else of the card changes", () => {
  const { it, find } = table([BEAR, entry("Rite", "Enchantment", 'Creatures you control have "{T}: Add one mana of any color."')]);
  assert.deepEqual(Boosts.madeBy(it.game, find("Bear")), ["W", "U", "B", "R", "G"]);
  assert.deepEqual(Boosts.madeBy({ ...it.game, reads: 4 }, find("Bear")), []);
});

test("facts of the player are kept on the face, and nothing else is guessed", () => {
  const rules = (text, name = "Tester", type = "Artifact") => Boosts.rulesOf(text, name, type);
  assert.deepEqual(rules("You have no maximum hand size."), { noHandLimit: true });
  assert.deepEqual(rules("You may play two additional lands on each of your turns."), { lands: 2 });
  assert.deepEqual(rules("Lands you control are every basic land type in addition to their other types."), { everyLand: true });
  assert.deepEqual(rules("Skip your draw step."), { skip: ["draw"] });
  assert.deepEqual(rules("Artifact spells you cast cost {1} less to cast."), { cheaper: [{ kind: { types: [["Artifact"]] }, n: 1 }] });
  assert.deepEqual(rules("Instant and sorcery spells you cast cost {1} less to cast."), {
    cheaper: [{ kind: { types: [["Instant"], ["Sorcery"]] }, n: 1 }],
  });
  assert.deepEqual(rules("Spells your opponents cast cost {2} more to cast."), { dearer: [{ kind: {}, n: 2, who: "opponents" }] });
  for (const text of [
    "Spells you cast cost {1} less to cast for each card your opponents have drawn this turn.",
    "Creature spells with flying you cast cost {1} less to cast.",
    "This spell costs {X} less to cast, where X is the greatest power among creatures you control.",
    "Spells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast.",
    "As long as this artifact is untapped, players can't untap more than one land during their untap steps.",
    "During your turn, spells you cast cost {1} less to cast.",
    "You may play lands from your graveyard.",
  ])
    assert.equal(rules(text), null, text);
});

test("what does not untap stays tapped through the untap step, in the newer games", () => {
  const { it, find, card } = table([
    entry("Vault", "Artifact", "This artifact doesn't untap during your untap step."),
    entry("Sleep", "Enchantment — Aura", "Enchant creature\nEnchanted creature doesn't untap during its controller's untap step."),
    BEAR,
    entry("Rock", "Artifact"),
  ]);
  it.do({ type: "attach", ids: [find("Sleep")], to: find("Bear") });
  it.do({ type: "tap", ids: ["Vault", "Bear", "Rock"].map(find), on: true });
  const tapped = (game) => ["Vault", "Bear", "Rock"].map((name) => game.cards[find(name)].tapped);
  assert.deepEqual(tapped(Game.apply({ ...it.game, reads: 4 }, { type: "turn" }).game), [false, false, false]);
  it.do({ type: "turn" });
  assert.deepEqual(tapped(it.game), [true, true, false]);
  // The person can still untap all of it.
  it.do({ type: "untap" });
  assert.equal(card("Vault").tapped, false);
});

test("what the others do to a card that comes in", () => {
  const { it, find, card, put } = table(
    [
      entry("Renata", "Creature — Elf", "Each other creature you control enters with an additional +1/+1 counter on it.", "3/3"),
      entry("Gond", "Artifact", "Gates you control enter untapped."),
      entry("Archon", "Creature — Archon", "Nonbasic lands you control enter tapped.", "2/3"),
    ],
    [BEAR, entry("Gate", "Land — Gate", "This land enters tapped."), entry("Field", "Land")],
  );
  put("Bear", "Gate", "Field");
  assert.deepEqual(card("Bear").counters, { "+1/+1": 1 });
  assert.deepEqual([card("Gate").tapped, card("Field").tapped], [false, true]);
  // A game from before puts it as it did.
  const old = Game.apply({ ...it.game, reads: 4 }, { type: "move", ids: [find("Bear")], zone: "hand" }).game;
  assert.deepEqual(Game.apply(old, { type: "move", ids: [find("Bear")], zone: "battlefield" }).game.cards[find("Bear")].counters, {});
});

const entering = (text, name = "Tester") => Cards.define({ english: { id: "x", oracle_id: "x", name, type_line: "Land", oracle_text: text } }).faces[0].enters;

test("what is asked, chosen or counted as a card comes in", () => {
  assert.deepEqual(entering("As this land enters, you may pay 2 life. If you don't, it enters tapped."), { pay: { life: 2 } });
  assert.deepEqual(entering("As this land enters, you may reveal an Island or Swamp card from your hand. If you don't, this land enters tapped."), {
    reveal: { types: [["Island"], ["Swamp"]] },
  });
  assert.deepEqual(entering("As this land enters, choose a color other than white."), { choose: "color", not: "W" });
  assert.deepEqual(entering("As this enchantment enters, choose Khans or Dragons."), { choose: "word", options: ["Khans", "Dragons"] });
  assert.deepEqual(entering("This creature enters with X +1/+1 counters on it."), { counters: { "+1/+1": { x: true } } });
  assert.deepEqual(entering("This creature enters with a +1/+1 counter on it for each creature card in your graveyard."), {
    counters: { "+1/+1": { count: { types: [["Creature"]] }, side: "mine", zone: "graveyard" } },
  });
  for (const text of [
    "As this creature enters, choose a player.",
    "This creature enters with X +1/+1 counters on it, where X is the total toughness of other creatures you control.",
    "This creature enters with a +1/+1 counter on it for each time it was kicked.",
    "This creature enters with X +1/+1 counters on it. If X is 5 or more, it enters with an additional X +1/+1 counters on it.",
    "This land enters tapped unless a player has 13 or less life.",
    "As this land enters, you may reveal a Dragon card from your hand. This land enters tapped unless you revealed a Dragon card this way or you control a Dragon.",
  ])
    assert.equal(entering(text), undefined, text);
});

test("the new conditions to come in untapped are checked, and only by the newer games", () => {
  const { it, find, card, put } = table(
    [],
    [
      entry("Sea", "Land", "This land enters tapped unless you have two or more opponents."),
      entry("Town", "Land", "This land enters tapped unless it's your first, second, or third turn of the game."),
      entry("Hydra", "Creature — Hydra", "This creature enters with X +1/+1 counters on it.", "0/0"),
    ],
  );
  const older = { ...it.game, reads: 4 };
  put("Sea", "Town", "Hydra");
  assert.deepEqual([card("Sea").tapped, card("Town").tapped, card("Hydra").counters], [true, false, {}]);
  assert.equal(Game.apply(older, { type: "move", ids: [find("Sea")], zone: "battlefield" }).game.cards[find("Sea")].tapped, false);
});

test("mana that asks for more than tapping is told apart, and `makes` stays as it was", () => {
  const face = (name, type, oracle_text) => Cards.define({ english: { id: "x", oracle_id: "x", name, type_line: type, oracle_text } }).faces[0];
  const mine = face("Confluence", "Land", "{T}, Pay 1 life: Add one mana of any color.");
  assert.deepEqual(mine.makesFor, [{ cost: { tap: true, life: 1 }, colors: ["W", "U", "B", "R", "G"] }]);
  assert.equal(mine.makes, undefined);
  const gate = face("Gate", "Land", "{W/U}, {T}: Add {W}{W}, {W}{U}, or {U}{U}.");
  assert.deepEqual(gate.makesFor, [{ cost: { mana: "{W/U}", tap: true }, colors: ["WW", "WU", "UU"] }]);
  const wastes = face("Wastes", "Land", "{T}: Add {C}.\n{T}: Add {B} or {G}. This land deals 1 damage to you.");
  assert.deepEqual([wastes.makes, wastes.pain], [["C", "B", "G"], { n: 1, colors: ["B", "G"] }]);
  assert.deepEqual(face("Orchard", "Land", "{T}: Add one mana of any color that a land an opponent controls could produce.").makesFor, [
    { cost: { tap: true }, colors: [], like: { side: "theirs", of: "land" } },
  ]);
  assert.deepEqual(face("Coffers", "Land", "{2}, {T}: Add {B} for each Swamp you control.").makesFor[0].n, {
    count: { types: [["Swamp"]] },
    side: "mine",
  });
  for (const text of [
    "{T}, Forage: Add two mana in any combination of colors.",
    "{T}: Add {R}. If you control a Dragon, add {R}{R} instead.",
    "{T}: Add one mana of any color. When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it.",
    "{T}: Add X mana of any one color, where X is the greatest power among creatures you control.",
    "{T}: Add {G} for each creature you control with defender.",
  ])
    assert.equal(face("Tester", "Creature — Elf", text).makesFor, undefined, text);
});

test("colors before a noun are of that noun, and a word that lost its end is not read", () => {
  assert.deepEqual(Boosts.rulesOf("Untap all green and/or blue creatures you control during each other player's untap step.", "Liege"), {
    untapsEach: [{ to: "team", kinds: [["green", "creature"], ["blue", "creature"]], side: "mine" }],
  });
  assert.deepEqual(read("Urza's lands you control have hexproof."), []);
  assert.deepEqual(read("This Spacecraft gets +1/+0 for each artifact you control.").filter((each) => each.v), []);
});

test("a chosen color goes by its letter", () => {
  const { it, find, size } = table([BEAR, entry("Sun", "Artifact", "Creatures you control of the chosen color get +1/+1.")]);
  it.do({ type: "choose", ids: [find("Sun")], what: "color", value: "U" });
  assert.equal(size("Bear"), "2/2");
  it.do({ type: "choose", ids: [find("Sun")], what: "color", value: "G" });
  assert.equal(size("Bear"), "3/3");
});
