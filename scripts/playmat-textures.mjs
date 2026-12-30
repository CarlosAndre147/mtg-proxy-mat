// The two textures of the playmat of the game (.play-cloth in src/styles/play.css), made here:
//   node scripts/playmat-textures.mjs
// The knit of the polyester face, a tile without a seam already in the graphite of the
// cloth, and the overlock stitch that closes the edge, as a frame to be cut in nine: the
// corners are sewn around and each side repeats.
import sharp from "sharp";

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---- The knit: columns of small V stitches with uneven yarn ---- */

const SIDE = 384,
  WIDE = 6, // of one stitch, in pixels
  HIGH = 4;
// Soft blotches that go around the tile.
function blotches(cells) {
  const grid = Array.from({ length: cells * cells }, random),
    at = (x, y) => grid[(y % cells) * cells + (x % cells)],
    ease = (t) => t * t * (3 - 2 * t);
  return (px, py) => {
    const x = (px / SIDE) * cells,
      y = (py / SIDE) * cells,
      i = Math.floor(x),
      j = Math.floor(y),
      u = ease(x - i),
      v = ease(y - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}
const large = blotches(6),
  small = blotches(48),
  rows = SIDE / HIGH,
  columns = SIDE / WIDE,
  yarn = Array.from({ length: columns * rows }, random),
  GRAPHITE = [43, 48, 50],
  knit = Buffer.alloc(SIDE * SIDE * 3);
for (let y = 0; y < SIDE; y++)
  for (let x = 0; x < SIDE; x++) {
    const across = ((x % WIDE) + 0.5) / WIDE - 0.5,
      down = (y + Math.abs(across) * 2 * HIGH * 0.9) % SIDE,
      row = Math.floor(down / HIGH),
      loop = Math.sin((Math.PI * (down % HIGH)) / HIGH),
      side = 1 - ((Math.abs(across) - 0.25) / 0.25) ** 2,
      thread = yarn[(row % rows) * columns + Math.floor(x / WIDE)];
    const light =
      128 +
      34 * (loop - 0.62) +
      26 * (side - 0.6) +
      10 * (thread - 0.5) +
      12 * (large(x, y) - 0.5) +
      8 * (small(x, y) - 0.5);
    for (const [i, ink] of GRAPHITE.entries())
      knit[(y * SIDE + x) * 3 + i] = Math.round(ink * (1 + (light - 128) / 170));
  }
await sharp(knit, { raw: { width: SIDE, height: SIDE, channels: 3 } })
  .webp({ quality: 94, effort: 6 })
  .toFile("img/playmat-knit.webp");

/* ---- The stitch: each thread is a cylinder across the edge, a little slanted, over the
 * dark rubber; it sinks where the needle goes in, at the inner end ---- */

const CORNER = 80, // four pixels for each one of the page, at the widest
  EDGE = 44,
  STEP = 14, // from one thread to the next
  MANY = 24, // in each side
  LONG = STEP * MANY,
  AROUND = 7, // in each corner
  ALL = CORNER * 2 + LONG,
  threads = Array.from({ length: (MANY + AROUND) * 4 }, () => ({
    shade: 0.86 + random() * 0.28,
    thick: 0.4 + random() * 0.05,
    lean: (random() - 0.5) * 0.08,
  })),
  seam = Buffer.alloc(ALL * ALL * 4);
// How far a point is from the outside, in edges, and which thread is there, with a fraction.
function placeOf(x, y) {
  const side = [x < CORNER, x >= ALL - CORNER],
    far = [y < CORNER, y >= ALL - CORNER];
  if ((side[0] || side[1]) && (far[0] || far[1])) {
    const dx = side[0] ? CORNER - x : x - (ALL - CORNER),
      dy = far[0] ? CORNER - y : y - (ALL - CORNER),
      // Clockwise, from the side before the corner to the one after it.
      turn = Math.atan2(dy, dx) / (Math.PI / 2),
      before = side[0] === far[0];
    return {
      deep: CORNER - Math.hypot(dx, dy),
      along: (before ? turn : 1 - turn) * AROUND,
      from: MANY * 4 + AROUND * (far[0] ? (side[0] ? 0 : 1) : side[1] ? 2 : 3),
      many: AROUND,
    };
  }
  if (far[0]) return { deep: y, along: (x - CORNER) / STEP, from: 0, many: MANY };
  if (side[1]) return { deep: ALL - x, along: (y - CORNER) / STEP, from: MANY, many: MANY };
  if (far[1]) return { deep: ALL - y, along: (ALL - CORNER - x) / STEP, from: MANY * 2, many: MANY };
  return { deep: x, along: (ALL - CORNER - y) / STEP, from: MANY * 3, many: MANY };
}
const FINE = 3; // samples across each pixel, for the curves
function sample(px, py) {
  if (px >= CORNER && px < ALL - CORNER && py >= CORNER && py < ALL - CORNER) return [0, 0];
  const { deep, along, from, many } = placeOf(px, py);
  if (deep < 0) return [0, 0];
  if (deep >= EDGE) {
    // Inside it the thread pulls the cloth down.
    const past = deep - EDGE;
    return [0, past < 7 ? 0.5 * (1 - past / 7) : 0];
  }
  const depth = deep / EDGE, // 0 outside, 1 where it meets the print
    slanted = (along + depth * 0.8 + many) % many,
    n = Math.floor(slanted),
    { shade, thick, lean } = threads[from + n],
    off = (slanted - n - 0.5 - lean * depth) / thick,
    round = Math.max(0, 1 - off * off),
    // The edge folds down on the outside and the thread is pulled in on the inside.
    fold = Math.min(1, depth / 0.16, (1 - depth) / 0.12),
    twist = 0.9 + 0.1 * Math.sin((depth * 9 + off * 0.9) * Math.PI),
    light = round ? 13 + 50 * Math.sqrt(round) * shade * twist * (0.3 + 0.7 * Math.max(0, fold)) : 8,
    shine = round > 0.8 && depth > 0.2 && depth < 0.5 ? (round - 0.8) * 90 * (1 - Math.abs(depth - 0.35) / 0.15) : 0;
  return [light + shine, 1];
}
for (let y = 0; y < ALL; y++)
  for (let x = 0; x < ALL; x++) {
    let light = 0,
      cover = 0;
    for (let j = 0; j < FINE; j++)
      for (let i = 0; i < FINE; i++) {
        const [l, a] = sample(x + (i + 0.5) / FINE, y + (j + 0.5) / FINE);
        light += l * a;
        cover += a;
      }
    const at = (y * ALL + x) * 4;
    for (const [i, tint] of [0.95, 1.02, 1.04].entries())
      seam[at + i] = cover ? Math.min(255, (light / cover) * tint) : 0;
    seam[at + 3] = Math.round((cover / FINE ** 2) * 255);
  }
await sharp(seam, { raw: { width: ALL, height: ALL, channels: 4 } })
  .webp({ quality: 84, alphaQuality: 90 })
  .toFile("img/playmat-seam.webp");
