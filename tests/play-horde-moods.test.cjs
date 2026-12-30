// The horde that is drawn for each game: in one mood, always another one, the same again from
// the same seed, and inside of what the level says.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, Record, CARDS, DECK, entry, read } = require("./helpers/horde-table.cjs"),
  { HORDES } = require("../src/play/horde-cards.js");

const deck = () => read([{ ...entry("Forest", "Basic Land — Forest"), qty: 40 }]);
function sat(seed, { set = Horde.LEVELS.commander.normal, from = DECK, mood } = {}) {
  const it = Record.start(deck(), { seed });
  it.do({ type: "horde", do: "sit", deck: from, set, ...(mood && { mood }) });
  return it;
}
const namesOf = ({ game }) => game.seats[1].zones.library.map((id) => Game.defOf(game, game.cards[id]).plain),
  kindsIn = ({ game }) => game.seats[1].zones.library.map((id) => game.cards[id].def),
  lines = new Map(DECK.list.map((line) => [line.def, line])),
  isToken = (def) => !!DECK.kinds[def].token,
  seeds = (n) => Array.from({ length: n }, (_, i) => i + 1);

test("the same seed brings the same horde, and another seed another one", () => {
  const all = seeds(30).map((seed) => sat(seed));
  for (const [i, it] of all.entries()) assert.deepEqual(it.game, sat(i + 1).game);
  assert.equal(new Set(all.map((it) => kindsIn(it).join())).size, 30);
  assert.ok(new Set(all.map((it) => it.game.horde.mood)).size >= 6);
  // Two of them have few cards in common, tokens aside.
  const cards = all.map((it) => kindsIn(it).filter((def) => !isToken(def)));
  let same = 0;
  for (let i = 1; i < cards.length; i++)
    same += cards[i].filter((def) => cards[i - 1].includes(def)).length / cards[i].length;
  assert.ok(same / (cards.length - 1) < 0.35, "alike " + same / (cards.length - 1));
});

test("most of its cards go with its mood, and the first that it casts is one of them", () => {
  for (const mood of Object.keys(HORDES.zombies.moods))
    for (const seed of seeds(6)) {
      const it = sat(seed, { mood }),
        cards = kindsIn(it).filter((def) => !isToken(def)),
        fits = (def) => lines.get(def).moods.includes(mood);
      assert.equal(it.game.horde.mood, mood);
      assert.ok(cards.filter(fits).length >= cards.length / 2, mood);
      assert.ok(fits(cards[0]), `${mood}: ${DECK.kinds[cards[0]].plain}`);
    }
});

test("no card comes more often than it may, and the Zombies are drawn by two people at most", () => {
  for (const levels of Object.values(Horde.LEVELS))
    for (const set of Object.values(levels))
      for (const seed of seeds(12)) {
        const all = kindsIn(sat(seed, { set })),
          count = (def) => all.filter((one) => one === def).length;
        for (const def of new Set(all)) assert.ok(count(def) <= lines.get(def).n, DECK.kinds[def].plain);
        const zombies = new Set(all.filter((def) => DECK.kinds[def].plain === "Zombie"));
        assert.ok(zombies.size <= 2);
        assert.ok(all.some(isToken) && all.some((def) => !isToken(def)));
      }
});

test("the one that copies what enters never meets a legend, nor the one that fills the graves who leaves them", () => {
  const met = { Necroduality: 0, "Open the Graves": 0 },
    typeOf = (name) => CARDS.find((card) => card.name === name).type_line;
  for (const seed of seeds(200)) {
    const names = namesOf(sat(seed, { set: Horde.LEVELS.plain.original, mood: "swarm" }));
    for (const name of Object.keys(met)) if (names.includes(name)) met[name]++;
    if (names.includes("Necroduality")) assert.ok(!names.some((name) => /^Legendary/.test(typeOf(name))));
    if (names.includes("Open the Graves"))
      assert.ok(!names.includes("Gravecrawler") && !names.includes("Risen Executioner"));
  }
  assert.ok(met.Necroduality > 5 && met["Open the Graves"] > 5, JSON.stringify(met));
});

