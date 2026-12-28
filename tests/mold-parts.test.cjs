"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { WIDTH, HEIGHT } = require("../src/core/mold-layer.js");
const MoldFind = require("../src/core/mold-find.js");
const MoldGlass = require("../src/core/mold-glass.js");
const MoldLayer = require("../src/core/mold-layer.js");
const SetSymbols = require("../src/core/set-symbols.js");
const MoldPane = require("../src/core/mold-pane.js");
const MoldWipe = require("../src/core/mold-wipe.js");

const canvas = () => new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
const fill = (data, [left, top, right, bottom], colour) => {
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const p = (y * WIDTH + x) * 4,
        [r, g, b] = typeof colour === "function" ? colour(x, y) : colour;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
    }
};
const at = (data, x, y) => [...data.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)];

test("finds a window on a scan that is stretched", () => {
  const window = [60, 100, 612, 700],
    mask = new Uint8Array(WIDTH * HEIGHT);
  for (let y = window[1]; y < window[3]; y++) mask.fill(255, y * WIDTH + window[0], y * WIDTH + window[2]);
  // One sharp line on each side, 8 pixels into its profile.
  const line = (edge, where) => [
      { from: edge - 9, values: Array.from({ length: 18 }, (_, n) => (n === 8 || n === 9 ? 40 : 0)), ...where },
    ],
    guides = {
      left: line(window[0], { rows: [200, 600] }),
      right: line(window[2], { rows: [200, 600] }),
      top: line(window[1], { columns: [150, 500] }),
      bottom: line(window[3], { columns: [150, 500] }),
    },
    drawn = (x0, y0, x1, y1) => {
      const data = canvas();
      fill(data, [0, 0, WIDTH, HEIGHT], [20, 20, 20]);
      fill(data, [x0, y0, x1, y1], [200, 200, 200]);
      return data;
    },
    find = (data) => MoldFind.find(MoldFind.edgesOf(data), { mask, guides, accept: 0.7 });

  const still = find(drawn(...window)),
    wide = find(drawn(58, 103, 615, 701));
  assert.ok(still.score > 0.9, `score ${still.score}`);
  assert.ok(Math.abs(still.sx - 1) < 0.002 && Math.abs(still.dx) < 0.6);
  // Each side lands where it was drawn.
  for (const [side, value, wanted] of [
    ["left", window[0] * wide.sx + wide.dx, 58],
    ["right", window[2] * wide.sx + wide.dx, 615],
    ["top", window[1] * wide.sy + wide.dy, 103],
    ["bottom", window[3] * wide.sy + wide.dy, 701],
  ])
    assert.ok(Math.abs(value - wanted) < 0.8, `${side} at ${value}`);
});

test("looks for the frame of another set in the size that set prints it", () => {
  const { WIDTH: W } = MoldLayer,
    mask = new Uint8Array(WIDTH * HEIGHT),
    data = canvas(),
    size = [1.01, 1.005, -3, 2.5],
    [left, top, right, bottom] = [60, 100, 612, 700],
    // Its place depends on the card, and the set says it for the ones that have none.
    mold = { mask, accept: 0.95, sizes: { two: [1, 1, 40, 40], "two 7": size } };
  for (let y = top; y < bottom; y++) mask.fill(255, y * W + left, y * W + right);
  fill(data, [0, 0, WIDTH, HEIGHT], [20, 20, 20]);
  fill(
    data,
    [left * 1.01 - 3, top * 1.005 + 2.5, right * 1.01 - 3, bottom * 1.005 + 2.5].map(Math.round),
    [200, 200, 200],
  );
  const look = MoldFind.edgesOf(data),
    find = (set, collector_number) => MoldFind.find(look, mold, { set, collector_number }),
    place = find("two", "7");
  assert.deepEqual([place.sx, place.sy, place.known], [1.01, 1.005, true]);
  assert.ok(Math.abs(place.dx + 3) <= 1 && Math.abs(place.dy - 2.5) <= 1, `${place.dx}, ${place.dy}`);
  assert.ok(MoldFind.fits(place, mold, look));
  for (const other of [find("two", "8"), find("one", "7")])
    assert.ok(other.score < place.score - 0.2 && !MoldFind.fits(other, mold, look), `score ${other.score}`);
});

