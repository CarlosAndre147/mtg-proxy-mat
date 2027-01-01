// The horde playing by itself: its turn step by step, the combat, the answers of the person,
// the end of the game, and that it can all be undone, saved and played again the same.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, Record, DECK, entry, read, table, run, names } = require("./helpers/horde-table.cjs"),
  Random = require("../src/play/random.js");

const act = (it, step) => it.do({ type: "horde", ...step }),
  bear = (name = "Bear", pt = "2/2", text, type = "Creature — Bear") => entry(name, type, pt, text),
  life = (it) => it.game.seats[0].life,
  zones = (it) => it.game.seats[1].zones,
  wakes = (scene) => {
    const it = table(scene);
    act(it, { do: "wake" });
    return it;
  };
const deck = () =>
  read([entry("Forest", "Basic Land — Forest"), ...Array.from({ length: 40 }, (_, i) => bear("Bear " + i))]);
function game(set, seed = 3) {
  const it = Record.start(deck(), { seed });
  it.do({ type: "horde", do: "sit", deck: DECK, set: { ...Horde.LEVELS.plain.original, ...set } });
  it.do({ type: "keep" });
  return it;
}

test("it sits with the size that was asked for, and about the share of tokens", () => {
  for (const [set, cards, tokens] of [
    [{}, 100, 60],
    [{ cards: 60 }, 60, 36],
    [{ cards: 75, share: 0.8 }, 75, 60],
    [{ cards: 150 }, 150, 90],
  ])
    for (const seed of [1, 2, 3, 4]) {
      const it = game(set, seed),
        all = zones(it).library,
        many = all.filter((id) => Game.defOf(it.game, it.game.cards[id]).token).length;
      assert.equal(all.length, cards);
      assert.ok(Math.abs(many - tokens) <= cards * 0.12, `${many} tokens, not about ${tokens}`);
      assert.deepEqual(Game.problems(it.game), []);
      assert.equal(it.game.seats[0].zones.hand.length, 7, "the hand of the person stays");
    }
});

test("the person has the turns to prepare, and then they alternate", () => {
  const it = game({ prep: 3 }),
    turns = [];
  it.do({ type: "life", to: 500 });
  while (it.game.horde.turns < 2) {
    const action = Horde.pass(it.game);
    turns.push(action.do || it.game.turn + 1);
    it.do(action);
    run(it, true);
  }
  assert.deepEqual(turns, [2, 3, "wake", "wake"], "its turn ends in the next one of the person");
  assert.equal(it.game.turn, 5);
  assert.equal(it.game.horde.on, false);
});

test("it reveals until a card that is not a token, one step for each", () => {
  const it = wakes({ library: ["Zombie", "Zombie Giant", "Zombie", "Vengeful Dead", "Zombie"] }),
    done = [];
  run(it, true, ({ action }) => (done.push(action.do), action.do === "attack"));
  assert.deepEqual(done, ["reveal", "reveal", "reveal", "reveal", "resolve", "attack"]);
  assert.deepEqual(names(it, 1, "battlefield"), ["Vengeful Dead", "Zombie", "Zombie", "Zombie Giant"]);
  assert.equal(it.game.spells, 1);
});

test("on the hardest level it plays two cards in a turn", () => {
  const it = wakes({ library: ["Vengeful Dead", "Zombie", "Black Cat", "Zombie"], set: { plays: 2 } });
  run(it, true, ({ action }) => action.do === "attack");
  assert.deepEqual(names(it, 1, "battlefield"), ["Black Cat", "Vengeful Dead", "Zombie"]);
});

test("a horde that grows shows one card in its first turns, then two", () => {
  const it = table({ library: Array(12).fill("Zombie"), life: 500, set: { grow: 2 } }),
    came = [],
    // How soon changes a little in each game.
    { grow } = it.game.horde;
  for (let i = 0; i < 5; i++) {
    const before = zones(it).library.length;
    it.do(Horde.pass(it.game));
    run(it, true);
    came.push(before - zones(it).library.length);
  }
  assert.ok(grow >= 1 && grow <= 3);
  assert.deepEqual(
    came,
    came.map((_, turn) => 1 + Math.floor(turn / grow)),
  );
});

