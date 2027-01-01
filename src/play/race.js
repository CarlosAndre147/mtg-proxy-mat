/* The race: how many turns a deck takes to beat opponents who only take damage, and the
 * record of every time it was done.
 *
 * The opponents are numbers, not seats: life, poison, damage from each commander and the
 * cards left in the library. They fall by life, by ten of poison, by the damage of one
 * commander, with no library, or because the person says so (a combo). Everything is in
 * `game.race`, so a wrong hit is undone like anything else.
 *
 * What was won is kept in a book for each deck (race-store.js puts it in the browser). A
 * race that was given up is counted apart and never enters the average; one that was only
 * dealt again on its first turn is not counted at all. Each race remembers its seed and the
 * list it was played with, so the same opening can be dealt after some cards changed. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(
      node ? require("./cards.js") : root.PlayCards,
      node ? require("./game.js") : root.PlayGame,
      node ? require("./keywords.js") : root.PlayKeywords,
    );
  if (node) module.exports = api;
  else root.PlayRace = api;
})(globalThis, function (Cards, Game, Keywords) {
  "use strict";
  const POISON = 10,
    HANDS = 7,
    SIZE = { commander: 99, oathbreaker: 58, brawl: 59, pauper: 99, constructed: 60, limited: 40 };

  /* ---- The race in the game ---- */

  const formatOf = (game) => game.options.format || (hasCommander(game) ? "commander" : "constructed");
  const hasCommander = (game) => Object.values(game.cards).some((card) => card.commander);
  const limitOf = (game) => game.options.limit ?? (hasCommander(game) ? 21 : 0);

  // `seed` is the luck the deck was shuffled with, which the game knows. `at` is when the race was
  // chosen and `deal` how many times it was dealt since: together, the name of this one.
  function begin(game, { foes = 1, life = game.options.life, seed = game.seed ?? null, at = 0, deal = 1 }) {
    const foe = { life, poison: 0, from: {}, library: SIZE[formatOf(game)] - HANDS, out: null };
    return {
      life,
      seed,
      at,
      deal,
      late: game.turn > 1, // started in the middle: it can be played but not recorded
      foes: Array.from({ length: Math.max(1, Math.min(3, foes)) }, () => ({ ...foe })),
      over: null,
    };
  }
  // Why an opponent is out of the game, or null.
  function fallen(foe, limit) {
    if (foe.life <= 0) return "life";
    if (foe.poison >= POISON) return "poison";
    if (limit && Object.values(foe.from).some((n) => n >= limit)) return "commander";
    if (foe.library <= 0) return "library";
    return foe.out?.how === "combo" ? "combo" : null;
  }
  // The end is read again after each action: a number put right by hand takes it back.
  function judge(game) {
    const { race } = game,
      limit = limitOf(game),
      foes = race.foes.map((foe) => {
        const how = fallen(foe, limit);
        return how === (foe.out?.how || null) ? foe : { ...foe, out: how && { how, turn: foe.out?.turn ?? game.turn } };
      });
    const own = game.seats[0],
      last = foes.every((foe) => foe.out) && foes.reduce((a, b) => (b.out.turn >= a.out.turn ? b : a));
    let over = null;
    if (race.over?.result === "gave") over = race.over;
    else if (last) over = { result: "won", turn: last.out.turn, how: last.out.how };
    else if (game.step === "play" && (own.life <= 0 || own.counters.poison >= POISON))
      over = { result: "lost", turn: race.over?.turn ?? game.turn, how: own.life <= 0 ? "life" : "poison" };
    return { ...game, race: { ...race, foes, over: same(over, race.over) ? race.over : over } };
  }
  const same = (a, b) => a === b || (a && b && a.result === b.result && a.turn === b.turn && a.how === b.how);

  const whole = (text) => Math.max(0, Math.floor(parseFloat(text)) || 0);
  // What a creature does to an opponent who does not block.
  function strikeOf(game, id) {
    const card = game.cards[id],
      words = Keywords.on(game, id, Game),
      power = whole(Game.strengthOf(game, card)?.[0]),
      times = words.has("double strike") ? 2 : 1,
      toxic = [...words].reduce((n, word) => n + (/^toxic (\d+)/.exec(word)?.[1] | 0), 0);
    return {
      life: words.has("infect") ? 0 : power * times,
      poison: ((words.has("infect") ? power : 0) + (power ? toxic : 0)) * times,
      taps: !words.has("vigilance"),
    };
  }
  // The same blows one by one: [creature, damage]. Toxic is no damage.
  function blowsOf(game, id) {
    const power = whole(Game.strengthOf(game, game.cards[id])?.[0]);
    return power ? Array(Keywords.on(game, id, Game).has("double strike") ? 2 : 1).fill([id, power]) : [];
  }
  // Who may be sent at an opponent: the untapped creatures of the person.
  const able = (game) =>
    game.seats[0].zones.battlefield.filter((id) => {
      const card = game.cards[id];
      if (card.tapped || card.out) return false;
      const type = card.down ? "Creature" : Game.faceOf(game, card).type;
      const words = Keywords.on(game, id, Game);
      return Cards.has(type, "Creature") && (!words.has("defender") || words.has("ignores defender"));
    });
  // The ones that go when all of them are sent, without those that just came.
  const ready = (game) => able(game).filter((id) => !Game.sick(game, id));

  const alive = (race) => race.foes.findIndex((foe) => !foe.out);
  function hit(game, n, { life = 0, poison = 0, mill = 0, from = null }) {
    const { race } = game,
      foe = race.foes[n];
    if (!foe) return game;
    const next = {
      ...foe,
      life: foe.life - life,
      poison: Math.max(0, foe.poison + poison),
      library: Math.max(0, foe.library - mill),
      from: from ? { ...foe.from, [from]: Math.max(0, (foe.from[from] || 0) + life) } : foe.from,
    };
    return { ...game, race: { ...race, foes: race.foes.map((each, i) => (i === n ? next : each)) } };
  }
  const running = (game) => game.race && !game.race.over;

  const actions = {
    // Starts a race with the game as it is, or leaves it with `foes: 0`.
    race(game, { foes, life, seed, at }) {
      const race = foes === 0 ? null : begin(game, { foes, life, seed, at });
      return { game: { ...game, race }, told: [{ what: "race", foes: race?.foes.length || 0 }] };
    },
    // Damage, poison or cards of the library, by hand; less than zero gives them back. `drew` is
    // how many of those cards were drawn.
    hit(game, { foe, life = 0, poison = 0, mill = 0, from, drew }) {
      if (!game.race) return { game, told: [] };
      const n = foe ?? Math.max(0, alive(game.race));
      return { game: hit(game, n, { life, poison, mill, from }), told: [{ what: "hit", foe: n, life, poison, mill, ...(drew && { drew }) }] };
    },
    // The attack that was declared: `at` has the attackers sent to each opponent. `life`, when
    // the person says that another number went through. `also` has the ones that came already
    // attacking, which were not declared.
    attack(game, { ids, foe, at, also = {}, life }) {
      if (!game.race) return { game, told: [] };
      const sent = at || { [foe ?? Math.max(0, alive(game.race))]: ids },
        told = [],
        tapped = [];
      let next = game;
      for (const [n, list] of Object.entries(sent)) {
        const sum = { life: 0, poison: 0 },
          // Each time one of them dealt damage, for the cards that answer to it.
          hits = [];
        for (const id of [...list, ...(also[n] || [])]) {
          if (Game.whereIs(game, id)?.zone !== "battlefield") continue;
          const strike = strikeOf(game, id);
          if (strike.taps) tapped.push(id);
          sum.life += strike.life;
          sum.poison += strike.poison;
          hits.push(...blowsOf(game, id));
          if (life == null) next = hit(next, Number(n), { ...strike, from: game.cards[id].commander ? id : null });
        }
        if (life != null) next = hit(next, Number(n), { life });
        told.push({
          what: "attack",
          foe: Number(n),
          ids: list,
          life: life ?? sum.life,
          poison: life == null ? sum.poison : 0,
          // With another number than theirs, only one that went alone is known to have hit.
          hits: life == null || life === sum.life ? hits : list.length === 1 && life > 0 ? [[list[0], life]] : [],
        });
      }
      if (tapped.length) {
        const step = Game.apply(next, { type: "tap", ids: tapped, on: true });
        next = step.game;
        told.push(...step.told);
      }
      // The combat is over with the blows, and what follows it is the second main.
      const { game: after } = Game.apply(next, { type: "phase", to: Game.afterBlows(next) });
      return { game: after, told };
    },
    // Out by something the numbers do not show: one opponent, or all of them.
    beat(game, { foe }) {
      if (!game.race) return { game, told: [] };
      const out = { how: "combo", turn: game.turn },
        foes = game.race.foes.map((each, n) => (each.out || (foe != null && foe !== n) ? each : { ...each, out }));
      return { game: { ...game, race: { ...game.race, foes } }, told: [{ what: "beat", foe }] };
    },
    giveUp(game) {
      if (!running(game)) return { game, told: [] };
      const over = { result: "gave", turn: game.turn, how: null };
      return { game: { ...game, race: { ...game.race, over } }, told: [] };
    },
  };

  function after(step, record, before) {
    let { game } = step;
    if (!game.race) return step;
    if (record.type === "restart" || record.type === "swap") {
      const { foes, life, at, deal } = game.race;
      return {
        game: { ...game, race: begin(game, { foes: foes.length, life, at, deal: deal + 1 }) },
        told: step.told,
      };
    }
    // Each opponent draws in its turn, and has none before one more of the person.
    if (record.type === "turn" && before.active === 0 && !step.told.some(({ extra }) => extra))
      game = {
        ...game,
        race: {
          ...game.race,
          foes: game.race.foes.map((foe) => (foe.out ? foe : { ...foe, library: foe.library - 1 })),
        },
      };
    game = judge(game);
    const { over } = game.race;
    // An attack of the ghost may have said it already.
    const said = step.told.some((each) => each.what === "over");
    if (over && over !== before.race?.over && !said) return { game, told: [...step.told, { what: "over", ...over }] };
    return { game, told: step.told };
  }

  /* ---- What is kept ---- */

  const MOST = 300, // races of a deck
    KEPT = 3; // games kept whole besides the best ones

  function hash(text) {
    let n = 5381;
    for (let i = 0; i < text.length; i++) n = (Math.imul(n, 33) ^ text.charCodeAt(i)) >>> 0;
    return n.toString(36);
  }
  const oracle = (def) => def.split(":")[0];
  // The list of a game, in the order it was shuffled from: [oracle id, copies, zone, name].
  const listOf = (game) =>
    (Game.swapped ? Game.swapped(game.list, game.swaps) : game.list).map(({ def, n, zone }) => [
      oracle(def),
      n,
      zone,
      game.defs[def].plain,
    ]);
  function countOf(list) {
    const cards = new Map();
    for (const [id, n, zone, name] of list) {
      if (zone === "sideboard") continue;
      const now = cards.get(id) || { name, n: 0 };
      cards.set(id, { name, n: now.n + n });
    }
    return cards;
  }
  // The same cards are the same version, whatever their order and their edition.
  const versionOf = (list) =>
    hash(
      [...countOf(list)]
        .map(([id, { n }]) => id + n)
        .sort()
        .join(),
    );

  // Races are compared with the ones played in the same way.
  const kindOf = ({ foes, life, ghost }) =>
    [foes, life, ghost && [ghost.level, ...ghost.off].join("-")].filter(Boolean).join(":");

  // The line of a race that ended, or null when there is nothing to record. The same race
  // won again after an undo has the same id and takes the place of the first line.
  function runOf(game, { when = Date.now() } = {}) {
    const { race, ghost } = game;
    if (!race?.over || race.late) return null;
    return {
      id: race.at.toString(36) + "-" + race.deal,
      when,
      ...race.over,
      foes: race.foes.length,
      life: race.life,
      seed: race.seed,
      format: formatOf(game),
      ...(ghost && { ghost: { level: ghost.level, off: ghost.off, seed: ghost.seed } }),
      list: listOf(game),
    };
  }
  // Dealt again without an end: from the second turn on it was given up.
  const left = (game) => running(game) && !game.race.late && game.turn > 1;

  const empty = () => ({ runs: [], lists: {} });
  // Returns the book with one more race, and the ids of the games worth keeping whole.
  function add(book, run) {
    const { list, ...line } = run,
      key = hash(JSON.stringify(list)),
      runs = [...book.runs.filter((each) => each.id !== run.id), { ...line, list: key, version: versionOf(list) }];
    const best = new Set(kinds(runs).map((kind) => read({ runs }, kind).best?.id));
    // The oldest go first, but never a record.
    while (runs.length > MOST)
      runs.splice(
        runs.findIndex((each) => !best.has(each.id)),
        1,
      );
    const lists = {};
    for (const each of runs) lists[each.list] = each.list === key ? list : book.lists[each.list];
    const keep = new Set([
      ...best,
      ...runs
        .filter((each) => each.result === "won")
        .slice(-KEPT)
        .map((each) => each.id),
    ]);
    return { book: { runs, lists }, keep: [...keep].filter(Boolean) };
  }
  // A race whose end was undone.
  const drop = (book, id) => ({ ...book, runs: book.runs.filter((run) => run.id !== id) });
  const kinds = (runs) => [...new Set(runs.map(kindOf))];

  // The numbers of the races of one kind, of one version of the deck or of all of them.
  function read(book, kind, version) {
    const runs = book.runs.filter((run) => kindOf(run) === kind && (!version || run.version === version)),
      won = runs.filter((run) => run.result === "won"),
      turns = {};
    for (const { turn } of won) turns[turn] = (turns[turn] || 0) + 1;
    return {
      won: won.length,
      lost: runs.filter((run) => run.result === "lost").length,
      gave: runs.filter((run) => run.result === "gave").length,
      // The first one to get there keeps the record.
      best: won.reduce((a, b) => (!a || b.turn < a.turn ? b : a), null),
      average: won.length ? won.reduce((n, run) => n + run.turn, 0) / won.length : null,
      turns,
      versions: [...new Set(runs.map((run) => run.version))],
    };
  }
  // What came in and what left between two lists.
  function changes(before, now) {
    const old = countOf(before),
      next = countOf(now),
      more = (a, b) =>
        [...a].map(([id, { name, n }]) => ({ name, n: n - (b.get(id)?.n || 0) })).filter((each) => each.n > 0);
    return { in: more(next, old), out: more(old, next) };
  }

  /* ---- The same opening again ---- */

  // The deck of now in the order of an older list, each new card in the place of one that
  // left. Shuffled with the seed of that race, it deals the same hand and the same draws, and
  // where a card that left would come, the one that took its place. `same` is false when the
  // number of cards changed, because then the shuffle is another one.
  function aligned(deck, list) {
    const pool = new Map(),
      slots = [];
    for (const { def, n, zone } of deck.list)
      if (zone === "library") pool.set(oracle(def), [...(pool.get(oracle(def)) || []), ...Array(n).fill(def)]);
    for (const [id, n, zone] of list)
      if (zone === "library") for (let i = 0; i < n; i++) slots.push(pool.get(id)?.shift() || null);
    const rest = [...pool.values()].flat(),
      same = rest.length === slots.filter((slot) => !slot).length,
      order = [...slots.map((slot) => slot || rest.shift()), ...rest].filter(Boolean),
      lines = [];
    for (const def of order) {
      const line = lines.at(-1);
      if (line?.def === def) line.n++;
      else lines.push({ def, n: 1, zone: "library" });
    }
    return { deck: { ...deck, list: [...deck.list.filter((line) => line.zone !== "library"), ...lines] }, same };
  }

  const mode = { actions, after };
  Game.extend?.(mode);
  return {
    mode,
    begin,
    strikeOf,
    able,
    ready,
    runOf,
    left,
    empty,
    add,
    drop,
    kinds,
    kindOf,
    read,
    changes,
    versionOf,
    listOf,
    aligned,
  };
});
