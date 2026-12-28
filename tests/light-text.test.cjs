"use strict";

const test = require("node:test"),
  assert = require("node:assert/strict"),
  TextScan = require("../src/core/text-scan.js"),
  WalkerScan = require("../src/core/walker-scan.js");

// A box of glass in two bands, with rows of short strokes for letters.
function glass({ W, H, bands, ink, from = 0, disc }) {
  const pixels = new Uint8ClampedArray(W * H * 4),
    letters = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        row = y - from,
        letter = row > 20 && y < H - 30 && row % 56 > 14 && row % 56 < 38 && x > 40 && x < W - 60 && x % 18 < 5,
        paper = bands[y < H / 2 ? 0 : 1],
        [cx, cy, reach] = disc || [0, 0, -1],
        far = Math.hypot(x - cx, y - cy);
      const value = far <= reach ? (far < reach * 0.5 ? 12 : paper + 14) : letter ? ink : paper;
      if (letter || far <= reach) letters[i] = 1;
      pixels.set([value, value, value, 255], i * 4);
    }
  return { pixels, letters };
}

test("white letters come off glass that is not very dark, with the symbols among them", () => {
  const W = 700,
    H = 260,
    disc = [420, 80, 17],
    { pixels, letters } = glass({ W, H, bands: [140, 70], ink: 250, disc }),
    line = 57,
    found = TextScan.find(pixels, W, H, { line, light: "sure", discs: [disc] });
  assert.ok(found.inverted);
  assert.ok(
    TextScan.inkColor(found)

      .slice(0, 3)
      .every((value) => value > 225),
    "writes in white too",
  );
  TextScan.erase(pixels, W, H, found, { line, watermark: true, halo: true });
  let worst = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (letters[y * W + x] && Math.abs(y - H / 2) > 12)
        worst = Math.max(worst, Math.abs(pixels[(y * W + x) * 4] - (y < H / 2 ? 140 : 70)));
  assert.ok(worst <= 6, `something of them is left: ${worst}`);
});

test("a planeswalker says whether its abilities are in white", () => {
  const W = 672,
    H = 936,
    lumOf = (options) => {
      const { pixels } = glass({ W, H, ...options });
      return Float32Array.from({ length: W * H }, (_, i) => pixels[i * 4]);
    };
  assert.ok(WalkerScan.isLight(lumOf({ bands: [120, 60], ink: 245, from: 560 }), 560));
  assert.ok(!WalkerScan.isLight(lumOf({ bands: [215, 180], ink: 20, from: 560 }), 560));
});