test("the heaviest cards are as many as the level says, and come late", () => {
  const weights = new Map(DECK.list.map(({ def, weight }) => [def, weight]));
  for (const [kind, levels] of Object.entries(Horde.LEVELS))
    for (const [name, set] of Object.entries(levels))
      for (let seed = 1; seed <= 5; seed++) {
        const it = game(set, seed),
          all = zones(it).library.map((id) => weights.get(it.game.cards[id].def));
        assert.equal(all.length, set.cards, kind + name);
        assert.equal(all.filter((weight) => weight > 2).length, set.bosses, kind + name);
        assert.ok(!all.slice(0, set.calm).some((weight) => weight > 2));
        if (set.weight === 1) assert.ok(all.every((weight) => weight !== 2));
      }
  const commander = entry("Chief", "Legendary Creature — Elf", "3/3");
  commander.section = "commander";
  const it = Record.start(read([commander, bear()]), { seed: 1 });
  it.do({ type: "horde", do: "sit", deck: DECK });
  assert.equal(zones(it).library.length, Horde.LEVELS.commander.normal.cards, "with a commander it is stronger");
});

test("the person can answer a spell before it resolves", () => {
  const it = wakes({ library: ["Vengeful Dead"], only: true });
  run(it, {}, ({ action }) => action.do === "resolve");
  it.do({ type: "move", ids: it.ids.library, zone: "graveyard" });
  run(it, true);
  assert.deepEqual([zones(it).battlefield, zones(it).graveyard.length], [[], 1]);
});

test("everything attacks but what is tapped, held or not a creature, and it is tapped", () => {
  const it = table({ field: ["Zombie", "Zombie", "Zombie", "Zombie", "Liliana's Mastery"], only: true }),
    [one, two, three, four] = it.ids.field;
  it.do({ type: "tap", ids: [one, two], on: true });
  it.do({ type: "count", ids: [two], kind: "stun" });
  act(it, { do: "hold", ids: [four] });
  act(it, { do: "wake" });
  const { ask } = run(it);
  assert.deepEqual(ask.attackers, [one, three], "it untaps, but the stunned one");
  assert.ok(ask.attackers.every((id) => it.game.cards[id].tapped));
  assert.equal(it.game.cards[four].tapped, false);
  // Something keeps one of them from attacking after all.
  act(it, { do: "hold", ids: [one] });
  assert.deepEqual(Horde.next(it.game).ask.attackers, [three]);
  act(it, { do: "hold", ids: [four], on: false });
  run(it, true);
  assert.equal(life(it), 17);
});

test("the blocks lead to what was foreseen, and it is applied", () => {
  const it = wakes({
      field: ["Zombie Giant", "Zombie", "Zombie"],
      mine: [bear("A", "2/2"), bear("B", "3/3")],
      only: true,
    }),
    [giant, one, two] = it.ids.field,
    [a, b] = it.ids.mine;
  run(it);
  const blocks = { [giant]: [a], [one]: [b] },
    seen = Horde.foresee(it.game, blocks);
  assert.deepEqual([seen.life, [...seen.dies].sort()], [2, [a, one].sort()]);
  act(it, { do: "block", blocks });
  const { ask, action } = Horde.next(it.game);
  assert.deepEqual(ask, { kind: "damage", result: seen });
  it.do(action);
  assert.deepEqual([life(it), it.game.seats[0].zones.graveyard, zones(it).battlefield], [18, [a], [giant, two]]);
});

test("the person can change the result by hand", () => {
  const it = wakes({ field: ["Zombie Giant"], mine: [bear()], only: true });
  run(it);
  act(it, { do: "block", blocks: {} });
  act(it, { do: "damage", result: { life: 1, dies: [...it.ids.mine, ...it.ids.field] } });
  assert.deepEqual([life(it), zones(it).battlefield, it.game.seats[0].zones.graveyard], [19, [], it.ids.mine]);
});

