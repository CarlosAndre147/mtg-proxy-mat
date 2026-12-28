// What each card of the zombies does, against its Oracle text, one test for each card.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, CARDS, DECK, entry, table, run, names, strength } = require("./helpers/horde-table.cjs"),
  { RULES, HORDES } = require("../src/play/horde-cards.js");

const act = (it, step) => it.do({ type: "horde", ...step }),
  life = (it) => it.game.seats[0].life,
  field = (it) => names(it, 1, "battlefield"),
  many = (it, name) => field(it).filter((each) => each === name).length,
  bear = (name = "Bear", pt = "2/2", text, type = "Creature — Bear") => entry(name, type, pt, text),
  // Its turn until the attack, with these cards on top of the library.
  upTo = (it, kind = "block") => run(it, {}, ({ ask, action }) => (ask?.kind || action.do) === kind),
  wakes = (scene) => {
    const it = table(scene);
    act(it, { do: "wake" });
    return it;
  },
  // Only these cards come: the library ends with them.
  plays = (library, scene = {}) => {
    const it = wakes({ library, only: true, ...scene });
    upTo(it, "attack");
    return it;
  },
  // What dies, sent there by the person or by anything else.
  kill = (it, ...ids) => it.do({ type: "move", ids, zone: "graveyard" });
const tested = new Set();
const card = (name, run) => {
  tested.add(name);
  test(name, run);
};

