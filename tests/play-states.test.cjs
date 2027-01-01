"use strict";
// What the table keeps for a while: more turns and more combats, creatures that regenerate, damage
// that is prevented, and what lasts until the next turn. Each of them ends when it should, goes back
// with an undo, and is used by the horde, by the race and by the ghost.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, entry, table, run } = require("./helpers/horde-table.cjs"),
  Modes = require("./helpers/play-modes.cjs"),
  Effects = require("../src/play/effects.js"),
  Answers = require("../src/play/answers.js"),
  Offers = require("../src/play/offers.js"),
  Conditions = require("../src/play/conditions.js");

const act = (it, step) => it.do({ type: "horde", ...step }),
  bear = (name = "Bear", pt = "2/2", text, type = "Creature — Bear") => entry(name, type, pt, text),
  life = (it) => it.game.seats[0].life,
  has = (it, id, zone = "battlefield") => it.game.seats.some(({ zones }) => zones[zone].includes(id)),
  size = (it, id) => Game.strengthOf(it.game, it.game.cards[id]).join("/"),
  words = (it, id) => Object.keys(it.game.cards[id].gains || {}),
  toPhase = (it, to) => it.do({ type: "phase", to });
// The turn of the horde up to its attack, and the blows of it with these blocks.
const attacked = (scene) => {
    const it = table(scene);
    act(it, { do: "wake" });
    run(it, {});
    return it;
  },
  blows = (it, blocks = {}) => {
    act(it, { do: "block", blocks });
    return run(it, { damage: true }, ({ action }) => action?.do === "end");
  };
const deck = [
  Modes.entry("Forest", "Basic Land — Forest", {}, { qty: 24 }),
  Modes.creature("Bear", 2, 2, 2, "", { qty: 12 }),
  Modes.creature("Giant", 6, 6, 6, "", { qty: 8 }),
];
function alone(mode) {
  const it = Modes.start(deck, { seed: 5 });
  if (mode) it.do({ seed: 5, at: 1000, ...mode });
  it.do({ type: "keep" });
  return it;
}

/* ---- How long it lasts ---- */

test("what lasts until the next turn goes through the turn of the horde, and ends with the next one of the person", () => {
  const it = table({ mine: [bear()], library: ["Zombie"], life: 500 }),
    [one] = it.ids.mine;
  it.do({ type: "strength", ids: [one], until: [1, 1] });
  it.do({ type: "strength", ids: [one], until: [2, 0], till: "next" });
  it.do({ type: "strength", ids: [one], until: [0, 3], till: "nextEnd" });
  for (const [word, brief] of [["haste", true], ["flying", "next"], ["reach", "nextEnd"], ["menace", false]]) it.do({ type: "gain", ids: [one], word, brief });
  assert.equal(size(it, one), "5/6");
  act(it, { do: "wake" });
  assert.deepEqual([size(it, one), words(it, one)], ["4/5", ["flying", "reach", "menace"]]);
  run(it, true);
  assert.equal(it.game.horde.on, false);
  assert.deepEqual([size(it, one), words(it, one)], ["2/5", ["reach", "menace"]]);
  it.do({ type: "turn" });
  assert.deepEqual([size(it, one), words(it, one)], ["2/2", ["menace"]]);
  it.undo();
  assert.deepEqual([size(it, one), words(it, one)], ["2/5", ["reach", "menace"]]);
});

test("what was given in the turn of the horde until the next turn ends with that turn of the horde", () => {
  const it = attacked({ mine: [bear()], field: ["Zombie"] }),
    [one] = it.ids.mine;
  it.do({ type: "gain", ids: [one], word: "flying", brief: "next" });
  assert.deepEqual(words(it, one), ["flying"]);
  run(it, true);
  assert.deepEqual([it.game.horde.on, words(it, one)], [false, []]);
});

/* ---- Turns ---- */