test("what the person does in the middle of a combat counts", () => {
  const scene = { field: ["Zombie Giant", "Zombie"], mine: [bear()], only: true };
  // Kills one of the attackers.
  const kill = wakes(scene);
  run(kill);
  kill.do({ type: "move", ids: [kill.ids.field[0]], zone: "graveyard" });
  assert.deepEqual(Horde.next(kill.game).ask.attackers, [kill.ids.field[1]]);
  // Sacrifices who blocked: the one that was blocked stays so.
  const gone = wakes(scene);
  run(gone);
  act(gone, { do: "block", blocks: { [gone.ids.field[0]]: gone.ids.mine } });
  gone.do({ type: "move", ids: gone.ids.mine, zone: "graveyard" });
  assert.equal(Horde.next(gone.game).ask.result.life, 2);
  // Makes it larger after the block.
  const pump = wakes(scene);
  run(pump);
  act(pump, { do: "block", blocks: { [pump.ids.field[0]]: pump.ids.mine } });
  pump.do({ type: "strength", ids: pump.ids.mine, until: [4, 4] });
  assert.deepEqual(Horde.next(pump.game).ask.result.dies, [pump.ids.field[0]]);
  // Takes all of them away: nothing to stop and nothing to take.
  const none = wakes(scene);
  run(none);
  none.do({ type: "move", ids: none.ids.field, zone: "exile" });
  assert.equal(Horde.next(none.game), null);
  assert.equal(Horde.outcome(none.game), "won");
});

test("a number nobody knows is asked for before the damage", () => {
  const it = wakes({ field: ["Zombie"], mine: [bear("Goyf", "*/1+*")], only: true });
  run(it);
  act(it, { do: "block", blocks: { [it.ids.field[0]]: it.ids.mine } });
  const { ask, action } = Horde.next(it.game);
  assert.deepEqual(
    [ask.kind, ask.unknown.map(({ which }) => which), action],
    ["number", ["power", "toughness"], undefined],
  );
  it.do({ type: "strength", ids: it.ids.mine, pt: [4, 5] });
  assert.deepEqual(Horde.next(it.game).ask.result.dies, it.ids.field);
});

test("damage takes cards from its library, and its tokens are nowhere else", () => {
  const it = table({
    library: ["Zombie", "Black Cat", "Zombie Giant", "Zombie"],
    mine: [bear("A", "3/3"), bear("B", "1/1", "Vigilance, lifelink")],
  });
  const had = zones(it).library.length,
    told = act(it, { do: "hit", ids: it.ids.mine });
  assert.deepEqual(
    [had - zones(it).library.length, names(it, 1, "graveyard"), it.game.horde.dealt],
    [4, ["Black Cat"], 4],
  );
  assert.equal(told.filter((line) => line.what === "gone").length, 3);
  assert.deepEqual([life(it), ...it.ids.mine.map((id) => it.game.cards[id].tapped)], [21, true, false]);
  assert.deepEqual(Game.problems(it.game), []);
  act(it, { do: "hit", n: 500 });
  assert.equal(zones(it).library.length, 0);
  // Back in the hand it is no longer a token; a card is played again.
  const back = table({ field: ["Zombie", "Vengeful Dead"], only: true });
  back.do({ type: "move", ids: back.ids.field, zone: "hand", seat: 1 });
  assert.deepEqual(names(back, 1, "hand"), ["Vengeful Dead"]);
  assert.equal(Horde.outcome(back.game), null);
  act(back, { do: "wake" });
  run(back, true, ({ action }) => action.do === "attack");
  assert.deepEqual(names(back, 1, "battlefield"), ["Vengeful Dead"]);
});

test("a creature that is tapped does not attack again", () => {
  const it = table({ library: ["Zombie"], mine: [bear("A", "3/3"), entry("Rock", "Artifact")] }),
    [bearId, rock] = it.ids.mine;
  assert.deepEqual([Horde.ready(it.game, bearId), Horde.ready(it.game, rock)], [true, false]);
  act(it, { do: "hit", ids: [bearId] });
  const left = zones(it).library.length;
  assert.equal(Horde.ready(it.game, bearId), false);
  act(it, { do: "hit", ids: [bearId] });
  assert.equal(zones(it).library.length, left);
  it.do({ type: "tap", ids: [bearId], on: false });
  assert.equal(Horde.ready(it.game, bearId), true);
});

