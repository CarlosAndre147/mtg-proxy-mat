// Where the cards lie: inside the screen, large enough, still while nothing asks them to move.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Cards = require("../src/play/cards.js"),
  Layout = require("../src/play/layout.js"),
  Record = require("../src/play/record.js");

function entry(name, type, qty, section = "mainboard") {
  const english = {
    oracle_id: name,
    id: name,
    name,
    type_line: type,
    layout: section === "tokens" ? "token" : "normal",
  };
  return { name, qty, section, english, prints: [english], printIndex: 0 };
}
const DECK = {
  cards: [
    entry("Forest", "Basic Land — Forest", 60),
    entry("Island", "Basic Land — Island", 40),
    ...Array.from({ length: 60 }, (_, i) => entry("Beast " + i, "Creature — Beast", 1)),
    ...Array.from({ length: 40 }, (_, i) => entry("Rock " + i, "Artifact", 1)),
    entry("Soldier", "Token Creature — Soldier", 1, "tokens"),
  ],
};
const SCREENS = {
  phone: { x: 8, y: 48, w: 344, h: 440, card: 84, least: 40, lanes: 3 },
  lying: { x: 84, y: 8, w: 676, h: 320, card: 100, least: 44, lanes: 2 },
  tablet: { x: 12, y: 48, w: 796, h: 850, card: 150, least: 56, lanes: 3 },
  laptop: { x: 16, y: 48, w: 1248, h: 530, card: 150, least: 56, lanes: 3 },
  wide: { x: 16, y: 48, w: 2528, h: 1150, card: 260, least: 70, lanes: 3 },
};
const start = () => {
  const it = Record.start(Cards.fromDeck(DECK), { seed: 5 });
  it.do({ type: "keep" });
  return it;
};
const named = (it, name) =>
  Object.values(it.game.cards)
    .filter((card) => it.game.defs[card.def].name.startsWith(name))
    .map((card) => card.id);
const enter = (it, ids) => it.do({ type: "move", ids, zone: "battlefield" });

for (const [name, field] of Object.entries(SCREENS))
  test(`every card stays on the battlefield of a ${name}`, () => {
    for (const [lands, beasts, rocks, soldiers] of [
      [1, 0, 0, 0],
      [5, 3, 2, 0],
      [12, 20, 15, 30],
      [40, 60, 40, 200],
    ]) {
      const it = start();
      enter(it, [
        ...named(it, "Forest").slice(0, lands),
        ...named(it, "Beast").slice(0, beasts),
        ...named(it, "Rock").slice(0, rocks),
      ]);
      if (soldiers) it.do({ type: "create", key: it.game.tokens[0], n: soldiers });
      const { places, size } = Layout.placeField(it.game, field);
      assert.equal(places.size, lands + beasts + rocks + soldiers);
      assert.ok(size.w >= field.least, `${size.w}`);
      for (const { x, y, w } of places.values()) {
        assert.ok(x - w / 2 >= field.x - 1 && x + w / 2 <= field.x + field.w + 1, `${x} ${w}`);
        assert.ok(
          y - (w * Layout.TALL) / 2 >= field.y - 1 && y + (w * Layout.TALL) / 2 <= field.y + field.h + 1,
          `${y} ${w}`,
        );
      }
    }
  });

test("the turned ones of a pile come out at its left, and the ones still to turn keep its end", () => {
  const it = start(),
    lands = named(it, "Forest").slice(0, 4);
  enter(it, [...lands, ...named(it, "Beast").slice(0, 4)]);
  const before = Layout.placeField(it.game, SCREENS.laptop).places;
  it.do({ type: "tap", ids: [lands[3]] });
  it.do({ type: "tap", ids: [named(it, "Beast")[1]] });
  const after = Layout.placeField(it.game, SCREENS.laptop).places;
  const xs = (places, ids) => ids.map((id) => places.get(id).x);
  // Where the last one was there is the next to turn.
  assert.deepEqual(xs(after, lands.slice(0, 3)), xs(before, lands.slice(1)));
  const turned = after.get(lands[3]);
  assert.equal(turned.r, 90);
  assert.ok(turned.z < after.get(lands[0]).z);
  assert.ok(turned.x < before.get(lands[0]).x - turned.w * 0.1);
  for (const [id, { y, w }] of after) assert.ok(Math.abs(y - before.get(id).y) <= 0.5 && w === before.get(id).w);
});

