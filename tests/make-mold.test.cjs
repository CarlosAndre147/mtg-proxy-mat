"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const load = (name) => import(`../scripts/molds/${name}.mjs`);

// Always the same numbers, from 0 to 1.
const dice = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
// A picture of striped spots of any colour, another one for each seed.
function painted(seed) {
  const next = dice(seed),
    spots = Array.from({ length: 60 }, () => [
      next() * 672,
      next() * 936,
      15 + next() * 50,
      next() * 255,
      next() * 255,
      next() * 255,
    ]);
  return (x, y) => {
    const spot =
      spots.find(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 < r * r) ||
      spots[Math.floor(x / 90) + 8 * Math.floor(y / 90)] ||
      spots[0];
    const light = 0.75 + 0.35 * Math.sin((x * spot[3] + y * spot[4]) / 400 + spot[5]);
    return [spot[3] * light, spot[4] * light, spot[5] * light];
  };
}
// A card: a frame with a drawing of its own, a window and the picture in it.
function card({ seed, colour = [150, 90, 60], window = [60, 110, 612, 500], dx = 0 }) {
  const rgb = Buffer.alloc(672 * 936 * 3),
    [left, top, right, bottom] = window,
    picture = painted(seed);
  for (let y = 0, p = 0; y < 936; y++)
    for (let x = 0; x < 672; x++, p += 3) {
      const at = x - dx,
        inside = at >= left && at < right && y >= top && y < bottom,
        edge = !inside && at >= left - 3 && at < right + 3 && y >= top - 3 && y < bottom + 3,
        light = edge ? 0.15 : 0.8 + 0.25 * Math.sin(at / 11) * Math.cos(y / 13);
      const pixel = inside ? picture(x, y) : colour.map((value) => value * light);
      for (let k = 0; k < 3; k++) rgb[p + k] = pixel[k];
    }
  return { rgb, name: `card ${seed}`, colour: colour.join(), picture: String(seed) };
}
const box = (mask, level = 0.5) => {
  let [left, top, right, bottom] = [672, 936, 0, 0];
  mask.forEach((value, i) => {
    if (value < level) return;
    left = Math.min(left, i % 672);
    right = Math.max(right, (i % 672) + 1);
    top = Math.min(top, Math.floor(i / 672));
    bottom = Math.max(bottom, Math.floor(i / 672) + 1);
  });
  return [left, top, right, bottom];
};

test("tells the frames of a set apart", async () => {
  const { designsOf } = await load("measure"),
    tall = [100, 60, 572, 640],
    scans = [1, 2, 3].flatMap((seed) => [card({ seed }), card({ seed: seed + 10, window: tall })]);
  assert.deepEqual(
    designsOf(scans)
      .map((group) => group.toSorted())
      .toSorted((a, b) => a[0] - b[0]),
    [
      [0, 2, 4],
      [1, 3, 5],
    ],
  );
});

test("finds the window on cards of any colour, wherever they lie on the scan", async () => {
  const { agreeOn, maskOf, pictureOf } = await load("measure"),
    colours = [
      [150, 90, 60],
      [60, 100, 170],
      [90, 150, 80],
      [170, 160, 140],
    ],
    agreed = agreeOn(colours.map((colour, n) => card({ seed: n + 1, colour, dx: n === 2 ? 2 : 0 })));
  assert.ok(
    Math.abs(agreed.scans[2].place[0] - agreed.scans[0].place[0] - 2) < 0.5,
    `placed at ${agreed.scans[2].place}`,
  );
  const found = box(maskOf(pictureOf(agreed.shares), agreed.lines));
  // On the window or on the line of three pixels around it.
  for (const [n, wanted] of [60, 110, 612, 500].entries())
    assert.ok(Math.abs(found[n] - wanted) <= 3, `side ${n} at ${found[n]}, not at ${wanted}`);
});

test("says that a few editions of one picture have nothing to tell", async () => {
  const { agreeOn } = await load("measure");
  assert.equal(agreeOn([1, 1, 1, 1].map((seed) => card({ seed }))), null);
});