test("leaves the symbol of the set on the bar", () => {
  const sum = (sets, symbol) => {
    const layer = new Float32Array(WIDTH * HEIGHT).fill(1);
    SetSymbols.spare(MoldLayer.carve, layer, WIDTH, HEIGHT, sets, { symbol });
    let left = WIDTH,
      count = 0;
    layer.forEach((value, i) => {
      if (value > 0.5) return;
      left = Math.min(left, i % WIDTH);
      count++;
    });
    return { left, count };
  };
  const plain = sum(["mat"], [0, 0]);
  assert.ok(plain.count > 200, `${plain.count} pixels`);
  assert.equal(sum(["mat"]).count, 0);
  assert.equal(sum(["khm"], [0, 0]).count, 0);
  // What the card says goes before what its set does.
  assert.equal(sum(["mat 7", "mat"], { "mat 7": [-9, 0], mat: [20, 0] }).left, plain.left - 9);
  // All of them are on the type bar.
  for (const [set, outlines] of Object.entries(SetSymbols.OUTLINES))
    for (const [x, y] of outlines.flat()) assert.ok(x > 530 && x < 640 && y > 510 && y < 585, `${set} at ${x},${y}`);
});

test("wipes the old art out of a bar and keeps its letters", () => {
  const data = canvas(),
    pane = { inside: [54, 53, 618, 94] };
  // A tenth of a picture shows through a light bar with a dark name on it.
  fill(data, [0, 0, WIDTH, 200], (x) => [205 + 12 * Math.sin(x / 9), 210 + 12 * Math.sin(x / 9), 215]);
  for (let x = 80; x < 240; x += 14) fill(data, [x, 62, x + 5, 86], [15, 15, 15]);
  MoldWipe.wipe(data, WIDTH, HEIGHT, pane, { dx: 0, dy: 0 }, false, false);

  const reds = Array.from({ length: 300 }, (_, n) => at(data, 290 + n, 74)[0]);
  assert.ok(Math.max(...reds) - Math.min(...reds) < 8, `from ${Math.min(...reds)} to ${Math.max(...reds)}`);
  assert.deepEqual(at(data, 82, 74), [15, 15, 15]);
  // Nothing outside it is touched.
  assert.equal(at(data, 300, 120)[0], Math.round(205 + 12 * Math.sin(300 / 9)));
});

test("paints a pane anew under its letters, its mana and the power of the other side", () => {
  const data = canvas(),
    panes = new Float32Array(WIDTH * HEIGHT),
    // A quarter of the art shows, half of it dark, with thin lines on it.
    art = (x, y) => (x > 330 ? [120, 130, 120] : (x + y) % 40 < 3 ? [150, 150, 140] : [190, 195, 185]),
    disc = (x0, y0, r, colour) => {
      for (let y = y0 - r; y <= y0 + r; y++)
        for (let x = x0 - r; x <= x0 + r; x++)
          if (Math.hypot(x - x0, y - y0) <= r) fill(data, [x, y, x + 1, y + 1], colour);
    };
  fill(data, [50, 590, 620, 860], art);
  for (let y = 600; y < 850; y++) panes.fill(1, y * WIDTH + 60, y * WIDTH + 610);
  for (let x = 80; x < 500; x += 14) fill(data, [x, 640, x + 4, 660], [12, 10, 10]);
  disc(92, 700, 12, [203, 191, 198]);
  fill(data, [88, 692, 96, 708], [10, 10, 10]);
  for (let x = 582; x < 604; x += 8) fill(data, [x, 800, x + 3, 814], [250, 250, 250]);
  const pane = { inside: [50, 590, 620, 860], text: true, other: [570, 792, 610, 820] };
  MoldPane.paint(data, WIDTH, HEIGHT, panes, pane, { dx: 0, dy: 0 }, { signs: 1, shapes: ["front"] });

  // One colour all over it, letters, disc and power as they were.
  const clear = at(data, 200, 750);
  for (const [x, y] of [
    [120, 620],
    [331, 700],
    [420, 780],
    [560, 805],
  ])
    assert.deepEqual(at(data, x, y), clear, `${x},${y}`);
  for (const x of [81, 249, 417]) assert.ok(Math.max(...at(data, x, 650)) < 30, `letter at ${x}`);
  assert.deepEqual(at(data, 100, 696), [203, 191, 198]);
  assert.ok(Math.min(...at(data, 583, 807)) > 235);
  // Nothing outside it is touched.
  assert.deepEqual(at(data, 400, 595), [120, 130, 120]);
});

