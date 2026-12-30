/* What is chosen before a game (lobby.js): who to play against, how hard it is, the ghost
 * and the format. A plan is plain, and here is what it is made from and what it does to a
 * game. The last one is kept in this browser, whatever the deck. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("./formats.js") : root.PlayFormats);
  if (node) module.exports = api;
  else root.PlayPlan = api;
})(globalThis, function (Formats) {
  "use strict";
  const KEPT = "proxy-mat-play-plan",
    AGAINST = ["alone", "horde", "race"],
    /* What makes the horde harder:
     *   prep     turns of the person before its first one
     *   cards    how many it has, and `share`, how many of them are tokens
     *   plays    how many cards that are not tokens it plays in a turn
     *   grow     in its first turns it reveals one card at most, after this many two, then
     *            three; 0 for no limit, which is the rule it was invented with
     *   weight   1 for creatures that one creature can stop, 2 for larger ones too
     *   bosses   how many of the heaviest cards, and `calm`, how many cards come before them
     * With a commander there are 40 lives and more cards to draw, and it can be stronger. */
    ORIGINAL = { prep: 3, cards: 100, share: 0.6, plays: 1, grow: 0, weight: 2, bosses: 17, calm: 0 },
    LEVELS = {
      commander: {
        easy: { ...ORIGINAL, prep: 4, cards: 40, grow: 4, weight: 1, bosses: 0 },
        normal: { ...ORIGINAL, prep: 4, cards: 60, grow: 4, bosses: 3, calm: 30 },
        hard: { ...ORIGINAL, cards: 70, grow: 3, bosses: 5, calm: 25 },
        original: ORIGINAL,
      },
      plain: {
        easy: { ...ORIGINAL, prep: 5, cards: 30, grow: 5, weight: 1, bosses: 0 },
        normal: { ...ORIGINAL, prep: 4, cards: 30, grow: 5, bosses: 1, calm: 15 },
        hard: { ...ORIGINAL, cards: 40, grow: 4, bosses: 2, calm: 20 },
        original: ORIGINAL,
      },
    },
    FOES = 3,
    GHOSTS = ["easy", "normal", "hard"],
    // What of the options is chosen here. The others are changed during a game, and stay.
    CHOSEN = ["format", "life", "hand", "freeMulligan", "firstDraw"];

  // `list` has the lines of the deck, as in a game.
  const levelsFor = ({ list }) => LEVELS[list.some((line) => line.zone === "command") ? "commander" : "plain"];
  // The name of the level a game is on, or nothing for one whose deck is another by now.
  function levelOf(game) {
    const levels = levelsFor(game);
    return Object.keys(levels).find((name) => JSON.stringify(levels[name]) === JSON.stringify(game.horde.set)) || null;
  }

  /* ---- The last one ---- */

  function last() {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(KEPT)) || {};
    } catch {
      return {};
    }
  }
  function remember(more) {
    try {
      localStorage.setItem(KEPT, JSON.stringify({ ...last(), ...more }));
    } catch {}
  }
  const known = (list, name, other) => (list.includes(name) ? name : other);
  // The opponents there would be at a table of that format.
  function raceIn(options, kept = last().race?.[options.format]) {
    return kept || { foes: options.limit || options.format === "oathbreaker" ? FOES : 1, life: options.life };
  }

  // The ghost goes along with any way of playing, and each one keeps its own: it starts at the
  // table of nobody. It was once one of those to play against, and that is it with nobody else.
  function ghosts() {
    const { ghost, against } = last(),
      old = ghost?.alone ? ghost : { alone: { ...ghost, on: against === "ghost" } };
    return Object.fromEntries(
      AGAINST.map((way) => {
        const { on, level, off } = old?.[way] || {};
        return [way, { on: !!on, level: known(GHOSTS, level, "normal"), off: off || [] }];
      }),
    );
  }

  /* ---- Making one ---- */

  const chosenOf = (options) => Object.fromEntries(CHOSEN.map((key) => [key, options[key]]));
  // For a deck with no game: the last choices, in the format of that deck.
  function fresh(options) {
    const kept = last();
    return {
      against: known(AGAINST, kept.against, AGAINST[0]),
      level: known(Object.keys(LEVELS.plain), kept.level, "normal"),
      race: { ...raceIn(options) },
      ghost: ghosts(),
      options: chosenOf(options),
    };
  }
  const wayOf = ({ horde, race }) => (horde ? "horde" : race ? "race" : "alone");
  // As a saved game is being played.
  function of(game) {
    const plan = fresh(game.options),
      { horde, race, ghost } = game,
      against = wayOf(game);
    return {
      ...plan,
      against,
      level: (horde && levelOf(game)) || plan.level,
      race: race ? { foes: race.foes.length, life: race.life } : plan.race,
      ghost: withGhost(plan.ghost, against, { ...(ghost && { level: ghost.level, off: ghost.off }), on: !!ghost }),
    };
  }
  const withGhost = (all, way, more) => ({ ...all, [way]: { ...all[way], ...more } });
  // The way somebody asked for. The ghost is one too: it is the one with nobody else.
  const toward = (plan, way) =>
    way === "ghost" ? { ...plan, against: "alone", ghost: withGhost(plan.ghost, "alone", { on: true }) } : { ...plan, against: way };
  // The ghost there is in a game played so, or nothing.
  function ghostOf({ against, ghost }) {
    const { on, level, off } = ghost[against];
    return on ? { level, off } : null;
  }
  // Whether two plans are the same game. What does not count in the way that was chosen is
  // left out.
  function same(...plans) {
    const [one, other] = plans.map((plan) => {
      const { against, level, race, options } = plan,
        ghost = ghostOf(plan);
      return JSON.stringify([
        against,
        against === "horde" && level,
        against === "race" && [race.foes, race.life],
        ghost && [ghost.level, [...ghost.off].sort()],
        CHOSEN.map((key) => options[key]),
      ]);
    });
    return one === other;
  }
  // Another format has its own numbers, and other opponents.
  function inFormat(plan, format) {
    const options = { ...Formats.optionsOf(format), hand: plan.options.hand };
    return { ...plan, options: chosenOf(options), race: { ...raceIn(options) } };
  }
  // The options of a game played so. The damage of a commander that ends it goes with the format.
  const optionsOf = (plan) => ({ ...Formats.optionsOf(plan.options.format), ...plan.options });
  const keep = ({ against, level, race, ghost, options }) =>
    remember({ against, level, ghost, race: { ...last().race, [options.format]: race } });

  // A game that already ended has nothing to go on with.
  function isOver({ race, horde, seats }) {
    if (race?.over) return true;
    if (!horde) return false;
    const [person, { zones }] = seats;
    if (person.life <= 0 || person.counters.poison >= Formats.POISON) return true;
    return !["library", "hand", "stack", "battlefield"].some((zone) => zones[zone].length);
  }

  return { AGAINST, LEVELS, GHOSTS, FOES, levelsFor, levelOf, last, remember, raceIn, ghosts, withGhost, fresh, wayOf, of, toward, inFormat, ghostOf, same, optionsOf, keep, isOver };
});
