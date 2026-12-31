// What the table offers to do when a card answers to something: what is read in its text, what
// never is, how many times it counts, and doing it as one step to undo.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js"),
  Record = require("../src/play/record.js");
require("../src/play/race.js");
require("../src/play/horde.js");

const read = (text, name = "Tester", type = "Creature — Human") => Answers.read(text, name, type),
  does = (text, name) => read(text, name)[0]?.does;

/* ---- Reading ---- */

test("what a card does when it enters is read, in all the ways it is written", () => {
  assert.deepEqual(read("When this creature enters, create a Treasure token. (It's an artifact.)"), [
    { when: [{ what: "enters", self: true }], does: [{ do: "create", n: 1, token: { name: "Treasure" } }] },
  ]);
  assert.deepEqual(does("When Tester enters the battlefield, draw two cards."), [{ do: "draw", n: 2 }]);
  assert.deepEqual(does("When Rosie enters, you gain 3 life and draw a card.", "Rosie of the Lane"), [
    { do: "gain", n: 3 },
    { do: "draw", n: 1 },
  ]);
  assert.deepEqual(does("When Krenko enters, mill three cards, then draw a card.", "Krenko, Mob Boss"), [
    { do: "mill", n: 3 },
    { do: "draw", n: 1 },
  ]);
  assert.deepEqual(does("When this creature enters, you get {E}{E}. Scry 2."), [
    { do: "player", kind: "energy", n: 2 },
    { do: "look", how: "scry", n: 2 },
  ]);
  assert.deepEqual(does("When this creature enters, put a +1/+1 counter on each other creature you control."), [
    { do: "count", n: 1, kind: "+1/+1", on: "others" },
  ]);
  assert.deepEqual(does("When this creature enters, each opponent loses 2 life and you gain 2 life."), [
    { do: "drain", n: 2 },
    { do: "gain", n: 2 },
  ]);
  assert.equal(read("When this creature enters, you may draw a card.")[0].may, true);
  assert.deepEqual(does("When this artifact enters, investigate twice."), [{ do: "create", n: 2, token: { name: "Clue" } }]);
});

test("a token is read with its size, its colors, its kinds and what it can do", () => {
  const token = (text) => does(`When this creature enters, create ${text}`)?.[0];
  assert.deepEqual(token("two tapped 1/1 green and white Elf Warrior creature tokens with vigilance and haste."), {
    do: "create",
    n: 2,
    tapped: true,
    token: {
      name: "Elf Warrior",
      power: "1",
      toughness: "1",
      colors: ["G", "W"],
      kinds: ["Elf", "Warrior"],
      types: ["Creature"],
      words: ["vigilance", "haste"],
      text: "Vigilance and haste",
    },
  });
  assert.equal(token('a 1/1 black Rat creature token with "This token can\'t block."').token.text, "This token can't block.");
  assert.equal(token("Boo, a legendary 1/1 red Hamster creature token with trample and haste.").token.name, "Boo");
  assert.deepEqual(token("a 1/1 colorless Thopter artifact creature token with flying.").token.types, ["Artifact", "Creature"]);
});

test("the other moments, and who they are about", () => {
  const when = (text, name) => read(text, name)[0]?.when;
  assert.deepEqual(when("Whenever another creature you control dies, you gain 1 life."), [
    { what: "dies", types: [["Creature"]], other: true, side: "mine" },
  ]);
  assert.deepEqual(when("Landfall — Whenever a land you control enters, you gain 1 life."), [
    { what: "enters", types: [["Land"]], side: "mine" },
  ]);
  assert.deepEqual(when("Whenever Tester or another nontoken Elf or Zombie you control enters, draw a card."), [
    { what: "enters", self: true },
    { what: "enters", types: [["Elf"], ["Zombie"]], token: false, other: true, side: "mine" },
  ]);
  assert.deepEqual(when("Whenever one or more creatures die, scry 1."), [{ what: "dies", types: [["Creature"]], once: true }]);
  assert.deepEqual(when("Whenever this creature enters or attacks, draw a card."), [
    { what: "enters", self: true },
    { what: "attacks", self: true },
  ]);
  assert.deepEqual(when("Whenever you gain life, put a +1/+1 counter on this creature."), [{ what: "life" }]);
  assert.deepEqual(when("At the beginning of combat on your turn, create a Food token."), [{ what: "combat" }]);
  assert.deepEqual(when("When this creature enters and at the beginning of your upkeep, draw a card."), [
    { what: "enters", self: true },
    { what: "upkeep" },
  ]);
});

