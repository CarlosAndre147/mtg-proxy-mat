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
  // In a game that started before the engine read it in the text too.
  const old = wakes({ library: ["Noosegraf Mob"], only: true, reads: false });
  upTo(old, "attack");
  assert.equal(strength(old, old.ids.library[0]), "5/5");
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

/* ---- Those that came later ---- */

// What the combat only notes for itself, and one word said by two readers, are left out.
const NOTES = ["text", "+1/+1", "blocks flying only"],
  words = (it, id) => [...new Set(Horde.view.words(it.game, id))].filter((word) => !NOTES.includes(word)).sort(),
  size = (it, id) => strength(it, id),
  ghoul = (name = "Ghoul") => bear(name, "2/2", "", "Creature — Zombie"),
  // The ones of the horde on the battlefield with this name.
  ones = (it, name) =>
    it.game.seats[1].zones.battlefield.filter((id) => Game.defOf(it.game, it.game.cards[id]).plain === name),
  // With one of it on the battlefield, and it dies.
  died = (name, scene = {}) => {
    const it = table({ field: [name, ...(scene.with || [])], only: true, ...scene });
    kill(it, it.ids.field[0]);
    const step = run(it);
    return Object.assign(it, { step });
  },
  // It attacks alone, and is blocked by all there is or by nobody.
  fights = (name, { blocked = true, ...scene } = {}) => {
    const it = wakes({ field: [name], only: true, ...scene });
    upTo(it);
    act(it, { do: "block", blocks: blocked ? { [it.ids.field[0]]: it.ids.mine } : {} });
    return it;
  };
// All of its text is in its numbers, in words that the combat knows, and in how it enters.
const plain = (name, pt, own = [], { tapped = false } = {}) =>
  card(name, () => {
    const it = plays([name]),
      [id] = ones(it, name);
    assert.equal(size(it, id), pt);
    assert.deepEqual(words(it, id), [...own].sort());
    assert.equal(it.game.cards[id].tapped, tapped);
  });
plain("Rotting Legion", "4/5", [], { tapped: true });
plain("Unhallowed Phalanx", "1/13", [], { tapped: true });
plain("Diregraf Ghoul", "2/2", [], { tapped: true });
plain("Carrion Crow", "2/2", ["flying"], { tapped: true });
plain("Minotaur Abomination", "4/6");
plain("Lazotep Behemoth", "5/4");
plain("Mass of Ghouls", "5/3");
plain("Rotting Fensnake", "5/1");
plain("Zombie Goliath", "4/3");
plain("Rotting Mastodon", "2/8");
plain("Morkrut Behemoth", "7/6", ["menace"]);
plain("Writhing Necromass", "5/5", ["deathtouch"]);
plain("Shambling Attendants", "3/5", ["deathtouch"]);
plain("Boneyard Desecrator", "3/4", ["menace"]);
plain("Engine Rat", "1/1", ["deathtouch"]);
plain("Abattoir Ghoul", "3/2", ["first strike"]);
plain("Cursed Minotaur", "3/2", ["menace"]);
plain("Scrapskin Drake", "2/3", ["flying"]);
plain("Shriekdiver", "2/1", ["flying"]);
plain("Blighted Bat", "2/1", ["flying"]);
plain("Stitchwing Skaab", "3/1", ["flying"]);
plain("Advanced Stitchwing", "3/4", ["flying"]);
plain("Boneyard Scourge", "4/3", ["flying"]);
plain("Sewn-Eye Drake", "3/1", ["flying", "haste"]);

card("Drunau Corpse Trawler", () => {
  assert.deepEqual(field(plays(["Drunau Corpse Trawler"])), ["Drunau Corpse Trawler", "Zombie"]);
});
card("Falcon Abomination", () => {
  const it = plays(["Falcon Abomination"]),
    [bird] = ones(it, "Falcon Abomination"),
    [zombie] = ones(it, "Zombie");
  assert.deepEqual([words(it, bird), words(it, zombie), size(it, zombie)], [["flying"], ["decayed"], "2/2"]);
  // One that is decayed is sacrificed after it attacks, blocked or not.
  run(it, { block: true, damage: true });
  assert.deepEqual([field(it), life(it)], [["Falcon Abomination"], 16]);
});
card("Hobbling Zombie", () => {
  const it = died("Hobbling Zombie");
  assert.deepEqual(words(it, ones(it, "Zombie")[0]), ["decayed"]);
  assert.equal(field(it).length, 1);
});
card("Diregraf Horde", () => {
  const it = table({ library: ["Diregraf Horde"], mine: [bear("A"), bear("B"), bear("C")], only: true });
  kill(it, ...it.ids.mine);
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.equal(many(it, "Zombie"), 2);
  assert.ok(ones(it, "Zombie").every((id) => words(it, id).includes("decayed")));
  assert.deepEqual([names(it, 0, "graveyard").length, names(it, 0, "exile").length], [1, 2]);
});
card("Wilhelt, the Rotcleaver", () => {
  const it = table({ field: ["Wilhelt, the Rotcleaver", "Zombie", "Black Cat"] });
  kill(it, ...it.ids.field.slice(1));
  run(it);
  const made = ones(it, "Zombie");
  assert.deepEqual([made.length, words(it, made[0])], [2, ["decayed"]]);
  kill(it, made[0]);
  run(it);
  assert.equal(many(it, "Zombie"), 1, "one that was decayed brings nobody");
  kill(it, it.ids.field[0]);
  run(it);
  assert.equal(many(it, "Zombie"), 1, "nor does itself");
});
card("Undead Servant", () => {
  const it = plays(["Undead Servant"], { buried: ["Undead Servant", "Undead Servant", "Black Cat"] });
  assert.equal(many(it, "Zombie"), 2);
  assert.equal(many(plays(["Undead Servant"]), "Zombie"), 0);
});
card("Wretched Throng", () => {
  const it = died("Wretched Throng", { library: ["Zombie", "Wretched Throng", "Wretched Throng"] });
  assert.deepEqual(
    [names(it, 1, "hand"), names(it, 1, "library")],
    [["Wretched Throng"], ["Wretched Throng", "Zombie"]],
  );
  assert.deepEqual(names(died("Wretched Throng", { library: ["Zombie"] }), 1, "hand"), []);
});
card("Rotlung Reanimator", () => {
  const it = table({
    field: ["Rotlung Reanimator", "Merciless Eternal", "Black Cat"],
    mine: [bear("Priest", "1/1", "", "Creature — Human Cleric"), bear()],
  });
  kill(it, it.ids.field[1], it.ids.field[2], ...it.ids.mine);
  run(it);
  assert.equal(many(it, "Zombie"), 2, "a Cleric of each side");
  kill(it, it.ids.field[0]);
  run(it);
  assert.equal(many(it, "Zombie"), 3, "and itself");
});
card("Grixis Slavedriver", () => {
  assert.deepEqual(field(died("Grixis Slavedriver")), ["Zombie"]);
  const it = table({ field: ["Grixis Slavedriver"] });
  it.do({ type: "move", ids: it.ids.field, zone: "exile" });
  run(it);
  assert.equal(many(it, "Zombie"), 1, "it does not have to die");
});
for (const [name, n, tapped] of [
  ["Gisa's Bidding", 2, false],
  ["From Under the Floorboards", 3, true],
  ["Stir the Sands", 3, false],
])
  card(name, () => {
    const it = plays([name]);
    assert.deepEqual([field(it), names(it, 1, "graveyard")], [Array(n).fill("Zombie"), [name]]);
    assert.ok(ones(it, "Zombie").every((id) => it.game.cards[id].tapped === tapped));
  });
card("Reap the Seagraf", () => {
  const it = plays(["Reap the Seagraf"]);
  assert.deepEqual(
    [many(it, "Zombie"), names(it, 1, "exile")],
    [2, ["Reap the Seagraf"]],
    "once, and again from there",
  );
});
card("Open the Graves", () => {
  const it = table({ field: ["Open the Graves", "Black Cat", "Grave Titan", "Zombie"], mine: [bear()] });
  kill(it, ...it.ids.field.slice(1), ...it.ids.mine);
  run(it);
  assert.equal(many(it, "Zombie"), 2, "no token, and nobody of the person");
});
card("Necroduality", () => {
  const it = plays(["Rhizome Lurcher"], { field: ["Necroduality"], buried: ["Black Cat"] }),
    [first, second] = ones(it, "Rhizome Lurcher");
  assert.deepEqual([size(it, first), size(it, second)], ["3/3", "3/3"]);
  assert.ok(it.game.cards[second].token && !it.game.cards[first].token);
  assert.equal(field(it).length, 3, "the copy is a token and has no copy");
  const cat = plays(["Zombie", "Drunau Corpse Trawler"], { field: ["Necroduality"] });
  assert.deepEqual([many(cat, "Drunau Corpse Trawler"), many(cat, "Zombie")], [2, 3], "the copy enters too");
  const sleepy = plays(["Diregraf Ghoul"], { field: ["Necroduality"] });
  assert.ok(ones(sleepy, "Diregraf Ghoul").every((id) => sleepy.game.cards[id].tapped));
});
card("Overseer of the Damned", () => {
  const it = plays(["Overseer of the Damned"], {
    mine: [bear("A"), bear("Wall", "0/9", "Indestructible", "Creature — Wall"), bear("Elf", "1/1", "Hexproof")],
  });
  assert.equal(size(it, ones(it, "Overseer of the Damned")[0]), "5/5");
  assert.ok(names(it, 0, "battlefield").includes("Elf"), "it cannot point at that one");
  const one = plays(["Overseer of the Damned"], { mine: [bear("A")] });
  assert.deepEqual([names(one, 0, "graveyard"), many(one, "Zombie")], [["A"], 1]);
  assert.equal(one.game.cards[ones(one, "Zombie")[0]].tapped, true);
  assert.equal(many(plays(["Overseer of the Damned"]), "Overseer of the Damned"), 1, "never at one of its own");
});
card("Josu Vess, Lich Knight", () => {
  const it = plays(["Josu Vess, Lich Knight"]),
    knights = ones(it, "Zombie Knight");
  assert.equal(knights.length, 8);
  assert.deepEqual([size(it, knights[0]), words(it, knights[0])], ["2/2", ["menace"]]);
});

