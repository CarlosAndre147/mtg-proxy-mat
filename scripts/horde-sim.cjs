"use strict";
/* How different the hordes of zombies are from one game to another, and how hard they are:
 *   node scripts/horde-sim.cjs [games] [--level normal] [--mood swarm] [--root folder] [--json]
 *
 * Hundreds of whole games are played by the rules of the table (src/play/horde.js), against
 * somebody who plays one land and what the mana pays for in each turn, keeps at home who is
 * needed to block, trades when it is worth it and has a few answers in the deck. It is no
 * great player, and always the same one: the numbers are to be compared with each other,
 * before and after a change to the cards or to the levels. `--root` measures another copy
 * of the site. */
const path = require("node:path");

const args = process.argv.slice(2),
  option = (name) => (args.includes("--" + name) ? args[args.indexOf("--" + name) + 1] : null);

// The deck of that person: what each card is, how many of them, for 60 and for 100 cards.
const CREATURES = [
  // cost, power and toughness, copies in 60, copies in 100, text
  [1, "2/1", 4, 3],
  [2, "2/2", 6, 6],
  [3, "3/3", 4, 5],
  [3, "2/2", 2, 3, "Flying"],
  [4, "4/4", 5, 7],
  [5, "5/5", 2, 3],
  [5, "4/4", 1, 2, "Flying"],
  [6, "6/6", 1, 4],
];
const SPELLS = [
  ["Kill", 2, 5, 7],
  ["Wipe", 4, 2, 4],
  ["Draw", 3, 4, 8],
  ["Rock", 2, 0, 10],
];