test("nothing is read when there is something to choose, to check, to count or to pay", () => {
  for (const effect of [
    "draw a card for each Elf you control.",
    "draw X cards.",
    "you gain life equal to its power.",
    "you may pay {1}. If you do, draw a card.",
    "you may draw a card. If you do, discard a card.",
    "draw a card, then discard a card.",
    "draw a card unless target opponent pays 2 life.",
    "target player draws a card.",
    "it deals 1 damage to any target.",
    "put a +1/+1 counter on target creature.",
    "put up to two +1/+1 counters on this creature.",
    "create that many Treasure tokens.",
    "create X 1/1 green Elf creature tokens.",
    "create an X/X green Ooze creature token.",
    "create a token that's a copy of this creature.",
    "create a 1/1 red Goblin creature token that's tapped and attacking.",
    "create a 1/1 red Goblin creature token. It gains haste until end of turn.",
    "create a 1/1 red Goblin creature token. Exile it at the beginning of the next end step.",
    // The counter is for the token, and not for the card.
    "create a 0/0 green Plant creature token. Put a +1/+1 counter on it.",
    "choose one —",
    "each player draws a card.",
    "if you control an Elf, draw a card.",
    "you may sacrifice a creature. If you do, draw a card.",
    "at the beginning of the next end step, draw a card.",
    "you draw a card and target opponent draws a card.",
    "draw a card. You may mill a card.",
    "put a +1/+1 counter on this creature or draw a card.",
  ])
    assert.deepEqual(read("When this creature enters, " + effect), [], effect);
  for (const ability of [
    "When this creature enters, if it was kicked, draw a card.",
    "When this creature enters during your turn, draw a card.",
    "Whenever a creature you control with power 4 or greater enters, draw a card.",
    "Whenever a black creature you control dies, draw a card.",
    "Whenever a nonblack creature you control dies, draw a card.",
    "Whenever this creature attacks alone, draw a card.",
    "Whenever this creature deals combat damage to a player, draw a card.",
    "Whenever you gain life for the first time each turn, draw a card.",
    "When you cast this spell, draw a card.",
    "Max speed — Whenever this creature attacks, draw a card.",
    "{T}: Draw a card.",
    "I, II — Create a Treasure token.",
    'Equipped creature has "When this creature dies, draw a card."',
    // The table hears of the attack with its damage, and of the upkeep with the card drawn.
    "Whenever this creature attacks, put a +1/+1 counter on it.",
    "At the beginning of your upkeep, mill a card.",
    "When this creature dies, put a +1/+1 counter on it.",
    "Whenever another creature you control enters, put a +1/+1 counter on it.",
  ])
    assert.deepEqual(read(ability), [], ability);
  // What comes after a level only counts once it is reached.
  assert.equal(read("When this Class enters, draw a card.\n{1}{G}: Level 2\nWhenever a land you control enters, draw a card.").length, 1);
  assert.deepEqual(Answers.read("Whenever a creature you control enters, scry 1.", "Hall", "Enchantment — Room"), []);
});

test("what changes the numbers of others is known", () => {
  const bends = (text, name) => Answers.bends(text, name);
  assert.deepEqual(bends("If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead."), ["create"]);
  assert.deepEqual(bends("If you would gain life, you gain twice that much life instead."), ["gain"]);
  assert.deepEqual(bends("Creatures entering don't cause abilities to trigger."), ["all"]);
  assert.deepEqual(bends("Enchanted creature loses all abilities."), ["host"]);
  assert.deepEqual(bends("If a card would be put into a graveyard from anywhere, exile it instead."), ["mill", "dies"]);
  assert.deepEqual(bends("If Progenitus would be put into a graveyard from anywhere, shuffle it into its owner's library instead.", "Progenitus"), []);
  assert.deepEqual(bends("{T}: Prevent the next 1 damage that would be dealt to any target this turn."), []);
  assert.deepEqual(bends("Flying"), []);
});