test("a pane can go from one colour to another, and be told where its words and mana are", () => {
  const data = canvas(),
    panes = new Float32Array(WIDTH * HEIGHT),
    // It gets lighter to the foot, with a patch of old art and a shadow at the left.
    shown = (y) => Math.round(120 + (y - 600) * 0.2),
    pane = {
      inside: [50, 590, 620, 860],
      words: [70, 600, 600, 850],
      text: true,
      falls: true,
      discs: { "mps 1": [[92, 700, 12]] },
    },
    paint = (signs, shapes) => {
      fill(data, [50, 590, 620, 860], (x, y) => (x < 63 ? [20, 20, 20] : Array(3).fill(shown(y) + (x > 480 ? 30 : 0))));
      for (let x = 120; x < 460; x += 14) fill(data, [x, 640, x + 4, 660], [12, 10, 10]);
      fill(data, [82, 690, 102, 710], [200, 190, 187]);
      MoldPane.paint(data, WIDTH, HEIGHT, panes, pane, { dx: 0, dy: 0 }, { signs, shapes });
    };
  for (let y = 600; y < 850; y++) panes.fill(1, y * WIDTH + 60, y * WIDTH + 610);
  paint(1, ["mps 1", "mps"]);
  for (const y of [610, 720, 840])
    for (const x of [61, 300, 560]) assert.ok(Math.abs(at(data, x, y)[0] - shown(y)) <= 3, `${x},${y}`);
  assert.ok(Math.max(...at(data, 121, 650)) < 30);
  assert.deepEqual(at(data, 92, 700), [200, 190, 187]);
  // Another card has it elsewhere, and a box with new words has none.
  for (const [signs, shapes] of [
    [1, ["mps 2", "mps"]],
    [0, ["mps 1", "mps"]],
  ]) {
    paint(signs, shapes);
    assert.ok(Math.abs(at(data, 92, 700)[0] - shown(700)) <= 3);
  }
});

test("lays the lines of the frame again on clean glass, under the letters", () => {
  const data = canvas(),
    glass = new Float32Array(WIDTH * HEIGHT),
    art = new Float32Array(WIDTH * HEIGHT),
    drawn = { layer: new Float32Array(WIDTH * HEIGHT), colour: [90, 60, 20] },
    [left, top, right, bottom] = [54, 590, 618, 860];
  for (let y = top; y < bottom; y++) glass.fill(1, y * WIDTH + left, y * WIDTH + right);
  for (let y = 110; y < 520; y++) art.fill(1, y * WIDTH + 60, y * WIDTH + 612);
  // Dark glass over a picture in waves, with a line of the frame down it and some letters.
  fill(data, [0, 0, WIDTH, HEIGHT], (x) => [30 + 14 * Math.sin(x / 9), 30 + 14 * Math.sin(x / 9), 34]);
  for (let y = top; y < bottom; y++) drawn.layer.fill(0.6, y * WIDTH + 400, y * WIDTH + 403);
  fill(data, [400, top, 403, bottom], [66, 48, 25]);
  for (let x = 80; x < 440; x += 14) fill(data, [x, 700, x + 5, 722], [250, 250, 250]);
  fill(data, [60, 110, 612, 520], (x, y) => [128 + 110 * Math.sin(x / 9), 128 + 90 * Math.sin(y / 15), 140]);
  MoldGlass.clean(
    data,
    WIDTH,
    HEIGHT,
    glass,
    { name: "box", signs: 0, left, top, right, bottom, scale: 1, drawn },
    art,
  );

  const alpha = (x, y) => data[(y * WIDTH + x) * 4 + 3];
  // The line covers more of the new picture than the glass beside it, and has its colour.
  assert.ok(alpha(401, 800) > alpha(380, 800) + 20, `${alpha(401, 800)} and ${alpha(380, 800)}`);
  const [r, , b] = at(data, 401, 800);
  assert.ok(r > b + 25, `${r} and ${b}`);
  // It does not go over the letters.
  const letter = 80 + 14 * 23;
  assert.ok(letter <= 402 && letter + 5 > 402 && at(data, 402, 710).every((value) => value > 235));
});