test("the person wins when nothing is left of it, and loses without life or with ten poison", () => {
  const it = table({ field: ["Maalfeld Twins", "Liliana's Mastery"], library: ["Zombie"], only: true });
  act(it, { do: "hit", n: 1 });
  assert.equal(Horde.outcome(it.game), null);
  it.do({ type: "move", ids: [it.ids.field[0]], zone: "graveyard" });
  assert.equal(Horde.outcome(it.game), null, "two more are coming");
  run(it);
  assert.equal(names(it, 1, "battlefield").filter((name) => name === "Zombie").length, 2);
  it.do({ type: "move", ids: zones(it).battlefield.slice(1), zone: "graveyard" });
  assert.equal(Horde.outcome(it.game), "won", "an enchantment is not a creature");
  assert.equal(Horde.next(it.game), null);
  it.undo();
  assert.equal(Horde.outcome(it.game), null);

  const lost = wakes({ field: ["Zombie Giant", "Zombie Giant"], life: 10, library: ["Black Cat"], only: true });
  lost.do({ type: "horde", do: "hold", ids: lost.ids.library });
  run(lost, { block: true, damage: true });
  assert.deepEqual([life(lost), Horde.outcome(lost.game), Horde.next(lost.game)], [0, "lost", null]);
  const poison = table({ field: ["Zombie"] });
  poison.do({ type: "player", kind: "poison", by: 10 });
  assert.equal(Horde.outcome(poison.game), "lost");
  poison.undo();
  const [told] = poison.do({ type: "player", kind: "poison", by: 9, seat: 1 });
  assert.deepEqual([told.seat, Horde.outcome(poison.game)], [1, null]);
  poison.do({ type: "proliferate", rivals: true });
  assert.equal(Horde.outcome(poison.game), "won");
});

test("its whole turn goes back in one move, or one step at a time", () => {
  const it = game({ prep: 1 }, 11),
    before = JSON.stringify(it.game);
  it.do(Horde.pass(it.game));
  const states = [before, JSON.stringify(it.game)];
  for (let step; (step = Horde.next(it.game));) {
    it.do(step.action);
    states.push(JSON.stringify(it.game));
  }
  assert.ok(states.length > 5);
  const start = Horde.turnStart(it);
  assert.equal(start, 2, "after it sat and the hand was kept");
  for (let i = states.length - 2; i >= 0; i--) assert.equal(JSON.stringify(it.undo()), states[i]);
  assert.equal(it.at, start);
  for (let i = 1; i < states.length; i++) assert.equal(JSON.stringify(it.redo()), states[i]);
  it.goTo(start);
  // Played again from there, the luck is the same.
  it.do(Horde.pass(it.game));
  run(it, true);
  assert.equal(JSON.stringify(it.game), states.at(-1));
});

test("starting again shuffles another horde of the same size, and leaving takes it away", () => {
  const it = game({ cards: 60, prep: 1 });
  it.do(Horde.pass(it.game));
  run(it, true);
  const old = zones(it).library.join();
  it.do({ type: "restart" });
  assert.deepEqual(
    [zones(it).library.length, it.game.horde.turns, it.game.horde.queue, it.game.step],
    [60, 0, [], "opening"],
  );
  assert.notEqual(zones(it).library.join(), old);
  assert.deepEqual(Game.problems(it.game), []);
  act(it, { do: "leave" });
  assert.deepEqual([it.game.seats.length, it.game.horde], [1, null]);
  assert.deepEqual(Game.problems(it.game), []);
  it.do({ type: "keep" });
  assert.deepEqual(Horde.pass(it.game), { type: "turn" });
});

test("the turns of the preparation are only of the person, and a game with the sideboard changed has a new horde", () => {
  const it = game({ cards: 60, prep: 4 }),
    { hand } = it.game.seats[0].zones;
  it.do({ type: "turn" });
  assert.deepEqual([it.game.active, it.game.turn, it.game.seats[0].zones.hand.length], [0, 2, hand.length + 1]);
  assert.deepEqual([zones(it).library.length, zones(it).hand.length], [60, 0]);
  it.do({ type: "swap", swaps: {} });
  assert.deepEqual([zones(it).library.length, it.game.horde.turns, it.game.step], [60, 0, "opening"]);
  assert.deepEqual(Game.problems(it.game), []);
});

test("a creature of the horde that the person took fights for the person", () => {
  const it = table({ field: ["Undead Warchief", "Zombie Giant"], only: true }),
    [, giant] = it.ids.field;
  it.do({ type: "move", ids: [giant], zone: "battlefield", seat: 0 });
  assert.deepEqual(Horde.strengthOf(it.game, it.game.cards[giant]), ["5", "5"], "without the Warchief of the others");
  act(it, { do: "wake" });
  const { ask } = run(it);
  assert.deepEqual(ask.can, { [it.ids.field[0]]: [giant] });
});

test("what it would attack with is known beforehand", () => {
  const it = table({ field: ["Undead Warchief", "Zombie", "Liliana's Mastery"] });
  it.do({ type: "tap", ids: it.ids.field, on: true });
  const { creatures, n } = Horde.threatOf(it.game);
  assert.deepEqual([creatures, n], [2, 4 + 5]);
});