test("the sentences with one answer on the table are read", () => {
  for (const [text, found] of [
    ["you become the monarch.", { do: "helper", n: 1, which: "monarch" }],
    ["you take the initiative.", { do: "helper", n: 1, which: "initiative" }],
    ["the Ring tempts you.", { do: "helper", n: 1, which: "ring" }],
    ["tap enchanted creature.", { do: "tap", n: 1, on: "host" }],
    ["untap enchanted permanent.", { do: "untap", n: 1, on: "host" }],
    ["put a +1/+1 counter on enchanted creature.", { do: "count", n: 1, kind: "+1/+1", on: "host" }],
    ["untap all creatures you control.", { do: "untap", n: 1, on: "each" }],
    ["untap all other creatures you control.", { do: "untap", n: 1, on: "others" }],
    ["untap each creature you control.", { do: "untap", n: 1, on: "each" }],
    ["you scry 2.", { do: "look", how: "scry", n: 2 }],
    ["it explores.", { do: "explore", n: 1 }],
    ["bolster 2.", { do: "bolster", n: 2 }],
    ["amass Orcs 3.", { do: "amass", n: 3, kind: "Orc" }],
    ["incubate 2.", { do: "incubate", n: 2 }],
    ["proliferate.", { do: "proliferate", n: 1 }],
    ["each opponent gains 4 life.", { do: "treat", n: 4 }],
    ["it deals 2 damage to you.", { do: "hurt", n: 2 }],
    ["return it to its owner's hand.", { do: "send", n: 1, to: "hand" }],
    ["exile the top card of your library. Until end of turn, you may play that card.", { do: "exile", n: 1 }],
    ["exile the top two cards of your library. You may play those cards this turn.", { do: "exile", n: 2 }],
  ])
    assert.deepEqual(does("When this creature enters, " + text), [found], text);
  assert.deepEqual(does("When this creature enters, you draw two cards and you lose 2 life."), [{ do: "draw", n: 2 }, { do: "lose", n: 2 }]);
  assert.deepEqual(does("When this creature enters, scry 1, then draw a card."), [{ do: "look", how: "scry", n: 1 }, { do: "draw", n: 1 }]);
  // Whose the choice is, or where it goes, is not told by the text alone.
  for (const text of ["support 2.", "venture into the dungeon.", "it connives.", "tap all creatures.", "bolster X.", "tap target creature.", "return a land you control to its owner's hand."])
    assert.deepEqual(read("When this creature enters, " + text), [], text);
  // It is the other creature, and not the card.
  for (const text of ["it explores.", "tap it.", "return it to its owner's hand."])
    assert.deepEqual(read("Whenever another creature you control enters, " + text), [], text);
});

test("the kinds are read in the plural as in the singular", () => {
  for (const [many, one] of Object.entries({ Elves: "Elf", Wolves: "Wolf", Allies: "Ally", Zombies: "Zombie", Foxes: "Fox", Heroes: "Hero", Mice: "Mouse", Plains: "Plains", Cyclops: "Cyclops" }))
    assert.deepEqual(read(`Whenever one or more other ${many} you control enter, draw a card.`)[0].when[0].types, [[one]], many);
});

test("of several moments the ones that are known are read", () => {
  const when = (text) => read(text)[0]?.when;
  assert.deepEqual(when("When this creature enters and whenever you gain life, surveil 1."), [{ what: "enters", self: true }, { what: "life" }]);
  assert.deepEqual(when("At the beginning of your upkeep or whenever you cast a green spell, put a charge counter on this artifact."), [{ what: "upkeep" }]);
  assert.deepEqual(when("Eerie — Whenever an enchantment you control enters and whenever you fully unlock a Room, draw a card."), [
    { what: "enters", types: [["Enchantment"]], side: "mine" },
  ]);
  // "It" could be who came with the other one.
  assert.deepEqual(read("When this creature enters and when you discard a creature card, tap it."), []);
});

test("who is left out, and whose graveyard it is", () => {
  const when = (text) => read(text)[0]?.when[0];
  assert.deepEqual(when("Whenever another non-Spirit creature you control dies, draw a card."), {
    what: "dies",
    types: [["Creature"]],
    without: ["Spirit"],
    other: true,
    side: "mine",
  });
  assert.deepEqual(when("Whenever a nonartifact permanent you control enters, you gain 1 life.").without, ["Artifact"]);
  assert.deepEqual(when("Whenever a snow permanent you control enters, you gain 1 life.").types, [["Snow"]]);
  assert.equal(when("Whenever a nontoken creature is put into your graveyard from the battlefield, draw a card.").side, "mine");
});

test("what a token has may come in a sentence after it", () => {
  const [made] = does('When this creature enters, create two 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."');
  assert.equal(made.n, 2);
  assert.equal(made.token.text, "Sacrifice this token: Add {C}.");
  assert.deepEqual(read('When this creature enters, draw a card. It has "Sacrifice this token: Add {C}."'), []);
});

test("a card that left calls itself this card", () => {
  const back = [{ do: "send", n: 1, to: "hand" }];
  assert.deepEqual(does("When this Aura is put into a graveyard from the battlefield, return this card to its owner's hand."), back);
  assert.deepEqual(does("When enchanted creature dies, return this card to its owner's hand."), back);
});

test("a moment that comes too late for it is left out, and the others of the same card stay", () => {
  assert.deepEqual(read("Whenever this creature enters or attacks, put a +1/+1 counter on it.")[0].when, [{ what: "enters", self: true }]);
  assert.deepEqual(read("When this creature enters or dies, bolster 1.")[0].when.length, 2);
  assert.deepEqual(read("When this creature dies, it explores."), []);
  assert.deepEqual(read("At the beginning of your upkeep, exile the top card of your library. You may play that card this turn."), []);
});