test("one more turn comes before the one of the horde, and then the horde plays", () => {
  const it = table({ library: ["Zombie"], life: 500 }),
    turn = it.game.turn;
  it.do({ type: "extra", turns: 2 });
  assert.deepEqual(Horde.pass(it.game), { type: "turn" });
  it.do(Horde.pass(it.game));
  it.do(Horde.pass(it.game));
  assert.deepEqual([it.game.turn, it.game.extra, it.game.horde.turns], [turn + 2, undefined, 0]);
  // The turns that were added do not count for the ones it waits for.
  assert.equal(Horde.pass(it.game).do, "wake");
  const early = table({ library: ["Zombie"], set: { prep: 3 } });
  early.do({ type: "extra", turns: 1 });
  early.do(Horde.pass(early.game));
  assert.equal(early.game.horde.late, 1);
});

test("the turn that comes after the horde is never the extra one", () => {
  const it = table({ library: ["Zombie"], life: 500 });
  act(it, { do: "wake" });
  it.do({ type: "extra", turns: 1 });
  run(it, true);
  assert.deepEqual([it.game.horde.on, it.game.extra], [false, 1]);
  assert.equal(Horde.pass(it.game).type, "turn");
  it.do(Horde.pass(it.game));
  assert.equal(Horde.pass(it.game).do, "wake");
});

test("nobody else plays before an extra turn: no opponent of the race draws and the ghost does nothing", () => {
  const it = alone({ type: "ghost", level: "hard" });
  for (let i = 0; i < 12; i++) it.do({ type: "turn" });
  for (let i = 0; i < 25; i++) {
    for (const { id } of it.game.ghost.asks) it.do({ type: "answer", id, ok: false });
    it.do({ type: "extra", turns: 1 });
    it.do({ type: "turn" });
    assert.deepEqual(it.game.ghost.asks, []);
  }
});

/* ---- Combats ---- */

test("an additional combat follows the phase it was said in", () => {
  const it = alone(),
    phases = () => {
      const all = [];
      for (let to; (to = Game.nextStop(it.game)) && all.length < 9; ) (toPhase(it, to), all.push(to));
      return all;
    };
  // In the main phase, with another main phase after it: and then the combat of every turn.
  it.do({ type: "extra", combats: 1, main: true });
  assert.deepEqual(phases(), ["combat", "second", "combat", "second"]);
  it.do({ type: "turn" });
  // In the combat itself.
  toPhase(it, "combat");
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "second"]);
  assert.equal(it.game.past.again, 1);
  it.do({ type: "turn" });
  // In the combat, and heard once the blows were dealt.
  toPhase(it, "combat");
  toPhase(it, "second");
  it.do({ type: "extra", combats: 1, over: true });
  assert.deepEqual(phases(), ["combat", "second"]);
  it.do({ type: "turn" });
  // In the last main phase, with nothing after that combat but the end.
  toPhase(it, "combat");
  toPhase(it, "second");
  it.do({ type: "extra", combats: 1 });
  assert.deepEqual(phases(), ["combat", "end"]);
  it.do({ type: "turn" });
  assert.deepEqual([it.game.ahead, Game.nextStop(it.game)], [undefined, "combat"]);
});

test("in the race the blows of an attack lead to the other combat", () => {
  const it = alone({ type: "race", foes: 1 }),
    [giant] = Modes.field(it, "Giant");
  it.do({ type: "turn" });
  toPhase(it, "combat");
  it.do({ type: "extra", combats: 1 });
  it.do({ type: "attack", ids: [giant] });
  assert.deepEqual([it.game.phase, it.game.past.again], ["combat", 1]);
  it.do({ type: "untap", ids: [giant] });
  it.do({ type: "attack", ids: [giant] });
  assert.deepEqual([it.game.phase, it.game.race.foes[0].life], ["second", 8]);
});

test("the first combat of the turn is known from the others", () => {
  const it = alone();
  toPhase(it, "combat");
  assert.equal(Conditions.holds(it.game, null, { phase: "first" }), true);
  it.do({ type: "extra", combats: 1 });
  toPhase(it, "combat");
  assert.equal(Conditions.holds(it.game, null, { phase: "first" }), false);
  it.do({ type: "turn" });
  assert.equal(Conditions.holds(it.game, null, { phase: "first" }), true);
});

/* ---- Regeneration ---- */

