// Decks for the tests of the modes, and the two doors of the engine they come in through:
// Game.extend and the keywords of each face. They are only opened here if the engine does
// not have them.
const Cards = require("../../src/play/cards.js"),
  Game = require("../../src/play/game.js"),
  Keywords = require("../../src/play/keywords.js"),
  Record = require("../../src/play/record.js");

if (!Game.extend) {
  const modes = [],
    own = Game.apply;
  Game.extend = (mode) => modes.push(mode);
  Game.apply = (game, record) => {
    const run = modes.find((mode) => mode.actions[record.type]);
    const first = run ? run.actions[record.type](game, record) : own(game, record);
    return modes.reduce((step, mode) => (mode.after ? mode.after(step, record, game) : step), first);
  };
}
const Race = require("../../src/play/race.js"),
  Ghost = require("../../src/play/ghost.js");

function entry(name, type, more = {}, line = {}) {
  const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, ...more };
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0, ...line };
}
const creature = (name, power, toughness, cmc, text = "", line = {}) =>
  entry(
    name,
    "Creature — Bear",
    { power: String(power), toughness: String(toughness), cmc, oracle_text: text, color_identity: ["G"] },
    line,
  );
function dealt(cards) {
  const deck = Cards.fromDeck({ cards });
  for (const { english } of cards)
    for (const def of Object.values(deck.defs)) {
      if (def.plain !== english.name) continue;
      def.faces[0].words ||= Keywords.read(english.oracle_text);
    }
  return deck;
}
const start = (cards, { seed = 7, options } = {}) => Record.start(dealt(cards), { seed, options });
const zone = (it, name) => it.game.seats[0].zones[name];
const find = (it, name) =>
  Object.keys(it.game.cards).find((id) => Game.defOf(it.game, it.game.cards[id]).name === name);
// Puts one on the battlefield without anybody seeing it being cast.
function field(it, ...names) {
  return names.map((name) => {
    const id = [...zone(it, "library"), ...zone(it, "hand")].find(
      (each) => Game.defOf(it.game, it.game.cards[each]).name === name,
    );
    it.do({ type: "move", ids: [id], zone: "exile" });
    it.do({ type: "move", ids: [id], zone: "battlefield" });
    return id;
  });
}
module.exports = { Cards, Game, Keywords, Record, Race, Ghost, entry, creature, dealt, start, zone, find, field };