test("a name before the ability says nothing, unless the card tells what it means", () => {
  assert.equal(read("Keen Senses — When this creature enters, draw a card.").length, 1);
  assert.equal(read("Tail Spikes — Whenever this creature attacks, you gain 1 life.").length, 1);
  for (const text of [
    "Max speed — Whenever a creature you control dies, draw a card.",
    "Solved — At the beginning of your end step, draw a card.",
    "Top gear (Top gear is 4.)\nTop gear — Whenever a creature you control dies, draw a card.",
    "Descend 4 — At the beginning of your end step, draw a card.",
    "• Khans — At the beginning of your upkeep, draw a card.",
    "III — When this creature enters, draw a card.",
  ])
    assert.deepEqual(read(text), [], text);
});

test("what comes to the card that something is on is read too", () => {
  assert.deepEqual(read("Whenever equipped creature attacks, you gain 1 life.")[0].when, [{ what: "attacks", host: true }]);
  assert.deepEqual(read("When enchanted creature dies, draw a card.")[0].when, [{ what: "dies", host: true }]);
  assert.deepEqual(read("When enchanted creature dies, return it to its owner's hand."), []);
});

/* ---- At the table ---- */

const HELPERS = [
  { id: "mon", name: "The Monarch", type_line: "Card" },
  { id: "rin", name: "The Ring // The Ring Tempts You", type_line: "Emblem // Card" },
  { id: "und", name: "Undercity // The Initiative", type_line: "Dungeon — Undercity // Card" },
  { id: "inc", name: "Incubator // Phyrexian", type_line: "Token Artifact — Incubator // Token Artifact Creature — Phyrexian" },
];

const card = (name, type, oracle_text = "", more = {}, line = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
};
const body = { power: "2", toughness: "2" };
const LIST = [
  card("Plains", "Basic Land — Plains", "", {}, { qty: 20 }),
  card("Bear", "Creature — Bear", "", body, { qty: 6 }),
  card("Merchant", "Creature — Human", "When this creature enters, create a Treasure token.", body, { qty: 3 }),
  card("Warden", "Creature — Human", "Whenever another creature enters, you gain 1 life.", body, { qty: 2 }),
  card("Pridemate", "Creature — Cat", "Whenever you gain life, put a +1/+1 counter on this creature.", body),
  card("Artist", "Creature — Vampire", "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.", body),
  card("Baloth", "Creature — Beast", "Landfall — Whenever a land you control enters, you may gain 4 life.", body),
  card("Arena", "Enchantment", "At the beginning of your upkeep, you draw a card and you lose 1 life."),
  card("Warband", "Enchantment", "At the beginning of combat on your turn, create a 1/1 red Goblin creature token."),
  card("Prophet", "Creature — Bear", "Whenever this creature attacks, draw a card.", body),
  card("Seer", "Creature — Bear", "When this creature enters, scry 2.", body),
  card("Season", "Enchantment", "If an effect would create one or more tokens, it creates twice that many instead."),
  card("Orb", "Artifact", "Creatures entering don't cause abilities to trigger."),
  card("Frogify", "Enchantment — Aura", "Enchant creature\nEnchanted creature loses all abilities.", {}),
  card("Tremors", "Enchantment", "Whenever a creature you control enters, this enchantment deals 1 damage to each opponent."),
  card("Loop", "Creature — Rabbit", "Whenever another creature you control enters, create a 1/1 red Goblin creature token.", body),
  ...Object.entries({
    Lich: "you become the monarch.",
    Berserker: "the Ring tempts you.",
    Delver: "you take the initiative.",
    Skylord: "amass Zombies 2.",
    Hatcher: "incubate 3.",
    Captain: "bolster 1.",
    Scout: "it explores.",
    Reader: "scry 1, then draw a card.",
    Alarm: "untap all other creatures you control.",
    Plague: "proliferate.",
  }).map(([name, text]) => card(name, "Creature — Human", "When this creature enters, " + text, { power: "3", toughness: "3" }, { qty: 2 })),
  card("Roots", "Enchantment — Aura", "Enchant creature\nWhen this Aura enters, tap enchanted creature."),
  card("Clamp", "Artifact — Equipment", "Whenever equipped creature dies, draw two cards."),
  card("Spine", "Creature — Wall", "When this creature is put into a graveyard from the battlefield, return it to its owner's hand.", body),
  card("Welcome", "Enchantment", "Whenever a creature you control enters, draw a card. This ability triggers only once each turn."),
  card("Minthara", "Creature — Elf", "At the beginning of your end step, if a permanent you controlled left the battlefield this turn, you get an experience counter.", body),
  card("Mourner", "Creature — Human", "When this creature enters, if a creature died this turn, draw a card.", body),
  card("Cleric", "Creature — Human", "At the beginning of your end step, if you gained life this turn, draw a card.", body),
  card("Treasure", "Token Artifact — Treasure", "", { layout: "token" }, { section: "tokens" }),
];
function table(list = LIST) {
  const dealt = Cards.fromDeck({ cards: list }),
    it = Record.start(dealt, { seed: 3, options: { hand: 0 } }),
    watch = Offers.watch(),
    all = dealt.tokens.map((key) => dealt.defs[key]),
    kindOf = (each) => (each.do === "helper" ? Offers.helperFor(each.which, { parts: HELPERS }) : Offers.tokenFor(Offers.tokenOf(each), { all, parts: HELPERS }));
  const act = (action) => {
    const before = it.game,
      told = it.do(action);
    return watch.acted(before, it.game, told, action, it.at);
  };
  const find = (name, n = 1) =>
    it.game.seats[0].zones.library.filter((id) => Game.defOf(it.game, it.game.cards[id]).name === name).slice(0, n);
  act({ type: "keep" });
  return {
    it,
    watch,
    act,
    find,
    enter: (name, n = 1, how) => act({ type: "move", ids: find(name, n), zone: "battlefield", ...how }),
    ask: (offers) => Offers.answer(it.game, offers, kindOf),
    yes: (offers) => act(Offers.answer(it.game, offers, kindOf).action),
    names: () => it.game.seats[0].zones.battlefield.map((id) => Game.defOf(it.game, it.game.cards[id]).name),
    life: () => it.game.seats[0].life,
  };
}