test("tells the mana among the words of a glass box, and its slashes", () => {
  const [left, top, right, bottom] = [54, 590, 618, 860],
    round = (data, x0, y0, colourAt) =>
      fill(data, [x0 - 11, y0 - 11, x0 + 12, y0 + 12], (x, y) => {
        const p = (y * WIDTH + x) * 4;
        return colourAt(Math.hypot(x - x0, y - y0), x - x0, y - y0) || [data[p], data[p + 1], data[p + 2]];
      }),
    disc = (colour) => (far) => (far > 10.5 ? null : far < 4 ? [15, 15, 15] : colour);
  const cleaned = (signs) => {
    const data = canvas(),
      glass = new Float32Array(WIDTH * HEIGHT),
      art = new Float32Array(WIDTH * HEIGHT);
    for (let y = top; y < bottom; y++) glass.fill(1, y * WIDTH + left, y * WIDTH + right);
    for (let y = 110; y < 520; y++) art.fill(1, y * WIDTH + 60, y * WIDTH + 612);
    fill(data, [0, 0, WIDTH, HEIGHT], (x) => [30 + 9 * Math.sin(x / 9), 30 + 9 * Math.sin(x / 9), 34]);
    fill(data, [60, 110, 612, 520], (x, y) => [128 + 110 * Math.sin(x / 9), 128 + 90 * Math.sin(y / 15), 140]);
    for (let x = 80; x < 440; x += 14) fill(data, [x, 640, x + 5, 662], [250, 250, 250]);
    // Two symbols side by side, a third one of no colour that is known, and the letters C and O.
    round(data, 100, 700, disc([204, 196, 193]));
    round(data, 123, 700, disc([204, 196, 193]));
    round(data, 146, 700, disc([110, 90, 160]));
    round(data, 300, 700, (far, x, y) =>
      far <= 10.5 && far > 7.5 && !(x > 4 && Math.abs(y) < 6) ? [250, 250, 250] : null,
    );
    round(data, 400, 700, (far) => (far <= 10.5 && far > 8 ? [250, 250, 250] : null));
    // A grey slash between two letters.
    for (const x of [200, 222]) fill(data, [x, 760, x + 4, 780], [250, 250, 250]);
    for (let y = 760; y < 780; y++)
      fill(data, [217 - (y - 760) / 2, y, 219 - (y - 760) / 2, y + 1].map(Math.round), [100, 100, 100]);
    MoldGlass.clean(data, WIDTH, HEIGHT, glass, { name: "box", left, top, right, bottom, scale: 1, ...signs }, art);
    return (x, y) => data[(y * WIDTH + x) * 4 + 3];
  };
  const alpha = cleaned({ signs: 4, runs: [3, 1], spoken: "", slashes: 1 });
  for (const x of [100, 123, 146]) assert.equal(alpha(x + 7, 700), 255, `symbol at ${x}`);
  for (const x of [300, 400]) assert.ok(alpha(x, 700) < 230, `${alpha(x, 700)} within the letter at ${x}`);
  // With no slash in its rules, that is only what was left of the art.
  const without = cleaned({ signs: 4, runs: [3, 1], spoken: "", slashes: 0 });
  assert.ok(alpha(213, 770) > without(213, 770) + 60, `${alpha(213, 770)} and ${without(213, 770)}`);
});

test("counts the mana down the side of the Future frame", () => {
  const data = canvas(),
    spots = [
      [106, 155],
      [80, 213],
      [71, 279],
    ];
  fill(data, [0, 0, WIDTH, HEIGHT], [90, 110, 90]);
  for (const [cx, cy] of spots.slice(0, 2))
    fill(data, [cx - 30, cy - 30, cx + 31, cy + 31], (x, y) =>
      Math.hypot(x - cx, y - cy) <= 25 ? [215, 205, 190] : [90, 110, 90],
    );
  const mold = { pips: { spots, r: 25 } },
    found = (count) => MoldWipe.findPips(data, WIDTH, HEIGHT, mold, { dx: 0, dy: 0 }, count);
  assert.equal(found().length, 2);
  assert.equal(found(1).length, 1);
  assert.ok(Math.hypot(found()[0].x - 106, found()[0].y - 155) < 1.5);
});