function table(root) {
  const from = (file) => require(path.resolve(root, file)),
    Cards = from("src/play/cards.js"),
    Game = from("src/play/game.js"),
    Horde = from("src/play/horde.js"),
    Abilities = from("src/play/abilities.js"),
    data = from("data/horde-zombies.json"),
    deck = Horde.deckOf("zombies", data);

  function deckOf(kind) {
    const at = kind === "commander" ? 3 : 2,
      cards = [],
      add = (name, type, qty, more = {}, section = "mainboard") => {
        const english = { oracle_id: "o-" + name, id: "p-" + name, name, type_line: type, oracle_text: "", ...more };
        if (qty) cards.push({ name, qty, section, english, prints: [english], printIndex: 0 });
      };
    for (const line of CREATURES) {
      const [power, toughness] = line[1].split("/");
      add(`${line[4] ? "Bird" : "Bear"} ${line[0]}`, "Creature — Bear", line[at], {
        power,
        toughness,
        cmc: line[0],
        oracle_text: line[4] || "",
      });
    }
    for (const line of SPELLS) add(line[0], line[0] === "Rock" ? "Artifact" : "Sorcery", line[at], { cmc: line[1] });
    add("Land", "Land", kind === "commander" ? 37 : 24);
    if (kind === "commander")
      add("Chief", "Legendary Creature — Bear", 1, { power: "4", toughness: "4", cmc: 4 }, "commander");
    const own = Cards.fromDeck({ cards });
    for (const { english } of cards) {
      const def = Object.values(own.defs).find((one) => one.plain === english.name);
      own.defs[def.key] = Abilities.mark(def, english);
    }
    return own;
  }

  // One game, from the first hand to the end. `mood` asks for hordes of one kind.
  function play(kind, level, seed, { mood, most = 60 } = {}) {
    let game = Game.start(deckOf(kind), { seed, options: { life: kind === "commander" ? 40 : 20 } });
    const act = (action) => (game = Game.apply(game, action).game),
      zones = () => game.seats[0].zones,
      life = () => game.seats[0].life,
      def = (id) => Game.defOf(game, game.cards[id]),
      size = (id) => (Horde.view.strength(game, id) || ["0", "0"]).map(Number),
      foes = () => game.seats[1].zones.battlefield.filter((id) => Horde.view.strength(game, id)),
      mine = () => zones().battlefield.filter((id) => Horde.view.strength(game, id));
    act({ type: "horde", do: "sit", deck, set: Horde.LEVELS[kind][level], ...(mood && { mood }) });
    act({ type: "keep" });
    const cards = game.seats[1].zones.library.map((id) => def(id)),
      hurt = [];

    function own() {
      const land = zones().hand.find((id) => def(id).plain === "Land");
      if (land) act({ type: "move", ids: [land], zone: "battlefield" });
      let mana = zones().battlefield.filter((id) => /^(Land|Rock)$/.test(def(id).plain)).length;
      for (;;) {
        const threat = Horde.threatOf(game),
          danger = threat.n >= life() * 0.5 || threat.creatures > mine().length + 4,
          can = [...zones().hand, ...zones().command].filter((id) => def(id).plain !== "Land" && def(id).cmc <= mana),
          named = (name) => can.find((id) => def(id).plain === name),
          bodies = can
            .filter((id) => Cards.has(def(id).faces[0].type, "Creature"))
            .sort((a, b) => def(b).cmc - def(a).cmc),
          target = foes().sort((a, b) => size(b)[0] - size(a)[0] || !!def(a).token - !!def(b).token)[0],
          kill = target && (size(target)[0] >= 4 || !def(target).token) && named("Kill"),
          id =
            (danger && named("Wipe")) ||
            kill ||
            (game.turn < 5 && named("Rock")) ||
            bodies[0] ||
            named("Draw") ||
            named("Rock");
        if (!id) return;
        const { plain, cmc } = def(id);
        mana -= cmc;
        if (plain === "Wipe" || plain === "Kill" || plain === "Draw") {
          act({ type: "move", ids: [id], zone: "stack" });
          if (plain === "Wipe") act({ type: "move", ids: [...mine(), ...foes()], zone: "graveyard" });
          if (plain === "Kill") act({ type: "move", ids: [target], zone: "graveyard" });
          if (plain === "Draw") act({ type: "draw", n: 2 });
          act({ type: "move", ids: [id], zone: "graveyard" });
        } else act({ type: "move", ids: [id], zone: "battlefield" });
        settle();
      }
    }
    // Who stays: as many as it takes not to lose more than a fifth of the life next turn.
    function attack() {
      if (!game.seats[1].zones.library.length) return;
      const able = mine()
          .filter((id) => Horde.ready(game, id) && !Game.sick(game, id))
          .sort((a, b) => size(b)[0] - size(a)[0]),
        waking = game.turn >= game.horde.set.prep,
        coming = foes().map((id) => size(id)[0]);
      if (waking) coming.push(2, 2);
      coming.sort((a, b) => b - a);
      let home = mine().length - able.length;
      while (able.length && coming.slice(home).reduce((sum, n) => sum + n, 0) > life() * 0.2) (able.pop(), home++);
      if (able.length) act({ type: "horde", do: "hit", ids: able, attack: true });
    }
    function block({ attackers, can }) {
      const blocks = {},
        busy = new Set(),
        order = [...attackers].sort((a, b) => size(b)[0] - size(a)[0]),
        free = (id) => can[id].filter((one) => !busy.has(one)),
        words = (id) => Horde.view.words(game, id),
        put = (id, by) => (by.forEach((one) => busy.add(one)), (blocks[id] = by));
      for (const id of order) {
        const by = free(id).sort((a, b) => size(a)[0] - size(b)[0]),
          [power, toughness] = size(id),
          deadly = words(id).includes("deathtouch"),
          two = words(id).includes("menace");
        if (two) {
          const pair = by.slice(-2);
          if (pair.length === 2 && size(pair[0])[0] + size(pair[1])[0] >= toughness && (power >= 3 || by.length > 2))
            put(id, pair);
          continue;
        }
        const wins = by.filter((one) => size(one)[0] >= toughness),
          safe = (deadly ? [] : wins).find((one) => size(one)[1] > power),
          wall = !deadly && by.find((one) => size(one)[1] > power),
          trade = wins.find((one) => size(one)[0] <= power + 1 || !def(id).token);
        if (safe || trade || wall) put(id, [safe || trade || wall]);
      }
      // Whoever is left stands in front of what would kill.
      for (const id of order) {
        if (blocks[id] || Horde.foresee(game, blocks).life < life() * 0.6) continue;
        const by = free(id).sort((a, b) => size(a)[0] - size(b)[0]),
          many = words(id).includes("menace") ? 2 : 1;
        if (by.length >= many) put(id, by.slice(0, many));
      }
      return blocks;
    }
    // Everything the horde does by itself, up to what the person has to do.
    function settle() {
      for (let step; (step = Horde.next(game));) {
        const { ask, action } = step;
        if (!ask) act(action);
        else if (ask.kind === "block") act({ ...action, blocks: block(ask) });
        else if (ask.kind === "damage") act(action);
        else
          act({
            type: "horde",
            do: "answer",
            ids: [...ask.ids]
              .sort((a, b) => (ask.kind === "discard" && def(a).plain === "Land" ? -1 : def(a).cmc - def(b).cmc))
              .slice(0, ask.n),
          });
      }
    }
    while (!Horde.outcome(game) && game.turn <= most) {
      own();
      if (Horde.outcome(game)) break;
      attack();
      settle();
      if (Horde.outcome(game)) break;
      const before = life();
      act(Horde.pass(game));
      settle();
      if (game.horde.turns) hurt.push(before - life());
    }
    return { out: Horde.outcome(game) || "none", turn: game.turn, life: life(), hurt, cards, mood: game.horde.mood };
  }
  return { Horde, play };
}

