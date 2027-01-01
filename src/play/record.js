/* A game and everything that was done in it: undo, redo, going back to a point, and the
 * form in which it is saved. The records are enough to make every step again, because the
 * luck comes from a seed; the games in between are only kept to be quick. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./game.js") : root.PlayGame);
  if (node) module.exports = api;
  else root.PlayRecord = api;
})(globalThis, function (Game) {
  "use strict";
  // Changes when an action starts to do something else: older records would then tell
  // another game, and only the last state of a saved one is used.
  const VERSION = 2,
    NEAR = 200, // the last steps, all kept
    APART = 50; // further back, one of every so many

  function record(first, { records = [], at = records.length } = {}) {
    if (!first?.seats?.length) throw Error("No game");
    let done = [...records],
      now = 0;
    const games = [first],
      told = [];
    function gameAt(n) {
      let from = Math.min(n, games.length - 1);
      while (!games[from]) from--;
      let game = games[from];
      for (let i = from; i < n; i++) {
        const step = Game.apply(game, done[i]);
        game = step.game;
        told[i] = step.told;
        games[i + 1] = game;
      }
      return game;
    }
    function forget() {
      const old = now - NEAR;
      if (old > 0 && old % APART) games[old] = undefined;
    }
    const it = {
      get game() {
        return games[now] || gameAt(now);
      },
      get length() {
        return done.length;
      },
      get at() {
        return now;
      },
      get canUndo() {
        return now > 0;
      },
      get canRedo() {
        return now < done.length;
      },
      // Returns what the action has to tell, for the animation and the log.
      do(action) {
        const step = Game.apply(it.game, action);
        done.length = told.length = now;
        games.length = now + 1;
        done.push(action);
        told.push(step.told);
        games.push(step.game);
        now++;
        forget();
        return step.told;
      },
      goTo(n) {
        now = Math.max(0, Math.min(done.length, n));
        gameAt(now);
        return it.game;
      },
      // Changes the first game, and with it everything that came after.
      amend(change) {
        games.length = told.length = 0;
        games.push((first = change(first)));
        return gameAt(now);
      },
      // What would be lost with another action here, to be able to bring it back.
      ahead: () => (now < done.length ? { at: now, records: done.slice(), turns: gameAt(done.length).turn - it.game.turn } : null),
      putBack({ at, records }) {
        done = [...records];
        told.length = Math.min(told.length, at);
        games.length = Math.min(games.length, at + 1);
        return it.goTo(at);
      },
      undo: () => it.goTo(now - 1),
      redo: () => it.goTo(now + 1),
      // What each action had to tell, with the games after and before it.
      each(run) {
        let game = first;
        for (const action of done) {
          const step = Game.apply(game, action);
          run(step.told, step.game, game);
          game = step.game;
        }
      },
      toldAt: (n) => told[n] || (gameAt(n + 1), told[n]),
      save: () => ({ version: VERSION, first, records: done, at: now, last: it.game }),
    };
    it.goTo(at);
    return it;
  }
  // `then` has what is done to the first game before anybody sees it, which is not undone.
  const start = (deck, options, then = []) =>
    record(then.reduce((game, action) => Game.apply(game, action).game, Game.start(deck, options)));
  // One that was saved while the card of the turn waited for the upkeep has it drawn.
  function drawn({ holding, ...last }) {
    return holding ? Game.apply(last, { type: "draw" }).game : last;
  }
  // Returns null for something that is not a game.
  function open(saved) {
    try {
      if (saved.version === VERSION) {
        const game = record(saved.first, saved);
        if (!Game.problems(game.game).length) return game;
      }
      const last = drawn(saved.last);
      if (!Game.problems(last).length) return record(last);
    } catch (error) {
      console.error("Saved game:", error);
    }
    return null;
  }
  return { VERSION, start, open };
});
