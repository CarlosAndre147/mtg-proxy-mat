// What keeps a creature of the horde from attacking: a card that says it for sure, or the
// person. What asks the horde to pay keeps nobody.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, Record, entry, table, run } = require("./helpers/horde-table.cjs"),
  Combat = require("../src/play/combat.js"),
  Keywords = require("../src/play/keywords.js");

const aura = (text, name = "Aura") => entry(name, "Enchantment — Aura", null, "Enchant creature\n" + text),
  other = (text, name = "Other") => entry(name, "Enchantment", null, text),
  bars = (text) => Keywords.read(text)?.bars,
  hold = (it, ids, on) => it.do({ type: "horde", do: "hold", ids, on }),
  kept = (it) => it.ids.field.map((id) => Horde.keptBy(it.game, id));
// Who attacks in the turn that starts now.
function attack(it) {
  it.do({ type: "horde", do: "wake" });
  return run(it)?.ask?.attackers || [];
}

test("the sentences that keep a creature for sure are read, and no other", () => {
  for (const text of [
    "Enchanted creature can't attack or block.",
    "Enchanted creature can't attack.",
    "Enchanted creature can't attack or block, and its activated abilities can't be activated.",
    "Enchanted permanent can't attack or block, and its activated abilities can't be activated unless they're mana abilities.",
    "Enchanted permanent can't attack, block, or crew Vehicles. Its activated abilities can't be activated unless they're mana abilities.",
    "Enchanted creature loses all abilities and can't attack or block.",
    "Equipped creature can't attack or block.",
  ])
    assert.deepEqual(bars(text), [{ host: true }], text);
  assert.deepEqual(bars("Enchanted creature gets +2/+2, has vigilance, and can't attack you or planeswalkers you control."), [
    { host: true, you: true },
  ]);
  assert.deepEqual(bars("Creatures can't attack."), [{}]);
  assert.deepEqual(bars("Creatures without flying can't attack."), [{ free: ["flying"] }]);
  assert.deepEqual(bars("Creatures without flying or islandwalk can't attack."), [{ free: ["flying", "islandwalk"] }]);
  assert.deepEqual(bars("Creatures can't attack you."), [{ you: true }]);
  for (const text of [
    "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.",
    "As long as this creature is untapped, creatures can't attack you or planeswalkers you control unless their controller pays {1} for each of those creatures.",
    "Enchanted creature can't attack or block unless its controller pays {3}.",
    "Enchanted creature can't attack unless defending player controls an Island.",
    "As long as you control a Plains, enchanted creature can't attack.",
    "Creatures can't attack this turn.",
    "Creatures with power greater than the number of cards in your hand can't attack.",
    "Creatures of the chosen color without flying can't attack you.",
    "{2}{W}: Creatures can't attack you this turn.",
    "Enchanted creature can't be blocked.",
    'Enchanted creature has "Creatures can\'t attack."',
  ])
    assert.equal(bars(text), undefined, text);
});

test("an aura of the person keeps the creature it hangs from, until it goes", () => {
  const it = table({ field: ["Zombie", "Zombie"], hand: [aura("Enchanted creature can't attack or block.")], only: true }),
    [one, two] = it.ids.field,
    [pacifism] = it.ids.hand;
  assert.equal(Horde.threatOf(it.game).creatures, 2);
  it.do({ type: "move", ids: [pacifism], zone: "battlefield", on: one });
  assert.equal(it.game.cards[pacifism].on, one);
  assert.deepEqual(it.game.seats[0].zones.battlefield, [pacifism], "it is still the person's");
  assert.deepEqual(kept(it), [pacifism, null]);
  assert.deepEqual([Horde.threatOf(it.game).creatures, Horde.threatOf(it.game).n], [1, 2]);
  assert.deepEqual(Game.problems(it.game), []);
  const at = it.at;
  assert.deepEqual(attack(it), [two]);
  it.goTo(at);
  it.do({ type: "attach", ids: [pacifism], to: null });
  assert.deepEqual(kept(it), [null, null]);
  it.undo();
  it.do({ type: "move", ids: [pacifism], zone: "graveyard" });
  assert.deepEqual(attack(it), [one, two]);
});

test("an aura that came after the attack does not take it back", () => {
  const it = table({ field: ["Zombie"], hand: [aura("Enchanted creature can't attack or block.")], only: true }),
    [one] = it.ids.field;
  assert.deepEqual(attack(it), [one]);
  it.do({ type: "move", ids: it.ids.hand, zone: "battlefield", on: one });
  assert.deepEqual(Horde.next(it.game).ask.attackers, [one]);
});

test("a card for the whole table keeps those it names, and one that asks for mana keeps nobody", () => {
  const field = ["Zombie", "Carrion Screecher", "Zombie"],
    who = (text) => {
      const it = table({ field, mine: [other(text)], only: true });
      return attack(it).map((id) => Game.defOf(it.game, it.game.cards[id]).plain);
    };
  assert.deepEqual(who("Creatures without flying can't attack."), ["Carrion Screecher"]);
  assert.deepEqual(who("Creatures can't attack you."), []);
  assert.deepEqual(who("Creatures your opponents control can't attack."), []);
  assert.deepEqual(
    who("Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you."),
    field,
  );
});

test("the person's own creatures are kept by what is for everybody, not by what guards them", () => {
  const can = (text) => {
    const it = table({ mine: [entry("Bear", "Creature — Bear", "2/2"), other(text)] });
    return Combat.canAttack(it.game, it.ids.mine[0], Horde.view);
  };
  assert.equal(can("Creatures without flying can't attack."), false);
  assert.equal(can("Creatures can't attack you."), true);
  assert.equal(can("Creatures your opponents control can't attack."), true);
});

test("by hand it is kept until it is let go, turn after turn, and it can be undone", () => {
  const it = table({ field: ["Zombie", "Zombie"], only: true, life: 50 }),
    [one, two] = it.ids.field;
  hold(it, [one]);
  assert.deepEqual(kept(it), [one, null]);
  for (let turn = 0; turn < 2; turn++) {
    assert.deepEqual(attack(it), [two]);
    run(it, true);
  }
  hold(it, [one], false);
  assert.deepEqual(kept(it), [null, null]);
  it.undo();
  assert.deepEqual(kept(it), [one, null]);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.equal(Horde.keptBy(again.game, one), one, "a saved game keeps it");
});

test("kept in the middle of the attack, it leaves the combat, and undone it is back", () => {
  const it = table({ field: ["Zombie", "Zombie"], only: true }),
    [one, two] = it.ids.field;
  assert.deepEqual(attack(it), [one, two]);
  hold(it, [one]);
  assert.deepEqual(Horde.next(it.game).ask.attackers, [two]);
  it.undo();
  assert.deepEqual(Horde.next(it.game).ask.attackers, [one, two]);
  hold(it, [one, two]);
  run(it, true);
  assert.equal(it.game.seats[0].life, 20);
});

test("one that left the battlefield is not kept when it comes back", () => {
  const it = table({ field: ["Carrion Screecher"] }),
    [bird] = it.ids.field;
  hold(it, [bird]);
  it.do({ type: "move", ids: [bird], zone: "graveyard" });
  assert.deepEqual(it.game.horde.held, []);
  it.do({ type: "move", ids: [bird], zone: "battlefield", seat: Horde.HORDE });
  assert.equal(Horde.keptBy(it.game, bird), null);
});