/* ---- What is told ---- */

const mean = (list) => list.reduce((sum, n) => sum + n, 0) / (list.length || 1),
  part = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0,
  countOf = (names) => names.reduce((map, name) => map.set(name, (map.get(name) || 0) + 1), new Map());
// The share of two hordes that is the same cards.
function alike(a, b) {
  let same = 0;
  for (const [name, n] of a) same += Math.min(n, b.get(name) || 0);
  return same / Math.max(1, Math.min(...[a, b].map((each) => [...each.values()].reduce((sum, n) => sum + n, 0))));
}
function tell(games) {
  const own = games.map(({ cards }) => countOf(cards.filter((one) => !one.token).map((one) => one.plain))),
    arts = games.map(({ cards }) => new Set(cards.filter((one) => one.token).map((one) => one.key)).size),
    pairs = own.flatMap((each, i) => (i ? [alike(each, own[i - 1])] : [])),
    lost = games.filter(({ out }) => out === "lost"),
    won = games.filter(({ out }) => out === "won"),
    turns = games.map(({ turn }) => turn),
    hurt = games.map((one) => mean(one.hurt));
  return {
    games: games.length,
    kinds: mean(own.map((each) => each.size)),
    tokens: mean(arts),
    alike: mean(pairs),
    lost: lost.length / games.length,
    lostAt: [0.1, 0.5, 0.9].map((p) =>
      part(
        lost.map((one) => one.turn),
        p,
      ),
    ),
    wonAt: [0.1, 0.5, 0.9].map((p) =>
      part(
        won.map((one) => one.turn),
        p,
      ),
    ),
    ends: [0.1, 0.5, 0.9].map((p) => part(turns, p)),
    first: Math.min(...lost.map((one) => one.turn), Infinity),
    hurt: [0.1, 0.5, 0.9].map((p) => part(hurt, p)),
    none: games.filter(({ out }) => out === "none").length,
  };
}

module.exports = { table, tell, alike, countOf };
if (require.main === module) {
  const many = Number(args.find((arg) => /^\d+$/.test(arg))) || 200,
    { Horde, play } = table(option("root") || path.resolve(__dirname, "..")),
    all = {};
  for (const [kind, levels] of Object.entries(Horde.LEVELS))
    for (const level of Object.keys(levels)) {
      if (option("level") && option("level") !== level) continue;
      if (option("kind") && option("kind") !== kind) continue;
      const games = Array.from({ length: many }, (_, i) => play(kind, level, i + 1, { mood: option("mood") })),
        it = (all[`${kind} ${level}`] = tell(games)),
        n = (value) => value.toFixed(1);
      if (args.includes("--json")) continue;
      console.log(
        `${kind} ${level}`.padEnd(19),
        `kinds ${n(it.kinds)}  alike ${(it.alike * 100).toFixed(0)}%  lost ${(it.lost * 100).toFixed(0)}%`,
        ` at ${it.lostAt.join("/")}  won at ${it.wonAt.join("/")}  hurt ${it.hurt.map(n).join("/")}  first ${it.first}${it.none ? "  none " + it.none : ""}`,
      );
      const moods = [...new Set(games.map((game) => game.mood).filter(Boolean))];
      if (moods.length > 1)
        for (const name of moods.sort()) {
          const some = tell(games.filter((game) => game.mood === name));
          console.log(
            `  ${name.padEnd(10)} ${String(some.games).padStart(4)}  lost ${(some.lost * 100).toFixed(0)}% at ${some.lostAt.join("/")}  won at ${some.wonAt.join("/")}  hurt ${some.hurt.map(n).join("/")}  first ${some.first}`,
          );
        }
    }
  if (args.includes("--json")) console.log(JSON.stringify(all, null, 1));
}