test("turning a pile from left to right moves none of those still to turn", () => {
  const it = start(),
    lands = named(it, "Forest").slice(0, 5);
  enter(it, lands);
  for (const screen of Object.values(SCREENS)) {
    it.do({ type: "tap", ids: lands, on: false });
    const before = Layout.placeField(it.game, screen).places;
    lands.forEach((id, i) => {
      it.do({ type: "tap", ids: [id], on: true });
      const { places } = Layout.placeField(it.game, screen);
      for (const other of lands.slice(i + 1)) assert.equal(places.get(other).x, before.get(other).x);
      // And what turned stays inside of the table.
      assert.ok(places.get(id).x - (places.get(id).w * 88) / 126 >= screen.x - 1);
    });
  }
});

test("the size goes down when it has to and does not go back at once", () => {
  const it = start(),
    beasts = named(it, "Beast");
  let was = null,
    changes = 0;
  const sizes = [];
  for (let i = 0; i < 40; i++) {
    enter(it, [beasts[i]]);
    const { size } = Layout.placeField(it.game, SCREENS.laptop, { was });
    if (was != null && size.i !== was) changes++;
    was = size.i;
    sizes.push(size.w);
  }
  assert.ok(sizes.every((w, i) => !i || w <= sizes[i - 1]));
  assert.ok(changes <= 6, `${changes}`);
  const least = was;
  it.do({ type: "move", ids: [beasts[39]], zone: "graveyard" });
  assert.equal(Layout.placeField(it.game, SCREENS.laptop, { was }).size.i, least);
});

test("what is attached lies behind its host", () => {
  const it = start(),
    [beast] = named(it, "Beast"),
    [rock, other] = named(it, "Rock");
  enter(it, [beast, rock, other]);
  it.do({ type: "attach", ids: [rock, other], to: beast });
  const { places } = Layout.placeField(it.game, SCREENS.laptop);
  assert.equal(places.size, 3);
  assert.ok(places.get(rock).y < places.get(beast).y && places.get(rock).z < places.get(beast).z);
  assert.ok(places.get(other).y < places.get(rock).y);
});

test("the hand fits its place with any number of cards and answers for what shows", () => {
  const hand = { x: 200, y: 700, w: 600, h: 150, card: 140, read: 240, left: 8, right: 1272, bottom: 792 };
  for (const n of [0, 1, 7, 15, 60]) {
    const ids = Array.from({ length: n }, (_, i) => "c" + i),
      { places } = Layout.placeHand(ids, hand);
    for (const { x, w } of places.values()) assert.ok(x - w / 2 >= hand.x - 1 && x + w / 2 <= hand.x + hand.w + 1);
    for (const [i, id] of ids.entries())
      assert.equal(Layout.handAt(ids, hand, places.get(id).x - hand.card / 2 + 2), i);
    assert.equal(Layout.handAt(ids, hand, 100), -1);
  }
  const { places } = Layout.placeHand(["a", "b", "c"], hand, "b");
  assert.equal(places.get("b").w, 240);
  assert.ok(places.get("b").z > places.get("c").z);
});

test("the opening hand is as large as the screen allows", () => {
  const ids = [..."abcdefg"];
  const rows = (box) => {
    const ys = [...Layout.placeSpread(ids, box).values()].map((place) => Math.round(place.y));
    return [...new Set(ys)].map((y) => ys.filter((each) => each === y).length);
  };
  assert.deepEqual(rows({ x: 0, y: 0, w: 374, h: 640 }), [3, 2, 2]);
  assert.deepEqual(rows({ x: 0, y: 0, w: 1400, h: 700 }), [4, 3]);
  assert.deepEqual(rows({ x: 0, y: 0, w: 1400, h: 260 }), [7]);
  for (const { x, w } of Layout.placeSpread(ids, { x: 10, y: 0, w: 374, h: 640 }).values())
    assert.ok(x - w / 2 >= 9.9 && x + w / 2 <= 384.1);
});