card("Undead Warchief", () => {
  const it = table({ field: ["Undead Warchief", "Zombie", "Grave Titan"] }),
    [chief, zombie, titan] = it.ids.field;
  assert.deepEqual([strength(it, chief), strength(it, zombie), strength(it, titan)], ["3/2", "4/3", "6/6"]);
  kill(it, chief);
  assert.equal(strength(it, zombie), "2/2");
});
card("Death Baron", () => {
  const it = table({ field: ["Death Baron", "Zombie"] }),
    [baron, zombie] = it.ids.field;
  assert.deepEqual([strength(it, baron), strength(it, zombie)], ["2/2", "3/3"]);
  assert.ok(Horde.view.words(it.game, zombie).includes("deathtouch"));
  assert.ok(!Horde.view.words(it.game, baron).includes("deathtouch"));
});
card("Diregraf Captain", () => {
  const it = table({
      mine: [bear("Ghoul", "2/2", "", "Creature — Zombie")],
      field: ["Diregraf Captain", "Zombie", "Zombie", "Grave Titan"],
    }),
    [captain, one, two, titan] = it.ids.field;
  assert.deepEqual([strength(it, captain), strength(it, one)], ["2/2", "3/3"]);
  assert.ok(Horde.view.words(it.game, captain).includes("deathtouch"));
  kill(it, one, two, titan);
  run(it);
  assert.equal(life(it), 18, "the Titan is a Giant");
  kill(it, it.ids.mine[0], captain);
  run(it);
  assert.equal(life(it), 18, "not for itself nor for a Zombie of the person");
});
card("Liliana's Mastery", () => {
  const it = plays(["Liliana's Mastery"]);
  assert.deepEqual(field(it), ["Liliana's Mastery", "Zombie", "Zombie"]);
  assert.equal(strength(it, it.game.seats[1].zones.battlefield[1]), "3/3");
});
card("Soulless One", () => {
  const it = table({
    field: ["Soulless One", "Zombie"],
    buried: ["Headless Rider", "Grave Titan", "Moan of the Unhallowed"],
    mine: [bear("Ghoul", "2/2", "", "Creature — Zombie"), bear("Corpse", "1/1", "", "Creature — Zombie")],
  });
  assert.equal(strength(it, it.ids.field[0]), "5/5", "4 on the battlefield and 1 in a graveyard");
  kill(it, it.ids.mine[0]);
  assert.equal(strength(it, it.ids.field[0]), "5/5", "the graveyard of the person counts too");
  it.do({ type: "count", ids: [it.ids.field[0]], kind: "+1/+1" });
  assert.equal(strength(it, it.ids.field[0]), "6/6");
});
card("Diregraf Colossus", () => {
  const it = plays(["Diregraf Colossus"], { buried: ["Headless Rider", "Black Cat", "Grave Titan"] }),
    [id] = it.game.seats[1].zones.battlefield;
  assert.equal(strength(it, id), "4/4");
  assert.equal(field(it).length, 1, "it does not see itself being cast");
  const more = wakes({ field: ["Diregraf Colossus"], library: ["Zombie", "Vengeful Dead"], only: true });
  run(more, {}, ({ action }) => action?.do === "resolve");
  assert.deepEqual(field(more), ["Diregraf Colossus", "Zombie", "Zombie"], "the token comes before the spell resolves");
  assert.equal(more.game.cards[more.game.seats[1].zones.battlefield.at(-1)].tapped, true);
  const none = plays(["Moan of the Unhallowed"], { field: ["Diregraf Colossus"] });
  assert.equal(many(none, "Zombie"), 4, "two, and two again from the graveyard, and none from the Colossus");
});
card("Champion of the Perished", () => {
  const it = plays(["Zombie", "Zombie", "Grave Titan"], { field: ["Champion of the Perished"] });
  assert.equal(strength(it, it.ids.field[0]), "5/5", "two that came, and the two of the Titan, which is no Zombie");
});
card("Noosegraf Mob", () => {
  const it = plays(["Noosegraf Mob"]),
    [mob] = it.game.seats[1].zones.battlefield;
  assert.equal(strength(it, mob), "5/5");
  const cast = plays(["Vengeful Dead"], { field: ["Noosegraf Mob"] });
  assert.equal(many(cast, "Zombie"), 0, "without counters it makes nothing");
  // Any player: the person casts something in their turn.
  const own = table({ hand: [bear(), entry("Woods", "Land")], field: ["Noosegraf Mob"] }),
    [id] = own.ids.field;
  own.do({ type: "count", ids: [id], kind: "+1/+1", by: 5 });
  own.do({ type: "move", ids: [own.ids.hand[0]], zone: "battlefield" });
  run(own);
  assert.deepEqual([strength(own, id), many(own, "Zombie")], ["4/4", 1]);
  own.do({ type: "move", ids: [own.ids.hand[1]], zone: "battlefield" });
  run(own);
  assert.equal(many(own, "Zombie"), 1, "a land is not cast");
});
card("Infectious Horror", () => {
  const it = wakes({ field: ["Infectious Horror", "Infectious Horror"], only: true });
  upTo(it);
  assert.equal(life(it), 16);
});
card("Geralf's Messenger", () => {
  const it = plays(["Geralf's Messenger"]),
    [id] = it.game.seats[1].zones.battlefield;
  assert.deepEqual([life(it), it.game.cards[id].tapped], [18, true]);
  run(it, true);
  kill(it, id);
  run(it);
  assert.deepEqual([life(it), strength(it, id), it.game.cards[id].tapped], [16, "4/3", true]);
  kill(it, id);
  run(it);
  assert.deepEqual([life(it), field(it)], [16, []], "only once");
});
card("Vengeful Dead", () => {
  const it = table({
    field: ["Vengeful Dead", "Zombie", "Zombie", "Grave Titan"],
    mine: [bear("Ghoul", "2/2", "", "Creature — Zombie"), bear()],
  });
  kill(it, ...it.ids.field, ...it.ids.mine);
  run(it);
  assert.equal(life(it), 20 - 4, "itself, two tokens and the Zombie of the person");
});
card("Headless Rider", () => {
  const it = table({ field: ["Headless Rider", "Black Cat", "Zombie", "Grave Titan"] });
  kill(it, ...it.ids.field);
  run(it);
  assert.deepEqual(field(it), ["Zombie", "Zombie"], "itself and the Cat");
});
card("Maalfeld Twins", () => {
  const it = table({ field: ["Maalfeld Twins"] });
  kill(it, it.ids.field[0]);
  run(it);
  assert.deepEqual(field(it), ["Zombie", "Zombie"]);
});
card("Gurmag Angler", () => {
  const it = plays(["Gurmag Angler"], { buried: ["Black Cat"] });
  assert.equal(strength(it, it.game.seats[1].zones.battlefield[0]), "5/5");
  assert.deepEqual(names(it, 1, "graveyard"), ["Black Cat"], "nothing is exiled to pay for it");
});
card("Grave Titan", () => {
  const it = plays(["Grave Titan"]);
  assert.equal(many(it, "Zombie"), 2);
  upTo(it);
  assert.equal(many(it, "Zombie"), 4);
  assert.equal(it.game.horde.combat.attackers.length, 3, "the two of the attack stay behind");
  assert.ok(Horde.view.words(it.game, it.game.horde.combat.attackers[0]).includes("deathtouch"));
});
card("Liliana's Reaver", () => {
  const scene = { field: ["Liliana's Reaver"], hand: [bear("A"), bear("B")], only: true },
    it = wakes(scene);
  const { ask } = run(it, { block: true, damage: true });
  assert.deepEqual([ask.kind, ask.n, ask.ids], ["discard", 1, it.ids.hand]);
  act(it, { do: "answer", ids: [it.ids.hand[1]] });
  assert.deepEqual([names(it, 0, "graveyard"), many(it, "Zombie"), life(it)], [["B"], 1, 16]);
  assert.equal(it.game.cards[it.game.seats[1].zones.battlefield[1]].tapped, true);
  const empty = wakes({ ...scene, hand: [] });
  run(empty, { block: true, damage: true });
  assert.equal(many(empty, "Zombie"), 1, "with an empty hand the token comes all the same");
  const stopped = wakes({ ...scene, mine: [bear()] });
  run(stopped, { block: () => ({ [stopped.ids.field[0]]: stopped.ids.mine }), damage: true });
  assert.equal(many(stopped, "Zombie"), 0);
});
card("Ghoulraiser", () => {
  const it = wakes({
    library: ["Ghoulraiser"],
    buried: ["Black Cat", "Grave Titan", "Moan of the Unhallowed"],
    only: true,
  });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual(names(it, 1, "hand"), ["Black Cat"]);
  upTo(it, "attack");
  assert.ok(field(it).includes("Black Cat"), "and then it plays what is in its hand");
});
card("Fleshbag Marauder", () => {
  const it = wakes({ library: ["Fleshbag Marauder"], mine: [bear("A"), bear("B")], only: true });
  const { ask } = run(it);
  assert.deepEqual([ask.kind, ask.n, ask.ids, ask.name], ["sacrifice", 1, it.ids.mine, "Fleshbag Marauder"]);
  act(it, { do: "answer", ids: [it.ids.mine[0]] });
  assert.deepEqual([names(it, 0, "graveyard"), names(it, 1, "graveyard")], [["A"], ["Fleshbag Marauder"]]);
  assert.deepEqual(
    plays(["Fleshbag Marauder"]).game.seats[1].zones.battlefield,
    [],
    "with nobody on the other side too",
  );
});
card("Black Cat", () => {
  const it = table({ field: ["Black Cat"], hand: [bear("A"), bear("B"), bear("C")] });
  kill(it, it.ids.field[0]);
  run(it);
  assert.deepEqual([names(it, 0, "hand").length, names(it, 0, "graveyard").length], [2, 1]);
  const empty = table({ field: ["Black Cat"] });
  kill(empty, empty.ids.field[0]);
  run(empty);
  assert.deepEqual(Game.problems(empty.game), []);
});
card("Gray Merchant of Asphodel", () => {
  const it = plays(["Gray Merchant of Asphodel"], { field: ["Vengeful Dead", "Zombie", "Geralf's Messenger"] });
  assert.equal(life(it), 20 - (2 + 1 + 3), "its own symbols count");
});
card("Skinrender", () => {
  const it = plays(["Skinrender"], { mine: [bear("A", "2/3"), entry("Relic", "Artifact")] });
  assert.deepEqual(names(it, 0, "graveyard"), ["A"]);
  const large = plays(["Skinrender"], { mine: [bear("A", "5/5")] });
  assert.equal(Game.strengthOf(large.game, large.game.cards[large.ids.mine[0]]).join("/"), "2/2");
  const safe = plays(["Skinrender"], {
    mine: [bear("A", "1/1", "Hexproof"), bear("B", "1/1", "Protection from black")],
  });
  assert.deepEqual(field(safe), [], "with nobody else to point at, it points at itself");
  assert.equal(names(safe, 0, "battlefield").length, 2);
  const star = plays(["Skinrender"], { mine: [bear("A", "*/*")] });
  assert.equal(names(star, 0, "battlefield").length, 1, "nobody knows whether it dies");
});
card("Two-Headed Zombie", () => {
  const it = wakes({ field: ["Two-Headed Zombie"], mine: [bear()], only: true }),
    { ask } = upTo(it);
  assert.deepEqual(ask.can, { [it.ids.field[0]]: [] });
});
card("Carrion Screecher", () => {
  const it = wakes({ field: ["Carrion Screecher"], mine: [bear(), bear("Bird", "1/1", "Flying")], only: true }),
    { ask } = upTo(it);
  assert.deepEqual(ask.can, { [it.ids.field[0]]: [it.ids.mine[1]] });
});
card("Stitcher's Supplier", () => {
  const it = table({ library: ["Stitcher's Supplier", "Zombie", "Black Cat", "Zombie", "Zombie"], only: true });
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.deepEqual([names(it, 1, "library").length, names(it, 1, "graveyard")], [1, ["Black Cat"]]);
  kill(it, it.ids.library[0]);
  run(it, true);
  assert.equal(names(it, 1, "library").length, 0);
});
card("Crow of Dark Tidings", () => {
  const it = wakes({ library: ["Crow of Dark Tidings", ...Array(5).fill("Zombie")], mine: [bear()], only: true }),
    { ask } = upTo(it);
  assert.equal(names(it, 1, "library").length, 3);
  assert.deepEqual(ask.can, { [it.ids.library[0]]: [] }, "it flies");
  kill(it, it.ids.library[0]);
  run(it, {}, ({ action }) => action?.do === "end");
  assert.equal(names(it, 1, "library").length, 1);
});
card("Necromancer's Assistant", () => {
  const it = plays(["Necromancer's Assistant", ...Array(5).fill("Zombie")]);
  assert.equal(names(it, 1, "library").length, 2);
  assert.equal(strength(it, it.ids.library[0]), "3/1");
});
card("Moan of the Unhallowed", () => {
  const it = wakes({ library: ["Moan of the Unhallowed"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "graveyard").length], [2, 1]);
  upTo(it, "attack");
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "graveyard"), names(it, 1, "exile").length], [4, [], 1]);
  // Milled, it comes back all the same.
  assert.equal(many(plays([], { buried: ["Moan of the Unhallowed"], field: ["Zombie"] }), "Zombie"), 3);
  // Countered while it is cast from the graveyard, it goes to exile.
  const no = wakes({ buried: ["Moan of the Unhallowed"], field: ["Zombie"], only: true });
  run(no, {}, ({ action }) => action?.do === "resolve");
  kill(no, no.ids.buried[0]);
  assert.deepEqual([names(no, 1, "graveyard"), names(no, 1, "exile").length], [[], 1]);
});
card("Army of the Damned", () => {
  const it = wakes({ library: ["Army of the Damned"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.equal(many(it, "Zombie"), 13);
  assert.ok(it.game.seats[1].zones.battlefield.every((id) => it.game.cards[id].tapped));
});
card("Endless Ranks of the Dead", () => {
  const it = plays([], {
    field: ["Endless Ranks of the Dead", "Zombie", "Zombie", "Zombie", "Vengeful Dead", "Vengeful Dead"],
  });
  assert.equal(many(it, "Zombie"), 5);
  assert.equal(many(plays([], { field: ["Endless Ranks of the Dead", "Zombie"] }), "Zombie"), 1);
});
card("Syphon Flesh", () => {
  const it = wakes({ library: ["Syphon Flesh"], mine: [bear("A"), bear("B")], only: true });
  const { ask } = run(it);
  assert.equal(ask.kind, "sacrifice");
  act(it, { do: "answer", ids: [it.ids.mine[1]] });
  upTo(it, "attack");
  assert.deepEqual(
    [names(it, 0, "graveyard"), field(it), names(it, 1, "graveyard")],
    [["B"], ["Zombie"], ["Syphon Flesh"]],
  );
  assert.deepEqual(field(plays(["Syphon Flesh"])), [], "nobody to sacrifice, no token");
});
card("Zombie Apocalypse", () => {
  const it = plays(["Zombie Apocalypse"], {
    buried: ["Diregraf Colossus", "Black Cat", "Grave Titan", "Moan of the Unhallowed"],
    field: ["Champion of the Perished"],
    mine: [
      bear("Guard", "2/2", "", "Creature — Human Soldier"),
      bear("Angel", "2/2", "Indestructible", "Creature — Human Angel"),
      bear(),
    ],
  });
  const back = it.ids.buried.slice(0, 2);
  assert.ok(back.every((id) => it.game.seats[1].zones.battlefield.includes(id) && it.game.cards[id].tapped));
  assert.ok(names(it, 1, "graveyard").includes("Grave Titan"));
  assert.deepEqual(names(it, 0, "graveyard"), ["Guard"]);
  assert.equal(it.game.cards[back[0]].counters["+1/+1"], 2, "the Colossus counts itself and the Cat");
});

test("every card of the list has a rule, a test, and the numbers of Scryfall", () => {
  const { list } = HORDES.zombies,
    total = (lines) => lines.reduce((sum, { n }) => sum + n, 0),
    tokens = list.filter(({ name }) => /^Zombie( Giant)?$/.test(name));
  assert.deepEqual([total(tokens), total(list)], [60, 100]);
  for (const { name } of list) {
    if (tokens.some((token) => token.name === name)) continue;
    assert.ok(RULES[name], name);
    assert.ok(tested.has(name), `${name} has no test`);
  }
  assert.equal(Object.keys(RULES).length, list.length - tokens.length);
  assert.equal(CARDS.length, list.length);
  assert.deepEqual(Object.keys(DECK.made), ["Zombie", "Zombie Giant"]);
});