test("a merchant enters: a Treasure is offered, nothing is written, and one yes and one undo do it all", () => {
  const t = table(),
    offers = t.enter("Merchant"),
    at = t.it.at;
  assert.equal(offers.length, 1);
  assert.equal(offers[0].n, 1);
  assert.deepEqual(t.names(), ["Merchant"]);
  t.yes(offers);
  assert.equal(t.it.at, at + 1);
  assert.deepEqual(t.names(), ["Merchant", "Treasure"]);
  const told = t.it.toldAt(at);
  assert.equal(t.it.game.defs[told[0].by[0].def].name, "Merchant");
  assert.deepEqual(told.map(({ what }) => what), ["answers", "create"]);
  t.it.undo();
  assert.deepEqual(t.names(), ["Merchant"]);
  // Saved and opened again it is the same game.
  t.it.redo();
  assert.deepEqual(Record.open(JSON.parse(JSON.stringify(t.it.save()))).game, t.it.game);
  assert.deepEqual(Game.problems(t.it.game), []);
});

test("several at once are counted, and the same ones are one line", () => {
  const t = table();
  const three = t.enter("Merchant", 3);
  assert.equal(three.length, 3);
  assert.equal(Offers.grouped(three).length, 1);
  t.yes(three);
  assert.equal(t.names().filter((name) => name === "Treasure").length, 3);
  t.enter("Warden", 1);
  // Each one sees the other three, and the new Warden sees itself with nobody.
  const seen = t.enter("Bear", 3);
  assert.deepEqual(seen.map(({ n }) => n), [3]);
  const life = t.life();
  t.yes(seen);
  assert.equal(t.life(), life + 3);
  // Two that come together see each other.
  const other = table();
  assert.deepEqual(other.enter("Warden", 2).map(({ n }) => n), [1, 1]);
});

test("a gain counts once for each time it happened, and pressing the plus many times is one", () => {
  const t = table();
  t.enter("Pridemate");
  t.enter("Warden");
  const gains = t.enter("Bear", 2),
    then = t.yes(gains);
  assert.deepEqual(then.map(({ n }) => n), [2]);
  t.yes(then);
  const [id] = then.map((offer) => offer.id);
  assert.equal(t.it.game.cards[id].counters["+1/+1"], 2);
  assert.equal(t.act({ type: "life", by: 1 }).length, 1);
  assert.equal(t.act({ type: "life", by: 1 }).length, 0);
  t.act({ type: "draw", n: 1 });
  // Life that was lost by mistake and given back is no gain.
  assert.equal(t.act({ type: "life", by: -1 }).length, 0);
  assert.equal(t.act({ type: "life", by: 1 }).length, 0);
  assert.equal(t.act({ type: "life", by: 2 }).length, 1);
});

test("who dies is seen by itself and by the others, and only a graveyard is dying", () => {
  const t = table();
  t.act({ type: "race", foes: 2, life: 20, at: 1 });
  t.enter("Artist");
  t.enter("Bear", 2);
  const [artist, one, two] = t.it.game.seats[0].zones.battlefield;
  assert.equal(t.act({ type: "move", ids: [one], zone: "exile" }).length, 0);
  const offers = t.act({ type: "move", ids: [artist, two], zone: "graveyard" });
  assert.deepEqual(offers.map(({ n, gone }) => [n, gone]), [[2, true]]);
  assert.ok(Offers.stands(t.it.game, offers[0]));
  t.yes(offers);
  assert.deepEqual(t.it.game.race.foes.map(({ life }) => life), [18, 18]);
  assert.equal(t.life(), 22);
});