test("one that regenerates stays in a combat with the horde, tapped and out of the fight", () => {
  const it = attacked({ mine: [bear("Troll", "1/1"), bear("Bear", "1/1")], field: ["Zombie", "Zombie"] }),
    [troll, other] = it.ids.mine,
    [a, b] = it.ids.field;
  it.do({ type: "regenerate", ids: [troll] });
  blows(it, { [a]: [troll], [b]: [other] });
  assert.deepEqual([has(it, troll), has(it, other)], [true, false]);
  assert.deepEqual([it.game.cards[troll].tapped, it.game.cards[troll].regen], [true, undefined]);
});

test("one that regenerated before the blows is out of the combat, and what it blocked stays blocked", () => {
  const it = attacked({ mine: [bear("Troll", "5/5")], field: ["Zombie"] }),
    [troll] = it.ids.mine,
    [zombie] = it.ids.field,
    before = life(it);
  act(it, { do: "block", blocks: { [zombie]: [troll] } });
  it.do({ type: "regenerate", ids: [troll] });
  it.do({ type: "regenerate", ids: [troll], used: true });
  // Whatever else came to attack.
  it.do({ type: "fog", rule: { by: it.game.horde.combat.attackers.filter((id) => id !== zombie) } });
  run(it, { damage: true }, ({ action }) => action?.do === "end");
  assert.deepEqual([life(it), has(it, zombie), has(it, troll)], [before, true, true]);
});

test("regeneration is over with the turn, and is no use to what has no toughness or is not destroyed", () => {
  const it = attacked({ mine: [bear()], field: ["Zombie"] }),
    [one] = it.ids.mine;
  it.do({ type: "regenerate", ids: [one] });
  it.do({ type: "regenerate", ids: [one] });
  assert.equal(it.game.cards[one].regen, 2);
  run(it, { block: () => ({}), damage: true });
  assert.equal(it.game.cards[one].regen, undefined);
  it.do({ type: "regenerate", ids: [one] });
  it.do({ type: "move", ids: [one], zone: "graveyard" });
  assert.equal(has(it, one, "graveyard"), true);
  assert.equal(it.game.cards[one].regen, undefined);
});

test("the ghost destroys one that regenerates only with a card that says so", () => {
  for (const [card, stays] of [["Murder", true], ["Terminate", false], ["Swords to Plowshares", false]]) {
    const it = alone({ type: "ghost", level: "normal" }),
      [one] = Modes.field(it, "Bear"),
      ask = { id: "g99", kind: "spot", card, rival: 0, turn: it.game.turn, ids: [one] };
    it.do({ type: "regenerate", ids: [one] });
    const game = { ...it.game, ghost: { ...it.game.ghost, asks: [ask] } },
      { game: after } = Game.apply(game, { type: "answer", id: "g99", ok: true });
    assert.equal(after.seats[0].zones.battlefield.includes(one), stays, card);
  }
});

/* ---- Damage that is prevented ---- */

test("with a fog nobody is hurt in the combat of the horde, and it goes with the turn", () => {
  const it = attacked({ mine: [bear("Bear", "1/1")], field: ["Zombie", "Zombie"] }),
    [one] = it.ids.mine,
    [a, b] = it.ids.field,
    before = life(it);
  it.do({ type: "fog", rule: { combat: true } });
  blows(it, { [a]: [one] });
  assert.deepEqual([life(it), has(it, one), has(it, a), has(it, b)], [before, true, true, true]);
  run(it, true);
  assert.equal(it.game.fog, undefined);
});

test("protection from everything until the next turn goes through the turn of the horde", () => {
  const it = table({ library: ["Zombie"], field: ["Zombie"] });
  it.do({ type: "fog", rule: { to: ["you"], till: "next" } });
  act(it, { do: "wake" });
  run(it, true);
  assert.deepEqual([it.game.horde.on, life(it), it.game.fog], [false, 20, undefined]);
  assert.deepEqual(spell("You gain protection from everything until your next turn."), [{ do: "fog", to: ["you"], till: "next" }]);
});

