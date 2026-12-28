const { test } = require("node:test"),
  assert = require("node:assert/strict");
const LetterMatch = require("../src/core/letter-match.js");

// Letters made of bars: each one a stem, some with an arm at the top, the middle or the foot.
const STEMS = [
  [0, "top"],
  [26, "foot"],
  [44, null],
  [70, "middle"],
  [101, "top"],
  [119, "foot"],
];
const CAP = 30,
  LONG = 139;
// Calls `dot` for each pixel of them, from the start of the line they stand on.
function letters(dot) {
  for (const [x, arm] of STEMS) {
    for (let y = -CAP; y < 0; y++) for (let i = 0; i < 6; i++) dot(x + i, y);
    const at = { top: -CAP, middle: -CAP / 2 - 3, foot: -6 }[arm];
    if (arm) for (let y = at; y < at + 6; y++) for (let i = 0; i < 20; i++) dot(x + i, y);
  }
}
function drawing() {
  const width = 200,
    height = 90,
    ink = new Float32Array(width * height);
  letters((x, y) => (ink[(60 + y) * width + 30 + x] = 1));
  return LetterMatch.pointsOf({ ink, width, height, left: 30, right: 30 + LONG, base: 60, cap: CAP });
}
// A scan with a drawing of its own behind the letters.
function scan(put, colour, ground = (x, y) => 120 + 40 * Math.sin(x / 23) + 25 * Math.cos(y / 9)) {
  const W = 420,
    H = 130,
    lum = Float32Array.from({ length: W * H }, (_, i) => ground(i % W, Math.floor(i / W)));
  if (put) letters((x, y) => (lum[(put.base + y) * W + put.x + x] = colour));
  return [lum, W, H];
}
const near = {
  x: 60,
  base: 70,
  cap: CAP,
  length: LONG,
  across: 30,
  down: 20,
  sizes: [0.88, 1, 1.12],
  widths: [0.88, 1, 1.12],
};

test("words are found where they are, and whether they are light or dark", () => {
  for (const [colour, sign] of [
    [250, 1],
    [5, -1],
  ]) {
    const found = LetterMatch.find(...scan({ x: 73, base: 81 }, colour), drawing(), near);
    assert.ok(found.score * sign > 0.7, String(found.score));
    assert.ok(Math.abs(found.x - 73) <= 1.5 && Math.abs(found.base - 81) <= 1.5, JSON.stringify(found));
    assert.ok(Math.abs(found.length - LONG) < 4);
  }
});

test("a scan without them, or with the lines of a frame, does not pass for them", () => {
  assert.ok(Math.abs(LetterMatch.find(...scan(null), drawing(), near).score) < 0.35);
  const lines = scan(null, 0, (x, y) => (y % 34 < 5 ? 20 : 200));
  // The arms of the letters fall on the lines, and still that is less than half a match.
  assert.ok(Math.abs(LetterMatch.find(...lines, drawing(), near).score) < 0.42);
});
