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
    AGAINST = ["alone", "ghost", "horde", "race"],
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

  /* ---- Making one ---- */

  const chosenOf = (options) => Object.fromEntries(CHOSEN.map((key) => [key, options[key]]));
  // For a deck with no game: the last choices, in the format of that deck.
  function fresh(options) {
    const kept = last();
    return {
      against: known(AGAINST, kept.against, "alone"),
      level: known(Object.keys(LEVELS.plain), kept.level, "normal"),
      race: { ...raceIn(options) },
      // `on` is the ghost going along with a horde or a race.
      ghost: { on: !!kept.ghost?.on, level: known(GHOSTS, kept.ghost?.level, "normal"), off: kept.ghost?.off || [] },
      options: chosenOf(options),
    };
  }
  // As a saved game is being played.
  function of(game) {
    const plan = fresh(game.options),
      { horde, race, ghost } = game;
    return {
      ...plan,
      against: horde ? "horde" : race ? "race" : ghost ? "ghost" : "alone",
      level: (horde && levelOf(game)) || plan.level,
      race: race ? { foes: race.foes.length, life: race.life } : plan.race,
      ghost: { ...plan.ghost, ...(ghost && { level: ghost.level, off: ghost.off }), on: !!ghost && !!(horde || race) },
    };
  }
  // The ghost there is in a game played so, alone or with somebody else, or nothing.
  const ghostOf = ({ against, ghost: { on, level, off } }) =>
    against === "ghost" || (on && against !== "alone") ? { level, off } : null;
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

  return { AGAINST, LEVELS, GHOSTS, FOES, levelsFor, levelOf, last, remember, raceIn, fresh, of, inFormat, ghostOf, optionsOf, keep, isOver };
});