test("a fog has who deals the damage and who takes it", () => {
  const it = table({ mine: [bear("Spider", "1/1", "", "Creature — Spider"), bear()], field: ["Zombie"] }),
    [spider, one] = it.ids.mine,
    [zombie] = it.ids.field,
    prevented = (rule, from, to, inCombat = true) => Game.prevented({ ...it.game, fog: [rule] }, from, to, inCombat);
  assert.equal(prevented({ combat: true }, zombie, "you", false), false);
  assert.deepEqual([prevented({ to: ["you"] }, zombie, "you"), prevented({ to: ["you"] }, zombie, one)], [true, false]);
  assert.deepEqual([prevented({ to: ["mine"] }, zombie, one), prevented({ to: ["mine"] }, one, zombie)], [true, false]);
  assert.deepEqual([prevented({ by: "theirs" }, zombie, one), prevented({ by: "theirs" }, one, zombie)], [true, false]);
  assert.deepEqual([prevented({ by: [one] }, one, zombie), prevented({ by: [one] }, spider, zombie)], [true, false]);
  assert.deepEqual([prevented({ without: ["Spider"] }, one, zombie), prevented({ without: ["Spider"] }, spider, zombie)], [true, false]);
  assert.deepEqual([prevented({ except: [one] }, one, zombie), prevented({ except: [one] }, spider, zombie)], [false, true]);
});

/* ---- What the cards say ---- */

const spell = (text) => Effects.spellOf(text, "Tester", "Instant")?.does,
  gone = (text) => spell(text)?.every((each) => each.do === "hand") ?? true;
test("more turns, more combats and regeneration are read", () => {
  assert.deepEqual(spell("Take an extra turn after this one."), [{ do: "turns", n: 1 }]);
  assert.deepEqual(spell("Target player takes two extra turns after this one."), [{ do: "turns", n: 2, on: { target: "player", n: 1 } }]);
  assert.deepEqual(spell("Untap all creatures you control. After this main phase, there is an additional combat phase followed by an additional main phase.")[1], {
    do: "combats",
    n: 1,
    main: true,
    from: "main",
  });
  assert.deepEqual(spell("Regenerate target creature."), [{ do: "regenerate", on: { target: { types: [["Creature"]] }, side: "any", n: 1 } }]);
  assert.equal(spell("Destroy target creature. It can't be regenerated.")[0].final, true);
  assert.ok(gone("Target opponent takes an extra turn after this one."));
  assert.ok(gone("There is an additional upkeep step after this step."));
});

test("damage that is prevented is read with who deals it and who takes it, and no other", () => {
  for (const [text, item] of [
    ["Prevent all combat damage that would be dealt this turn.", { combat: true }],
    ["Prevent all combat damage that would be dealt this turn by non-Spider creatures.", { combat: true, without: ["Spider"] }],
    ["Prevent all combat damage that would be dealt by nongreen creatures this turn.", { combat: true, hue: "G" }],
    ["Prevent all damage that would be dealt to you and creatures you control this turn.", { to: ["you", "mine"] }],
    ["Prevent all damage that would be dealt this turn by creatures your opponents control.", { by: "theirs" }],
    ["Prevent all damage that would be dealt by a source of your choice this turn.", { on: { choose: {}, side: "any", n: 1 }, way: "by" }],
    ["Prevent the next 3 damage that would be dealt to any target this turn.", { n: 3, on: { target: "any", n: 1 }, way: "to" }],
    ["The next time a black or red source of your choice would deal damage to you this turn, prevent that damage. You gain life equal to the damage prevented this way.", { once: true, gain: true, to: ["you"], on: { choose: { color: ["B", "R"] }, side: "any", n: 1 }, way: "by" }],
  ])
    assert.deepEqual(spell(text), [{ do: "fog", ...item }], text);
  for (const text of [
    "Prevent all damage that red sources would deal to you this turn.",
    "The next time a source of the chosen kind would deal damage to you this turn, prevent that damage.",
    "Prevent all damage that would be dealt to target creature.",
  ])
    assert.ok(gone(text), text);
});

test("what lasts until the next turn is not for the turn, and a goaded creature is told from the others", () => {
  const [pump] = spell("Target creature gets -2/-0 until your next turn.");
  assert.deepEqual([pump.power, pump.till], [-2, "next"]);
  const [, give] = spell("Until the end of your next turn, creatures you control get +1/+1 and gain flying.");
  assert.deepEqual([give.words, give.till], [["flying"], "nextEnd"]);
  const [goad] = spell("Goad target creature.");
  assert.deepEqual([goad.words, goad.till], [["goaded"], "next"]);
  // Something that is neither a size nor a word is left to the person.
  assert.ok(gone("Until your next turn, target creature becomes a 1/1 Frog with base power and toughness 1/1."));
});

