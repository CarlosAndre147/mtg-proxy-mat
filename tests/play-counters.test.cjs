// The words of the counters of a player, in the menu and in the log.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

// The two files as the page loads them, with words that are their own keys.
const SAID = { "play.player.poison": "Veneno", "play.player.rad": "Radiação", "play.log.proliferate": "Proliferar" };
const page = vm.createContext({
  window: {},
  document: { getElementById: () => null },
  t: (key) => SAID[key] || key,
  PlayMenu: {},
  PlayGame: { faceOf: (game, card) => ({ name: card.name }), defOf: (game, card) => ({ name: card.name }) },
  PlayModes: {},
});
for (const [name, file] of [["PlayWords", "words"], ["PlayLog", "log"]]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, `../src/play/${file}.js`), "utf8"), page);
  page[name] = page.window[name];
}
const { PlayWords: words, PlayLog: log } = page;
const game = { step: "play", turn: 1, cards: { a: { name: "Bear", counters: {} } } };
const line = (told) => log.textOf([told], game, { ...game, seats: [{ counters: { poison: 1 } }] });

test("a known counter is known by either name, and any other stays as typed", () => {
  for (const typed of ["poison", "Poison", "veneno", "VENENO"]) assert.equal(words.playerKind(typed), "poison");
  assert.equal(words.playerKind("radiação"), "rad");
  assert.equal(words.playerKind("storm", ["Storm"]), "Storm");
  for (const typed of ["constructor", "__proto__", "Fé"]) {
    assert.equal(words.playerKind(typed), typed);
    assert.equal(words.player(typed), typed);
    assert.equal(words.counter(typed), typed);
  }
  assert.equal(words.counter("-1/-1"), "\u22121/\u22121");
});

test("a counter with a size may be typed in any way", () => {
  for (const [typed, kind] of [["+1/0", "+1/+0"], ["1/0", "+1/+0"], ["0/-1", "-0/-1"], ["\u22121/\u22120", "-1/-0"], ["+2/+2", "+2/+2"], ["Fé", "Fé"]])
    assert.equal(words.cardKind(typed), kind);
  assert.equal(words.counter("-1/-0"), "\u22121/\u22120");
});

test("the log names the counters of the player", () => {
  assert.equal(line({ what: "player", kind: "poison", to: 3 }), "Veneno +2");
  assert.equal(line({ what: "player", kind: "constructor", to: 1 }), "constructor +1");
  assert.equal(line({ what: "proliferate", ids: [], mine: [["rad", 2]] }), "Proliferar, Radiação 2");
  assert.equal(line({ what: "proliferate", ids: ["a"], mine: [["Fé", 2]] }), "Proliferar, Fé 2");
  assert.equal(line({ what: "proliferate", ids: ["a"], mine: [] }), "Proliferar");
});