test("alone there is no opponent to lose life, and what is left is offered", () => {
  const t = table();
  t.enter("Artist");
  t.enter("Bear");
  const offers = t.act({ type: "move", ids: [t.it.game.seats[0].zones.battlefield[1]], zone: "graveyard" });
  assert.deepEqual(offers[0].does, [{ do: "gain", n: 1 }]);
  t.enter("Tremors");
  assert.equal(t.enter("Bear").length, 0);
});

test("a land, the steps of the turn and an attack", () => {
  const t = table();
  t.enter("Baloth");
  const [land] = t.enter("Plains");
  assert.equal(land.may, true);
  t.enter("Arena");
  t.enter("Warband");
  t.enter("Prophet");
  const turn = t.act({ type: "turn" });
  assert.deepEqual(turn.map(({ does }) => does.map((each) => each.do)), [["draw", "lose"]]);
  assert.equal(t.act({ type: "phase", to: "combat" }).length, 1);
  // Going back and forth, the same combat does not begin twice.
  assert.equal(t.act({ type: "phase", to: "main" }).length, 0);
  assert.equal(t.act({ type: "phase", to: "combat" }).length, 0);
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  const prophet = t.it.game.seats[0].zones.battlefield.at(-1);
  assert.deepEqual(t.act({ type: "attack", ids: [prophet], foe: 0 }).map(({ id }) => id), [prophet]);
  // While an attack is being chosen the combat began with no action.
  t.act({ type: "turn" });
  assert.equal(t.watch.came("combat", t.it.game, t.it.at).length, 1);
  assert.equal(t.watch.came("combat", t.it.game, t.it.at).length, 0);
});

test("what came this turn does not answer to the upkeep that was before it", () => {
  const t = table();
  t.enter("Arena");
  t.act({ type: "turn" });
  t.it.undo();
  t.watch.went(t.it.at);
  assert.equal(t.act({ type: "turn" }).length, 1);
});

test("face down, phased out, with no abilities or beside a doubler, nothing is offered", () => {
  const down = table();
  assert.equal(down.enter("Merchant", 1, { down: true }).length, 0);
  const out = table();
  out.enter("Warden");
  out.act({ type: "set", ids: [out.it.game.seats[0].zones.battlefield[0]], out: true });
  assert.equal(out.enter("Bear").length, 0);
  const mute = table();
  mute.enter("Warden");
  mute.enter("Frogify");
  const [warden, aura] = mute.it.game.seats[0].zones.battlefield;
  assert.equal(mute.enter("Bear").length, 1);
  mute.act({ type: "attach", ids: [aura], to: warden });
  assert.equal(mute.enter("Bear").length, 0);
  const double = table();
  double.enter("Season");
  assert.equal(double.enter("Merchant").length, 0);
  double.enter("Warden");
  assert.equal(double.enter("Bear").length, 1);
  const orb = table();
  orb.enter("Orb");
  assert.equal(orb.enter("Merchant").length, 0);
});

test("nothing goes round by itself: each yes is offered what it led to and stops there", () => {
  const t = table();
  t.enter("Loop");
  let offers = t.enter("Bear");
  for (let i = 0; i < 5; i++) {
    const { at } = t.it;
    offers = t.yes(offers);
    assert.equal(t.it.at, at + 1);
    assert.deepEqual(offers.map(({ n }) => n), [1]);
  }
  assert.equal(t.names().filter((name) => name === "Goblin").length, 5);
});

test("a new game, a mulligan or a game that was put away offer nothing", () => {
  const t = table();
  t.enter("Merchant");
  assert.deepEqual(t.act({ type: "restart", options: {} }), []);
  assert.deepEqual(t.act({ type: "keep" }), []);
});

test("the cards are looked at when the rest is done, and nothing is written for it", () => {
  const t = table(),
    offers = t.enter("Seer");
  const { action, look, rest } = Offers.answer(t.it.game, offers);
  assert.deepEqual([action.then, look, rest], [[], 2, []]);
});