test("asks for a score that the other cards do not have", async () => {
  const { leastScore } = await load("judge"),
    { accept, kept } = leastScore([0.9, 0.84, 0.95], [0.4, 0.62]);
  assert.ok(accept > 0.62 && accept < 0.84, `accept ${accept}`);
  assert.equal(kept, 3);
  // The ones that others reach are given up, and with all of them there is no mold.
  assert.equal(leastScore([0.9, 0.7], [0.72]).kept, 1);
  assert.equal(leastScore([0.7, 0.65], [0.8]), null);
});

test("tells what a frame needs from what the rest of the set has", async () => {
  const { isAsNeeded, needsOf } = await load("judge"),
    print = (...effects) => ({ frame_effects: effects }),
    own = [print("showcase", "legendary"), print("showcase")],
    needs = needsOf(own, [print("showcase", "inverted"), print("extendedart")]);
  assert.deepEqual(needs, { showcase: true, inverted: false });
  assert.ok(isAsNeeded(own[0], needs));
  assert.equal(isAsNeeded(print("showcase", "inverted"), needs), false);
});

test("measures how far two windows are and how even the edge is", async () => {
  const { farBetween, raggedness } = await load("judge"),
    mask = (inside) =>
      Float32Array.from({ length: 672 * 936 }, (_, i) => (inside(i % 672, Math.floor(i / 672)) ? 1 : 0)),
    plain = mask((x, y) => x > 60 && x < 610 && y > 100 && y < 500);
  assert.equal(
    farBetween(
      plain,
      mask((x, y) => x > 61 && x < 611 && y > 100 && y < 500),
    ),
    0,
  );
  assert.ok(
    farBetween(
      plain,
      mask((x, y) => x > 70 && x < 610 && y > 100 && y < 500),
    ) > 1000,
  );
  assert.ok(raggedness(plain) < 1);
  assert.ok(raggedness(mask((x, y) => x > 60 && x < 610 && y > 100 + (x % 7 < 3 ? 3 : 0) && y < 500)) > 6);
});

test("writes a new mold among the showcases and adds a set to one", async () => {
  const { addEntry, addSet } = await load("entry"),
    file = path.join(__dirname, "../src/core/molds-showcase.js"),
    read = (source) => {
      const module = { exports: {} };
      new Function("module", source)(module);
      return module.exports;
    },
    source = readFileSync(file, "utf8"),
    before = read(source),
    { MOLDS, of } = read(
      addSet(
        addEntry(source, "showcase-tst", { sets: ["tst"], needs: { showcase: true }, accept: 0.8 }),
        "showcase-news",
        "zzz",
      ),
    );
  assert.deepEqual(MOLDS["showcase-tst"], { sets: ["tst"], needs: { showcase: true }, accept: 0.8, hold: 0.04 });
  assert.deepEqual(MOLDS["showcase-news"].sets, [...before.MOLDS["showcase-news"].sets, "zzz"]);
  assert.equal(Object.keys(MOLDS).length, Object.keys(before.MOLDS).length + 1);
  assert.deepEqual(of({ set: "tst", frame_effects: ["showcase"] }), ["showcase-tst"]);
  assert.throws(() => addEntry(source, "showcase-news", {}), /already/);
});

test("reports the frames nobody has looked at yet", async () => {
  const { looksIn, report } = await load("frames"),
    side = (number, more = {}) => ({
      print: {
        set: "tst",
        set_name: "Test",
        collector_number: String(number),
        border_color: "black",
        frame_effects: ["showcase"],
        ...more,
      },
    }),
    kinds = looksIn([...[1, 2, 3, 4, 5, 6].map((number) => side(number)), side(7, { border_color: "borderless" })]).map(
      (kind) => ({ ...kind, without: kind.sides.length }),
    );
  assert.deepEqual(
    kinds.map(({ look }) => look),
    ["tst showcase", "tst showcase borderless"],
  );
  const { text, news } = report(kinds, {}, 5);
  assert.equal(news, 1);
  assert.match(text, /tst showcase \(Test\): 6 cards, such as 2, 4, 6/);
  assert.match(text, /Too few cards[^]*tst showcase borderless/);
  const after = report(kinds, { "tst showcase": "The art goes over it." }, 5);
  assert.equal(after.news, 0);
  assert.match(after.text, /on purpose[^]*The art goes over it\./);
});
