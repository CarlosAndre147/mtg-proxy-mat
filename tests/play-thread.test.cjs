"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const Thread = require("../src/play/thread.js");

const TALL = 88 / 63,
  card = (x, y, w = 63, r = 0) => ({ x, y, w, r }),
  near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`),
  // Points along a way, close enough to know what it goes over.
  along = ({ cubics }) =>
    cubics.flatMap(([a, b, c, d]) =>
      Array.from({ length: 41 }, (_, i) => {
        const t = i / 40,
          u = 1 - t,
          of = (k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
        return { x: of("x"), y: of("y") };
      }),
    ),
  over = (way, place) =>
    along(way).filter(({ x, y }) => Math.abs(x - place.x) < place.w / 2 && Math.abs(y - place.y) < (place.w * TALL) / 2);

test("a thread goes straight up to a card that is right over it, and ends in the middle of its edge", () => {
  const way = Thread.join(card(100, 300), card(100, 180), { point: 12, bite: 0.5 });
  for (const { x } of along(way)) near(x, 100);
  near(way.tip.x, 100);
  near(way.tip.y, 180 + 44 - 6);
  near(way.turn, -Math.PI / 2);
  near(way.cubics[0][0].y, 300 - 44);
});

test("between two rows it stays in what is free, and still ends in the middle", () => {
  const from = card(500, 300),
    to = card(100, 180),
    row = [200, 300, 400].map((x) => card(x, 300)),
    way = Thread.join(from, to, { past: row });
  near(way.tip.x, 100);
  for (const each of row) assert.equal(over(way, each).length, 0);
  for (const { y } of along(way)) assert.ok(y <= 256.01 && y >= 218, `${y}`);
});

test("from the second row it passes between the cards of the first", () => {
  const row = [100, 180, 260].map((x) => card(x, 300)),
    way = Thread.join(card(180, 420), card(180, 170), { past: row });
  assert.equal(way.cubics.length, 3);
  for (const each of row) assert.equal(over(way, each).length, 0);
  // With no room between them it goes around the end of the row.
  const tight = [100, 163, 226].map((x) => card(x, 300)),
    round = Thread.join(card(180, 420), card(180, 170), { past: tight });
  for (const each of tight) assert.equal(over(round, each).length, 0);
});

test("one that would lie over another card looks for a side that covers less", () => {
  const from = card(400, 300),
    to = card(100, 300),
    wall = card(250, 300),
    way = Thread.join(from, to, { past: [wall] });
  assert.ok(over(way, wall).length < 25, "less than going straight through it");
  near(Math.hypot(way.tip.x - 100, way.tip.y - 300) > 25 ? 1 : 0, 1);
});

test("the point that is asked to stop before the edge does, while there is room for it", () => {
  const edge = 180 + 44,
    far = Thread.join(card(100, 340), { ...card(100, 180), bite: -0.5 }, { point: 10 });
  near(far.tip.y, edge + 5);
  const close = Thread.join(card(100, 180 + 88 + 8), { ...card(100, 180), bite: -0.5 }, { point: 10 }),
    [, , , base] = close.cubics.at(-1);
  assert.ok(base.y <= edge + 8, "the thread does not go back into its own card");
});

test("a card that leans is left and reached at its own edge", () => {
  const way = Thread.join(card(300, 100, 63, 6), card(100, 100, 63, 90));
  const [start] = way.cubics[0],
    a = (6 * Math.PI) / 180,
    x = (start.x - 300) * Math.cos(a) + (start.y - 100) * Math.sin(a);
  near(x, -31.5);
  near(way.tip.y, 100);
});

test("towards the pointer it starts at the edge, and there is none while it is over the card", () => {
  const from = card(100, 300);
  assert.equal(Thread.reach(from, { x: 110, y: 290 }), null);
  const way = Thread.reach(from, { x: 260, y: 120 });
  assert.deepEqual(way.tip, { x: 260, y: 120 });
  near(way.cubics[0][0].x, 131.5);
  // Straight above, it is a line.
  for (const { x } of along(Thread.reach(from, { x: 100, y: 100 }))) near(x, 100);
});

test("part of a way is as long as it was asked, and one becomes the other", () => {
  const way = Thread.join(card(500, 300), card(100, 100)),
    half = Thread.until(way, 0.5, 12);
  near(Thread.length(half), Thread.length(way) / 2, 1.5);
  const other = Thread.join(card(500, 420), card(100, 170), { past: [card(300, 300), card(500, 300)] }),
    start = Thread.blend(way, other, 0),
    end = Thread.blend(way, other, 1);
  assert.equal(end, other);
  near(Thread.length(start), Thread.length(way), 1.5);
  assert.deepEqual(start.tip, way.tip);
});

test("the stitches of a thread that is still are whole", () => {
  for (const length of [30, 77, 140.5, 400]) {
    const { dash, gap } = Thread.stitches(length, 10, 7),
      n = (length + gap) / (dash + gap);
    near(n, Math.round(n), 1e-6);
    assert.ok(dash > 6 && dash < 16, `${dash}`);
  }
  assert.equal(Thread.stitches(9, 10, 7).dash, 9);
});

test("to a mat at the side it goes along the row, in a lane of its own, and in by the side of the slip", () => {
  const cards = [0, 1, 2, 3, 4, 5].map((i) => ({ key: "c" + i, x: 150 + i * 88, y: 85, w: 78 })),
    slip = (n) => ({ key: String(n), x: 686, y: 78 + n * 86, w: 66, h: 81, bite: 0, lane: { n, of: 3 } }),
    run = (from, n) => Thread.join(cards[from], slip(n), { past: cards.filter((_, i) => i !== from), across: true }),
    points = (way) => way.cubics.flat();
  for (const from of [0, 2, 4])
    for (const n of [0, 1, 2]) {
      const way = run(from, n);
      assert.ok(points(way).every(({ y }) => y > 4), "it stays on the screen");
      assert.ok(Math.abs(way.tip.x - (686 - 33)) < 0.01 && Math.abs(way.tip.y - slip(n).y) < 0.01, "it stops at the edge of the slip");
      assert.equal(way.turn, 0);
      // The part along the row passes over none of the cards.
      const [start, end] = [way.cubics[1][0], way.cubics[1][3]];
      assert.equal(start.y, end.y);
      assert.ok(cards.every((card) => Math.abs(start.y - card.y) > (card.w * 88) / 63 / 2));
    }
  const ys = [1, 2].map((n) => run(1, n).cubics[1][0].y);
  assert.ok(Math.abs(ys[0] - ys[1]) >= 8, "two of them do not lie on each other");
});

test("between two rows that are close the lanes share the room there is", () => {
  const row = (y) => [0, 1, 2, 3, 4, 5, 6].map((i) => ({ key: y + "-" + i, x: 138 + i * 75, y, w: 68 })),
    cards = [...row(60), ...row(166)],
    ys = [0, 1, 2].map((n) => {
      const to = { key: String(n), x: 686, y: 78 + n * 86, w: 66, h: 81, bite: 0, lane: { n, of: 3 } },
        way = Thread.join(cards[1], to, { past: cards.filter((_, i) => i !== 1), across: true });
      for (const each of cards) if (each !== cards[1]) assert.equal(over(way, each).length, 0, `${n} over ${each.key}`);
      return way.cubics[1][0].y;
    });
  assert.ok(ys[0] < ys[1] && ys[1] < ys[2]);
});

test("one that goes at a point, which has no size, ends right on it", () => {
  const way = Thread.join(card(100, 100), { x: 100, y: 180, w: 0, h: 0, bite: 0 }, { point: 16 });
  for (const { x } of along(way)) near(x, 100);
  near(way.tip.y, 180);
  near(way.cubics[0][0].y, 100 + 44);
});