card("Hollow Dogs", () => {
  const it = fights("Hollow Dogs", { blocked: false });
  assert.equal(size(it, it.ids.field[0]), "5/3");
  run(it, { damage: true });
  assert.deepEqual([life(it), size(it, it.ids.field[0])], [15, "3/3"]);
});
card("Crypt Feaster", () => {
  const seven = Array(7).fill("Black Cat"),
    it = fights("Crypt Feaster", { blocked: false, buried: seven });
  assert.equal(size(it, it.ids.field[0]), "5/4");
  const six = fights("Crypt Feaster", { blocked: false, buried: seven.slice(1) });
  assert.equal(size(six, six.ids.field[0]), "3/4");
});
card("Rotting Regisaur", () => {
  const it = table({ field: ["Rotting Regisaur"], library: ["Black Cat", "Black Cat"], only: true });
  it.do({ type: "move", ids: it.ids.library, zone: "hand", seat: 1 });
  act(it, { do: "wake" });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 1, "hand").length, names(it, 1, "graveyard").length], [1, 1]);
  assert.equal(size(plays([], { field: ["Rotting Regisaur"] }), it.ids.field[0]), "7/6", "with no hand it stays");
});
card("Waning Wurm", () => {
  const it = wakes({ library: ["Waning Wurm", ...Array(9).fill("Black Cat")], only: true, life: 90 });
  upTo(it, "attack");
  const [id] = ones(it, "Waning Wurm");
  assert.equal(it.game.cards[id].counters.time, 2);
  const again = () => {
    run(it, true);
    act(it, { do: "wake" });
    upTo(it, "attack");
  };
  again();
  assert.equal(it.game.cards[id].counters.time, 1);
  again();
  assert.deepEqual([many(it, "Waning Wurm"), names(it, 1, "graveyard")], [0, ["Waning Wurm"]]);
});
card("Lotleth Giant", () => {
  const it = plays(["Lotleth Giant"], { buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.equal(life(it), 18);
});
card("Barrow Ghoul", () => {
  const it = plays([], { field: ["Barrow Ghoul"], buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.deepEqual([names(it, 1, "exile"), many(it, "Barrow Ghoul")], [["Grave Titan"], 1], "the last creature");
  assert.deepEqual(names(plays([], { field: ["Barrow Ghoul"], buried: ["Syphon Flesh"] }), 1, "graveyard"), [
    "Barrow Ghoul",
    "Syphon Flesh",
  ]);
});
card("Rotting Giant", () => {
  const it = wakes({ field: ["Rotting Giant"], buried: ["Syphon Flesh"], only: true });
  upTo(it);
  assert.deepEqual([names(it, 1, "exile"), field(it)], [["Syphon Flesh"], ["Rotting Giant"]]);
  const none = wakes({ field: ["Rotting Giant"], only: true });
  run(none);
  assert.deepEqual([names(none, 1, "graveyard"), life(none)], [["Rotting Giant"], 20]);
});

card("Gravecrawler", () => {
  const it = plays([], { field: ["Black Cat"], buried: ["Gravecrawler"] });
  assert.deepEqual([field(it), it.game.spells], [["Black Cat", "Gravecrawler"], 1]);
  assert.deepEqual(field(plays([], { field: ["Overseer of the Damned"], buried: ["Gravecrawler"] })), [
    "Overseer of the Damned",
  ]);
  assert.equal(
    Horde.outcome(table({ buried: ["Gravecrawler"], only: true }).game),
    "won",
    "alone it does not come back",
  );
});
card("Risen Executioner", () => {
  const it = plays([], { field: ["Zombie", "Overseer of the Damned"], buried: ["Risen Executioner"] }),
    [zombie, demon] = it.ids.field;
  assert.deepEqual(
    [size(it, ones(it, "Risen Executioner")[0]), size(it, zombie), size(it, demon)],
    ["4/3", "3/3", "5/5"],
  );
});
for (const [name, first, second] of [
  ["Butcher Ghoul", "1/1", "2/2"],
  ["Sightless Ghoul", "2/2", "3/3"],
  ["Putrid Goblin", "2/2", "1/1"],
])
  card(name, () => {
    const it = table({ field: [name] }),
      [id] = it.ids.field;
    assert.equal(size(it, id), first);
    kill(it, id);
    run(it);
    assert.equal(size(it, id), second);
    kill(it, id);
    run(it);
    assert.deepEqual(names(it, 1, "graveyard"), [name], "only once");
  });
card("Geralf's Mindcrusher", () => {
  const it = plays(["Geralf's Mindcrusher"]),
    [id] = ones(it, "Geralf's Mindcrusher");
  assert.equal(names(it, 0, "graveyard").length, 5, "the library of the person");
  kill(it, id);
  run(it, {}, ({ ask, action }) => ask || action.do === "attack");
  assert.deepEqual([names(it, 0, "graveyard").length, size(it, id)], [10, "6/6"]);
});
card("Unstoppable Slasher", () => {
  const it = fights("Unstoppable Slasher", { life: 21, blocked: false });
  run(it, { damage: true });
  assert.equal(life(it), 9, "two, and half of nineteen rounded up");
  const [id] = it.ids.field;
  kill(it, id);
  run(it);
  assert.deepEqual([it.game.cards[id].tapped, it.game.cards[id].counters], [true, { stun: 2 }]);
  kill(it, id);
  run(it);
  assert.deepEqual(names(it, 1, "graveyard"), ["Unstoppable Slasher"]);
});
card("Gravedigger", () => {
  const it = wakes({ library: ["Gravedigger"], buried: ["Grave Titan", "Syphon Flesh"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 1, "hand"), names(it, 1, "graveyard")], [["Grave Titan"], ["Syphon Flesh"]]);
});
card("Rise from the Grave", () => {
  const it = plays(["Rise from the Grave"], { buried: ["Black Cat"] });
  assert.deepEqual([field(it), names(it, 1, "graveyard")], [["Black Cat"], ["Rise from the Grave"]]);
  assert.deepEqual(field(plays(["Rise from the Grave"])), []);
});
card("Rot Hulk", () => {
  const it = plays(["Rot Hulk"], { buried: ["Black Cat", "Vengeful Dead", "Grave Titan"] });
  assert.equal(field(it).length, 2, "one opponent, one Zombie");
  assert.ok(!field(it).includes("Grave Titan"));
  assert.deepEqual([size(it, ones(it, "Rot Hulk")[0]), words(it, ones(it, "Rot Hulk")[0])], ["5/5", ["menace"]]);
});
for (const [name, n] of [
  ["Screeching Skaab", 2],
  ["Laboratory Brute", 4],
])
  card(name, () => {
    assert.equal(names(plays([name, ...Array(6).fill("Black Cat")]), 1, "graveyard").length, n);
  });
card("Forsaken Drifters", () => {
  assert.equal(names(died("Forsaken Drifters", { library: Array(6).fill("Zombie") }), 1, "library").length, 2);
});
for (const [name, n] of [
  ["Returned Centaur", 4],
  ["Drownyard Amalgam", 3],
])
  card(name, () => {
    const it = plays([name, "Black Cat"]);
    assert.deepEqual([names(it, 0, "graveyard").length, names(it, 1, "graveyard").length], [n, 0]);
  });

for (const name of ["Tattered Mummy", "Infectious Host"])
  card(name, () => assert.equal(life(died(name, { with: ["Black Cat"] })), 18));
card("Postmortem Professor", () => {
  const it = fights("Postmortem Professor", { blocked: false });
  assert.equal(life(it), 19);
});
card("Corpse Knight", () => {
  const it = plays(["Zombie", "Zombie", "Overseer of the Damned"], { field: ["Corpse Knight"] });
  assert.equal(life(it), 17);
  assert.equal(life(plays(["Corpse Knight"])), 20, "not for itself");
});
card("Wayward Servant", () => {
  const it = plays(["Zombie", "Zombie", "Overseer of the Damned"], { field: ["Wayward Servant"] });
  assert.equal(life(it), 18, "only for Zombies");
});
card("Plague Belcher", () => {
  const it = plays(["Plague Belcher"]),
    [id] = ones(it, "Plague Belcher");
  assert.equal(size(it, id), "3/2", "alone, the counters are for itself");
  const more = table({ field: ["Plague Belcher", "Zombie", "Overseer of the Damned"], mine: [ghoul()] });
  kill(more, ...more.ids.field.slice(1), ...more.ids.mine);
  run(more);
  assert.equal(life(more), 19);
});
card("Dreadhorde Butcher", () => {
  const it = fights("Dreadhorde Butcher", { blocked: false }),
    [id] = it.ids.field;
  run(it, { damage: true });
  assert.deepEqual([life(it), size(it, id)], [19, "2/2"]);
  kill(it, id);
  run(it);
  assert.equal(life(it), 17, "as much as its power");
});
card("Raving Dead", () => {
  const it = fights("Raving Dead", { life: 21, blocked: false });
  run(it, { damage: true });
  assert.equal(life(it), 10, "two, and half of nineteen rounded down");
});

for (const [name, n] of [
  ["Khenra Eternal", 1],
  ["Merciless Eternal", 2],
  ["Frontline Devastator", 2],
  ["Manticore Eternal", 3],
  ["Neheb, the Eternal", 3],
  ["Vedalken Ghoul", 4],
])
  card(name, () => {
    const blocked = wakes({ field: [name], mine: [bear("Wall", "0/9")], only: true });
    upTo(blocked);
    const blocks = { [blocked.ids.field[0]]: blocked.ids.mine };
    assert.equal(Horde.foresee(blocked.game, blocks).life, n, "it is told before they block");
    act(blocked, { do: "block", blocks });
    const { ask } = run(blocked);
    assert.equal(ask.result.life, 0, "and not counted twice");
    assert.equal(life(blocked), 20 - n);
    const free = fights(name, { blocked: false });
    run(free);
    assert.equal(life(free), 20, "only when it is blocked");
  });
card("Ammit Eternal", () => {
  const scene = { field: ["Ammit Eternal"], hand: [bear("A"), bear("B"), entry("Woods", "Land")], only: true },
    it = table(scene),
    [id] = it.ids.field;
  for (const own of it.ids.hand) it.do({ type: "move", ids: [own], zone: "battlefield" });
  run(it);
  assert.equal(size(it, id), "3/3", "two spells and a land");
  act(it, { do: "wake" });
  run(it, { block: true, damage: true });
  assert.deepEqual([life(it), size(it, id)], [17, "5/5"]);
  const blocked = fights("Ammit Eternal", { mine: [bear("Wall", "0/9")] });
  run(blocked);
  assert.equal(life(blocked), 17);
});
card("Plague Wight", () => {
  const it = fights("Plague Wight", { mine: [bear("A", "1/1"), bear("B", "3/3")] });
  run(it);
  assert.deepEqual([names(it, 0, "graveyard"), size(it, it.ids.mine[1])], [["A"], "2/2"]);
});
card("Mire Triton", () => {
  const it = plays(["Mire Triton", "Black Cat", "Black Cat", "Black Cat"]);
  assert.deepEqual([names(it, 1, "graveyard").length, life(it)], [2, 20]);
  assert.deepEqual(words(it, ones(it, "Mire Triton")[0]), ["deathtouch"]);
});
card("Graf Harvest", () => {
  const it = table({ field: ["Graf Harvest", "Zombie", "Overseer of the Damned"] });
  assert.deepEqual([words(it, it.ids.field[1]), words(it, it.ids.field[2])], [["menace"], ["flying"]]);
});

card("Vindictive Lich", () => {
  const seen = new Set();
  for (let seed = 1; seen.size < 3 && seed < 40; seed++) {
    const it = died("Vindictive Lich", { seed, mine: [bear("A"), bear("B")], hand: [bear("C"), bear("D"), bear("E")] }),
      kind = it.step?.ask?.kind || "life";
    seen.add(kind);
    run(it, true);
    assert.deepEqual(
      [life(it), names(it, 0, "battlefield").length, names(it, 0, "hand").length],
      { life: [15, 2, 3], sacrifice: [20, 1, 3], discard: [20, 2, 1] }[kind],
    );
  }
  assert.equal(seen.size, 3);
  assert.equal(life(died("Vindictive Lich")), 15, "with nothing to take but life");
});
card("Farbog Boneflinger", () => {
  assert.deepEqual(names(plays(["Farbog Boneflinger"], { mine: [bear()] }), 0, "graveyard"), ["Bear"]);
  const it = plays(["Farbog Boneflinger"], { mine: [bear("A", "5/5")] });
  assert.equal(size(it, it.ids.mine[0]), "3/3");
  run(it, true);
  assert.equal(size(it, it.ids.mine[0]), "5/5", "until the end of the turn");
  assert.deepEqual(field(plays(["Farbog Boneflinger"])), [], "it must point at someone");
});
card("Undead Executioner", () => {
  assert.deepEqual(names(died("Undead Executioner", { mine: [bear()] }), 0, "graveyard"), ["Bear"]);
  assert.deepEqual(field(died("Undead Executioner", { with: ["Zombie"] })), ["Zombie"], "it may, and does not");
});
card("Festering Goblin", () => {
  const it = died("Festering Goblin", { mine: [bear()] });
  assert.equal(size(it, it.ids.mine[0]), "1/1");
  assert.deepEqual(field(died("Festering Goblin", { with: ["Engine Rat"] })), [], "it must point at someone");
});
card("Festering Mummy", () => {
  const it = died("Festering Mummy", { mine: [bear()] });
  assert.deepEqual(it.game.cards[it.ids.mine[0]].counters, { "-1/-1": 1 });
  assert.deepEqual(field(died("Festering Mummy", { with: ["Engine Rat"] })), ["Engine Rat"]);
});
card("Nefashu", () => {
  const mine = Array.from({ length: 6 }, (_, i) => bear("Bear " + i, "1/1")),
    it = wakes({ field: ["Nefashu"], mine, only: true });
  upTo(it);
  assert.equal(names(it, 0, "graveyard").length, 5);
});
card("Elvish Dreadlord", () => {
  const it = died("Elvish Dreadlord", {
    with: ["Zombie", "Grave Titan"],
    mine: [bear("Elf", "1/1", "", "Creature — Elf"), bear("A", "3/3", "Hexproof"), bear("B", "4/4")],
  });
  assert.deepEqual([field(it), names(it, 0, "graveyard")], [["Grave Titan"], ["A"]]);
  assert.deepEqual(
    [size(it, it.ids.mine[0]), size(it, it.ids.mine[2]), size(it, it.ids.field[2])],
    ["1/1", "1/1", "3/3"],
  );
});
card("Victim of Night", () => {
  const it = plays(["Victim of Night"], {
    mine: [ghoul(), bear("Count", "2/2", "", "Creature — Vampire"), bear("A"), bear("B", "2/2", "Shroud")],
  });
  assert.deepEqual(names(it, 0, "graveyard"), ["A"]);
});
card("Cruel Revival", () => {
  const it = wakes({ library: ["Cruel Revival"], buried: ["Black Cat"], mine: [ghoul(), bear()], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 0, "graveyard"), names(it, 1, "hand")], [["Bear"], ["Black Cat"]]);
});
for (const name of ["Rank Rat", "Cackling Fiend"])
  card(name, () => {
    const it = wakes({ library: [name], hand: [bear("A"), bear("B")], only: true }),
      { ask } = run(it);
    assert.deepEqual([ask.kind, ask.n, ask.ids, ask.name], ["discard", 1, it.ids.hand, name]);
    act(it, { do: "answer", ids: [it.ids.hand[1]] });
    assert.deepEqual(names(it, 0, "graveyard"), ["B"]);
  });
card("Rottenheart Ghoul", () => {
  const it = died("Rottenheart Ghoul", { hand: [bear("A"), bear("B")] });
  assert.deepEqual([it.step.ask.kind, it.step.ask.n], ["discard", 1]);
  act(it, { do: "answer", ids: [it.ids.hand[0]] });
  assert.deepEqual(names(it, 0, "graveyard"), ["A"]);
});
card("No Way Out", () => {
  const it = wakes({ library: ["No Way Out"], hand: [bear("A"), bear("B"), bear("C")], only: true });
  run(it, { discard: ({ ids }) => [ids[0]] }, ({ action }) => action?.do === "attack");
  assert.deepEqual([names(it, 0, "hand"), words(it, ones(it, "Zombie")[0])], [["C"], ["decayed"]]);
});

for (const [name, given] of [
  ["Lord of the Accursed", "3/3"],
  ["Cemetery Reaper", "3/3"],
  ["Tomb Tyrant", "3/3"],
  ["Bladestitched Skaab", "3/2"],
  ["Cursecloth Wrappings", "3/3"],
])
  card(name, () => {
    const it = table({ field: [name, "Zombie", "Grave Titan"], mine: [ghoul()] }),
      [own, zombie, titan] = it.ids.field,
      { power, toughness } = CARDS.find((one) => one.name === name);
    assert.deepEqual([size(it, zombie), size(it, titan), size(it, it.ids.mine[0])], [given, "6/6", "2/2"]);
    if (power) assert.equal(size(it, own), power + "/" + toughness, "others, not itself");
  });
card("Gavony Unhallowed", () => {
  const it = table({ field: ["Gavony Unhallowed", "Zombie", "Grave Titan"], mine: [bear()] });
  kill(it, ...it.ids.field.slice(1), ...it.ids.mine);
  run(it);
  assert.equal(size(it, it.ids.field[0]), "4/6");
});
card("Mummy Paramount", () => {
  const it = plays(["Zombie", "Zombie", "Overseer of the Damned"], { field: ["Mummy Paramount"] });
  assert.equal(size(it, it.ids.field[0]), "4/4");
  run(it, true);
  assert.equal(size(it, it.ids.field[0]), "2/2");
});
card("Gristle Grinner", () => {
  const it = table({ field: ["Gristle Grinner", "Zombie"], mine: [bear(), entry("Relic", "Artifact")] });
  kill(it, it.ids.field[1], ...it.ids.mine);
  run(it);
  assert.equal(size(it, it.ids.field[0]), "7/7", "a creature of each side");
});
card("Vulturous Zombie", () => {
  const it = table({ field: ["Vulturous Zombie"], mine: [bear()], hand: [entry("Bolt", "Instant")] }),
    [id] = it.ids.field;
  kill(it, ...it.ids.mine);
  run(it);
  kill(it, ...it.ids.hand);
  run(it);
  it.do({ type: "mill", n: 3, seat: 0 });
  run(it);
  it.do({ type: "mill", n: 3, seat: 1 });
  run(it);
  assert.equal(size(it, id), "8/8");
});
card("Liliana's Elite", () => {
  const it = table({ field: ["Liliana's Elite"], buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.equal(size(it, it.ids.field[0]), "3/3");
});
card("Wight of Precinct Six", () => {
  const it = table({
    field: ["Wight of Precinct Six"],
    buried: ["Black Cat"],
    mine: [bear(), entry("Relic", "Artifact")],
  });
  kill(it, ...it.ids.mine);
  run(it);
  assert.equal(size(it, it.ids.field[0]), "2/2");
});
card("Rhizome Lurcher", () => {
  const it = plays(["Rhizome Lurcher"], { buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.equal(size(it, ones(it, "Rhizome Lurcher")[0]), "4/4");
});
card("Zombie Mob", () => {
  const it = plays(["Zombie Mob"], { buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.equal(size(it, ones(it, "Zombie Mob")[0]), "4/2");
  assert.deepEqual(
    [names(it, 1, "graveyard"), names(it, 1, "exile")],
    [["Syphon Flesh"], ["Black Cat", "Grave Titan"]],
  );
  assert.deepEqual(names(plays(["Zombie Mob"]), 1, "graveyard"), ["Zombie Mob"], "with nobody to eat it dies");
});

card("Hordewing Skaab", () => {
  const it = table({ field: ["Hordewing Skaab", "Zombie", "Grave Titan"] }),
    [skaab, zombie, titan] = it.ids.field;
  assert.deepEqual([words(it, skaab), words(it, zombie), words(it, titan)], [["flying"], ["flying"], ["deathtouch"]]);
});
// What amasses: into an Army that was not there, and into the one that was.
const army = (name, n, play) =>
  card(name, () => {
    const it = play(name, {}),
      [first] = ones(it, "Zombie Army");
    assert.deepEqual([many(it, "Zombie Army"), size(it, first)], [1, `${n}/${n}`]);
    const more = play(name, { more: true });
    assert.deepEqual([many(more, "Zombie Army"), size(more, ones(more, "Zombie Army")[0])], [1, `${2 * n}/${2 * n}`]);
  });
const comes = (name, { more } = {}) => plays(more ? [name, name] : [name], { set: { plays: more ? 2 : 1 } }),
  leaves = (name, { more } = {}) => {
    const it = table({ field: more ? [name, name] : [name], only: true });
    for (const id of it.ids.field) {
      kill(it, id);
      run(it);
    }
    return it;
  };
army("Aven Eternal", 1, comes);
army("Relentless Advance", 3, comes);
army("Lazotep Reaver", 1, comes);
army("Invading Manticore", 2, comes);
army("Mindless Conscription", 3, comes);
army("Herald of the Dreadhorde", 2, leaves);
army("Grim Initiate", 1, leaves);
for (const [name, n, given] of [
  ["Eternal Skylord", 2, ["flying"]],
  ["Vizier of the Scorpion", 1, ["deathtouch"]],
  ["Gleaming Overseer", 1, ["hexproof", "menace"]],
  ["Dreadhorde Twins", 2, ["trample"]],
])
  card(name, () => {
    const it = plays([name], { field: ["Zombie", "Black Cat"] }),
      [made] = ones(it, "Zombie Army");
    assert.equal(size(it, made), `${n}/${n}`);
    for (const id of [made, it.ids.field[0]]) assert.deepEqual(words(it, id), given);
    assert.deepEqual(words(it, it.ids.field[1]), [], "tokens only");
    const again = plays([name, "Relentless Advance"], { set: { plays: 2 } });
    assert.equal(size(again, ones(again, "Zombie Army")[0]), `${n + 3}/${n + 3}`);
  });
card("Bleeding Edge", () => {
  const it = plays(["Bleeding Edge"], { mine: [bear()] });
  assert.deepEqual([names(it, 0, "graveyard"), size(it, ones(it, "Zombie Army")[0])], [["Bear"], "2/2"]);
  assert.deepEqual(field(plays(["Bleeding Edge"], { field: ["Engine Rat"] })), ["Engine Rat", "Zombie Army"]);
});
card("Callous Dismissal", () => {
  const it = plays(["Callous Dismissal"], { mine: [entry("Woods", "Land"), entry("Relic", "Artifact")] });
  assert.deepEqual([names(it, 0, "hand"), names(it, 0, "battlefield")], [["Relic"], ["Woods"]]);
  assert.equal(size(it, ones(it, "Zombie Army")[0]), "1/1");
});
card("Toll of the Invasion", () => {
  const it = plays(["Toll of the Invasion"], { hand: [entry("Woods", "Land"), bear()] });
  assert.deepEqual([names(it, 0, "hand"), names(it, 0, "graveyard")], [["Woods"], ["Bear"]]);
  assert.equal(size(it, ones(it, "Zombie Army")[0]), "1/1");
  assert.deepEqual(names(plays(["Toll of the Invasion"], { hand: [entry("Woods", "Land")] }), 0, "hand"), ["Woods"]);
});

/* ---- The ones that came after those ---- */

const elf = (name, pt = "2/2", text = "") => bear(name, pt, text, "Creature — Elf"),
  relic = () => entry("Relic", "Artifact"),
  tapped = (it, id) => it.game.cards[id].tapped,
  // Exiled by hand, as an effect of the person does.
  exile = (it, ...ids) => it.do({ type: "move", ids, zone: "exile" }),
  // Who of the person could stop the first of the horde.
  stoppers = (name, mine) => {
    const it = wakes({ field: [name], mine, only: true }),
      { ask } = upTo(it);
    return ask.can[it.ids.field[0]].map((id) => Game.defOf(it.game, it.game.cards[id]).plain).sort();
  };

plain("Ghoultree", "10/10");
plain("Necrosavant", "5/5");
plain("Twisted Abomination", "5/3");
plain("Overcharged Amalgam", "3/3", ["flash", "flying"]);
plain("Ghastly Gloomhunter", "3/3", ["flying", "lifelink"]);
plain("Naga Eternal", "3/2");

card("Doomed Dissenter", () => assert.deepEqual(field(died("Doomed Dissenter")), ["Zombie"]));
card("Xathrid Necromancer", () => {
  const it = table({
    field: ["Xathrid Necromancer", "Doomed Dissenter", "Zombie"],
    mine: [bear("Guard", "2/2", "", "Creature — Human")],
  });
  kill(it, ...it.ids.field.slice(1), ...it.ids.mine);
  run(it);
  assert.equal(many(it, "Zombie"), 2, "the one of the Dissenter, and one for it");
  kill(it, it.ids.field[0]);
  run(it);
  assert.equal(many(it, "Zombie"), 3, "and itself");
  assert.equal(ones(it, "Zombie").filter((id) => tapped(it, id)).length, 2);
});
card("Rise from the Tides", () => {
  const it = plays(["Rise from the Tides"], { buried: ["Syphon Flesh", "Victim of Night", "Black Cat", "Open the Graves"] });
  assert.equal(many(it, "Zombie"), 2, "a sorcery and an instant, and not itself");
  assert.ok(ones(it, "Zombie").every((id) => tapped(it, id)));
});
card("Ghoulcaller's Harvest", () => {
  const it = wakes({ library: ["Ghoulcaller's Harvest"], buried: ["Black Cat", "Grave Titan", "Gravedigger"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([many(it, "Zombie"), words(it, ones(it, "Zombie")[0])], [2, ["decayed"]], "half of three, rounded up");
  upTo(it, "attack");
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "exile")], [4, ["Ghoulcaller's Harvest"]], "and again from there");
});
card("Necromancer's Covenant", () => {
  const it = table({
    library: ["Necromancer's Covenant"],
    buried: ["Black Cat", "Syphon Flesh"],
    mine: [bear("A"), bear("B"), relic()],
    only: true,
  });
  kill(it, ...it.ids.mine);
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.deepEqual([many(it, "Zombie"), names(it, 0, "graveyard"), names(it, 0, "exile")], [2, ["Relic"], ["A", "B"]]);
  assert.deepEqual(names(it, 1, "graveyard"), ["Black Cat", "Syphon Flesh"], "one graveyard only");
  assert.deepEqual(words(it, ones(it, "Zombie")[0]), ["lifelink"]);
  const own = plays(["Necromancer's Covenant"], { buried: ["Black Cat", "Syphon Flesh"] });
  assert.deepEqual([many(own, "Zombie"), names(own, 1, "graveyard")], [1, ["Syphon Flesh"]]);
});
card("Gravedig", () => {
  const it = plays(["Gravedig"], { buried: ["Syphon Flesh", "Grave Titan"] });
  assert.ok(field(it).includes("Grave Titan"), "returned to its hand, and cast");
  assert.deepEqual(field(plays(["Gravedig"])), ["Zombie"]);
});
for (const name of ["Vile Rebirth", "Boneclad Necromancer"])
  card(name, () => {
    const it = table({ library: [name], buried: ["Black Cat"], mine: [bear(), relic()], only: true }),
      self = name === "Vile Rebirth" ? [] : [name];
    kill(it, ...it.ids.mine);
    act(it, { do: "wake" });
    upTo(it, "attack");
    assert.deepEqual([field(it), names(it, 0, "graveyard")], [[...self, "Zombie"], ["Relic"]]);
    const own = plays([name], { buried: ["Black Cat", "Syphon Flesh"] });
    assert.deepEqual([many(own, "Zombie"), names(own, 1, "exile")], [1, ["Black Cat"]]);
    assert.deepEqual(field(plays([name], { buried: ["Syphon Flesh"] })), self, "nobody to exile, no token");
  });
card("Rotten Reunion", () => {
  const it = table({ library: ["Rotten Reunion"], mine: [bear("A"), bear("B"), bear("C")], only: true });
  kill(it, ...it.ids.mine);
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.deepEqual([many(it, "Zombie"), names(it, 0, "graveyard").length], [2, 1], "once, and again from there");
  assert.ok(ones(it, "Zombie").every((id) => words(it, id).includes("decayed")));
});
card("Tormod, the Desecrator", () => {
  const it = table({ field: ["Tormod, the Desecrator"], buried: ["Black Cat", "Syphon Flesh", "Grave Titan"] });
  exile(it, ...it.ids.buried.slice(0, 2));
  run(it);
  assert.deepEqual([many(it, "Zombie"), tapped(it, ones(it, "Zombie")[0])], [1, true], "two at once are one time");
  exile(it, it.ids.buried[2]);
  run(it);
  assert.equal(many(it, "Zombie"), 2);
  const back = plays(["Rise from the Grave"], { buried: ["Tormod, the Desecrator"] });
  assert.deepEqual(field(back), ["Tormod, the Desecrator"], "it was not there when it left");
});
card("Rakshasa Gravecaller", () => {
  const it = plays(["Rakshasa Gravecaller"], { field: ["Zombie", "Black Cat"] });
  assert.deepEqual([many(it, "Zombie"), many(it, "Black Cat")], [2, 1], "one token for two");
  assert.equal(many(plays(["Rakshasa Gravecaller"], { field: ["Black Cat"] }), "Zombie"), 0, "with no token it exploits nobody");
});
card("God-Eternal Oketra", () => {
  const scene = { field: ["God-Eternal Oketra"], library: ["Black Cat", "Syphon Flesh", "Zombie", "Zombie"], set: { plays: 2 } },
    it = plays(scene.library, scene),
    [made] = ones(it, "Zombie Warrior");
  assert.equal(many(it, "Zombie Warrior"), 1, "a creature, and not the sorcery");
  assert.deepEqual([size(it, made), words(it, made)], ["4/4", ["vigilance"]]);
  assert.deepEqual(words(it, it.ids.field[0]), ["double strike"]);
  assert.equal(many(plays(["God-Eternal Oketra"]), "Zombie Warrior"), 0, "not for itself");
});
// Third from the top when they die or are exiled, and not when they go to the hand.
const thirdFromTop = (name) => {
  for (const leave of [kill, exile]) {
    const it = table({ field: [name], library: ["Black Cat", "Gravedigger", "Syphon Flesh"], only: true });
    leave(it, it.ids.field[0]);
    run(it);
    assert.equal(it.game.seats[1].zones.library.indexOf(it.ids.field[0]), 2);
  }
  const hand = table({ field: [name], library: ["Black Cat"], only: true });
  hand.do({ type: "move", ids: hand.ids.field, zone: "hand", seat: 1 });
  run(hand);
  assert.deepEqual(names(hand, 1, "hand"), [name]);
};
test("God-Eternal Oketra goes back to the library", () => thirdFromTop("God-Eternal Oketra"));
card("God-Eternal Rhonas", () => {
  const it = plays(["God-Eternal Rhonas"], { field: ["Zombie", "Grave Titan", "Graf Harvest"], life: 90 }),
    [zombie, titan] = it.ids.field,
    [god] = ones(it, "God-Eternal Rhonas");
  assert.deepEqual([size(it, zombie), size(it, titan), size(it, god)], ["4/2", "12/6", "5/5"]);
  assert.ok(words(it, zombie).includes("vigilance") && !words(it, god).includes("vigilance"));
  upTo(it);
  assert.deepEqual([tapped(it, zombie), tapped(it, god)], [false, true]);
  run(it, true);
  assert.deepEqual([size(it, zombie), words(it, zombie)], ["2/2", ["menace"]], "until the end of the turn");
  thirdFromTop("God-Eternal Rhonas");
});

card("Sidisi, Brood Tyrant", () => {
  const six = ["Black Cat", "Gravedigger", "Zombie", "Syphon Flesh", "Zombie", "Zombie"],
    it = plays(["Sidisi, Brood Tyrant", ...six]);
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "library").length], [1, 3], "two creatures at once are one time");
  upTo(it);
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "library").length], [1, 0], "no creature card among these");
  const hurt = table({ field: ["Sidisi, Brood Tyrant"], library: ["Black Cat", "Syphon Flesh"], only: true });
  act(hurt, { do: "hit", n: 1 });
  run(hurt);
  assert.equal(many(hurt, "Zombie"), 1, "damage to the horde throws them there too");
  act(hurt, { do: "hit", n: 1 });
  run(hurt);
  assert.equal(many(hurt, "Zombie"), 1);
});
card("Gisa and Geralf", () => {
  const it = plays(["Gisa and Geralf", ...Array(4).fill("Syphon Flesh")], { buried: ["Black Cat", "Grave Titan"] });
  assert.deepEqual(field(it), ["Black Cat", "Gisa and Geralf"], "a Zombie, and the Titan is none");
  assert.equal(names(it, 1, "graveyard").filter((name) => name === "Syphon Flesh").length, 4);
  const more = plays([], { field: ["Gisa and Geralf"], buried: ["Black Cat", "Two-Headed Zombie", "Vengeful Dead"] });
  assert.equal(more.game.seats[1].zones.graveyard.length, 2, "one in each turn");
});
card("Undead Butler", () => {
  const it = plays(["Undead Butler", ...Array(5).fill("Zombie")]);
  assert.equal(names(it, 1, "library").length, 2);
  const dead = died("Undead Butler", { buried: ["Gravedigger", "Syphon Flesh"] });
  assert.deepEqual([names(dead, 1, "hand"), names(dead, 1, "exile")], [["Gravedigger"], ["Undead Butler"]]);
  assert.deepEqual(names(died("Undead Butler"), 1, "graveyard"), ["Undead Butler"], "with nobody to return it stays");
});
card("Crawl from the Cellar", () => {
  const it = wakes({ library: ["Crawl from the Cellar"], buried: ["Grave Titan"], field: ["Zombie"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 1, "hand"), size(it, it.ids.field[0])], [["Grave Titan"], "3/3"]);
  upTo(it, "attack");
  assert.deepEqual([names(it, 1, "exile"), size(it, it.ids.field[0])], [["Crawl from the Cellar"], "3/3"], "with no target it does nothing");
});
card("Ghoulcaller's Chant", () => {
  const cast = (buried) => {
    const it = wakes({ library: ["Ghoulcaller's Chant"], buried, only: true });
    run(it, {}, ({ action }) => action?.do === "cast");
    return names(it, 1, "hand");
  };
  assert.deepEqual(cast(["Black Cat", "Gravedigger", "Grave Titan"]), ["Black Cat", "Gravedigger"]);
  assert.deepEqual(cast(["Grave Titan", "Syphon Flesh"]), ["Grave Titan"]);
});
card("Baloth Null", () => {
  const it = wakes({ library: ["Baloth Null"], buried: ["Grave Titan", "Black Cat", "Syphon Flesh"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 1, "hand"), names(it, 1, "graveyard")], [["Black Cat", "Grave Titan"], ["Syphon Flesh"]]);
});
card("Wailing Ghoul", () => {
  assert.equal(names(plays(["Wailing Ghoul", ...Array(6).fill("Black Cat")]), 1, "graveyard").length, 2);
});
card("Sludge Titan", () => {
  const five = ["Zombie", "Syphon Flesh", "Black Cat", "Gravedigger", "Zombie"],
    it = wakes({ library: ["Sludge Titan", ...five, ...five], buried: ["Grave Titan"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.equal(names(it, 1, "library").length, 5);
  assert.equal(names(it, 1, "hand").length, 1);
  assert.ok(names(it, 1, "graveyard").includes("Grave Titan"), "only from among those");
  upTo(it);
  assert.deepEqual([names(it, 1, "library").length, names(it, 1, "hand").length], [0, 1], "and as it attacks");
  assert.deepEqual(words(it, ones(it, "Sludge Titan")[0]), ["trample"]);
});
card("Archghoul of Thraben", () => {
  const library = ["Black Cat", "Gravedigger", "Syphon Flesh"],
    it = table({ field: ["Archghoul of Thraben", "Zombie", "Grave Titan"], library, only: true });
  kill(it, it.ids.field[2]);
  run(it);
  assert.deepEqual(names(it, 1, "hand"), [], "the Titan is a Giant");
  kill(it, it.ids.field[1]);
  run(it);
  assert.deepEqual(names(it, 1, "hand"), ["Black Cat"]);
  kill(it, it.ids.field[0]);
  run(it);
  assert.deepEqual([names(it, 1, "hand").length, names(it, 1, "library")], [2, ["Syphon Flesh"]], "and itself");
  const sorcery = died("Archghoul of Thraben", { library: library.slice(2) });
  assert.deepEqual(names(sorcery, 1, "library"), ["Syphon Flesh"]);
});
card("Poxwalkers", () => {
  const it = plays(["Zombie", "Black Cat"], { buried: ["Poxwalkers"] }),
    [id] = it.ids.buried;
  assert.ok(field(it).includes("Poxwalkers") && tapped(it, id));
  assert.deepEqual(words(it, id), ["deathtouch"]);
  const hand = table({ library: ["Black Cat"], buried: ["Poxwalkers"], only: true });
  hand.do({ type: "move", ids: hand.ids.library, zone: "hand", seat: 1 });
  act(hand, { do: "wake" });
  upTo(hand, "attack");
  assert.deepEqual(field(hand), ["Black Cat"], "not for one from its hand");
  assert.deepEqual(field(plays(["Zombie"], { buried: ["Poxwalkers"] })), ["Zombie"], "a token is not cast");
  assert.ok(field(plays([], { buried: ["Poxwalkers", "Moan of the Unhallowed"] })).includes("Poxwalkers"));
});
card("Aphetto Vulture", () => {
  const it = table({ field: ["Aphetto Vulture"], buried: ["Syphon Flesh", "Grave Titan"], library: ["Black Cat"], only: true });
  assert.deepEqual(words(it, it.ids.field[0]), ["flying"]);
  kill(it, it.ids.field[0]);
  run(it);
  assert.equal(it.game.seats[1].zones.library[0], it.ids.field[0], "the only Zombie there is itself");
  const other = died("Aphetto Vulture", { buried: ["Gravedigger"] });
  assert.equal(names(other, 1, "library").length, 1);
});
card("Sibsig Muckdraggers", () => {
  const it = wakes({ library: ["Sibsig Muckdraggers"], buried: ["Grave Titan", "Syphon Flesh"], only: true });
  run(it, {}, ({ action }) => action?.do === "cast");
  assert.deepEqual([names(it, 1, "hand"), names(it, 1, "graveyard")], [["Grave Titan"], ["Syphon Flesh"]]);
});
card("Undead Hand Ninja", () => {
  const it = table({ field: ["Undead Hand Ninja"], buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.deepEqual(words(it, it.ids.field[0]), ["deathtouch"]);
  exile(it, ...it.ids.buried.slice(0, 2));
  run(it);
  assert.equal(life(it), 19, "two at once are one time");
  exile(it, it.ids.buried[2]);
  run(it);
  assert.equal(life(it), 19, "a sorcery is no creature");
});

card("Spiteful Returned", () => {
  const it = fights("Spiteful Returned", { mine: [bear()] });
  assert.deepEqual([life(it), size(it, it.ids.field[0])], [18, "1/1"]);
});
card("Diregraf Scavenger", () => {
  const comes = (mine, buried = []) => {
    const it = table({ library: ["Diregraf Scavenger"], mine, buried, only: true });
    if (mine.length) kill(it, ...it.ids.mine);
    act(it, { do: "wake" });
    upTo(it, "attack");
    return [life(it), names(it, 0, "exile"), names(it, 1, "exile")];
  };
  assert.deepEqual(comes([bear(), relic()], ["Black Cat"]), [18, ["Bear"], []]);
  assert.deepEqual(comes([relic()], ["Black Cat"]), [18, [], ["Black Cat"]]);
  assert.deepEqual(comes([relic()]), [20, ["Relic"], []], "it was no creature");
  assert.deepEqual(comes([]), [20, [], []]);
  const it = plays(["Diregraf Scavenger"]);
  assert.deepEqual(words(it, ones(it, "Diregraf Scavenger")[0]), ["deathtouch"]);
});
card("Calculating Lich", () => {
  const it = wakes({ field: ["Calculating Lich", "Zombie", "Grave Titan"], only: true });
  upTo(it);
  assert.equal(life(it), 17, "one for each that attacks, itself too, and not for the two that came later");
  assert.deepEqual(words(it, it.ids.field[0]), ["menace"]);
});
card("Escaped Null", () => {
  const it = fights("Escaped Null", { mine: [bear("A", "1/6")] });
  run(it);
  assert.equal(size(it, it.ids.field[0]), "6/2");
  run(it, true);
  assert.deepEqual([names(it, 0, "graveyard"), size(it, it.ids.field[0])], [["A"], "1/2"]);
  const free = fights("Escaped Null", { blocked: false });
  run(free, true);
  assert.equal(life(free), 19);
});
for (const [name, n] of [
  ["Wildfire Eternal", 4],
  ["Spellweaver Eternal", 2],
])
  card(name, () => {
    const it = wakes({ field: [name], mine: [bear("Wall", "0/9")], only: true });
    upTo(it);
    const blocks = { [it.ids.field[0]]: it.ids.mine };
    assert.equal(Horde.foresee(it.game, blocks).life, n);
    act(it, { do: "block", blocks });
    run(it);
    assert.equal(life(it), 20 - n);
    if (name === "Wildfire Eternal") return;
    const cast = plays(["Syphon Flesh", "Black Cat"], { field: [name], set: { plays: 2 } });
    assert.equal(size(cast, cast.ids.field[0]), "3/2", "a sorcery, and not the creature");
    run(cast, true);
    assert.equal(size(cast, cast.ids.field[0]), "2/1");
  });
card("Glissa, the Traitor", () => {
  const it = table({
    field: ["Glissa, the Traitor", "Zombie"],
    buried: ["Cursecloth Wrappings", "Black Cat"],
    mine: [bear("A"), bear("B")],
  });
  assert.deepEqual(words(it, it.ids.field[0]), ["deathtouch", "first strike"]);
  kill(it, it.ids.field[1]);
  run(it);
  assert.deepEqual(names(it, 1, "hand"), [], "not for one of its own");
  kill(it, ...it.ids.mine);
  run(it);
  assert.deepEqual([names(it, 1, "hand"), names(it, 1, "graveyard")], [["Cursecloth Wrappings"], ["Black Cat"]]);
});
card("Binding Mummy", () => {
  const mine = [bear("A"), bear("B"), bear("C", "2/2", "Protection from white")],
    it = plays(["Zombie", "Overseer of the Damned"], { field: ["Binding Mummy"], mine: [...mine, relic()] });
  assert.equal(it.game.seats[0].zones.battlefield.filter((id) => tapped(it, id)).length, 1, "the Demon is no Zombie");
  const more = plays(["Zombie", "Zombie", "Zombie", "Black Cat"], { field: ["Binding Mummy"], mine });
  assert.deepEqual(more.ids.mine.map((id) => tapped(more, id)), [true, true, false]);
  const own = plays(["Binding Mummy"], { mine });
  assert.ok(own.ids.mine.every((id) => !tapped(own, id)), "not for itself");
});
card("Stitched Mangler", () => {
  const it = plays(["Stitched Mangler"], { mine: [bear("A"), bear("B", "2/2", "Hexproof")] }),
    [a, b] = it.ids.mine;
  assert.deepEqual([a, b, ones(it, "Stitched Mangler")[0]].map((id) => tapped(it, id)), [true, false, true]);
  run(it, true);
  assert.equal(it.game.seats[1].zones.battlefield.length, 1);
  assert.equal(tapped(it, a), true, "it does not untap in the next turn of the person");
  act(it, { do: "wake" });
  run(it, true);
  assert.equal(tapped(it, a), false);
});
test("fear, intimidate and skulk keep away who cannot block", () => {
  const mine = [
    elf("Green", "1/1"),
    bear("Dark", "1/1", "", "Creature — Rat"),
    bear("Golem", "3/3", "", "Artifact Creature — Golem"),
  ];
  mine[0].english.mana_cost = "{G}";
  // Green, and black only in what it costs to use it.
  mine[0].english.color_identity = ["B", "G"];
  mine[1].english.mana_cost = "{B}";
  assert.deepEqual(stoppers("Severed Legion", mine), ["Dark", "Golem"]);
  assert.deepEqual(stoppers("Rancid Rats", mine), ["Dark", "Green"]);
  assert.deepEqual(stoppers("Zombie", mine), ["Dark", "Golem", "Green"]);
});
card("Severed Legion", () => {
  assert.deepEqual(stoppers("Severed Legion", [bear()]), []);
  const it = plays(["Severed Legion"]);
  assert.deepEqual([size(it, ones(it, "Severed Legion")[0]), words(it, ones(it, "Severed Legion")[0])], ["2/2", ["fear"]]);
});
card("Rancid Rats", () => {
  assert.deepEqual(stoppers("Rancid Rats", [bear("A", "2/2"), bear("B", "1/4")]), ["B"]);
  const it = plays(["Rancid Rats"]);
  assert.deepEqual(words(it, ones(it, "Rancid Rats")[0]), ["deathtouch", "skulk"]);
});
card("Woebearer", () => {
  assert.deepEqual(stoppers("Woebearer", [bear()]), []);
  const it = fights("Woebearer", { blocked: false, buried: ["Black Cat", "Syphon Flesh"] });
  run(it, true);
  assert.deepEqual([life(it), names(it, 1, "hand")], [18, ["Black Cat"]]);
});
card("Order of Yawgmoth", () => {
  assert.deepEqual(stoppers("Order of Yawgmoth", [bear()]), []);
  const it = fights("Order of Yawgmoth", { blocked: false, hand: [bear("A"), bear("B")] }),
    { ask } = run(it, { damage: true });
  assert.deepEqual([ask.kind, ask.n, life(it)], ["discard", 1, 18]);
  act(it, { do: "answer", ids: [it.ids.hand[0]] });
  assert.deepEqual(names(it, 0, "graveyard"), ["A"]);
});

card("Miasmic Mummy", () => {
  const it = table({ library: ["Miasmic Mummy", "Black Cat"], hand: [bear("A"), bear("B")], only: true });
  it.do({ type: "move", ids: [it.ids.library[1]], zone: "hand", seat: 1 });
  act(it, { do: "wake" });
  const { ask } = run(it);
  assert.deepEqual([ask.kind, ask.n, ask.ids], ["discard", 1, it.ids.hand]);
  act(it, { do: "answer", ids: [it.ids.hand[1]] });
  assert.deepEqual([names(it, 0, "graveyard"), names(it, 1, "graveyard"), names(it, 1, "hand")], [["B"], ["Black Cat"], []]);
});
card("Haunted Cadaver", () => {
  const hand = [bear("A"), bear("B"), bear("C"), bear("D")],
    hits = (hand) => {
      const it = fights("Haunted Cadaver", { blocked: false, hand });
      run(it, { damage: true, discard: ({ ids }) => [ids[0]] }, ({ action }) => action?.do === "end");
      return [names(it, 0, "hand").length, field(it)];
    };
  assert.deepEqual(hits(hand), [1, []]);
  assert.deepEqual(hits(hand.slice(2)), [0, []]);
  assert.deepEqual(hits(hand.slice(3)), [1, ["Haunted Cadaver"]], "it may, and for one card it does not");
});
card("Noxious Ghoul", () => {
  const mine = [bear("A", "1/1"), bear("B", "4/4", "Hexproof"), ghoul()],
    it = plays(["Noxious Ghoul"], { field: ["Grave Titan"], mine });
  assert.deepEqual([names(it, 0, "graveyard"), size(it, it.ids.mine[1]), size(it, it.ids.field[0])], [["A"], "3/3", "5/5"]);
  assert.deepEqual([size(it, it.ids.mine[2]), size(it, ones(it, "Noxious Ghoul")[0])], ["2/2", "3/3"]);
  const more = plays(["Zombie", "Zombie", "Overseer of the Damned"], { field: ["Noxious Ghoul"], mine: [bear("B", "4/4", "Hexproof")] });
  assert.equal(size(more, more.ids.mine[0]), "2/2", "one for each Zombie, and none for the Demon");
});
card("Plague Dogs", () => {
  const it = died("Plague Dogs", { with: ["Engine Rat", "Zombie"], mine: [bear("A", "1/1"), bear("B", "3/3", "Hexproof")] });
  assert.deepEqual([field(it), names(it, 0, "graveyard")], [["Zombie"], ["A"]]);
  assert.deepEqual([size(it, it.ids.field[2]), size(it, it.ids.mine[1])], ["1/1", "2/2"]);
});
card("Feeding Frenzy", () => {
  const it = plays(["Feeding Frenzy"], { field: ["Zombie", "Black Cat"], mine: [bear("A", "5/5")] });
  assert.equal(size(it, it.ids.mine[0]), "3/3");
  const both = plays(["Feeding Frenzy"], { field: ["Zombie"], mine: [ghoul()] });
  assert.deepEqual(names(both, 0, "graveyard"), ["Ghoul"], "a Zombie of the person counts too");
  assert.deepEqual(field(plays(["Feeding Frenzy"], { field: ["Engine Rat"] })), ["Engine Rat"]);
});
card("Deadly Plot", () => {
  const walker = entry("Walker", "Legendary Planeswalker — Jace"),
    it = plays(["Deadly Plot"], { mine: [walker, relic(), bear("A", "2/2", "Hexproof")] });
  assert.deepEqual(names(it, 0, "graveyard"), ["Walker"]);
  const back = plays(["Deadly Plot"], { buried: ["Black Cat", "Grave Titan"] });
  assert.deepEqual([field(back), tapped(back, back.ids.buried[0])], [["Black Cat"], true]);
  const seen = new Set();
  for (let seed = 1; seed < 20; seed++) {
    const one = plays(["Deadly Plot"], { seed, buried: ["Black Cat"], mine: [bear()] });
    seen.add(names(one, 0, "graveyard").length + field(one).length);
    seen.add(field(one).join() || "killed");
  }
  assert.deepEqual([...seen].sort(), [1, "Black Cat", "killed"], "one of the two, and never both");
});
card("Shambling Goblin", () => {
  const it = died("Shambling Goblin", { mine: [bear()] });
  assert.equal(size(it, it.ids.mine[0]), "1/1");
  assert.deepEqual(field(died("Shambling Goblin", { with: ["Engine Rat"] })), ["Engine Rat"], "never one of its own");
});
card("Rot-Tide Gargantua", () => {
  const it = wakes({ library: ["Rot-Tide Gargantua"], field: ["Zombie"], mine: [bear("A"), bear("B")], only: true }),
    { ask } = run(it);
  assert.deepEqual([ask.kind, ask.n, many(it, "Zombie")], ["sacrifice", 1, 0]);
  act(it, { do: "answer", ids: [it.ids.mine[0]] });
  assert.deepEqual(names(it, 0, "graveyard"), ["A"]);
  assert.equal(many(plays(["Rot-Tide Gargantua"], { field: ["Zombie"] }), "Zombie"), 1, "with nobody to lose it exploits nobody");
  const none = plays(["Rot-Tide Gargantua"], { field: ["Black Cat"], mine: [bear()] });
  assert.deepEqual([many(none, "Black Cat"), names(none, 0, "battlefield")], [1, ["Bear"]]);
});
card("Silumgar Butcher", () => {
  const it = plays(["Silumgar Butcher"], { field: ["Zombie"], mine: [bear("A", "5/5")] });
  assert.deepEqual([size(it, it.ids.mine[0]), many(it, "Zombie")], ["2/2", 0]);
  const safe = plays(["Silumgar Butcher"], { field: ["Zombie"], mine: [bear("A", "2/2", "Hexproof")] });
  assert.equal(many(safe, "Zombie"), 1);
});
card("Ravenous Rotbelly", () => {
  const scene = { library: ["Ravenous Rotbelly"], field: [...Array(4).fill("Zombie"), "Black Cat"], only: true },
    lost = (n) => {
      const it = wakes({ ...scene, mine: Array.from({ length: n }, (_, i) => bear("Bear " + i)) });
      run(it, { sacrifice: ({ ids }) => [ids[0]] }, ({ action }) => action?.do === "attack");
      return [many(it, "Zombie"), names(it, 0, "graveyard").length, many(it, "Black Cat")];
    };
  assert.deepEqual([lost(5), lost(2), lost(0)], [[1, 3, 1], [2, 2, 1], [4, 0, 1]]);
});
card("Agent of Erebos", () => {
  const it = table({ library: ["Agent of Erebos"], buried: ["Black Cat"], mine: [bear(), relic()], only: true });
  kill(it, ...it.ids.mine);
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.deepEqual([names(it, 0, "graveyard"), names(it, 1, "graveyard")], [[], ["Black Cat"]]);
  const comes = (library) => {
    const more = table({ library, field: ["Agent of Erebos"], mine: [bear()], only: true });
    kill(more, ...more.ids.mine);
    run(more);
    act(more, { do: "wake" });
    upTo(more, "attack");
    return names(more, 0, "graveyard").length;
  };
  assert.deepEqual([comes(["Graf Harvest"]), comes(["Gravedigger"])], [0, 1], "another enchantment, and nothing else");
});
card("Thraximundar", () => {
  const it = wakes({ field: ["Thraximundar"], mine: [bear("A"), bear("B")], only: true }),
    [id] = it.ids.field,
    { ask } = run(it);
  assert.deepEqual([ask.kind, ask.n, words(it, id)], ["sacrifice", 1, ["haste"]]);
  act(it, { do: "answer", ids: [it.ids.mine[0]] });
  upTo(it);
  assert.deepEqual([size(it, id), names(it, 0, "graveyard")], ["7/7", ["A"]]);
  run(it, true);
  kill(it, it.ids.mine[1]);
  run(it);
  assert.equal(size(it, id), "7/7", "one that only dies was not sacrificed");
  // One of the horde too: what is decayed is sacrificed after the attack.
  const own = wakes({ field: ["Thraximundar"], library: ["Falcon Abomination"], only: true });
  run(own, true);
  assert.equal(size(own, own.ids.field[0]), "7/7");
  const relics = table({ field: ["Thraximundar"], mine: [relic(), bear()] });
  relics.do({ type: "move", ids: [relics.ids.mine[0]], zone: "graveyard", sacrifice: true });
  run(relics);
  assert.equal(size(relics, relics.ids.field[0]), "6/6", "no creature");
  relics.do({ type: "move", ids: [relics.ids.mine[1]], zone: "graveyard", sacrifice: true });
  run(relics);
  assert.equal(size(relics, relics.ids.field[0]), "7/7", "whoever asked for it");
});

card("Lord of the Undead", () => {
  const it = table({ field: ["Lord of the Undead", "Zombie", "Grave Titan"], mine: [ghoul(), bear()] }),
    [lord, zombie, titan] = it.ids.field;
  assert.deepEqual([size(it, lord), size(it, zombie), size(it, titan)], ["2/2", "3/3", "6/6"]);
  assert.deepEqual(it.ids.mine.map((id) => size(it, id)), ["3/3", "2/2"], "the Zombies of everybody");
  kill(it, lord);
  assert.equal(size(it, it.ids.mine[0]), "2/2");
});
card("Narfi, Betrayer King", () => {
  const it = table({ field: ["Narfi, Betrayer King", "Zombie", "Grave Titan", "Graf Harvest"], mine: [ghoul()] }),
    [king, zombie, titan] = it.ids.field;
  assert.deepEqual([size(it, king), size(it, zombie), size(it, titan), size(it, it.ids.mine[0])], ["4/3", "3/3", "6/6", "2/2"]);
});
for (const [name, own] of [
  ["Jarad, Golgari Lich Lord", []],
  ["Wight of the Reliquary", ["vigilance"]],
])
  card(name, () => {
    const it = table({ field: [name], buried: ["Black Cat", "Grave Titan", "Syphon Flesh"], mine: [bear()] }),
      [id] = it.ids.field;
    kill(it, ...it.ids.mine);
    assert.deepEqual([size(it, id), words(it, id)], ["4/4", own], "only its own graveyard");
    exile(it, it.ids.buried[0]);
    assert.equal(size(it, id), "3/3");
  });
card("Deathbringer Thoctar", () => {
  const it = table({ field: ["Deathbringer Thoctar", "Zombie"], mine: [bear(), relic()] });
  kill(it, it.ids.field[1], ...it.ids.mine);
  run(it);
  assert.equal(size(it, it.ids.field[0]), "5/5", "a creature of each side");
});
card("Drakestown Forgotten", () => {
  const it = table({ library: ["Drakestown Forgotten"], buried: ["Black Cat", "Syphon Flesh"], mine: [bear("A"), bear("B")], only: true });
  kill(it, ...it.ids.mine);
  act(it, { do: "wake" });
  upTo(it, "attack");
  assert.equal(size(it, ones(it, "Drakestown Forgotten")[0]), "3/3");
  assert.deepEqual(names(plays(["Drakestown Forgotten"]), 1, "graveyard"), ["Drakestown Forgotten"]);
});
card("In Oketra's Name", () => {
  const it = plays(["In Oketra's Name"], { field: ["Zombie", "Grave Titan"], mine: [bear()] });
  assert.deepEqual([...it.ids.field, ...it.ids.mine].map((id) => size(it, id)), ["4/3", "7/7", "2/2"]);
  run(it, true);
  assert.equal(size(it, it.ids.field[0]), "2/2");
});
card("Blind Creeper", () => {
  const it = plays(["Black Cat"], { field: ["Blind Creeper"] });
  assert.equal(size(it, it.ids.field[0]), "2/2");
  run(it, true);
  assert.equal(size(it, it.ids.field[0]), "3/3", "until the end of the turn");
  const own = table({ field: ["Blind Creeper"], hand: [bear("A"), bear("B"), bear("C")] });
  for (const id of own.ids.hand) {
    own.do({ type: "move", ids: [id], zone: "battlefield" });
    run(own);
  }
  assert.deepEqual(names(own, 1, "graveyard"), ["Blind Creeper"], "three spells of the person kill it");
});

card("Bladewing, Deathless Tyrant", () => {
  const it = fights("Bladewing, Deathless Tyrant", { blocked: false, buried: ["Black Cat", "Grave Titan", "Syphon Flesh"] });
  assert.deepEqual(words(it, it.ids.field[0]), ["flying", "haste"]);
  run(it, true);
  assert.deepEqual([life(it), many(it, "Zombie Knight")], [14, 2]);
});
card("Geralf, Visionary Stitcher", () => {
  const it = table({ field: ["Geralf, Visionary Stitcher", "Zombie", "Grave Titan"] });
  assert.deepEqual(it.ids.field.map((id) => words(it, id)), [[], ["flying"], ["deathtouch"]]);
});
card("Silumgar Scavenger", () => {
  const it = plays(["Silumgar Scavenger"], { field: ["Zombie", "Black Cat"], mine: [bear()] }),
    [bird] = ones(it, "Silumgar Scavenger");
  assert.deepEqual([many(it, "Zombie"), words(it, bird)], [1, ["flying"]], "it may exploit, and does not");
  kill(it, ...it.ids.field, ...it.ids.mine);
  run(it, {}, ({ ask, action }) => ask || action.do === "attack");
  assert.equal(size(it, bird), "4/5", "two of its own");
});

card("Invade the City", () => {
  const it = plays(["Invade the City"], { buried: ["Syphon Flesh", "Victim of Night", "Black Cat"] });
  assert.equal(size(it, ones(it, "Zombie Army")[0]), "2/2");
  assert.deepEqual(field(plays(["Invade the City"])), [], "an Army of nothing is gone at once");
});
card("Dreadhorde Arcanist", () => {
  const scene = { field: ["Dreadhorde Arcanist"], only: true },
    it = wakes({ ...scene, buried: ["Vile Rebirth", "Black Cat", "Syphon Flesh"] });
  upTo(it);
  assert.deepEqual([many(it, "Zombie"), names(it, 1, "exile")], [1, ["Black Cat", "Vile Rebirth"]]);
  assert.deepEqual(names(it, 1, "graveyard"), ["Syphon Flesh"], "that one costs more than its power");
  assert.deepEqual(words(it, it.ids.field[0]), ["trample"]);
  const none = wakes({ ...scene, buried: ["Syphon Flesh"] });
  upTo(none);
  assert.deepEqual(names(none, 1, "graveyard"), ["Syphon Flesh"]);
});

test("every card of the list has a rule, a test, and the numbers of Scryfall", () => {
  const { list, moods } = HORDES.zombies,
    isToken = ({ set, number }) =>
      /^Token/.test(CARDS.find((card) => card.set === set && card.collector_number === number).type_line);
  assert.equal(CARDS.length, list.length);
  assert.equal(list[0].set + list[0].number, "tfdn15", "older lists of cards in a browser have this Zombie");
  const cards = list.filter((line) => !isToken(line));
  for (const line of cards) {
    assert.ok(RULES[line.name], line.name);
    assert.ok(tested.has(line.name), `${line.name} has no test`);
    assert.ok(line.weight >= 1 && line.weight <= 3, line.name);
    for (const mood of line.moods) assert.ok(mood in moods, `${line.name}: ${mood}`);
  }
  assert.equal(new Set(cards.map(({ name }) => name)).size, cards.length);
  assert.equal(Object.keys(RULES).length, cards.length);
  assert.equal(tested.size, cards.length);
  assert.deepEqual(Object.keys(DECK.made).sort(), ["Decayed", "Zombie", "Zombie Army", "Zombie Knight", "Zombie Warrior"]);
});
