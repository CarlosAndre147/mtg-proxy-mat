/* The horde of zombies: which cards it has, in which edition, and what each one does when
 * nobody plays it. A card is here only if its whole text is applied; whoever adds one reads
 * the current text on Scryfall and writes a test for it (tests/play-horde-cards.test.cjs).
 *
 * `it` is what horde.js gives a rule to work with. The parts of a rule:
 *   tapped, counters(game)    how it enters
 *   gives { who, pt, words }  what it gives to others while it is on the battlefield
 *   size(game)                its power and toughness when they are printed as stars
 *   cast(it)                  a sorcery
 *   enters, attacks, hits, upkeep (it, { id, n })     when it does so itself
 *   seen { enters, dies, cast, anyCast }              when others do: { who, does }
 *   answered(it, ids)         after the person chose
 * Events that come together arrive once, with how many they were in `n`. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./cards.js") : root.PlayCards);
  if (node) module.exports = api;
  else root.PlayHordeCards = api;
})(globalThis, function (Cards) {
  "use strict";
  // An event says what the card was, on the battlefield, when it happened.
  const zombie = (one) => Cards.has(one.type, "Zombie"),
    creature = (one) => Cards.has(one.type, "Creature");
  const ZOMBIE = "Zombie";

  const RULES = {
    "Undead Warchief": { gives: { who: zombie, itself: true, pt: [2, 1] } },
    "Death Baron": {
      gives: { who: (one) => zombie(one) || Cards.has(one.type, "Skeleton"), pt: [1, 1], words: ["deathtouch"] },
    },
    "Diregraf Captain": {
      gives: { who: zombie, pt: [1, 1] },
      seen: {
        dies: { who: (one, own) => zombie(one) && one.mine && one.id !== own, does: (it, { n }) => it.drain(n) },
      },
    },
    "Liliana's Mastery": {
      gives: { who: zombie, pt: [1, 1] },
      enters: (it) => it.make(ZOMBIE, 2),
    },
    "Soulless One": { size: (look) => look.zombies().length + look.buried({ everyone: true }).filter(zombie).length },
    "Diregraf Colossus": {
      counters: (look) => look.buried().filter(zombie).length,
      seen: { cast: { who: zombie, does: (it, { n }) => it.make(ZOMBIE, n, { tapped: true }) } },
    },
    "Champion of the Perished": {
      seen: {
        enters: {
          who: (one, own) => zombie(one) && one.mine && one.id !== own,
          does: (it, { id, n }) => it.count(id, "+1/+1", n),
        },
      },
    },
    "Noosegraf Mob": {
      counters: () => 5,
      seen: {
        anyCast: {
          does(it, { id, n }) {
            const some = Math.min(n, it.counters(id, "+1/+1"));
            if (!some) return;
            it.count(id, "+1/+1", -some);
            it.make(ZOMBIE, some);
          },
        },
      },
    },
    "Infectious Horror": { attacks: (it) => it.drain(2) },
    "Geralf's Messenger": { tapped: true, enters: (it) => it.drain(2) },
    "Vengeful Dead": { seen: { dies: { who: zombie, does: (it, { n }) => it.drain(n) } } },
    "Headless Rider": {
      seen: {
        dies: {
          who: (one, own) => one.id === own || (one.mine && zombie(one) && !one.token),
          does: (it, { n }) => it.make(ZOMBIE, n),
        },
      },
    },
    "Maalfeld Twins": {
      seen: { dies: { who: (one, own) => one.id === own, does: (it) => it.make(ZOMBIE, 2) } },
    },
    // Its delve may exile cards to pay for it, and the horde has all the mana it wants.
    "Gurmag Angler": {},
    "Grave Titan": { enters: (it) => it.make(ZOMBIE, 2), attacks: (it) => it.make(ZOMBIE, 2) },
    "Liliana's Reaver": {
      hits: (it) => it.ask("discard", 1),
      answered(it, ids) {
        it.discard(ids);
        it.make(ZOMBIE, 1, { tapped: true });
      },
    },
    Ghoulraiser: {
      enters(it) {
        const one = it.random(it.look.buried().filter(zombie));
        if (one) it.move([one.id], "hand");
      },
    },
    "Fleshbag Marauder": {
      enters: (it) => it.ask("sacrifice", 1),
      answered: (it, ids) => it.sacrifice([...ids, it.random(it.look.creatures())?.id]),
    },
    "Black Cat": {
      seen: {
        dies: { who: (one, own) => one.id === own, does: (it) => it.discard([it.random(it.handOfPerson())]) },
      },
    },
    "Gray Merchant of Asphodel": { enters: (it) => it.drain(it.look.devotion("B")) },
    Skinrender: {
      enters(it) {
        const one = it.random(it.targets());
        if (one) it.count(one, "-1/-1", 3);
      },
    },
    "Two-Headed Zombie": {},
    "Carrion Screecher": {},
    // What it throws away of its own library is damage it does to itself.
    "Stitcher's Supplier": {
      enters: (it) => it.mill(3),
      seen: { dies: { who: (one, own) => one.id === own, does: (it) => it.mill(3) } },
    },
    "Crow of Dark Tidings": {
      enters: (it) => it.mill(2),
      seen: { dies: { who: (one, own) => one.id === own, does: (it) => it.mill(2) } },
    },
    "Necromancer's Assistant": { enters: (it) => it.mill(3) },
    "Moan of the Unhallowed": { cast: (it) => it.make(ZOMBIE, 2) },
    "Army of the Damned": { cast: (it) => it.make(ZOMBIE, 13, { tapped: true }) },
    "Endless Ranks of the Dead": {
      upkeep: (it) => it.make(ZOMBIE, Math.floor(it.look.zombies({ mine: true }).length / 2)),
    },
    "Syphon Flesh": {
      cast: (it) => it.ask("sacrifice", 1),
      answered(it, ids) {
        it.sacrifice(ids);
        it.make(ZOMBIE, ids.length);
      },
    },
    "Zombie Apocalypse": {
      cast(it) {
        it.enter(
          it.look
            .buried()
            .filter((one) => zombie(one) && creature(one))
            .map((one) => one.id),
          { tapped: true },
        );
        it.destroy(it.look.everyone().filter((one) => Cards.has(one.type, "Human")));
      },
    },
  };

  /* How many of each, the edition that is shown, and how heavy it is: 1 for what one creature
   * can stop, 2 for what takes more than that, 3 for what turns a game by itself. A level says
   * how heavy its horde may be, and keeps the heaviest away from the first turns. */
  const line = (n, name, set, number, weight = 1) => ({ n, name, set, number, weight });
  const LIST = [
    line(54, "Zombie", "tfdn", "15"),
    line(6, "Zombie Giant", "tbbd", "4", 3),

    line(1, "Undead Warchief", "fdc", "131", 3),
    line(1, "Death Baron", "fdc", "95", 3),
    line(1, "Liliana's Mastery", "scd", "86", 3),
    line(1, "Soulless One", "fdc", "126", 3),
    line(1, "Diregraf Colossus", "fdc", "96", 3),
    line(1, "Noosegraf Mob", "emn", "98", 3),
    line(1, "Grave Titan", "fdc", "102", 3),
    line(1, "Gray Merchant of Asphodel", "fdc", "105", 3),
    line(1, "Endless Ranks of the Dead", "j22", "410", 3),
    line(1, "Zombie Apocalypse", "scd", "121", 3),
    line(1, "Army of the Damned", "fdc", "85", 3),

    line(1, "Diregraf Captain", "scd", "224", 2),
    line(1, "Champion of the Perished", "fdc", "91"),
    line(2, "Infectious Horror", "m19", "101"),
    line(1, "Geralf's Messenger", "dka", "63", 2),
    line(2, "Vengeful Dead", "fdc", "132"),
    line(2, "Headless Rider", "fdc", "106"),
    line(2, "Maalfeld Twins", "fdn", "523", 2),
    line(1, "Gurmag Angler", "uma", "102", 2),
    line(1, "Liliana's Reaver", "fdc", "110", 2),
    line(1, "Skinrender", "2x2", "91", 2),
    line(1, "Two-Headed Zombie", "m19", "123"),
    line(1, "Carrion Screecher", "hou", "61"),
    line(2, "Ghoulraiser", "j22", "418"),
    line(2, "Fleshbag Marauder", "fdc", "99"),
    line(2, "Black Cat", "j22", "377"),
    line(2, "Stitcher's Supplier", "m19", "121"),
    line(2, "Crow of Dark Tidings", "cmr", "115"),
    line(1, "Necromancer's Assistant", "m15", "107"),
    line(1, "Moan of the Unhallowed", "fdc", "116"),
    line(1, "Syphon Flesh", "fdc", "127", 2),
  ];
  return { RULES, HORDES: { zombies: { list: LIST } } };
});