test("a token is the one of the deck, or the same made from the text with the picture it will have", () => {
  const goblin = does("When this creature enters, create a 1/1 red Goblin creature token with haste.")[0].token,
    made = (oracle_text, more) =>
      Cards.define({ card: { oracle_id: "g" + oracle_text, id: "g", name: "Goblin", layout: "token", type_line: "Token Creature — Goblin", power: "1", toughness: "1", color_identity: ["R"], oracle_text, ...more } }),
    plain = made(""),
    hasty = made("Haste");
  assert.equal(Offers.tokenFor(goblin, { own: [plain, hasty] }), hasty);
  const text = Offers.tokenFor(goblin, { own: [plain], parts: [{ id: "abc", name: "Goblin", type_line: "Token Creature — Goblin" }] });
  assert.equal(text.faces[0].art.normal, "https://cards.scryfall.io/normal/front/a/b/abc.jpg");
  assert.deepEqual([text.token, text.faces[0].power, text.faces[0].words.own], [true, "1", ["haste"]]);
  assert.equal(Offers.tokenFor({ name: "Treasure" }).faces[0].type, "Token Artifact — Treasure");
  // Only a name, and nothing says what it is.
  assert.equal(Offers.tokenFor({ name: "Walker" }), null);
  assert.equal(Offers.tokenFor({ name: "Walker" }, { parts: [{ id: "w", name: "Walker", type_line: "Token Creature — Zombie" }] }), null);
});

const bf = (t) => t.it.game.seats[0].zones.battlefield,
  cardOf = (t, name) => Object.values(t.it.game.cards).filter((each) => bf(t).includes(each.id) && Game.defOf(t.it.game, each).plain.split(" // ").includes(name)),
  left = (t, offer) => Offers.parts(t.it.game, offer).map((each) => each.do);

test("the monarch and the initiative bring their card once, and the Ring counts each time", () => {
  const t = table(),
    [lich] = t.enter("Lich");
  t.yes([lich]);
  assert.equal(cardOf(t, "The Monarch").length, 1);
  assert.deepEqual(left(t, t.enter("Lich")[0]), []);
  t.yes(t.enter("Delver"));
  // The side of the initiative is the other one of the dungeon.
  assert.deepEqual(Game.defOf(t.it.game, cardOf(t, "The Initiative")[0]).faces.map(({ name }) => name), ["Undercity", "The Initiative"]);
  for (let i = 1; i <= 2; i++) {
    t.yes(t.enter("Berserker"));
    assert.deepEqual(cardOf(t, "The Ring").map(({ counters }) => counters.level), [i]);
  }
  // A card that reminds of a rule is not a creature, a token or a permanent that enters.
  assert.deepEqual(Game.problems(t.it.game), []);
});

test("an army grows, and only the first time it is made", () => {
  const t = table(),
    both = [...t.enter("Skylord", 2)];
  t.yes(both);
  assert.deepEqual(cardOf(t, "Zombie Army").map(({ counters }) => counters["+1/+1"]), [4]);
  t.act({ type: "create", def: Offers.tokenFor(Offers.tokenOf({ do: "amass", kind: "Orc" })) });
  assert.deepEqual(left(t, both[0]), []); // with two of them, the person chooses
  t.yes(t.enter("Hatcher"));
  assert.deepEqual(cardOf(t, "Incubator").map(({ counters }) => counters["+1/+1"]), [3]);
});

test("bolster is for the weakest creature, and waits when there are two", () => {
  const t = table();
  t.enter("Bear");
  const [offer] = t.enter("Captain");
  assert.deepEqual(left(t, offer), ["bolster"]);
  t.yes([offer]);
  assert.equal(cardOf(t, "Bear")[0].counters["+1/+1"], 1);
  assert.deepEqual(left(t, offer), []);
});

test("what is for the enchanted creature waits for one, and a creature already tapped needs nothing", () => {
  const t = table();
  t.enter("Bear");
  const [offer] = t.enter("Roots"),
    [bear] = cardOf(t, "Bear");
  assert.deepEqual(left(t, offer), []);
  t.act({ type: "attach", ids: [offer.id], to: bear.id });
  assert.deepEqual(left(t, offer), ["tap"]);
  t.yes([offer]);
  assert.equal(cardOf(t, "Bear")[0].tapped, true);
  assert.deepEqual(left(t, offer), []);
  const [alarm] = t.enter("Alarm");
  t.yes([alarm]);
  assert.equal(cardOf(t, "Bear")[0].tapped, false);
});

test("the equipped creature dies: its equipment answers", () => {
  const t = table();
  t.enter("Bear");
  t.enter("Clamp");
  const [bear] = cardOf(t, "Bear");
  t.act({ type: "attach", ids: [cardOf(t, "Clamp")[0].id], to: bear.id });
  assert.deepEqual(t.act({ type: "move", ids: [bear.id], zone: "graveyard" }).map(({ does }) => does[0].n), [2]);
});

