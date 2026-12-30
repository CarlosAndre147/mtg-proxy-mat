const test = require("node:test"),
  assert = require("node:assert/strict"),
  Core = require("../src/core/core.js"),
  DeckFace = require("../src/core/deck-face.js"),
  DeckLeaders = require("../src/core/deck-leaders.js"),
  { detectImport } = require("../src/core/import-detect.js");

const RULES = {
  "Wyll, Blade of Frontiers": ["Legendary Creature — Human Warlock", "R", "Whenever you roll one or more dice, put a +1/+1 counter on Wyll.\nChoose a Background (You can have a Background as a second commander.)"],
  "Sword Coast Sailor": ["Legendary Enchantment — Background", "U", "Commander creatures you own have flying."],
  "Minthara, Merciless Soul": ["Legendary Creature — Elf Cleric", "WB", "Ward {X}"],
  "Zurgo, Helmsmasher": ["Legendary Creature — Orc Warrior", "R", "Haste"],
  "Rograkh, Son of Rohgahh": ["Legendary Creature — Kobold Warrior", "R", "First strike\nPartner (You can have two commanders if both have partner.)"],
  "Silas Renn, Seeker Adept": ["Legendary Artifact Creature — Human", "UB", "Deathtouch\nPartner (You can have two commanders if both have partner.)"],
  "The Tenth Doctor": ["Legendary Creature — Time Lord Doctor", "UR", "Allons-y! — Whenever you attack, exile cards."],
  "Rose Tyler": ["Legendary Creature — Human", "W", "Doctor's companion (You can have two commanders if the other is the Doctor.)"],
  "Pir, Imaginative Rascal": ["Legendary Creature — Human", "G", "Partner with Toothy, Imaginary Friend (When this creature enters, target player may put Toothy into their hand.)"],
  "Toothy, Imaginary Friend": ["Legendary Creature — Illusion", "U", "Partner with Pir, Imaginative Rascal"],
  "Teferi, Temporal Archmage": ["Legendary Planeswalker — Teferi", "U", "Teferi, Temporal Archmage can be your commander."],
  "Teferi, Hero of Dominaria": ["Legendary Planeswalker — Teferi", "WU", "+1: Draw a card."],
  Island: ["Basic Land — Island", "U", "({T}: Add {U}.)"],
};
const english = (name) => {
  const [type_line, colors, oracle_text] = RULES[name] || ["Artifact", "", "Something."];
  return { name, type_line, oracle_text, color_identity: [...colors], colors: [...colors] };
};
const card = (name, more) => ({ name, qty: 1, section: "mainboard", english: english(name), ...more });
// As the deck is once its cards arrived.
const loaded = (text, more) => {
  const originalEntries = Core.mergeEntries(detectImport(text).entries);
  return {
    originalEntries,
    cards: originalEntries.map(({ name, qty, section }) => card(name, { qty, section })),
    ...more,
  };
};
const letters = (i) => String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26));
const lines = (n) => Array.from({ length: n }, (_, i) => `1 Relic ${letters(i)}`).join("\n");
const names = (cards) => cards.map((c) => c.name);

test("the last lines after a blank one lead the deck when they can", () => {
  const deck = loaded(lines(99) + "\n\n1 Minthara, Merciless Soul");
  assert.deepEqual(names(DeckLeaders.find(deck)), ["Minthara, Merciless Soul"]);
  assert.ok(DeckLeaders.settle(deck));
  assert.equal(deck.cards[0].section, "commander");
  assert.ok(!DeckLeaders.settle(deck));
  assert.deepEqual(DeckFace.namesOf(deck), ["Minthara, Merciless Soul"]);
  assert.deepEqual(DeckFace.colorsOf(deck), ["W", "B"]);
});

test("a commander and its Background are told from the sideboard they come after", () => {
  const deck = loaded(
    lines(98) + "\n\nSIDEBOARD:\n1 Relic yy\n1 Relic zz\n\n1 Sword Coast Sailor\n1 Wyll, Blade of Frontiers",
  );
  DeckLeaders.settle(deck);
  assert.deepEqual(names(deck.cards.slice(0, 2)), ["Wyll, Blade of Frontiers", "Sword Coast Sailor"]);
  assert.deepEqual(names(deck.cards.filter((c) => c.section === "sideboard")), ["Relic yy", "Relic zz"]);
});

