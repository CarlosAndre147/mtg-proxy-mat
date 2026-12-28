"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { WIDTH, HEIGHT } = require("../src/core/card-scan.js");
const HalfWindows = require("../src/core/half-windows.js");

const faces = (...types) => types.map((type_line) => ({ type_line })),
  split = (own) => ({
    layout: "split",
    frame: "2003",
    border_color: "black",
    type_line: "Instant // Instant",
    card_faces: faces("Instant", "Instant"),
    ...own,
  }),
  ROOM = { set: "dsk", collector_number: "43", frame: "2015", type_line: "Enchantment — Room // Enchantment — Room" },
  AFTERMATH = { frame: "2015", keywords: ["Aftermath"] };
const canvas = (width, height, colour) =>
  Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : colour));
const fill = (data, width, [left, top, right, bottom], colour) => {
  for (let y = Math.round(top); y < Math.round(bottom); y++)
    for (let x = Math.round(left); x < Math.round(right); x++) data.fill(colour, (y * width + x) * 4, (y * width + x) * 4 + 3);
};

test("each half of a split card has its window, read from left to right", () => {
  for (const frame of ["1997", "2003", "2015"]) {
    const windows = HalfWindows.of(split({ frame }));
    assert.equal(windows.length, 2, frame);
    const [[left, top, right, bottom], second] = windows.map(({ art }) => art);
    assert.ok(right < second[0], `${frame} has them side by side`);
    assert.ok(Math.abs(top - second[1]) < 1e-9 && Math.abs(bottom - second[3]) < 1e-9);
    assert.ok(left > 0 && second[2] < 1);
  }
});

test("the two rooms share one window, and its glass", () => {
  const [first, second] = HalfWindows.of(split(ROOM));
  assert.equal(first.art[2], second.art[0]);
  assert.equal(first.glass.to, second.glass.from);
  // The picture goes on behind the glass.
  assert.ok(first.fill[3] > first.art[3]);
  assert.ok(HalfWindows.hasGlass(split(ROOM)) && !HalfWindows.hasGlass(split()));
});

test("the second half of an aftermath card is turned, and goes around the seal", () => {
  const [first, second] = HalfWindows.of(split(AFTERMATH));
  assert.equal(first.turn, undefined);
  assert.equal(second.turn, 90);
  assert.ok(second.art[1] > first.art[3]);
  assert.equal(second.keep, undefined);
  assert.equal(HalfWindows.of(split({ ...AFTERMATH, security_stamp: "triangle" }))[1].keep.length, 4);
});

test("one picture goes behind both windows of a card that lies on its side", () => {
  for (const print of [split(), split(ROOM)]) {
    const windows = HalfWindows.of(print),
      { art, fill } = HalfWindows.across(windows),
      [first, second] = windows.map((window) => window.fill || window.art);
    assert.deepEqual([art[0], art[2]], [windows[0].art[0], windows[1].art[2]]);
    assert.deepEqual([fill[0], fill[2]], [first[0], second[2]]);
    assert.ok(fill[1] <= first[1] && fill[3] >= second[3]);
  }
  assert.equal(HalfWindows.across(HalfWindows.of(split(AFTERMATH))), null);
  assert.equal(HalfWindows.across(HalfWindows.of(split({ layout: "flip" }))), null);
  assert.equal(HalfWindows.across([]), null);
});

test("a flip card has one window for both", () => {
  assert.equal(HalfWindows.of(split({ layout: "flip" })).length, 1);
});

test("what is drawn some other way has no windows", () => {
  for (const own of [
    { layout: "normal" },
    { layout: "adventure" },
    { frame: "future" },
    { border_color: "borderless" },
    { border_color: "gold", frame: "1997" },
    { ...ROOM, set: "xyz" },
    { full_art: true },
    { textless: true },
    { frame_effects: ["showcase"] },
    { frame_effects: ["inverted"] },
    { type_line: "Token Creature — Role // Token Creature — Role", layout: "flip" },
    { card_faces: faces("Instant", "Instant", "Instant") },
  ]) {
    assert.deepEqual(HalfWindows.of(split(own)), [], JSON.stringify(own));
    assert.equal(HalfWindows.find(canvas(1, 1, 0), split(own)), null);
  }
  assert.deepEqual(HalfWindows.of(null), []);
});

test("the windows are found where they are on the scan", () => {
  const card = split({ frame: "1997" }),
    // The lines of this frame around each window, on the upright card.
    drawn = (dx, dy) => {
      const data = canvas(WIDTH, HEIGHT, 20);
      for (const [left, top, right, bottom] of [
        [87.1, 523, 316, 863.4],
        [87.1, 75.2, 316, 414.6],
      ])
        for (const [beyond, colour] of [
          [9.4, 200],
          [7.6, 40],
          [1, 220],
          [0, 110],
        ])
          fill(data, WIDTH, [left + dx - beyond, top + dy - beyond, right + dx + beyond, bottom + dy + beyond], colour);
      return data;
    },
    still = HalfWindows.find(drawn(0, 0), card),
    moved = HalfWindows.find(drawn(2, 3), card);
  assert.ok(still && moved);
  // Down on the upright card is to the left of the one that lies.
  for (const [i, { art }] of moved.entries()) {
    assert.ok(Math.abs((still[i].art[0] - art[0]) * HEIGHT - 3) < 1.1, `half ${i} moved along`);
    assert.ok(Math.abs((art[1] - still[i].art[1]) * WIDTH - 2) < 1.1, `half ${i} moved down`);
  }
  assert.equal(HalfWindows.find(canvas(WIDTH, HEIGHT, 128), card), null);
});

test("the glass lets the new picture through and keeps its letters", () => {
  const cover = new Uint8Array(WIDTH * HEIGHT),
    shade = new Uint8Array(WIDTH * HEIGHT).fill(30),
    words = new Uint8Array(WIDTH * HEIGHT);
  // The pane is a strip along the upright card, with a letter at column 201 of the one that lies.
  for (let y = 0; y < HEIGHT; y++) cover.fill(255, y * WIDTH + 405, y * WIDTH + 450);
  for (let y = 199; y < 204; y++) words.fill(255, (HEIGHT - 1 - y) * WIDTH + 420, (HEIGHT - 1 - y) * WIDTH + 440);
  // The second time the scan has its letter elsewhere, as in another language.
  for (const at of [199, 250]) {
    const data = canvas(HEIGHT, WIDTH, 60),
      alpha = (x, y) => data[(y * HEIGHT + x) * 4 + 3];
    fill(data, HEIGHT, [at, 420, at + 5, 440], 255);
    HalfWindows.clearGlass(data, HEIGHT, WIDTH, [cover, shade, words], { across: 0, down: 0, from: 0.1, to: 0.5 });
    assert.equal(alpha(at + 2, 430), 255);
    assert.ok(data[(430 * HEIGHT + at + 2) * 4] > 240);
    for (const x of [300, at === 199 ? 252 : 201]) {
      const bare = alpha(x, 430);
      assert.ok(bare > 120 && bare < 200, `alpha ${bare} at ${x}`);
    }
    // Nothing changes out of the pane, nor under the other half.
    assert.equal(alpha(300, 380), 255);
    assert.equal(alpha(600, 430), 255);
  }
});