test("a card that goes back to the hand comes from the graveyard, and from nowhere else", () => {
  const t = table();
  t.enter("Spine");
  const [{ id }] = cardOf(t, "Spine"),
    [offer] = t.act({ type: "move", ids: [id], zone: "graveyard" });
  t.yes([offer]);
  assert.ok(t.it.game.seats[0].zones.hand.includes(id));
  assert.deepEqual(left(t, offer), []);
});

test("it stops where the person has to look, and the rest is offered after that", () => {
  const t = table(),
    { action, look, rest } = t.ask([...t.enter("Reader"), ...t.enter("Merchant")]);
  assert.deepEqual([action.then, look], [[], 1]);
  assert.deepEqual(rest.map(({ does }) => does[0].do), ["draw", "create"]);
  assert.deepEqual(t.ask(rest).action.then.map(({ type }) => type), ["draw", "create"]);
});

test("exploring takes a land to the hand, and gives a counter for anything else", () => {
  for (const [top, hand, counter, look] of [["Plains", 1, undefined, 0], ["Bear", 0, 1, 1]]) {
    const t = table();
    t.act({ type: "move", ids: t.find(top), zone: "library", place: "top" });
    const offers = t.enter("Scout");
    assert.equal(t.ask(offers).look, look);
    t.yes(offers);
    assert.equal(t.it.game.seats[0].zones.hand.length, hand);
    assert.equal(cardOf(t, "Scout")[0].counters["+1/+1"], counter);
  }
});

test("proliferating is offered while there is something to", () => {
  const t = table();
  const [offer] = t.enter("Plague");
  assert.deepEqual(left(t, offer), []);
  t.act({ type: "count", ids: [offer.id], kind: "+1/+1", by: 1 });
  t.yes([offer]);
  assert.equal(cardOf(t, "Plague")[0].counters["+1/+1"], 2);
});

test("once each turn is once, until the next one or an undo", () => {
  const t = table();
  t.enter("Welcome");
  assert.deepEqual(t.enter("Bear", 2).map(({ n }) => n), [1]);
  assert.deepEqual(t.enter("Bear"), []);
  t.act({ type: "turn" });
  assert.equal(t.enter("Bear").length, 1);
  t.it.undo();
  t.watch.went(t.it.at);
  assert.equal(t.enter("Bear").length, 1);
});

test("what has to have happened this turn is only what the game keeps", () => {
  const asked = (text) => read(text)[0]?.if;
  assert.equal(asked("At the beginning of your end step, if a permanent you controlled left the battlefield this turn, you get an experience counter."), "left");
  assert.equal(asked("Revolt — When this creature enters, if a permanent left the battlefield under your control this turn, you gain 5 life."), "left");
  assert.equal(asked("Morbid — When this creature enters, if a creature died this turn, draw a card."), "died");
  assert.equal(asked("At the beginning of your end step, if you gained life this turn, draw a card."), "gained");
  for (const text of [
    "At the beginning of your end step, if you gained 3 or more life this turn, draw a card.",
    "When this creature enters, if you control a creature with power 4 or greater, draw a card.",
    "At the beginning of your end step, if no permanents left the battlefield this turn, draw a card.",
  ])
    assert.equal(read(text).length, 0, text);
});

test("a condition of the turn counts when it is true, and starts again with the next turn", () => {
  const t = table();
  t.enter("Minthara");
  const [bear] = t.find("Bear");
  t.enter("Bear");
  assert.equal(t.act({ type: "phase", to: "end" }).length, 0);
  t.act({ type: "turn" });
  t.act({ type: "move", ids: [bear], zone: "hand" });
  const [offer] = t.act({ type: "phase", to: "end" });
  assert.deepEqual(offer.does, [{ do: "player", kind: "experience", n: 1 }]);
  t.act({ type: "turn" });
  assert.equal(t.act({ type: "phase", to: "end" }).length, 0);
  // Going to the hand is not dying, and a land that leaves is no creature.
  assert.equal(t.enter("Mourner").length, 0);
  t.act({ type: "move", ids: [t.it.game.seats[0].zones.battlefield[0]], zone: "graveyard" });
  t.act({ type: "move", ids: t.it.game.seats[0].zones.battlefield.slice(), zone: "hand" });
  t.act({ type: "turn" });
  t.enter("Cleric");
  t.act({ type: "life", by: -1 });
  assert.equal(t.watch.came("end", t.it.game, t.it.at).length, 0);
  t.act({ type: "life", by: 2 });
  assert.equal(Offers.watch().came("end", t.it.game).length, 1);
});

test("a game from before this is told again as it was", () => {
  const t = table(),
    first = { ...t.it.save().first };
  delete first.reads;
  const old = Record.open({ version: 1, first, records: [{ type: "keep" }, { type: "draw", n: 1 }], at: 2 });
  assert.equal(old.game.seats[0].zones.hand.length, 1);
  assert.equal(old.length, 2);
});
