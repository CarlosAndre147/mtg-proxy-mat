// A table with a horde on it, for the tests. Until game.js gives its actions without what other
// files do after each one, `Game.act` is made here: with no other file at the table, it is
// what `apply` does before the horde is known.
const Cards = require("../../src/play/cards.js"),
  Game = require("../../src/play/game.js");
if (!Game.act) {
  const file = require.resolve("../../src/play/game.js"),
    kept = require.cache[file];
  delete require.cache[file];
  Game.act = require(file).apply;
  require.cache[file] = kept;
}
const Abilities = require("../../src/play/abilities.js"),
  Horde = require("../../src/play/horde.js"),
  Record = require("../../src/play/record.js");
const CARDS = require("../../data/horde-zombies.json");

// A card of the person: entry("Bear", "Creature — Bear", "2/2", "Flying").
function entry(name, type, pt, text = "", more = {}) {
  const [power, toughness] = pt ? pt.split("/") : [],
    english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text: text, ...more };
  if (pt) Object.assign(english, { power, toughness });
  return { name, qty: 1, section: "mainboard", english, prints: [english], printIndex: 0 };
}
function read(cards) {
  const deck = Cards.fromDeck({ cards });
  for (const { english } of cards) {
    const def = Object.values(deck.defs).find((one) => one.plain === english.name);
    deck.defs[def.key] = Abilities.mark(def, english);
  }
  return deck;
}
const DECK = Horde.deckOf("zombies", CARDS);

/* A game in which the person has `mine` on the battlefield and the horde has `field`, with
 * `library` on top of its library, in that order, and nothing under it if `only`. */
function table({
  mine = [],
  hand = [],
  field = [],
  library = [],
  buried = [],
  only = false,
  set,
  seed = 5,
  life = 20,
  reads = true,
}) {
  const filler = Array.from({ length: 30 }, (_, i) => entry("Land " + i, "Land"));
  const it = Record.start(read([...mine, ...hand, ...filler]), { seed, options: { hand: 0, life } });
  it.do({ type: "keep" });
  const find = (name, taken) =>
    it.game.seats[0].zones.library.find((id) => Game.defOf(it.game, it.game.cards[id]).name === name && !taken.has(id));
  const taken = new Set(),
    ids = { mine: [], hand: [] };
  for (const zone of ["mine", "hand"])
    for (const { name } of zone === "mine" ? mine : hand) {
      const id = find(name, taken);
      taken.add(id);
      ids[zone].push(id);
    }
  if (ids.mine.length) it.do({ type: "move", ids: ids.mine, zone: "battlefield" });
  if (ids.hand.length) it.do({ type: "move", ids: ids.hand, zone: "hand" });
  it.do({ type: "horde", do: "sit", deck: DECK, set: { ...Horde.LEVELS.plain.original, ...set } });

  // The scene is written over the shuffled horde, and the record starts from it.
  const game = structuredClone(it.game),
    zones = game.seats[1].zones,
    free = [...zones.library];
  // Whatever the scene asks for, and not only what this horde came with.
  Object.assign(game.defs, DECK.kinds);
  const take = (name) => {
    const at = free.findIndex((id) => game.defs[game.cards[id].def].plain === name);
    if (at >= 0) return free.splice(at, 1)[0];
    // One more than the deck has.
    const like = Object.values(game.cards).find((card) => card.seat === 1 && game.defs[card.def].plain === name),
      def = like?.def || Object.values(game.defs).find((one) => one.plain === name).key,
      id = "h" + (1000 + Object.keys(game.cards).length),
      model = Object.values(game.cards).find((card) => card.seat === 1);
    game.cards[id] = { ...structuredClone(model), id, def };
    return id;
  };
  ids.field = field.map(take);
  ids.library = library.map(take);
  ids.buried = buried.map(take);
  zones.battlefield = ids.field;
  zones.graveyard = ids.buried;
  zones.library = only ? ids.library : [...ids.library, ...free];
  if (only) for (const id of free) delete game.cards[id];
  for (const id of ids.field) if (game.defs[game.cards[id].def].token) game.cards[id].token = true;
  game.turn = game.horde.set.prep;
  if (!reads) delete game.reads;
  const record = Record.open({ version: Record.VERSION, first: game, records: [], at: 0 });
  return Object.assign(record, { ids });
}

/* Plays what comes by itself. It stops at what the person decides, unless `answers` has a
 * way to do it: { block: (ask) => blocks, sacrifice: (ask) => ids, ... }. */
function run(it, answers = {}, until = () => false) {
  for (let i = 0; i < 3000; i++) {
    const step = Horde.next(it.game);
    if (!step || until(step)) return step;
    const { ask, action } = step;
    if (!ask) it.do(action);
    else if ((answers === true || answers[ask.kind] === true) && action) it.do(action);
    else if (answers === true) it.do({ type: "horde", do: "answer", ids: ask.ids.slice(0, ask.n) });
    else if (answers[ask.kind]) {
      const answer = answers[ask.kind](ask);
      if (ask.kind === "block") it.do({ ...action, blocks: answer });
      else if (ask.kind === "damage") it.do({ ...action, ...(answer && { result: answer }) });
      else if (ask.kind === "number") for (const each of answer) it.do(each);
      else it.do({ type: "horde", do: "answer", ids: answer });
    } else return step;
  }
  throw Error("It never ends");
}
const names = (it, seat, zone) =>
  it.game.seats[seat].zones[zone].map((id) => Game.defOf(it.game, it.game.cards[id]).plain).sort();
const strength = (it, id) => Horde.strengthOf(it.game, it.game.cards[id]).join("/");

module.exports = { Game, Cards, Abilities, Horde, Record, CARDS, DECK, entry, read, table, run, names, strength };
