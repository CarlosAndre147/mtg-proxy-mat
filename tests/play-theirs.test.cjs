// What the person does by hand to the cards of the horde: removing, taking, changing them, one
// or all at once, in their turn and in the middle of its attack.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Game, Horde, Record, entry, table, run, names, strength } = require("./helpers/horde-table.cjs");

const bear = entry("Bear", "Creature — Bear", "2/2"),
  zones = (it, seat = 1) => it.game.seats[seat].zones,
  life = (it) => it.game.seats[0].life,
  send = (it, ids, zone, how) => it.do({ type: "move", ids, zone, ...how }),
  take = (it, ids) => send(it, ids, "battlefield", { seat: 0 }),
  fine = (it) => assert.deepEqual(Game.problems(it.game), []);
function attack(it) {
  it.do({ type: "horde", do: "wake" });
  return run(it)?.ask?.attackers || [];
}

test("one sent to the graveyard by hand sets off what the horde does when something dies", () => {
  const it = table({ field: ["Vengeful Dead", "Zombie", "Zombie"], library: ["Zombie"] }),
    [, one, two] = it.ids.field;
  send(it, [one], "graveyard");
  run(it, true);
  assert.equal(life(it), 19);
  assert.equal(it.game.cards[one], undefined, "a token is no longer anywhere");
  send(it, [two], "exile");
  run(it, true);
  assert.equal(life(it), 19, "exiled is not dead");
  fine(it);
});

test("all of them at once, to the graveyard or with less toughness, and one undo brings them back", () => {
  for (const wipe of [
    (ids) => ({ type: "move", ids, zone: "graveyard" }),
    (ids) => ({ type: "resize", ids, wrote: [{ by: -4 }, { by: -4 }], brief: true }),
    (ids) => ({ type: "count", ids, kind: "-1/-1", by: 4 }),
  ]) {
    const it = table({ field: ["Vengeful Dead", "Zombie", "Carrion Screecher", "Zombie"] }),
      before = JSON.stringify(it.game);
    it.do(wipe(zones(it).battlefield));
    assert.deepEqual(zones(it).battlefield, []);
    assert.equal(names(it, 1, "graveyard").join(), "Carrion Screecher,Vengeful Dead");
    run(it, true);
    assert.equal(life(it), 16, "it sees all that die with it, and itself");
    fine(it);
    while (it.at > 0) it.undo();
    assert.equal(JSON.stringify(it.game), before);
  }
});

test("less toughness for the turn is over with the turn", () => {
  const it = table({ field: ["Carrion Screecher"], only: true }),
    [bird] = it.ids.field;
  it.do({ type: "resize", ids: [bird], wrote: [{ by: -2 }, null], brief: true });
  assert.equal(strength(it, bird), "1/1");
  attack(it);
  assert.equal(strength(it, bird), "3/1");
});

test("removed while the blocks are chosen, the combat goes on without it", () => {
  for (const zone of ["graveyard", "exile", "hand", "library"]) {
    const it = table({ field: ["Carrion Screecher", "Zombie"], mine: [bear], library: ["Zombie"] }),
      attackers = attack(it),
      [bird, zombie] = it.ids.field;
    assert.ok(attackers.includes(bird) && attackers.includes(zombie));
    send(it, [bird], zone);
    const { ask } = Horde.next(it.game);
    assert.equal(ask.kind, "block");
    assert.deepEqual(
      ask.attackers,
      attackers.filter((id) => id !== bird),
      zone,
    );
    run(it, true);
    assert.equal(it.game.horde.on, false, "its turn ended");
    fine(it);
  }
});

test("with every attacker gone there is no combat left, before or after the blocks", () => {
  for (const blocked of [false, true]) {
    const it = table({ field: ["Zombie", "Zombie"], mine: [bear], library: ["Zombie", "Vengeful Dead"] }),
      [first] = attack(it);
    if (blocked) it.do({ type: "horde", do: "block", blocks: { [first]: it.ids.mine } });
    send(it, [...it.game.horde.combat.attackers], "graveyard");
    run(it, true);
    assert.equal(it.game.horde.on, false, "its turn ended");
    assert.ok(!it.toldAt(it.at - 1).some(({ what }) => what === "combat"));
  }
});

test("the blocks being made forget who left, on either side", () => {
  const it = table({ field: ["Zombie", "Zombie", "Zombie"], mine: [bear, bear], library: ["Zombie"] }),
    [a, b] = attack(it),
    [one, two] = zones(it, 0).battlefield,
    made = { [a]: [one], [b]: [two] };
  assert.deepEqual(Horde.standing(it.game, made), made);
  send(it, [a], "exile");
  assert.deepEqual(Horde.standing(it.game, made), { [b]: [two] });
  send(it, [two], "graveyard");
  assert.deepEqual(Horde.standing(it.game, made), {});
});