/* ---- And done ---- */

function offered(it, text, name = "Source") {
  const [offer] = Answers.read("When this creature enters, " + text, name, "Creature — Human"),
    [id] = it.ids?.mine || [it.game.seats[0].zones.battlefield[0]];
  return Offers.answer(it.game, [{ id, def: it.game.cards[id].def, side: 0, n: 1, does: offer.does, says: text }], () => null).action.then;
}
test("they are done as ordinary actions", () => {
  const it = table({ mine: [bear(), bear("Ogre", "3/3")], field: ["Zombie"] }),
    types = (text) => offered(it, text).map(({ type }) => type);
  assert.deepEqual(types("take an extra turn after this one."), ["extra"]);
  assert.deepEqual(types("regenerate each creature you control."), ["regenerate"]);
  assert.deepEqual(types("prevent all combat damage that would be dealt this turn."), ["fog"]);
});

test("what destroys spares the ones that regenerate, unless it says that it does not", () => {
  const it = table({ mine: [bear(), bear("Ogre", "3/3")] }),
    [, ogre] = it.ids.mine,
    last = (text) => offered(it, text).map(({ type, ids, used }) => [type, ids.includes(ogre), !!used]);
  it.do({ type: "regenerate", ids: [ogre] });
  assert.deepEqual(last("destroy all creatures."), [["regenerate", true, true], ["move", false, false]]);
  assert.deepEqual(last("destroy all creatures. They can't be regenerated."), [["move", true, false]]);
});

test("the ghost did not hit whoever had protection from everything until this turn", () => {
  let hits = 0;
  for (const safe of [false, true]) {
    const it = alone({ type: "ghost", level: "hard" });
    for (let i = 0; i < 40; i++) {
      for (const { id, kind } of it.game.ghost.asks) {
        if (kind === "attack") (assert.equal(safe, false), hits++);
        it.do({ type: "answer", id, ok: false });
      }
      if (safe) it.do({ type: "fog", rule: { to: ["you"], till: "next" } });
      it.do({ type: "turn" });
    }
  }
  assert.ok(hits > 0);
});

/* ---- Only some of the damage ---- */

const fog = (it, rule) => it.do({ type: "fog", rule }),
  powerOf = (it, ids = it.game.horde.combat.attackers) => ids.reduce((sum, id) => sum + Number(size(it, id).split("/")[0]), 0);
test("the next 3 damage to the person is taken from the blows, and what is left of it stays", () => {
  const it = attacked({ field: ["Zombie"], life: 20 }),
    power = powerOf(it);
  fog(it, { to: ["you"], left: power + 1 });
  blows(it);
  assert.equal(life(it), 20);
  assert.deepEqual(it.game.fog.map(({ left }) => left), [1]);
  it.undo();
  assert.deepEqual(it.game.fog.map(({ left }) => left), [power + 1]);
  const less = attacked({ field: ["Zombie", "Zombie"], life: 20 }),
    all = powerOf(less);
  fog(less, { to: ["you"], left: 1, gain: true });
  blows(less);
  // One less of the two blows, and one of life for it.
  assert.deepEqual([life(less), less.game.fog], [20 - all + 2, undefined]);
});

test("the next time one of them deals damage is over with that blow, and the others hit", () => {
  const it = attacked({ field: ["Zombie", "Zombie"], life: 20 }),
    [one] = it.ids.field,
    power = powerOf(it) - powerOf(it, [one]);
  fog(it, { by: [one], to: ["you"], once: true });
  blows(it);
  assert.deepEqual([life(it), it.game.fog], [20 - power, undefined]);
});