test("a step that is not its turn is refused", () => {
  const it = table({ field: ["Zombie"] });
  assert.throws(() => act(it, { do: "attack" }), /does not do that now/);
  assert.throws(() => act(it, { do: "answer" }), /Nothing was asked/);
  assert.throws(() => act(it, { do: "dance" }), /does not do that now/);
});

/* ---- Whole games, with anything happening in the middle ---- */

test("whole games end, no card is lost or made twice, and saved they are the same", () => {
  const ends = {};
  for (let seed = 1; seed <= 24; seed++) {
    let luck = seed;
    const pick = (n) => {
      const [at, after] = Random.below(n, luck);
      luck = after;
      return at;
    };
    const it = game({ prep: 1 + pick(3), cards: 60, plays: 1 + pick(2) }, seed),
      own = Object.values(it.game.cards).filter((card) => card.seat === 0).length,
      cards = Object.values(it.game.cards).filter((card) => card.seat === 1 && !it.game.defs[card.def].token).length;
    it.do({ type: "options", set: { untap: true } });
    it.do({ type: "life", to: 200 });
    const meddle = () => {
      const everyone = it.game.seats.flatMap(({ zones }) => zones.battlefield),
        some = everyone.length ? [everyone[pick(everyone.length)]] : [],
        [hand] = it.game.seats[0].zones.hand;
      const acts = [
        () => ({ type: "move", ids: some, zone: ["graveyard", "exile", "hand", "library"][pick(4)] }),
        () => ({ type: "tap", ids: some }),
        () => ({ type: "count", ids: some, kind: ["+1/+1", "-1/-1", "stun"][pick(3)] }),
        () => ({ type: "strength", ids: some, until: [-1, -1] }),
        () => ({ type: "down", ids: some }),
        () => ({ type: "horde", do: "hold", ids: some, on: !!pick(2) }),
        () => ({ type: "horde", do: "hit", n: pick(4) }),
        () => hand && { type: "move", ids: [hand], zone: "battlefield" },
        () => ({ type: "create", of: some[0] || hand, n: 1 }),
        () => ({ type: "untap" }),
      ];
      const action = acts[pick(acts.length)]();
      if (action) it.do(action);
    };
    for (let i = 0; i < 1500 && !Horde.outcome(it.game); i++) {
      if (!pick(3)) meddle();
      const step = Horde.next(it.game);
      if (!step) it.do(Horde.pass(it.game));
      else if (step.ask && !step.action && step.ask.kind !== "number")
        act(it, { do: "answer", ids: step.ask.ids.slice(0, step.ask.n) });
      else if (step.ask?.kind === "block")
        act(it, {
          do: "block",
          blocks: Object.fromEntries(Object.entries(step.ask.can).map(([id, by]) => [id, by.slice(0, pick(3))])),
        });
      else it.do(step.action);
      assert.deepEqual(Game.problems(it.game), [], JSON.stringify(step));
      const now = Object.values(it.game.cards);
      assert.equal(now.filter((card) => card.seat === 0 && !card.token).length, own);
      assert.equal(now.filter((card) => card.seat === 1 && !it.game.defs[card.def].token && !card.token).length, cards);
    }
    const end = Horde.outcome(it.game);
    ends[end] = (ends[end] || 0) + 1;
    const last = JSON.stringify(it.game),
      again = Record.open(JSON.parse(JSON.stringify(it.save())));
    assert.equal(again.length, it.length, "opened from its records");
    again.goTo(0);
    again.goTo(again.length);
    assert.equal(JSON.stringify(again.game), last);
  }
  assert.equal(ends.null, undefined, JSON.stringify(ends));
});

test("an attack leaves the person in the second main, and one undo takes it all back", () => {
  const it = table({ library: ["Zombie", "Zombie"], mine: [bear("A", "2/2")] }),
    [bearId] = it.ids.mine;
  act(it, { do: "hit", ids: [bearId], attack: true });
  assert.equal(it.game.phase, "second");
  it.undo();
  assert.deepEqual([it.game.phase, it.game.cards[bearId].tapped, zones(it).library.length > 0], ["main", false, true]);
  // Damage written by hand is no attack.
  act(it, { do: "hit", n: 1 });
  assert.equal(it.game.phase, "main");
});