test("a game started again is in another mood", () => {
  const it = sat(4);
  for (let i = 0; i < 12; i++) {
    const { mood } = it.game.horde;
    it.do({ type: "restart" });
    assert.notEqual(it.game.horde.mood, mood);
  }
});

test("the game only knows the cards that came, and they are the ones whose pictures are asked for", () => {
  const it = sat(9),
    kinds = Horde.kindsOf(it.game),
    own = new Set(kindsIn(it));
  for (const def of own) assert.ok(kinds.some((one) => one.key === def));
  const known = Object.keys(it.game.defs).filter((def) => DECK.kinds[def]);
  assert.deepEqual(known.sort(), kinds.map(({ key }) => key).sort());
  assert.ok(kinds.length < 45, `${kinds.length} of the ${CARDS.length}`);
  for (const { faces } of kinds)
    assert.match(faces[0].art.normal, /^https:\/\/cards\.scryfall\.io\/normal\/front\/.+\.jpg$/);
});

test("with an older file of cards, kept by a browser, it plays with the ones that are there", () => {
  const old = new Set(["Zombie", "Zombie Giant", "Black Cat", "Grave Titan", "Skinrender", "Vengeful Dead"]),
    from = Horde.deckOf(
      "zombies",
      CARDS.filter((card, i) => old.has(card.name) && (card.name !== "Zombie" || !i)),
    );
  for (const seed of seeds(8)) {
    const it = sat(seed, { from });
    assert.equal(kindsIn(it).length, Horde.LEVELS.commander.normal.cards);
    assert.ok(namesOf(it).every((name) => old.has(name)));
    assert.deepEqual(Game.problems(it.game), []);
  }
});

// The horde as it was before there were moods, which the games of then have inside of them.
const BEFORE = [
  "Zombie 54 1,Zombie Giant 6 3,Undead Warchief 1 3,Death Baron 1 3,Liliana's Mastery 1 3,Soulless One 1 3",
  "Diregraf Colossus 1 3,Noosegraf Mob 1 3,Grave Titan 1 3,Gray Merchant of Asphodel 1 3",
  "Endless Ranks of the Dead 1 3,Zombie Apocalypse 1 3,Army of the Damned 1 3,Diregraf Captain 1 2",
  "Champion of the Perished 1 1,Infectious Horror 2 1,Geralf's Messenger 1 2,Vengeful Dead 2 1",
  "Headless Rider 2 1,Maalfeld Twins 2 2,Gurmag Angler 1 2,Liliana's Reaver 1 2,Skinrender 1 2",
  "Two-Headed Zombie 1 1,Carrion Screecher 1 1,Ghoulraiser 2 1,Fleshbag Marauder 2 1,Black Cat 2 1",
  "Stitcher's Supplier 2 1,Crow of Dark Tidings 2 1,Necromancer's Assistant 1 1,Moan of the Unhallowed 1 1",
  "Syphon Flesh 1 2",
];
test("a game from before there were moods opens with the horde it had, and starts again with those cards", () => {
  const find = (name) => Object.values(DECK.kinds).find(({ plain }) => plain === name),
    list = BEFORE.flatMap((some) => some.split(",")).map((text) => {
      const [, name, n, weight] = /^(.+) (\d+) (\d)$/.exec(text);
      return { def: find(name).key, n: Number(n), weight: Number(weight) };
    }),
    from = {
      defs: Object.fromEntries(list.map(({ def }) => [def, DECK.kinds[def]])),
      list,
      made: { Zombie: list[0].def, "Zombie Giant": list[1].def },
    },
    it = sat(3, { from, set: Horde.LEVELS.plain.normal });
  // What the code of then dealt from this seed.
  assert.deepEqual(namesOf(it).slice(0, 8), [
    "Gurmag Angler",
    "Infectious Horror",
    ...Array(4).fill("Zombie"),
    "Liliana's Reaver",
    "Fleshbag Marauder",
  ]);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.deepEqual(namesOf(again), namesOf(it));
  again.do({ type: "restart" });
  assert.deepEqual(namesOf(again).slice(0, 6), [
    "Geralf's Messenger",
    "Skinrender",
    "Diregraf Captain",
    "Crow of Dark Tidings",
    "Gurmag Angler",
    "Headless Rider",
  ]);
  assert.equal(again.game.horde.mood, undefined);
});