test("a creature lives through what is prevented, in the combat and out of it", () => {
  const it = attacked({ mine: [bear("Bear", "2/2")], field: ["Zombie"] }),
    [mine] = it.ids.mine,
    [foe] = it.ids.field;
  fog(it, { to: [mine], left: 2 });
  blows(it, { [foe]: [mine] });
  assert.ok(has(it, mine));
  const t = table({ mine: [bear("Bear", "2/2"), bear("Other", "2/2")] }),
    [a, b] = t.ids.mine,
    bolt = (ids, n) => Offers.answer(t.game, [{ id: null, side: 0, n: 1, does: [{ do: "damage", n, on: { target: "any", n: 2 } }], chosen: { 0: ids }, says: "words" }], () => null).action.then;
  fog(t, { to: [a], left: 2 });
  assert.deepEqual(bolt([a, b], 3), [{ type: "move", ids: [b], zone: "graveyard" }, { type: "fog", spent: { 1: 2 } }]);
  assert.deepEqual(bolt([a], 4).map(({ type }) => type), ["move", "fog"]);
  assert.deepEqual(bolt([b], 1), []);
});

/* ---- What does not untap ---- */

test("one that does not untap in the next step does in the one after, whoever has it", () => {
  const it = table({ mine: [bear(), bear("Ogre", "3/3")], library: ["Zombie"], life: 500 }),
    [one, two] = it.ids.mine,
    tapped = () => [one, two].map((id) => it.game.cards[id].tapped);
  it.do({ type: "tap", ids: [one, two] });
  it.do({ type: "freeze", ids: [one] });
  it.do({ type: "turn" });
  assert.deepEqual(tapped(), [true, false]);
  it.undo();
  assert.deepEqual(it.game.cards[one].frozen, { n: 1 });
  it.redo();
  it.do({ type: "turn" });
  assert.deepEqual(tapped(), [false, false]);
  // The turn of the horde is not the one of its controller.
  it.do({ type: "tap", ids: [one] });
  it.do({ type: "freeze", ids: [one] });
  act(it, { do: "wake" });
  assert.deepEqual(it.game.cards[one].frozen, { n: 1 });
  run(it, true);
  assert.deepEqual([tapped()[0], it.game.cards[one].frozen], [true, undefined]);
});

test("one that stays tapped while another card is tapped untaps with it", () => {
  const it = table({ mine: [bear(), bear("Gremlin", "1/1")] }),
    [one, other] = it.ids.mine;
  it.do({ type: "tap", ids: [one, other] });
  it.do({ type: "set", ids: [other], stay: true });
  it.do({ type: "freeze", ids: [one], by: other, tapped: true });
  for (let i = 0; i < 2; i++) it.do({ type: "turn" });
  assert.equal(it.game.cards[one].tapped, true);
  it.do({ type: "tap", ids: [other] });
  it.do({ type: "turn" });
  assert.deepEqual([it.game.cards[one].tapped, it.game.cards[one].frozen], [false, undefined]);
  it.do({ type: "freeze", ids: [one], by: other });
  it.do({ type: "set", ids: [one], stay: false });
  assert.equal(it.game.cards[one].frozen, undefined);
});

test("what does not untap is read, for its time or for as long as the card says", () => {
  const sleep = spell("Tap all creatures target player controls. Those creatures don't untap during that player's next untap step.");
  assert.deepEqual(sleep.at(-1), { do: "freeze", on: { same: 0 } });
  const reads = (text) => Answers.read(text, "Tester", "Creature — Elf")[0].does.at(-1);
  assert.deepEqual(reads("When this creature enters, tap target creature. It doesn't untap during its controller's untap step for as long as you control this creature."), { do: "freeze", on: { same: 0 }, by: "self" });
  assert.deepEqual(reads("Whenever a land you control enters, tap target creature an opponent controls. If that land is an Island, that creature doesn't untap during its controller's next untap step."), {
    do: "freeze",
    on: { same: 0 },
    if: { fits: { types: [["Island"]] }, on: { came: "card" } },
  });
  // All of them tapped already, they still stay so.
  const it = table({ field: ["Zombie", "Zombie"] });
  it.do({ type: "tap", ids: it.ids.field });
  const then = Offers.answer(it.game, [{ id: null, side: 0, n: 1, does: sleep, chosen: { 0: ["horde"] }, says: "words" }], () => null).action.then;
  assert.deepEqual(then.at(-1), { type: "freeze", ids: it.ids.field });
});