test("a deck saved before, without its blank lines, is told by the order or by the count", () => {
  const old = (text) => {
    const deck = loaded(text);
    for (const e of deck.originalEntries) delete e.apart;
    return names(DeckLeaders.find(deck));
  };
  assert.deepEqual(old(lines(99) + "\n1 Minthara, Merciless Soul"), ["Minthara, Merciless Soul"]);
  assert.deepEqual(old("1 Zurgo, Helmsmasher\n" + lines(99)), ["Zurgo, Helmsmasher"]);
  assert.deepEqual(old(lines(98) + "\nSIDEBOARD:\n1 Sword Coast Sailor\n1 Wyll, Blade of Frontiers"), [
    "Wyll, Blade of Frontiers",
    "Sword Coast Sailor",
  ]);
});

test("nothing is guessed when it could be another card, or no Commander deck", () => {
  const find = (text) => names(DeckLeaders.find(loaded(text)));
  // Two that could, in their place of the alphabet.
  assert.deepEqual(find("1 Minthara, Merciless Soul\n" + lines(98) + "\n1 Zurgo, Helmsmasher"), []);
  // Sixty cards with four of each.
  assert.deepEqual(find("4 Relic aa\n4 Relic ab\n52 Island\n\n1 Teferi, Temporal Archmage"), []);
  // Cards of a color it does not have.
  assert.deepEqual(find(lines(98) + "\n1 Island\n\n1 Minthara, Merciless Soul"), []);
  assert.deepEqual(find(lines(98) + "\n\n1 Teferi, Hero of Dominaria"), []);
});

test("only the pairs of the rules lead together", () => {
  const pair = (a, b) => DeckLeaders.goTogether(card(a), card(b));
  assert.ok(pair("Wyll, Blade of Frontiers", "Sword Coast Sailor"));
  assert.ok(pair("Rograkh, Son of Rohgahh", "Silas Renn, Seeker Adept"));
  assert.ok(pair("The Tenth Doctor", "Rose Tyler"));
  assert.ok(pair("Toothy, Imaginary Friend", "Pir, Imaginative Rascal"));
  assert.ok(!pair("Minthara, Merciless Soul", "Sword Coast Sailor"));
  assert.ok(!pair("Rograkh, Son of Rohgahh", "Pir, Imaginative Rascal"));
  assert.ok(!pair("Rose Tyler", "Minthara, Merciless Soul"));
});

test("the person chooses who leads, and it is not asked again", () => {
  const deck = {
      cards: ["Minthara, Merciless Soul", "Sword Coast Sailor", "Wyll, Blade of Frontiers", "Relic aa"].map((n) => card(n)),
    },
    of = (name) => deck.cards.find((c) => c.name === name),
    led = () => names(deck.cards.filter(DeckLeaders.leads));
  assert.ok(!DeckLeaders.canAsk(deck, of("Sword Coast Sailor")));
  assert.ok(!DeckLeaders.canAsk(deck, of("Relic aa")));
  DeckLeaders.choose(deck, of("Minthara, Merciless Soul"));
  DeckLeaders.choose(deck, of("Wyll, Blade of Frontiers"));
  assert.deepEqual(led(), ["Wyll, Blade of Frontiers"]);
  assert.ok(DeckLeaders.canAsk(deck, of("Sword Coast Sailor")));
  DeckLeaders.choose(deck, of("Sword Coast Sailor"));
  assert.deepEqual(led(), ["Wyll, Blade of Frontiers", "Sword Coast Sailor"]);
  for (const name of led()) DeckLeaders.choose(deck, of(name));
  assert.deepEqual(led(), []);
  assert.deepEqual(DeckLeaders.find({ ...deck, originalEntries: [] }), []);
});

test("the history follows a card that only takes the lead", () => {
  const History = require("../src/core/deck-history.js"),
    deck = loaded(lines(99) + "\n\n1 Minthara, Merciless Soul");
  History.record(deck, { at: 1 });
  DeckLeaders.settle(deck);
  assert.equal(History.record(deck, { at: 2 }), false);
  assert.equal(deck.history.events.length, 1);
});

test("two cards alone in a list of another kind change nothing", () => {
  const sections = (text) => Core.parseList(text).map((e) => [e.section, !!e.apart]);
  assert.deepEqual(sections("4 A\n\nSideboard\n1 B"), [["mainboard", false], ["sideboard", false]]);
  assert.deepEqual(sections("4 A\nSideboard\n2 C\n\n1 B"), [["mainboard", false], ["sideboard", false], ["sideboard", true]]);
  assert.deepEqual(sections("1 A\n"), [["mainboard", false]]);
});
