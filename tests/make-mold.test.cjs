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

// A layer of 672 x 936 with 1 in these boxes. [left, top, right, bottom]
const boxes = (...list) =>
  Float32Array.from({ length: 672 * 936 }, (_, i) =>
    list.some(
      ([left, top, right, bottom]) =>
        i % 672 >= left && i % 672 < right && Math.floor(i / 672) >= top && Math.floor(i / 672) < bottom,
    )
      ? 1
      : 0,
  );

test("opens the nooks an ornament closes off, and no letters", async () => {
  const { maskOf } = await load("measure"),
    window = [60, 110, 612, 500],
    nook = [30, 480, 42, 492],
    letter = [300, 60, 312, 90],
    mask = maskOf(boxes(window, nook, letter), new Float32Array(672 * 936));
  assert.ok(mask[486 * 672 + 36] > 0.9);
  assert.equal(mask[75 * 672 + 306], 0);
  assert.equal(mask[486 * 672 + 52], 0);
});

test("leaves the coloured page of an adventure alone", async () => {
  const { offPanes } = await load("judge"),
    window = [60, 110, 612, 500],
    page = boxes(window, [50, 600, 330, 700]),
    letters = boxes([100, 620, 104, 640], [140, 620, 144, 640]),
    mask = page.map((value, i) => value - letters[i]);
  assert.deepEqual(box(offPanes(mask)), window);
  // Without a word on it there is nothing to say that it is not the picture.
  assert.deepEqual(box(offPanes(page)), [50, 110, 612, 700]);
});

test("tells a figure over the frame from a crown and from a long name", async () => {
  const { strangersOn } = await load("judge"),
    scan = (n, ...odd) => {
      const over = boxes(...odd),
        rgb = Buffer.alloc(672 * 936 * 3);
      for (let i = 0; i < over.length; i++) rgb.fill(over[i] ? 220 : 90, i * 3, i * 3 + 3);
      return { rgb, name: `card ${n}`, picture: String(n) };
    },
    crown = [200, 20, 460, 36],
    scans = [
      scan(1),
      scan(2),
      scan(3),
      scan(4, [20, 200, 50, 260]),
      scan(5, crown),
      scan(6, crown),
      scan(7, [400, 60, 410, 80]),
    ],
    // The two with a crown are not a pair, so all the partners of each are without one.
    pairs = scans.flatMap((_, j) => scans.slice(0, Math.min(j, 3)).map((_, i) => ({ i, j }))),
    window = boxes([60, 110, 612, 500]),
    found = strangersOn({ scans, pairs, same: 17, view: (all, { i }) => all[i].rgb }, window, window);
  assert.deepEqual(
    found.map(({ count }) => count > 0),
    [false, false, false, true, false, false, false],
  );
});

test("does not try a mold on a card with a figure over the frame", () => {
  const { MOLDS, of } = require("../src/core/molds-showcase.js"),
    [name, { sets, except }] = Object.entries(MOLDS).find(([, mold]) => mold.except),
    print = { set: sets[0], frame_effects: ["showcase"] };
  assert.ok(!of({ ...print, collector_number: except[0] }).includes(name));
  assert.ok(of({ ...print, collector_number: "0" }).includes(name));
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
  assert.deepEqual(
    news.map(({ look }) => look),
    ["tst showcase"],
  );
  assert.match(text, /tst showcase \(Test\): 6 cards, such as 2, 4, 6/);
  assert.match(text, /Too few cards[^]*tst showcase borderless/);
  const before = { "tst showcase": { cards: "1 2 3 4 5 6", why: "The art goes over it" } },
    after = report(kinds, before, 5);
  assert.equal(after.news.length, 0);
  assert.match(after.text, /on purpose[^]*The art goes over it/);
  // With one more card it is looked at again.
  assert.equal(report(kinds, { "tst showcase": { ...before["tst showcase"], cards: "1 2 3 4 5" } }, 5).news.length, 1);
});

test("keeps why a frame was refused, with its cards", async () => {
  const { whyOf, withRefused } = await load("frames"),
    side = (number) => ({ print: { collector_number: String(number) } }),
    kind = { look: "tst showcase", set: "tst", sides: [1, 2, 3, 4, 5].map(side) },
    found = [
      { set: "tst", cards: "1 2 3 9", why: "the picture goes over the frame on 9 of 12 cards" },
      { set: "tst", cards: "4", why: "only 1 different cards, and it takes 5" },
      { set: "tst", cards: "5", mold: "showcase-tst" },
      { set: "oth", cards: "1 2 3 4 5", why: "the cards have no frame in common" },
    ],
    why = whyOf(kind, found);
  assert.equal(why, "The picture goes over the frame, and other reasons on 1 of the cards");
  assert.equal(whyOf({ ...kind, sides: [side(5)] }, found), null);
  assert.deepEqual(
    withRefused({ "tst showcase": { cards: "0 1", why: "Old" }, "abc full art": { cards: "7", why: "Old" } }, [
      { kind, why },
    ]),
    {
      "abc full art": { cards: "7", why: "Old" },
      "tst showcase": { cards: "0 1 2 3 4 5", why },
    },
  );
});

test("writes the issue of the week over the one that is open", async () => {
  const { readIssue, writeIssue } = await load("issue"),
    place = { repository: "someone/site", branch: "new-frames" },
    made = {
      set: "tst",
      name: "Test | @someone",
      mold: "showcase-tst",
      cards: "1 2 3 4 5",
      sheet: "https://x.test/a.jpg",
    },
    refused = { look: "tst full art", name: "Test", count: 9, why: "The words are printed on the picture itself" },
    first = writeIssue({ made: [made], refused: [refused], number: 12, ...place });
  assert.equal(first.title, "1 new frame to look at");
  assert.match(first.body, /compare\/main\.\.\.new-frames\?expand=1&title=[^)&]+&body=Closes%20%2312\.\)/);
  assert.match(first.body, /### Test someone \(tst\)\n\n5 cards, such as 1, 2, 3\./);
  assert.match(first.body, /!\[Sheet of showcase-tst\]\(https:\/\/x\.test\/a\.jpg\)/);
  assert.match(first.body, /\| tst full art \| Test \| 9 \| The words are printed on the picture itself \|/);
  // The next week adds to it, and what came again is there once.
  const next = writeIssue({
    made: [{ ...made, set: "oth", mold: "showcase-oth" }],
    refused: [{ ...refused, count: 11 }],
    before: readIssue(first.body),
    ...place,
  });
  assert.equal(next.title, "2 new frames to look at");
  const list = readIssue(next.body);
  assert.deepEqual(
    list.made.map(({ mold }) => mold),
    ["showcase-tst", "showcase-oth"],
  );
  assert.deepEqual(
    list.refused.map(({ count }) => count),
    [11],
  );
  assert.equal(writeIssue({ made: [], refused: [refused], ...place }).title, "New frames without a window");
  assert.equal(readIssue("The site does not open"), null);
});

test("the frames that were refused say why and for which cards", () => {
  const reviewed = JSON.parse(readFileSync(path.join(__dirname, "../scripts/molds/reviewed.json"), "utf8"));
  for (const [look, { cards, why }] of Object.entries(reviewed)) {
    assert.match(cards, /^\S+( \S+)*$/, look);
    assert.ok(why, look);
  }
});