test("sent to its hand it is cast again in its next main phase", () => {
  const it = table({ field: ["Carrion Screecher", "Zombie"], library: ["Zombie"] }),
    [bird, token] = it.ids.field;
  send(it, [bird, token], "hand");
  assert.deepEqual(zones(it).hand, [bird]);
  assert.equal(it.game.cards[token], undefined);
  it.do({ type: "horde", do: "wake" });
  const cast = [];
  run(it, true, ({ action }) => (action?.do === "cast" && cast.push(action.id), action?.do === "attack"));
  assert.deepEqual(cast, [bird]);
  assert.ok(zones(it).battlefield.includes(bird));
});

test("shuffled in, it goes into the library of the horde, and the person's is not touched", () => {
  const it = table({ field: ["Carrion Screecher"] }),
    [bird] = it.ids.field,
    mine = zones(it, 0).library,
    theirs = zones(it).library;
  send(it, [bird], "library", { tuck: true });
  assert.deepEqual(zones(it, 0).library, mine);
  assert.ok(zones(it).library.includes(bird));
  assert.notDeepEqual(
    zones(it).library.filter((id) => id !== bird),
    theirs,
  );
});

test("one that the person takes stops attacking, is theirs, and goes to the graveyard of the horde", () => {
  const it = table({ field: ["Carrion Screecher", "Zombie", "Zombie"], library: ["Zombie"], only: true }),
    [bird, token] = it.ids.field;
  attack(it);
  take(it, [bird, token]);
  assert.ok(!it.game.horde.combat.attackers.includes(bird));
  assert.deepEqual(zones(it, 0).battlefield, [bird, token]);
  const can = () => Horde.next(it.game).ask.can[it.game.horde.combat.attackers[0]];
  assert.ok(!can().includes(token), "it is still tapped from the attack");
  it.do({ type: "tap", ids: [token], on: false });
  assert.ok(can().includes(token), "and untapped it may block");
  run(it, true);
  fine(it);
  const at = it.at;
  send(it, [bird], "graveyard");
  assert.ok(zones(it).graveyard.includes(bird));
  it.goTo(at);
  send(it, [bird], "battlefield", { seat: 1 });
  assert.ok(zones(it).battlefield.includes(bird), "given back");
  it.goTo(at);
  it.do({ type: "horde", do: "leave" });
  assert.deepEqual(zones(it, 0).battlefield, [], "it goes with the horde");
  fine(it);
});

test("its graveyard may be exiled, whole or one card, or a card of it taken", () => {
  const it = table({ buried: ["Carrion Screecher", "Moan of the Unhallowed", "Black Cat"] }),
    [bird, moan] = it.ids.buried;
  take(it, [bird]);
  assert.ok(zones(it, 0).battlefield.includes(bird));
  it.undo();
  send(it, [moan], "exile");
  assert.equal(zones(it).graveyard.length, 2);
  send(it, zones(it).graveyard, "exile");
  assert.deepEqual([zones(it).graveyard.length, zones(it).exile.length], [0, 3]);
  it.do({ type: "horde", do: "wake" });
  run(it, true, ({ action }) => (assert.notEqual(action?.from, "graveyard"), false));
});

test("a spell sent away from the stack does nothing", () => {
  const it = table({ library: ["Moan of the Unhallowed"], only: true });
  it.do({ type: "horde", do: "wake" });
  run(it, true, ({ action }) => action?.do === "resolve");
  send(it, zones(it).stack, "exile");
  run(it, true);
  assert.deepEqual(zones(it).battlefield, []);
});

test("tapped, one that does not untap stays behind", () => {
  const it = table({ field: ["Zombie", "Zombie"], only: true }),
    [one, two] = it.ids.field;
  it.do({ type: "tap", ids: [one], on: true });
  it.do({ type: "set", ids: [one], stay: true });
  assert.deepEqual(attack(it), [two]);
  assert.deepEqual(it.game.horde.tired, [two]);
});

test("chance chooses among the ones that are told, the same after an undo", () => {
  const it = table({ field: ["Zombie", "Zombie", "Zombie"] }),
    pick = () => {
      it.do({ type: "pick", ids: it.ids.field });
      return it.toldAt(it.at - 1)[0].ids[0];
    },
    first = pick();
  assert.ok(it.ids.field.includes(first));
  it.undo();
  assert.equal(pick(), first);
  const again = Record.open(JSON.parse(JSON.stringify(it.save())));
  assert.equal(JSON.stringify(again.game), JSON.stringify(it.game));
});
