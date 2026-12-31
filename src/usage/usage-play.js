/* What the games tell usage.js: how many begin, in which way of playing, how far they go, how
 * they end, what the table did for the person and which tools were used. The game only announces
 * what happens ("playcount", from play-ui.js and suggest.js), and here it is added up, so that a
 * long game is a few numbers and not a list of moves.
 * The names of the cards the table worked on go on their own, never beside the number, and they
 * are the printed ones: a name the person gave to a card never leaves here. */
(() => {
  const U = Usage,
    TURNS = [1, 2, 3, 5, 7, 10, 15, 20, 30],
    IDLE = 120000, // more than this without a move is not playing
    // What the person does by the menus and the keys. The cards do the same inside an "answer".
    TOOLS = {
      roll: "roll",
      create: "token",
      copy: "copy",
      count: "counters",
      proliferate: "proliferate",
      double: "double",
      resize: "size",
      gain: "words",
      flip: "flip",
      down: "face_down",
      attach: "attach",
      mana: "mana",
      life: "life",
      damage: "commander_damage",
      tax: "commander_tax",
      player: "player_counters",
      arrange: "library_order",
      mill: "mill",
      swap: "sideboard",
      mulligan: "mulligan",
      giveUp: "give_up",
    };
  let one = null; // the game being counted

  const isOff = () => Privacy.choice() === "no";
  function outcome(game) {
    if (game.race) return { won: "won", lost: "lost", gave: "gave_up" }[game.race.over?.result] || null;
    return (game.horde && window.PlayHorde?.outcome(game)) || null;
  }
  const fresh = (game) => ({
    way: PlayPlan.wayOf(game),
    level: (game.horde && (PlayPlan.levelOf(game) || "other")) || undefined,
    // Told before, when it was this turn or an earlier one.
    turn: game.step === "opening" ? 0 : game.turn,
    ended: !!outcome(game),
    at: performance.now(),
    turns: 0,
    played: 0,
    undos: 0,
    work: {},
    cards: new Map(), // "what|name" of what was not told yet
    known: new Set(), // the ones of this game that were
    tools: new Set(),
    undid: false,
  });

  function begin(how) {
    tell();
    const { game, deck } = PlayUI;
    one = fresh(game);
    one.turn = 0;
    const told = {
      how,
      way: one.way,
      level: one.level,
      foes: game.race?.foes.length,
      ghost: game.ghost?.level || "none",
      format: game.options.format,
      help: game.options.suggest === false ? "off" : game.options.alone === false ? "ask" : "on",
      guest: PlayUI.isGuest(),
    };
    PlayDecks.about(deck.id).then((row) => U.add("game", { ...told, ...U.origin(deck, row?.ask) }));
    reach(game);
  }
  function reach(game) {
    const { turn: before } = one,
      now = game.step === "opening" ? 0 : game.turn;
    if (now <= before) return;
    one.turns += now - before;
    one.turn = now;
    for (const turn of TURNS) if (turn > before && turn <= now) U.add("game_turn", { way: one.way, turn });
  }
  function tool(name) {
    if (one.tools.has(name)) return;
    one.tools.add(name);
    U.add("game_tool", { name });
  }
  // `defs` are of the cards that did it. A token has no name of its own to tell.
  function worked(what, defs) {
    one.work[what] = (one.work[what] || 0) + defs.length;
    const kind = { alone: "done", chosen: "done", yes: "done", cast: "done" }[what] || what;
    for (const { plain, token } of defs) {
      if (!plain || token) continue;
      const key = kind + "|" + plain;
      one.cards.set(key, (one.cards.get(key) || 0) + 1);
    }
  }
  const defsOf = (list) => list.map(({ def }) => PlayUI.game.defs[def]).filter(Boolean);

  const HOW = {
    begin: () => begin("new"),
    resume() {
      one = fresh(PlayUI.game);
      U.add("game_back", { way: one.way });
    },
    act({ action, before }) {
      if (action.type === "restart") return begin("again");
      const { game } = PlayUI,
        now = performance.now();
      one.played += Math.min(now - one.at, IDLE);
      one.at = now;
      one.undid = false;
      reach(game);
      if (Object.hasOwn(TOOLS, action.type)) tool(TOOLS[action.type]);
      const how = one.ended || outcome(before) ? null : outcome(game);
      if (!how) return;
      one.ended = true;
      U.add("game_end", { way: one.way, level: one.level, how, turn: Math.min(game.turn, 999) });
    },
    // Undone as soon as it was done, what the table did was not what the person wanted.
    undo({ action }) {
      one.undos++;
      tool("undo");
      if (!one.undid && action?.type === "answer") worked("undone", defsOf(action.by || []));
      one.undid = true;
    },
    redo: () => tool("redo"),
    log: () => tool("log"),
    solved: ({ how, offers }) => worked(how, defsOf(offers)),
    leave() {
      tell();
      one = null;
    },
  };
  // What was added up since the last time.
  function tell() {
    if (!one) return;
    const { way, turns, undos, work, cards, known } = one,
      seconds = Math.round(one.played / 1000);
    if (seconds || turns || undos || Object.keys(work).length) U.add("game_work", { way, seconds, turns, undos, work });
    if (cards.size)
      U.plays(
        [...cards]
          .map(([key, times]) => {
            const [what, name] = key.split("|"),
              isFirst = !known.has(key);
            known.add(key);
            return [name, what, isFirst ? 1 : 0, times];
          })
          .sort(([a], [b]) => (a < b ? -1 : 1)),
      );
    Object.assign(one, { played: 0, turns: 0, undos: 0, work: {}, cards: new Map() });
  }
  document.addEventListener("playcount", ({ detail: { what, ...more } }) => {
    if (isOff() || (!one && !["begin", "resume"].includes(what))) return;
    // A number that goes wrong is not a problem of the game.
    try {
      HOW[what]?.(more);
    } catch (error) {
      console.error("Counting:", error);
    }
  });
  document.addEventListener("usagerest", tell);
  document.addEventListener("privacychoice", ({ detail }) => {
    if (detail !== "yes") one = null;
  });
})();
