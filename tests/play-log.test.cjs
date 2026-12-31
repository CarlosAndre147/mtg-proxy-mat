// The history of a game: what each line says, what is one line, and the way back.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const Cards = require("../src/play/cards.js"),
  Game = require("../src/play/game.js"),
  Record = require("../src/play/record.js");

// The files as the page loads them, with the words people read.
const WORDS = {};
const page = vm.createContext({
  window: {},
  document: { getElementById: () => null, addEventListener() {} },
  Intl,
  uiLang: "en",
  uiLangEntry: (tag) => ({ tag }),
  STRINGS: { en: WORDS },
  addEventListener() {},
  t: (key, params = {}) => (WORDS[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name]),
  plural: (key, n, params) => page.t(`${key}.${n === 1 ? "one" : "other"}`, params),
  PlayMenu: {},
  PlayModes: {},
  PlayLuck: { say: (sides, n) => `d${sides}: ${n}` },
  PlayGame: Game,
});
const load = (file) => vm.runInContext(fs.readFileSync(path.join(__dirname, "../src", file), "utf8"), page);
load("i18n/play-i18n.js");
for (const [name, file] of [["PlayWords", "play/words.js"], ["PlayLog", "play/log.js"]]) {
  load(file);
  page[name] = page.window[name];
}

const entry = (name, type, more = {}) => {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, image_uris: { normal: name }, ...more };
  return { name, qty: 10, section: "mainboard", english, prints: [english], printIndex: 0 };
};
const deck = Cards.fromDeck({
  cards: [
    entry("Forest", "Basic Land — Forest"),
    entry("Bear", "Creature — Bear", { power: "2", toughness: "2" }),
    entry("Growth", "Sorcery"),
    entry("Kytheon // Gideon", "Legendary Creature — Human // Legendary Planeswalker — Gideon", {
      layout: "transform",
      image_uris: undefined,
      card_faces: [
        { name: "Kytheon", type_line: "Legendary Creature — Human", image_uris: { normal: "a" } },
        { name: "Gideon", type_line: "Legendary Planeswalker — Gideon", image_uris: { normal: "b" } },
      ],
    }),
  ],
});
// A game past its first hand, with only what comes after it to be read.
function start() {
  const it = Record.start(deck, { seed: 7 }),
    all = () => [...it.game.seats[0].zones.library, ...it.game.seats[0].zones.hand];
  it.do({ type: "keep" });
  const from = it.at;
  return {
    it,
    take: (name, n = 1) => all().filter((id) => Game.defOf(it.game, it.game.cards[id]).name.startsWith(name)).slice(0, n),
    said: () => Array.from(page.PlayLog.linesOf(it).filter(({ at }) => at > from), ({ text }) => text),
  };
}

test("what is done again and again is one line", () => {
  const { it, take, said } = start(),
    lands = take("Forest", 3);
  it.do({ type: "move", ids: lands, zone: "hand" });
  for (const id of lands) it.do({ type: "move", ids: [id], zone: "battlefield" });
  for (const id of lands) it.do({ type: "tap", ids: [id], on: true });
  for (let i = 0; i < 4; i++) it.do({ type: "life", by: -1 });
  it.do({ type: "life", by: 1 });
  assert.deepEqual(said().slice(1), ["You played Forest ×3", "You tapped Forest ×3", "You lost 3 life"]);
});

test("a card turned and turned back leaves no line", () => {
  const { it, take, said } = start(),
    [a, b] = take("Forest", 2);
  it.do({ type: "move", ids: [a, b], zone: "battlefield" });
  const before = said().length;
  it.do({ type: "tap", ids: [a], on: true });
  it.do({ type: "tap", ids: [a], on: false });
  assert.equal(said().length, before);
  it.do({ type: "tap", ids: [a, b], on: true });
  it.do({ type: "tap", ids: [b], on: false });
  assert.equal(said().at(-1), "You tapped Forest");
});

test("a spell and what comes of it are one line, by the name of the face in use", () => {
  const { it, take, said } = start(),
    [hero] = take("Kytheon"),
    [spell] = take("Growth");
  it.do({ type: "move", ids: [hero, spell], zone: "hand" });
  const before = said().length;
  it.do({ type: "move", ids: [hero], zone: "stack" });
  it.do({ type: "move", ids: [hero], zone: "battlefield" });
  it.do({ type: "move", ids: [spell], zone: "stack" });
  it.do({ type: "move", ids: [spell], zone: "graveyard" });
  assert.deepEqual(said().slice(before), ["You cast Kytheon", "You cast Growth"]);
});

test("where the game stands always has a line of its own to end at", () => {
  const { it, said } = start();
  for (let i = 0; i < 4; i++) it.do({ type: "life", by: -1 });
  assert.deepEqual(said(), ["You lost 4 life"]);
  it.goTo(it.at - 2);
  assert.deepEqual(said(), ["You lost 2 life", "You lost 2 life"]);
});

test("the turns that were cut come back as they were", () => {
  const { it } = start();
  it.do({ type: "turn" });
  it.do({ type: "life", by: -5 });
  it.do({ type: "turn" });
  const end = JSON.stringify(it.game),
    { length, at } = it;
  assert.equal(it.ahead(), null);
  it.goTo(1);
  const ahead = it.ahead();
  assert.equal(ahead.turns, 2);
  it.do({ type: "life", by: 3 });
  it.do({ type: "shuffle" });
  assert.equal(it.canRedo, false);
  it.putBack(ahead);
  assert.deepEqual([it.at, it.length], [1, length]);
  assert.equal(JSON.stringify(it.goTo(at)), end);
});
