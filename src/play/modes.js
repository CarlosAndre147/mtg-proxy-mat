/* The ways to play against something: a race, a horde, and a ghost that goes with any of
 * them or with none. Each one comes only when somebody chooses it, or when a saved game
 * needs it (the templates marked `play-…` at the end of index.html; `play-modes` is what
 * they share). The table asks here, at a few doors, whether a way of playing has something
 * of its own to do; with nobody on the other side every door is closed and the table is
 * what it was.
 *
 *   main(id), tap(id)        a card was clicked or touched: true when it was taken
 *   key(name)                a key was pressed: true when it was taken
 *   aims(id, x, y)           a dragged card stays there and only points: true when it does
 *   dropAt(id, x, y)         where a dragged card would go: { key, run } or nothing
 *   dropEnd()                the drag is over
 *   more()                   rows for the menu of the table
 *   marks()                  who else has counters: { name, counters, kinds, give(kind, by), closed }
 *   zoneOf(id)               where a card of the other side lies, or nothing for any other
 *   item(id), items()        that card as it is drawn, and all of them
 *   strengthOf(game, card)   its size, with what the others give to it
 *   cardRows(id, zone, parts), cardMore(id)   the rows of its menu, and of the page with more
 *   step()                   the yellow button: true when it was taken
 *   turn()                   the small one beside it, which passes the turn: the same
 *   away()                   whose turn it is, while it is not the person's: the phases wait
 *   undo(record)             how far one undo goes, as a function, or nothing
 *   acted(told, before), went(), refresh(), entered(), resized(), inset(), shut()
 *
 * All of them may be missing. With more than one way at the table, the first that takes
 * something keeps it, and what is only told is told to all. Beside the doors, the table
 * before a game (lobby.js) uses:
 *
 *   name                     "race", as in its template and in the game: game.race
 *   sit(plan, deck)          the action that puts it at the table, or a promise of it
 *   leave                    the action that takes it away
 *   best(plan)               a promise of how the deck did with these choices, in words
 *
 * The ghost is not among those one plays against, so it does not come through `add`: it is
 * `window.PlayGhostUI`, with the same doors. Its choices come with the game
 * (modes/ghost-setup.js), and what it does is brought by `PlayModes.bring("ghost")`. */
window.PlayModes = (() => {
  const against = [],
    // It is asked first: what it holds out is over everything else on the table.
    ways = () => (window.PlayGhostUI ? [window.PlayGhostUI, ...against] : against);
  const bring = (name) => PlayDoor.bring("play-modes").then(() => PlayDoor.bring("play-" + name)),
    has = (record, name) => record.type === name || !!record.then?.some((next) => has(next, name));
  const it = {
    bring,
    add: (way) => void against.push(way),
    way: (name) => against.find((way) => way.name === name) || null,
    // What a saved game needs before its records are played again.
    ready: (saved) =>
      Promise.all(
        ["race", "horde", "ghost"]
          .filter((name) => saved?.last?.[name] || saved?.records?.some((record) => has(record, name)))
          .map(bring),
      ),
    // What makes a game that was just dealt the one of this plan. `game` is the one before it,
    // whose company would stay.
    async steps(plan, game, deck) {
      const ghost = PlayPlan.ghostOf(plan),
        name = ["horde", "race"].find((each) => each === plan.against);
      await Promise.all([name && bring(name), ghost && bring("ghost")].filter(Boolean));
      return Promise.all([
        ...against.filter((way) => game?.[way.name] && way.name !== name).map((way) => way.leave),
        ...(name ? [it.way(name).sit(plan, deck)] : []),
        ...(ghost ? [{ type: "ghost", ...ghost }] : game?.ghost ? [{ type: "ghost", level: null }] : []),
      ]);
    },
    more: () => ways().flatMap((way) => way.more?.() || []),
    marks: () => ways().flatMap((way) => way.marks?.() || []),
  };
  for (const door of ["main", "tap", "key", "aims", "dropAt", "step", "turn", "away", "undo"])
    it[door] = (...about) => {
      for (const way of ways()) {
        const taken = way[door]?.(...about);
        if (taken) return taken;
      }
      return null;
    };
  for (const door of ["dropEnd", "acted", "went", "refresh", "entered", "resized", "inset", "shut"])
    it[door] = (...about) => {
      for (const way of ways()) way[door]?.(...about);
    };
  return it;
})();