test("a dragged card knows its row and which one it goes before", () => {
  const it = start(),
    beasts = named(it, "Beast").slice(0, 3);
  enter(it, [...beasts, ...named(it, "Forest").slice(0, 2)]);
  const laid = Layout.placeField(it.game, SCREENS.laptop),
    second = laid.places.get(beasts[1]);
  assert.deepEqual(Layout.dropAt(SCREENS.laptop, laid, second.x - 5, second.y), { lane: 0, before: beasts[1] });
  assert.deepEqual(Layout.dropAt(SCREENS.laptop, laid, 1200, second.y), { lane: 0, before: null });
  assert.equal(Layout.dropAt(SCREENS.laptop, laid, 600, SCREENS.laptop.y + SCREENS.laptop.h / 2).lane, 1);
});

test("a turned card at the end of a line is whole", () => {
  for (const [name, field] of Object.entries(SCREENS))
    for (const many of [3, 9, 24]) {
      const it = Record.start(Cards.fromDeck(DECK), { seed: many });
      it.do({ type: "draw", n: 60 });
      it.do({ type: "move", ids: it.game.seats[0].zones.hand.slice(0, many), zone: "battlefield" });
      it.do({ type: "tap", ids: it.game.seats[0].zones.battlefield });
      for (const { x, w } of Layout.placeField(it.game, field).places.values()) {
        const half = (w * Layout.TALL) / 2;
        assert.ok(x - half >= field.x - 0.5 && x + half <= field.x + field.w + 0.5, `${name}, ${many}`);
      }
    }
});

test("what a card carries stays below the top of the cloth", () => {
  for (const [name, field] of Object.entries(SCREENS))
    for (const many of [1, 3]) {
      const it = start(),
        [host] = named(it, "Beast"),
        rocks = named(it, "Rock").slice(0, many);
      enter(it, [host, ...rocks]);
      it.do({ type: "attach", ids: rocks, to: host });
      const { places } = Layout.placeField(it.game, field);
      for (const id of [host, ...rocks]) {
        const { y, w } = places.get(id);
        assert.ok(y - (w * Layout.TALL) / 2 >= field.y - 0.5, `${name}, ${many}`);
        assert.ok(y + (w * Layout.TALL) / 2 <= field.y + field.h + 0.5, `${name}, ${many}`);
      }
    }
});
test("straight cards and piles lie on whole pixels", () => {
  const whole = (value, what) => assert.ok(Math.abs(value - Math.round(value)) < 0.13, `${what} ${value}`);
  const edges = ({ x, y, w, r }, what) => {
    const across = r % 180 ? w * Layout.TALL : w,
      tall = r % 180 ? w : w * Layout.TALL;
    whole(x - across / 2, what + " left");
    whole(x + across / 2, what + " right");
    whole(y - tall / 2, what + " top");
    whole(y + tall / 2, what + " bottom");
  };
  for (const width of [46, 56, 75.16, 91.4, 98.7, 105.3, 153, 231.9]) {
    const w = Layout.snug(width);
    assert.ok(w <= width && w > width - 7, `${width} gives ${w}`);
    whole(w * Layout.TALL, "height of " + w);
  }
  const it = start(),
    beasts = named(it, "Beast").slice(0, 9);
  enter(it, beasts);
  it.do({ type: "tap", ids: beasts.slice(0, 3) });
  for (const [name, field] of Object.entries(SCREENS))
    for (const place of Layout.placeField(it.game, field).places.values()) edges(place, name);
  const pile = Layout.placePile("library", it.game.seats[0].zones.library, {
    x: 10.4,
    y: 7.6,
    w: 73,
    h: 73 * Layout.TALL,
  });
  for (const place of pile.values()) edges(place, "pile");
});
