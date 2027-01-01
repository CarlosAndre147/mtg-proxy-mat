/* The horde of zombies: which cards it has, in which edition, and what each one does when
 * nobody plays it. A card is here only if its whole text is applied; whoever adds one reads
 * the current text on Scryfall and writes a test for it (tests/play-horde-cards.test.cjs).
 *
 * The horde has all the mana it wants and activates nothing, so an ability with a cost to
 * activate, cycling and the like are never used, and a kicker is always paid. It has no life
 * either: what makes it gain some does nothing, and a card that makes it lose life stays out.
 * What it may choose it chooses at random among what makes sense, and a "may" that would
 * only harm it is not done.
 *
 * `it` is what horde.js gives a rule to work with. The parts of a rule:
 *   tapped, counters(game)    how it enters
 *   gives { who, pt, words }  what it gives to others while it is on the battlefield, and with
 *                             `all` to those of the person too
 *   size(game)                its power and toughness when what it sees decides them
 *   with                      other counters it enters with
 *   rises(game)               whether it can be cast from the graveyard, turn after turn
 *   cast(it)                  a sorcery
 *   enters, attacks, blocked, hits, upkeep (it, { id, n })     when it does so itself
 *   digs(it)                  once in each of its turns, when it casts from the graveyard
 *   seen { enters, attacks, dies, sacrificed, leaves, cast, anyCast, theirCast, wasted, milled, dug }
 *                             when others do: { who, does }, with `n` its own power if `power`
 *                             is there. `wasted` is a card put in the graveyard of the person,
 *                             `milled` one that went there from the library of the horde, and
 *                             `dug` one that left the graveyard of the horde
 *   lies { who, does }        what it hears being cast while it is in the graveyard
 *   afflict                   the life that blocking it costs, to be told beforehand
 *   answered(it, ids, kind)   after the person chose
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
  const ZOMBIE = "Zombie",
    DECAYED = "Decayed",
    KNIGHT = "Zombie Knight",
    WARRIOR = "Zombie Warrior",
    ARMY = "Zombie Army",
    PLUS = "+1/+1",
    MINUS = "-1/-1";
  // Itself, another creature of the horde and another Zombie of the horde.
  const itself = (one, own) => one.id === own,
    another = (one, own) => creature(one) && one.mine && one.id !== own,
    kin = (one, own) => zombie(one) && one.mine && one.id !== own;
  const dying = (does, more) => ({ seen: { dies: { who: itself, does, ...more } } }),
    afflict = (n) => ({ afflict: n, blocked: (it) => it.drain(n) }),
    tokens = (...words) => ({ who: (one) => zombie(one) && one.token, words }),
    lord = (pt, words) => ({ gives: { who: zombie, pt, ...(words && { words }) } }),
    grave = (look) => look.buried().filter(creature),
    asksCard = (it) => it.ask("discard", 1),
    throwsAway = (it, ids) => it.discard(ids),
    fetch = (it) => {
      const one = it.random(grave(it.look));
      if (one) it.move([one.id], "hand");
    },
    weaken = (it, n) => it.shrink([it.random(it.targets())], n),
    idsOf = (list) => list.map((one) => one.id),
    graveOfPerson = (it) => it.look.buried({ everyone: true }).filter((one) => !one.mine),
    spells = (it) => it.look.buried().filter((one) => Cards.isSpell(one.type)),
    // It keeps one of the creatures among what it threw away. It has no lands.
    titan = (it) => {
      const old = idsOf(it.look.buried());
      it.mill(5);
      const one = it.random(grave(it.look).filter(({ id, token }) => !token && !old.includes(id)));
      if (one) it.move([one.id], "hand");
    },
    // A creature card to exile: one of the person, or its own if there is none.
    corpse = (it) => it.random(graveOfPerson(it).filter(creature)) || it.random(grave(it.look)),
    eats = (it) => {
      const one = corpse(it);
      if (!one) return;
      it.move([one.id], "exile");
      it.make(ZOMBIE, 1);
    },
    // A God-Eternal that died or was exiled goes back to the library, third from the top.
    eternal = {
      leaves: {
        who: itself,
        does(it, { id }) {
          if (it.isIn(id, "graveyard") || it.isIn(id, "exile")) it.move([id], "library", { place: 2 });
        },
      },
    };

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

    /* ---- Many of them ---- */

    "Drunau Corpse Trawler": { enters: (it) => it.make(ZOMBIE, 1) },
    "Falcon Abomination": { enters: (it) => it.make(DECAYED, 1) },
    "Hobbling Zombie": dying((it) => it.make(DECAYED, 1)),
    "Diregraf Horde": {
      enters(it) {
        it.make(DECAYED, 2);
        const theirs = it.look.buried({ everyone: true }).filter((one) => !one.mine);
        it.move(
          it.some(theirs, 2).map((one) => one.id),
          "exile",
        );
      },
    },
    "Wilhelt, the Rotcleaver": {
      seen: {
        dies: {
          who: (one, own, has) => kin(one, own) && !has("decayed"),
          does: (it, { n }) => it.make(DECAYED, n),
        },
      },
    },
    "Undead Servant": {
      enters: (it) => it.make(ZOMBIE, it.look.buried().filter((one) => one.name === "Undead Servant").length),
    },
    "Wretched Throng": dying((it) => {
      const id = it.library().find((id) => it.nameOf(id) === "Wretched Throng");
      if (!id) return;
      it.move([id], "hand");
      it.do({ type: "shuffle", seat: 1 });
    }),
    "Rotlung Reanimator": {
      seen: {
        dies: {
          who: (one, own) => one.id === own || Cards.has(one.type, "Cleric"),
          does: (it, { n }) => it.make(ZOMBIE, n),
        },
      },
    },
    "Grixis Slavedriver": { seen: { leaves: { who: itself, does: (it) => it.make(ZOMBIE, 1) } } },
    "Gisa's Bidding": { cast: (it) => it.make(ZOMBIE, 2) },
    "From Under the Floorboards": { cast: (it) => it.make(ZOMBIE, 3, { tapped: true }) },
    "Stir the Sands": { cast: (it) => it.make(ZOMBIE, 3) },
    "Reap the Seagraf": { cast: (it) => it.make(ZOMBIE, 1) },
    "Open the Graves": {
      seen: { dies: { who: (one) => one.mine && !one.token, does: (it, { n }) => it.make(ZOMBIE, n) } },
    },
    // A legendary creature would have to leave for its copy: they are never in the same horde.
    Necroduality: {
      seen: {
        enters: {
          who: (one) => zombie(one) && creature(one) && one.mine && !one.token,
          does: (it, { ids }) => ids.forEach((id) => it.twin(id)),
        },
      },
    },
    "Overseer of the Damned": {
      enters: (it) => it.destroy(it.some(it.theirs(), 1)),
      seen: {
        dies: { who: (one) => !one.mine && !one.token, does: (it, { n }) => it.make(ZOMBIE, n, { tapped: true }) },
      },
    },
    // It is kicked.
    "Josu Vess, Lich Knight": { enters: (it) => it.make(KNIGHT, 8) },

    /* ---- Large ones ---- */

    "Rotting Legion": { tapped: true },
    "Unhallowed Phalanx": { tapped: true },
    "Minotaur Abomination": {},
    "Lazotep Behemoth": {},
    "Mass of Ghouls": {},
    "Rotting Fensnake": {},
    "Zombie Goliath": {},
    "Rotting Mastodon": {},
    // It pays the mana instead of giving up a creature.
    "Morkrut Behemoth": {},
    // They cost less, or are paid with cards that may be exiled, and mana is no matter.
    "Writhing Necromass": {},
    "Shambling Attendants": {},
    "Boneyard Desecrator": {},
    "Hollow Dogs": { attacks: (it, { id }) => it.pump(id, 2, 0) },
    "Crypt Feaster": { attacks: (it, { id }) => it.look.buried().length >= 7 && it.pump(id, 2, 0) },
    // What it discards is of the hand of the horde, which is empty in most turns.
    "Rotting Regisaur": { upkeep: (it) => it.move(it.some(it.hand(), 1), "graveyard") },
    "Waning Wurm": {
      with: { time: 2 },
      upkeep(it, { id }) {
        if (!it.counters(id, "time")) return;
        it.count(id, "time", -1);
        if (!it.counters(id, "time")) it.sacrifice([id]);
      },
    },
    "Lotleth Giant": { enters: (it) => it.drain(grave(it.look).length) },
    // The top one of a graveyard is the last that came.
    "Barrow Ghoul": {
      upkeep(it, { id }) {
        const top = grave(it.look).at(-1);
        if (top) it.move([top.id], "exile");
        else it.sacrifice([id]);
      },
    },
    "Rotting Giant": {
      attacks(it, { id }) {
        const [one] = it.some(it.look.buried(), 1);
        if (one) it.move([one.id], "exile");
        else it.sacrifice([id]);
      },
    },

    /* ---- Those that come back ---- */

    Gravecrawler: { rises: (look) => look.zombies({ mine: true }).length > 0 },
    "Risen Executioner": { ...lord([1, 1]), rises: () => true },
    "Butcher Ghoul": {},
    "Sightless Ghoul": {},
    "Putrid Goblin": {},
    "Geralf's Mindcrusher": { enters: (it) => it.mill(5, 0) },
    "Unstoppable Slasher": {
      hits: (it) => it.drain(Math.ceil(it.life() / 2)),
      seen: {
        dies: {
          who: (one, own) => one.id === own && !Object.keys(one.counters).length,
          does(it, { id }) {
            if (!it.look.buried().some((one) => one.id === id)) return;
            it.enter([id], { tapped: true });
            it.count(id, "stun", 2);
          },
        },
      },
    },
    Gravedigger: { enters: fetch },
    // Only Zombies are asked for: becoming one changes nothing for them.
    "Rise from the Grave": { cast: (it) => it.raise() },
    "Rot Hulk": { enters: (it) => it.raise() },
    "Screeching Skaab": { enters: (it) => it.mill(2) },
    "Laboratory Brute": { enters: (it) => it.mill(4) },
    "Forsaken Drifters": dying((it) => it.mill(4)),
    "Returned Centaur": { enters: (it) => it.mill(4, 0) },
    "Drownyard Amalgam": { enters: (it) => it.mill(3, 0) },

    /* ---- Those that take life ---- */

    "Tattered Mummy": dying((it) => it.drain(2)),
    "Infectious Host": dying((it) => it.drain(2)),
    "Postmortem Professor": { attacks: (it) => it.drain(1) },
    "Corpse Knight": { seen: { enters: { who: another, does: (it, { n }) => it.drain(n) } } },
    "Wayward Servant": { seen: { enters: { who: kin, does: (it, { n }) => it.drain(n) } } },
    "Plague Belcher": {
      enters: (it) => it.count(it.random(it.look.creatures())?.id, MINUS, 2),
      seen: { dies: { who: kin, does: (it, { n }) => it.drain(n) } },
    },
    "Dreadhorde Butcher": {
      hits: (it, { id }) => it.count(id, PLUS, 1),
      ...dying((it, { n }) => it.drain(n), { power: true }),
    },
    "Raving Dead": { hits: (it) => it.drain(Math.floor(it.life() / 2)) },

    /* ---- Those that are bad to block ---- */

    "Khenra Eternal": afflict(1),
    "Merciless Eternal": afflict(2),
    "Frontline Devastator": afflict(2),
    "Manticore Eternal": afflict(3),
    // The mana it adds has no use.
    "Neheb, the Eternal": afflict(3),
    "Ammit Eternal": {
      ...afflict(3),
      hits: (it, { id }) => it.count(id, MINUS, -it.counters(id, MINUS)),
      seen: { theirCast: { does: (it, { id, n }) => it.count(id, MINUS, n) } },
    },
    "Vedalken Ghoul": afflict(4),
    "Plague Wight": { blocked: (it, { id }) => it.shrink(it.blockers(id), 1) },
    "Engine Rat": {},
    "Mire Triton": { enters: (it) => it.mill(2) },
    "Abattoir Ghoul": {},
    "Cursed Minotaur": {},
    "Graf Harvest": { gives: { who: (one) => zombie(one) && creature(one), words: ["menace"] } },

    /* ---- Those that kill and make discard ---- */

    // With one opponent it has one of its three, and it takes one that does something.
    "Vindictive Lich": {
      ...dying((it) => {
        const which = ["life"];
        if (it.look.creatures(0).length) which.push("sacrifice");
        if (it.handOfPerson().length) which.push("discard");
        const mode = it.random(which);
        if (mode === "life") return it.drain(5);
        it.ask(mode, 1);
        if (mode === "discard") it.ask(mode, 1);
      }),
      answered: (it, ids, kind) => (kind === "discard" ? it.discard(ids) : it.sacrifice(ids)),
    },
    "Farbog Boneflinger": { enters: (it) => weaken(it, 2) },
    "Undead Executioner": dying((it) =>
      it.shrink(
        it.some(it.theirs(), 1).map((one) => one.id),
        2,
      ),
    ),
    "Festering Goblin": dying((it) => weaken(it, 1)),
    "Festering Mummy": dying((it) => it.count(it.random(it.theirs())?.id, MINUS, 1)),
    Nefashu: {
      attacks: (it) =>
        it.shrink(
          it.some(it.theirs(), 5).map((one) => one.id),
          1,
        ),
    },
    "Elvish Dreadlord": dying((it) =>
      it.shrink(
        it.look
          .everyone()
          .filter((one) => creature(one) && !Cards.has(one.type, "Elf"))
          .map((one) => one.id),
        3,
      ),
    ),
    "Victim of Night": {
      cast: (it) =>
        it.destroy(
          it.some(
            it.theirs((one) => !/\b(Vampire|Werewolf|Zombie)\b/.test(one.type)),
            1,
          ),
        ),
    },
    "Cruel Revival": {
      cast(it) {
        it.destroy(
          it.some(
            it.theirs((one) => !zombie(one)),
            1,
          ),
          { final: true },
        );
        const one = it.random(it.look.buried().filter(zombie));
        if (one) it.move([one.id], "hand");
      },
    },
    "Rank Rat": { enters: asksCard, answered: throwsAway },
    "Cackling Fiend": { enters: asksCard, answered: throwsAway },
    "Rottenheart Ghoul": { ...dying(asksCard), answered: throwsAway },
    "No Way Out": {
      cast(it) {
        asksCard(it);
        asksCard(it);
        it.make(DECAYED, 1);
      },
      answered: throwsAway,
    },

    /* ---- Those that grow, and make others grow ---- */

    "Lord of the Accursed": lord([1, 1]),
    "Cemetery Reaper": lord([1, 1]),
    "Tomb Tyrant": lord([1, 1]),
    "Bladestitched Skaab": lord([1, 0]),
    "Cursecloth Wrappings": lord([1, 1]),
    "Gavony Unhallowed": { seen: { dies: { who: another, does: (it, { id, n }) => it.count(id, PLUS, n) } } },
    "Mummy Paramount": { seen: { enters: { who: kin, does: (it, { id, n }) => it.pump(id, n, n) } } },
    "Gristle Grinner": { seen: { dies: { does: (it, { id, n }) => it.pump(id, 2 * n, 2 * n) } } },
    "Vulturous Zombie": { seen: { wasted: { does: (it, { id, n }) => it.count(id, PLUS, n) } } },
    "Liliana's Elite": { size: (look) => 1 + grave(look).length },
    "Wight of Precinct Six": {
      size: (look) => 1 + look.buried({ everyone: true }).filter((one) => !one.mine && creature(one)).length,
    },
    "Rhizome Lurcher": { counters: (look) => grave(look).length },
    "Zombie Mob": {
      counters: (look) => grave(look).length,
      enters: (it) =>
        it.move(
          grave(it.look).map((one) => one.id),
          "exile",
        ),
    },
    "Diregraf Ghoul": { tapped: true },

    /* ---- Those that fly ---- */

    "Carrion Crow": { tapped: true },
    "Scrapskin Drake": {},
    Shriekdiver: {},
    "Blighted Bat": {},
    "Stitchwing Skaab": {},
    "Advanced Stitchwing": {},
    // The horde has no Dragon for it to come back with.
    "Boneyard Scourge": {},
    "Sewn-Eye Drake": {},
    // It may draw and discard as many, and does not.
    "Hordewing Skaab": { gives: { who: zombie, words: ["flying"] } },
    "Eternal Skylord": { enters: (it) => it.amass(2), gives: tokens("flying") },
    "Aven Eternal": { enters: (it) => it.amass(1) },

    /* ---- The Army ---- */

    "Relentless Advance": { cast: (it) => it.amass(3) },
    "Herald of the Dreadhorde": dying((it) => it.amass(2)),
    "Grim Initiate": dying((it) => it.amass(1)),
    "Lazotep Reaver": { enters: (it) => it.amass(1) },
    "Vizier of the Scorpion": { enters: (it) => it.amass(1), gives: tokens("deathtouch") },
    "Gleaming Overseer": { enters: (it) => it.amass(1), gives: tokens("hexproof", "menace") },
    "Dreadhorde Twins": { enters: (it) => it.amass(2), gives: tokens("trample") },
    "Invading Manticore": { enters: (it) => it.amass(2) },
    // The horde never draws.
    "Mindless Conscription": { enters: (it) => it.amass(3) },
    "Bleeding Edge": {
      cast(it) {
        it.shrink(
          it.some(it.theirs(), 1).map((one) => one.id),
          2,
        );
        it.amass(2);
      },
    },
    "Callous Dismissal": {
      cast(it) {
        const land = (one) => Cards.has(one.type, "Land"),
          one =
            it.random(it.theirs((one) => !land(one), { all: true, colors: ["U"] })) ||
            it.random(it.look.everyone().filter((each) => each.mine));
        if (one) it.move([one.id], "hand");
        it.amass(1);
      },
    },
    "Toll of the Invasion": {
      cast(it) {
        it.discard(
          it.some(
            it.handOfPerson().filter((id) => !Cards.has(it.typeOf(id), "Land")),
            1,
          ),
        );
        it.amass(1);
      },
    },

    /* ---- More that fill the table ---- */

    "Doomed Dissenter": dying((it) => it.make(ZOMBIE, 1)),
    "Xathrid Necromancer": {
      seen: {
        dies: {
          who: (one, own) => one.id === own || (one.mine && Cards.has(one.type, "Human")),
          does: (it, { n }) => it.make(ZOMBIE, n, { tapped: true }),
        },
      },
    },
    "Rise from the Tides": { cast: (it) => it.make(ZOMBIE, spells(it).length, { tapped: true }) },
    "Ghoulcaller's Harvest": { cast: (it) => it.make(DECAYED, Math.ceil(grave(it.look).length / 2)) },
    // The graveyard with the most creatures, and the one of the person if they are as many.
    "Necromancer's Covenant": {
      gives: { who: zombie, words: ["lifelink"] },
      enters(it) {
        const theirs = graveOfPerson(it).filter(creature),
          own = grave(it.look),
          most = own.length > theirs.length ? own : theirs;
        it.move(idsOf(most), "exile");
        it.make(ZOMBIE, most.length);
      },
    },
    // Its entwine is paid, as long as there is a creature to return.
    Gravedig: {
      cast(it) {
        it.make(ZOMBIE, 1);
        fetch(it);
      },
    },
    "Vile Rebirth": { cast: eats },
    "Boneclad Necromancer": { enters: eats },
    "Rotten Reunion": {
      cast(it) {
        it.move(idsOf(it.some(graveOfPerson(it), 1)), "exile");
        it.make(DECAYED, 1);
      },
    },
    "Tormod, the Desecrator": { seen: { dug: { does: (it) => it.make(ZOMBIE, 1, { tapped: true }) } } },
    "Rakshasa Gravecaller": { enters: (it) => it.exploit() && it.make(ZOMBIE, 2) },
    "God-Eternal Oketra": {
      seen: { cast: { who: creature, does: (it, { n }) => it.make(WARRIOR, n) }, ...eternal },
    },

    /* ---- More from the graveyard ---- */

    "Sidisi, Brood Tyrant": {
      enters: (it) => it.mill(3),
      attacks: (it) => it.mill(3),
      seen: { milled: { who: creature, does: (it) => it.make(ZOMBIE, 1) } },
    },
    "Gisa and Geralf": {
      enters: (it) => it.mill(4),
      digs(it) {
        const one = it.random(grave(it.look).filter(zombie));
        if (one) it.cast(one.id);
      },
    },
    // It may be exiled, and is if there is another creature to return.
    "Undead Butler": {
      enters: (it) => it.mill(3),
      ...dying((it, { id }) => {
        const one = it.random(grave(it.look).filter((one) => one.id !== id));
        if (!one || !it.isIn(id, "graveyard")) return;
        it.move([id], "exile");
        it.move([one.id], "hand");
      }),
    },
    "Crawl from the Cellar": {
      cast(it) {
        if (!grave(it.look).length) return;
        fetch(it);
        it.count(it.random(it.look.zombies({ mine: true }))?.id, PLUS, 1);
      },
    },
    "Ghoulcaller's Chant": {
      cast(it) {
        const two = it.some(it.look.buried().filter(zombie), 2);
        if (two.length === 2) it.move(idsOf(two), "hand");
        else fetch(it);
      },
    },
    "Baloth Null": { enters: (it) => it.move(idsOf(it.some(grave(it.look), 2)), "hand") },
    "Wailing Ghoul": { enters: (it) => it.mill(2) },
    "Sludge Titan": { enters: titan, attacks: titan },
    // What is no Zombie it leaves on top.
    "Archghoul of Thraben": {
      seen: {
        dies: {
          who: (one, own) => one.id === own || kin(one, own),
          does(it, { n }) {
            for (; n > 0; n--) {
              const [top] = it.library(),
                type = top ? it.typeOf(top) : "";
              if (Cards.has(type, ZOMBIE) && !Cards.has(type, "Token")) it.move([top], "hand");
            }
          },
        },
      },
    },
    Poxwalkers: {
      lies: { who: (one) => one.from !== "hand", does: (it, { id }) => it.isIn(id, "graveyard") && it.enter([id], { tapped: true }) },
    },
    "Aphetto Vulture": dying((it) => {
      const one = it.random(it.look.buried().filter(zombie));
      if (one) it.move([one.id], "library", { place: "top" });
    }),
    "Sibsig Muckdraggers": { enters: fetch },
    "Undead Hand Ninja": { seen: { dug: { who: creature, does: (it) => it.drain(1) } } },

    /* ---- More large ones ---- */

    Ghoultree: {},
    Necrosavant: {},
    "Twisted Abomination": {},

    /* ---- More that take life, and that are bad to block ---- */

    // It is never cast to hang from another.
    "Spiteful Returned": { attacks: (it) => it.drain(2) },
    "Diregraf Scavenger": {
      enters(it) {
        const one = corpse(it) || it.random(graveOfPerson(it));
        if (!one) return;
        it.move([one.id], "exile");
        if (creature(one)) it.drain(2);
      },
    },
    "Calculating Lich": { seen: { attacks: { does: (it, { n }) => it.drain(n) } } },
    "Escaped Null": { blocked: (it, { id }) => it.pump(id, 5, 0) },
    // It may cast what is in its hand, and waits for its turn to do it.
    "Wildfire Eternal": afflict(4),
    "Spellweaver Eternal": {
      ...afflict(2),
      seen: { cast: { who: (one) => !creature(one), does: (it, { id, n }) => it.pump(id, n, n) } },
    },
    "Glissa, the Traitor": {
      seen: {
        dies: {
          who: (one) => !one.mine,
          does(it, { n }) {
            const relics = it.look.buried().filter((one) => Cards.has(one.type, "Artifact"));
            it.move(idsOf(it.some(relics, n)), "hand");
          },
        },
      },
    },
    "Binding Mummy": {
      seen: {
        enters: {
          who: kin,
          does(it, { n }) {
            const up = idsOf(it.some(it.theirs((one) => !one.tapped, { colors: ["W"] }), n));
            if (up.length) it.do({ type: "tap", ids: up, on: true });
          },
        },
      },
    },
    "Stitched Mangler": {
      tapped: true,
      enters(it) {
        const open = it.theirs(() => true, { colors: ["U"] }),
          up = open.filter((one) => !one.tapped);
        it.stun(idsOf(it.some(up.length ? up : open, 1)));
      },
    },
    "Severed Legion": {},
    Woebearer: { hits: fetch },
    "Order of Yawgmoth": { hits: asksCard, answered: throwsAway },
    "Rancid Rats": {},

    /* ---- More that kill and make discard ---- */

    "Miasmic Mummy": {
      enters(it) {
        it.move(idsOf(it.some(it.hand().map((id) => ({ id })), 1)), "graveyard");
        asksCard(it);
      },
      answered: throwsAway,
    },
    // It is worth it for two cards or more.
    "Haunted Cadaver": {
      hits(it, { id }) {
        const n = Math.min(3, it.handOfPerson().length);
        if (n < 2 || !it.here(id)) return;
        it.sacrifice([id]);
        for (let i = 0; i < n; i++) asksCard(it);
      },
      answered: throwsAway,
    },
    "Noxious Ghoul": {
      seen: {
        enters: {
          who: zombie,
          does: (it, { n }) => it.shrink(idsOf(it.look.everyone().filter((one) => creature(one) && !zombie(one))), n),
        },
      },
    },
    "Plague Dogs": dying((it) => it.shrink(idsOf(it.look.everyone().filter(creature)), 1)),
    "Feeding Frenzy": { cast: (it) => it.shrink(idsOf(it.some(it.theirs(), 1)), it.look.zombies().length) },
    "Deadly Plot": {
      cast(it) {
        const foes = it.theirs((one) => creature(one) || Cards.has(one.type, "Planeswalker"), { all: true }),
          one = it.random([foes, grave(it.look).filter(zombie)].filter((some) => some.length).map(it.random));
        if (one?.mine) it.enter([one.id], { tapped: true });
        else if (one) it.destroy([one]);
      },
    },
    "Shambling Goblin": dying((it) => it.shrink(idsOf(it.some(it.theirs(), 1)), 1)),
    "Rot-Tide Gargantua": {
      enters: (it) => it.look.creatures(0).length && it.exploit() && it.ask("sacrifice", 1),
      answered: (it, ids) => it.sacrifice(ids),
    },
    "Silumgar Butcher": { enters: (it) => it.theirs().length && it.exploit() && weaken(it, 3) },
    // No more of its tokens than the person has creatures.
    "Ravenous Rotbelly": {
      enters(it) {
        const own = it.look.zombies({ mine: true }).filter((one) => one.token && one.id !== it.id),
          some = it.some(own, Math.min(3, it.look.creatures(0).length));
        it.sacrifice(idsOf(some));
        for (let i = 0; i < some.length; i++) it.ask("sacrifice", 1);
      },
      answered: (it, ids) => it.sacrifice(ids),
    },
    "Agent of Erebos": {
      seen: {
        enters: {
          who: (one, own) => one.id === own || (one.mine && Cards.has(one.type, "Enchantment")),
          does: (it) => it.move(idsOf(graveOfPerson(it)), "exile"),
        },
      },
    },
    Thraximundar: {
      attacks: (it) => it.ask("sacrifice", 1),
      answered: (it, ids) => it.sacrifice(ids),
      seen: { sacrificed: { does: (it, { id, n }) => it.count(id, PLUS, n) } },
    },

    /* ---- More that grow, and make others grow ---- */

    "Lord of the Undead": { gives: { who: (one) => zombie(one) && creature(one), all: true, pt: [1, 1] } },
    "Narfi, Betrayer King": {
      gives: { who: (one) => creature(one) && (zombie(one) || Cards.has(one.type, "Snow")), pt: [1, 1] },
    },
    "Jarad, Golgari Lich Lord": { size: (look) => 2 + grave(look).length },
    "Wight of the Reliquary": { size: (look) => 2 + grave(look).length },
    "Deathbringer Thoctar": {
      seen: { dies: { who: (one, own) => one.id !== own, does: (it, { id, n }) => it.count(id, PLUS, n) } },
    },
    "Drakestown Forgotten": { counters: (look) => look.buried({ everyone: true }).filter(creature).length },
    "In Oketra's Name": {
      cast(it) {
        for (const one of it.look.creatures()) it.pump(one.id, zombie(one) ? 2 : 1, 1);
      },
    },
    "Blind Creeper": { seen: { anyCast: { does: (it, { id, n }) => it.pump(id, -n, -n) } } },
    "God-Eternal Rhonas": {
      enters(it, { id }) {
        const others = idsOf(it.look.creatures()).filter((other) => other !== id);
        for (const { other, power } of others.map((other) => ({ other, power: it.look.power(other) })))
          it.pump(other, power, 0);
        it.give(others, "vigilance");
      },
      seen: eternal,
    },

    /* ---- More that fly ---- */

    "Bladewing, Deathless Tyrant": { hits: (it) => it.make(KNIGHT, grave(it.look).length) },
    "Geralf, Visionary Stitcher": { gives: { who: zombie, words: ["flying"] } },
    // It grows by what dies by itself, and exploits nothing.
    "Silumgar Scavenger": { seen: { dies: { who: another, does: (it, { id, n }) => it.count(id, PLUS, n) } } },
    "Ghastly Gloomhunter": { counters: () => 2 },
    // There is never anything for it to counter, so it exploits nothing.
    "Overcharged Amalgam": {},

    /* ---- More for the Army ---- */

    "Invade the City": { cast: (it) => it.amass(spells(it).length) },
    // One that it has the power to cast, and that is exiled after it.
    "Dreadhorde Arcanist": {
      attacks(it, { id }) {
        const one = it.random(spells(it).filter(({ mana }) => mana <= it.look.power(id)));
        if (one) it.cast(one.id, { exile: true });
      },
    },
    "Naga Eternal": {},
  };

  /* The cards a horde is drawn from: the edition that is shown, how heavy it is, the moods it
   * goes with and how many there may be of it. The weight is 1 for what one creature can stop,
   * 2 for what takes more than that, 3 for what turns a game by itself: a level says how heavy
   * its horde may be, and keeps the heaviest away from the first turns.
   *
   * Each game is in one mood, and most of its cards are of that one (`gather` in horde.js).
   * The number of a mood is what makes up for being easier than the others, or harder with less
   * than zero: more tokens, and more cards sooner. After a change here, scripts/horde-sim.cjs
   * says whether they are still alike.
   * The first Zombie has to stay the first: it is the one of the hordes that are drawn from
   * an older list, kept in a browser without a connection. */
  const MOODS = {
    swarm: -0.05,
    giants: 0,
    grave: -0.06,
    drain: 0.04,
    dread: 0,
    rot: 0.06,
    growth: 0.02,
    flight: -0.02,
    army: 0.05,
  };
  const line = (name, print, weight, moods, n = 1) => {
    const [set, number] = print.split(" ");
    return { n, name, set, number, weight, moods: moods.split(" ") };
  };
  // Tokens that are only made, and are never in the library.
  const made = (name, print, as = name) => ({ ...line(name, print, 1, "", 0), as });
  const LIST = [
    // The same Zombie as many have drawn it. A horde brings two of them.
    ...[
      "tfdn 15,tecc 3,tdft 3,totc 10,tmkc 11,trvr 6,tmom 5,tdmr 5,tvow 8,tafr 9",
      "tc19 11,tcn2 6,temn 4,temn 3,togw 8,tktk 6,tisd 8,tisd 9,tm12 3,tpca 9",
    ].flatMap((some) => some.split(",").map((print) => line("Zombie", print, 1, "", 99))),
    made("Zombie", "tmid 5", "Decayed"),
    made("Zombie Army", "twar 10"),
    line("Zombie Berserker", "tkhm 9", 1, "swarm rot dread growth", 9),
    line("Zombie Rogue", "totj 15", 1, "swarm drain rot", 9),
    line("Tah-Crop Skirmisher", "takh 11", 1, "army flight grave", 6),
    line("Unwavering Initiate", "takh 14", 1, "army growth", 6),
    line("Zombie Knight", "tfdc 6", 2, "dread drain", 9),
    line("Aven Initiate", "takh 3", 2, "flight", 9),
    line("Oketra's Attendant", "takh 9", 2, "flight", 4),
    line("Proven Combatant", "thou 5", 2, "giants army", 4),
    line("Steadfast Sentinel", "thou 8", 2, "giants army", 4),
    line("Zombie Warrior", "twar 11", 2, "giants army", 4),
    line("Zombie Giant", "tbbd 4", 3, "giants", 6),
    line("Honored Hydra", "takh 7", 3, "giants", 1),
    line("Adorned Pouncer", "thou 1", 3, "dread", 1),

    line("Undead Warchief", "fdc 131", 3, "swarm growth"),
    line("Death Baron", "fdc 95", 3, "dread growth"),
    line("Liliana's Mastery", "scd 86", 3, "swarm growth"),
    line("Soulless One", "fdc 126", 3, "growth grave"),
    line("Diregraf Colossus", "fdc 96", 3, "swarm growth"),
    line("Noosegraf Mob", "emn 98", 3, "swarm growth"),
    line("Grave Titan", "fdc 102", 3, "swarm giants"),
    line("Gray Merchant of Asphodel", "fdc 105", 3, "drain"),
    line("Endless Ranks of the Dead", "j22 410", 3, "swarm"),
    line("Zombie Apocalypse", "scd 121", 3, "grave"),
    line("Army of the Damned", "fdc 85", 3, "swarm"),
    line("Wilhelt, the Rotcleaver", "mic 2", 3, "swarm"),
    line("Necroduality", "inr 79", 3, "swarm"),
    line("Cursecloth Wrappings", "dft 81", 3, "growth swarm"),
    line("Overseer of the Damned", "mkc 132", 3, "rot flight"),
    line("Josu Vess, Lich Knight", "fdc 107", 3, "dread swarm"),
    line("Rotting Regisaur", "m20 111", 3, "giants"),
    line("Morkrut Behemoth", "j25 465", 3, "giants dread"),
    line("Lotleth Giant", "cmm 171", 3, "giants drain"),
    line("Geralf's Mindcrusher", "scd 53", 3, "grave giants"),
    line("Rot Hulk", "drc 98", 3, "grave giants"),
    line("Risen Executioner", "dtk 116", 3, "grave growth"),
    line("Unstoppable Slasher", "dsk 119", 3, "grave drain"),
    line("Plague Belcher", "drc 97", 3, "drain"),
    line("Raving Dead", "c14 29", 3, "drain"),
    line("Neheb, the Eternal", "mkc 158", 3, "dread"),
    line("Nefashu", "scg 70", 3, "rot"),
    line("Lord of the Accursed", "fdc 111", 3, "growth army"),
    line("Cemetery Reaper", "fdc 89", 3, "growth"),
    line("Tomb Tyrant", "mic 23", 3, "growth"),
    line("Vulturous Zombie", "cm2 170", 3, "flight growth"),
    line("Hordewing Skaab", "mic 15", 3, "flight"),
    line("Eternal Skylord", "drc 76", 3, "flight army"),
    line("Necromancer's Covenant", "c15 229", 3, "swarm"),
    line("Tormod, the Desecrator", "cmr 155", 3, "swarm grave"),
    line("Rakshasa Gravecaller", "dtk 114", 3, "swarm giants"),
    line("God-Eternal Oketra", "war 16", 3, "army swarm"),
    line("Sidisi, Brood Tyrant", "ktk 199", 3, "grave swarm"),
    line("Gisa and Geralf", "emn 183", 3, "grave"),
    line("Baloth Null", "a25 197", 3, "grave"),
    line("Sludge Titan", "clu 43", 3, "giants grave"),
    line("Ghoultree", "inr 198", 3, "giants"),
    line("Calculating Lich", "gn2 3", 3, "drain"),
    line("Noxious Ghoul", "fdc 120", 3, "rot"),
    line("Rot-Tide Gargantua", "vow 129", 3, "rot giants"),
    line("Ravenous Rotbelly", "mic 22", 3, "rot"),
    line("Thraximundar", "2x2 287", 3, "rot"),
    line("Lord of the Undead", "fdc 112", 3, "growth"),
    line("Narfi, Betrayer King", "khm 224", 3, "growth"),
    line("Jarad, Golgari Lich Lord", "c15 223", 3, "growth"),
    line("Deathbringer Thoctar", "c13 184", 3, "growth"),
    line("God-Eternal Rhonas", "war 163", 3, "army growth"),
    line("Bladewing, Deathless Tyrant", "dmc 9", 3, "flight"),
    line("Geralf, Visionary Stitcher", "vow 61", 3, "flight"),

    line("Diregraf Captain", "scd 224", 2, "drain growth"),
    line("Geralf's Messenger", "dka 63", 2, "grave drain"),
    line("Maalfeld Twins", "fdn 523", 2, "swarm"),
    line("Gurmag Angler", "uma 102", 2, "giants", 2),
    line("Liliana's Reaver", "fdc 110", 2, "rot"),
    line("Skinrender", "2x2 91", 2, "rot", 2),
    line("Syphon Flesh", "fdc 127", 2, "rot"),
    line("Diregraf Horde", "mid 96", 2, "swarm", 2),
    line("From Under the Floorboards", "c19 113", 2, "swarm"),
    line("Stir the Sands", "akh 110", 2, "swarm"),
    line("Open the Graves", "fdc 121", 2, "swarm rot"),
    line("Grixis Slavedriver", "mm3 74", 2, "swarm giants", 2),
    line("Rotting Legion", "m11 115", 2, "giants rot", 2),
    line("Minotaur Abomination", "m14 107", 2, "giants", 2),
    line("Lazotep Behemoth", "war 95", 2, "giants army", 2),
    line("Mass of Ghouls", "tsr 122", 2, "giants rot", 2),
    line("Zombie Goliath", "cns 135", 2, "giants", 2),
    line("Waning Wurm", "plc 83", 2, "giants"),
    line("Writhing Necromass", "dmu 115", 2, "giants dread"),
    line("Shambling Attendants", "ktk 89", 2, "dread"),
    line("Boneyard Desecrator", "otj 81", 2, "dread drain", 2),
    line("Crypt Feaster", "fdn 59", 2, "dread drain", 2),
    line("Hollow Dogs", "usg 137", 2, "giants"),
    line("Barrow Ghoul", "wth 61", 2, "grave"),
    line("Rise from the Grave", "znc 53", 2, "grave", 2),
    line("Drownyard Amalgam", "mid 50", 2, "rot giants"),
    line("Corpse Knight", "drc 50", 2, "drain swarm"),
    line("Wayward Servant", "drc 121", 2, "drain swarm"),
    line("Dreadhorde Butcher", "war 194", 2, "drain"),
    line("Merciless Eternal", "hou 71", 2, "dread drain", 2),
    line("Frontline Devastator", "hou 93", 2, "dread", 2),
    line("Manticore Eternal", "hou 103", 2, "dread drain"),
    line("Ammit Eternal", "hou 57", 2, "dread"),
    line("Vindictive Lich", "cmm 196", 2, "rot drain"),
    line("Farbog Boneflinger", "cn2 134", 2, "rot", 2),
    line("Elvish Dreadlord", "cmr 121", 2, "rot"),
    line("Victim of Night", "isd 124", 2, "rot"),
    line("Cruel Revival", "scd 73", 2, "rot grave"),
    line("No Way Out", "mid 116", 2, "rot"),
    line("Graf Harvest", "j22 421", 2, "dread"),
    line("Bladestitched Skaab", "inr 231", 2, "growth", 2),
    line("Gavony Unhallowed", "j22 417", 2, "growth", 2),
    line("Gristle Grinner", "jmp 242", 2, "growth"),
    line("Liliana's Elite", "j22 434", 2, "growth grave", 2),
    line("Rhizome Lurcher", "grn 196", 2, "growth grave", 2),
    line("Zombie Mob", "mir 153", 2, "growth"),
    line("Aven Eternal", "war 42", 2, "flight army", 2),
    line("Falcon Abomination", "mid 52", 2, "flight", 2),
    line("Advanced Stitchwing", "2x2 36", 2, "flight", 2),
    line("Boneyard Scourge", "c17 15", 2, "flight", 2),
    line("Relentless Advance", "war 64", 2, "army", 2),
    line("Herald of the Dreadhorde", "war 93", 2, "army", 2),
    line("Vizier of the Scorpion", "scd 119", 2, "army dread"),
    line("Gleaming Overseer", "drc 116", 2, "army", 2),
    line("Dreadhorde Twins", "war 126", 2, "army", 2),
    line("Invading Manticore", "war 134", 2, "army", 2),
    line("Bleeding Edge", "war 78", 2, "army rot"),
    line("Mindless Conscription", "mh3 101", 2, "army"),
    line("Rise from the Tides", "cmm 117", 2, "swarm"),
    line("Ghoulcaller's Harvest", "mid 225", 2, "swarm"),
    line("Boneclad Necromancer", "m20 93", 2, "swarm", 2),
    line("Archghoul of Thraben", "vow 93", 2, "grave swarm"),
    line("Poxwalkers", "40k 49", 2, "grave"),
    line("Aphetto Vulture", "ons 126", 2, "flight grave"),
    line("Sibsig Muckdraggers", "frf 83", 2, "giants grave"),
    line("Necrosavant", "dmr 93", 2, "giants"),
    line("Twisted Abomination", "cmm 194", 2, "giants", 2),
    line("Wildfire Eternal", "hou 109", 2, "dread drain"),
    line("Glissa, the Traitor", "mbs 96", 2, "dread"),
    line("Woebearer", "mrd 83", 2, "dread grave"),
    line("Order of Yawgmoth", "dde 11", 2, "dread rot"),
    line("Haunted Cadaver", "ons 154", 2, "rot"),
    line("Plague Dogs", "uds 66", 2, "rot"),
    line("Feeding Frenzy", "ons 147", 2, "rot", 2),
    line("Deadly Plot", "fdn 520", 2, "rot grave", 2),
    line("Silumgar Butcher", "dtk 122", 2, "rot"),
    line("Drakestown Forgotten", "cns 27", 2, "growth"),
    line("Wight of the Reliquary", "mh3 207", 2, "growth"),
    line("In Oketra's Name", "akh 19", 2, "growth army"),
    line("Silumgar Scavenger", "mh1 107", 2, "flight growth", 2),
    line("Overcharged Amalgam", "vow 71", 2, "flight", 2),
    line("Invade the City", "war 201", 2, "army"),
    line("Dreadhorde Arcanist", "war 125", 2, "army growth"),

    line("Champion of the Perished", "fdc 91", 1, "growth swarm"),
    line("Infectious Horror", "m19 101", 1, "drain", 3),
    line("Vengeful Dead", "fdc 132", 1, "drain", 2),
    line("Headless Rider", "fdc 106", 1, "swarm", 2),
    line("Two-Headed Zombie", "m19 123", 1, "dread growth"),
    line("Carrion Screecher", "hou 61", 1, "flight", 2),
    line("Ghoulraiser", "j22 418", 1, "grave", 2),
    line("Fleshbag Marauder", "fdc 99", 1, "rot", 2),
    line("Black Cat", "j22 377", 1, "rot", 2),
    line("Stitcher's Supplier", "m19 121", 1, "grave", 3),
    line("Crow of Dark Tidings", "cmr 115", 1, "flight grave", 2),
    line("Necromancer's Assistant", "m15 107", 1, "grave"),
    line("Moan of the Unhallowed", "fdc 116", 1, "swarm", 2),
    line("Drunau Corpse Trawler", "inr 63", 1, "swarm", 2),
    line("Hobbling Zombie", "mid 106", 1, "swarm dread", 2),
    line("Undead Servant", "m20 118", 1, "swarm", 4),
    line("Wretched Throng", "inr 94", 1, "swarm grave", 4),
    line("Rotlung Reanimator", "ons 164", 1, "swarm"),
    line("Gisa's Bidding", "inr 111", 1, "swarm", 2),
    line("Reap the Seagraf", "dka 72", 1, "swarm grave", 2),
    line("Unhallowed Phalanx", "vow 135", 1, "giants"),
    line("Rotting Fensnake", "isd 113", 1, "giants rot", 2),
    line("Rotting Mastodon", "ktk 87", 1, "giants rot"),
    line("Rotting Giant", "ody 158", 1, "giants grave", 2),
    line("Gravecrawler", "fdc 104", 1, "grave", 2),
    line("Butcher Ghoul", "inr 99", 1, "grave growth", 2),
    line("Sightless Ghoul", "dka 73", 1, "grave", 2),
    line("Putrid Goblin", "mh1 101", 1, "grave", 2),
    line("Gravedigger", "j25 452", 1, "grave", 2),
    line("Screeching Skaab", "ema 69", 1, "grave", 2),
    line("Laboratory Brute", "emn 67", 1, "grave", 2),
    line("Forsaken Drifters", "bng 72", 1, "grave", 2),
    line("Returned Centaur", "ori 116", 1, "giants"),
    line("Tattered Mummy", "gn2 34", 1, "drain", 3),
    line("Infectious Host", "rav 91", 1, "drain", 2),
    line("Postmortem Professor", "sos 93", 1, "drain", 3),
    line("Khenra Eternal", "hou 66", 1, "dread drain", 3),
    line("Vedalken Ghoul", "arb 32", 1, "dread drain", 2),
    line("Plague Wight", "rna 82", 1, "dread rot", 2),
    line("Engine Rat", "dft 84", 1, "dread", 2),
    line("Mire Triton", "fdc 115", 1, "dread grave", 2),
    line("Abattoir Ghoul", "isd 85", 1, "dread drain", 2),
    line("Cursed Minotaur", "akh 85", 1, "dread drain", 2),
    line("Undead Executioner", "avr 123", 1, "rot", 2),
    line("Festering Goblin", "dmr 85", 1, "rot", 2),
    line("Festering Mummy", "akh 91", 1, "rot", 2),
    line("Rank Rat", "fra 61", 1, "rot", 1),
    line("Cackling Fiend", "dmr 76", 1, "rot", 1),
    line("Rottenheart Ghoul", "soi 132", 1, "rot", 1),
    line("Wight of Precinct Six", "fdc 133", 1, "growth rot", 2),
    line("Mummy Paramount", "hou 16", 1, "growth army", 3),
    line("Diregraf Ghoul", "m19 92", 1, "growth army", 3),
    line("Carrion Crow", "m15 88", 1, "flight", 3),
    line("Scrapskin Drake", "ori 69", 1, "flight", 2),
    line("Shriekdiver", "war 103", 1, "flight army", 2),
    line("Blighted Bat", "jmp 205", 1, "flight", 2),
    line("Stitchwing Skaab", "soi 90", 1, "flight", 2),
    line("Sewn-Eye Drake", "arb 135", 1, "flight", 2),
    line("Grim Initiate", "war 130", 1, "army", 3),
    line("Lazotep Reaver", "scd 83", 1, "army", 3),
    line("Callous Dismissal", "war 44", 1, "army", 2),
    line("Toll of the Invasion", "war 108", 1, "army", 2),
    line("Doomed Dissenter", "vow 106", 1, "swarm", 2),
    line("Xathrid Necromancer", "c20 141", 1, "swarm"),
    line("Gravedig", "mh3 96", 1, "swarm grave", 2),
    line("Vile Rebirth", "m14 121", 1, "swarm", 2),
    line("Rotten Reunion", "mid 119", 1, "swarm", 2),
    line("Undead Butler", "vow 133", 1, "grave", 2),
    line("Crawl from the Cellar", "mid 93", 1, "grave"),
    line("Ghoulcaller's Chant", "isd 101", 1, "grave"),
    line("Wailing Ghoul", "emn 112", 1, "grave", 3),
    line("Undead Hand Ninja", "msc 670", 1, "drain grave"),
    line("Spiteful Returned", "bng 84", 1, "drain", 3),
    line("Diregraf Scavenger", "vow 105", 1, "drain", 2),
    line("Escaped Null", "roe 109", 1, "dread", 2),
    line("Spellweaver Eternal", "hou 46", 1, "dread army", 2),
    line("Binding Mummy", "akh 6", 1, "dread army", 2),
    line("Stitched Mangler", "soi 89", 1, "dread", 2),
    line("Severed Legion", "10e 177", 1, "dread drain"),
    line("Rancid Rats", "soi 130", 1, "dread rot", 2),
    line("Miasmic Mummy", "akh 100", 1, "rot"),
    line("Shambling Goblin", "dtk 118", 1, "rot", 2),
    line("Agent of Erebos", "jou 59", 1, "rot"),
    line("Blind Creeper", "5dn 42", 1, "growth giants", 2),
    line("Ghastly Gloomhunter", "znr 103", 1, "flight", 2),
    line("Naga Eternal", "war 60", 1, "army", 3),
  ];
  return { RULES, HORDES: { zombies: { list: LIST, moods: MOODS, makes: [ZOMBIE, DECAYED, KNIGHT, ARMY, WARRIOR] } } };
});
