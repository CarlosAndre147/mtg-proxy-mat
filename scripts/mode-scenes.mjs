// The pictures of the places of the ways to play (img/modes/, used by src/styles/play-modes.css):
//   node scripts/mode-scenes.mjs
// The ground of the horde is one relief, a tile without a seam: old paving with earth and
// moss in the joints. It is lit twice, by a low moon and by the first sun, so that going from
// one picture to the other on the page is the light changing over the same ground. The mist is
// a sheet with holes, also without a seam from side to side.
import fs from "node:fs";
import sharp from "sharp";

fs.mkdirSync("img/modes", { recursive: true });
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Smooth noise that goes around a tile: `cells` knots across, `high` of them down.
function lattice(cells, high = cells) {
  const grid = Float32Array.from({ length: cells * high }, random),
    at = (x, y) => grid[(((y % high) + high) % high) * cells + (((x % cells) + cells) % cells)],
    ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => {
    const x = u * cells,
      y = v * high,
      i = Math.floor(x),
      j = Math.floor(y),
      a = ease(x - i),
      b = ease(y - j);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}
// Several of them, each twice as fine and half as strong.
function clouds(cells, octaves, gain = 0.5, high = cells) {
  const layers = Array.from({ length: octaves }, (_, i) => lattice(cells * 2 ** i, high * 2 ** i));
  let sum = 0;
  for (let i = 0; i < octaves; i++) sum += gain ** i;
  return (u, v) => layers.reduce((total, layer, i) => total + layer(u, v) * gain ** i, 0) / sum;
}
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

/* ---- The ground of the horde ---- */

// Old paving of a churchyard: stones laid in loose courses, worn at the edges, with earth
// and moss in the joints. The tile is as wide as a desk screen, so a stone is not seen twice.
const WIDTH = 1536,
  HEIGHT = 768,
  ACROSS = 7,
  DOWN = 4,
  bend = clouds(6, 2, 0.5, 3),
  bend2 = clouds(7, 2, 0.5, 4),
  chip = clouds(44, 3, 0.55, 22),
  joint = clouds(9, 2, 0.5, 5),
  swell = clouds(12, 3, 0.5, 6),
  grit = clouds(200, 2, 0.6, 100),
  worn = clouds(46, 3, 0.55, 23),
  soil = clouds(70, 3, 0.6, 35),
  patches = clouds(5, 4, 0.55, 3),
  tuft = clouds(130, 2, 0.6, 65),
  spots = clouds(30, 3, 0.5, 15),
  damp = clouds(4, 3, 0.5, 2),
  tone = clouds(16, 2, 0.5, 8);
const slabs = Array.from({ length: ACROSS * DOWN }, (_, i) => {
  const col = i % ACROSS,
    row = Math.floor(i / ACROSS);
  return {
    x: ((col + 0.5 + (row % 2) * 0.5 + (random() - 0.5) * 0.62) * WIDTH) / ACROSS,
    y: ((row + 0.5 + (random() - 0.5) * 0.5) * HEIGHT) / DOWN,
    lift: random(),
    lean: [(random() - 0.5) * 0.03, (random() - 0.5) * 0.03],
    shade: 0.76 + random() * 0.42,
    warm: random(),
  };
});
const height = new Float32Array(WIDTH * HEIGHT),
  moss = new Float32Array(WIDTH * HEIGHT),
  rock = new Float32Array(WIDTH * HEIGHT),
  which = new Uint8Array(WIDTH * HEIGHT);
for (let y = 0; y < HEIGHT; y++)
  for (let x = 0; x < WIDTH; x++) {
    const u = x / WIDTH,
      v = y / HEIGHT,
      at = y * WIDTH + x,
      px = x + (bend(u, v) - 0.5) * 90,
      py = y + (bend2(u, v) - 0.5) * 90,
      row0 = Math.floor((py / HEIGHT) * DOWN),
      col0 = Math.floor((px / WIDTH) * ACROSS);
    // The two nearest stones, among the copies of them around the tile.
    let near = Infinity,
      next = Infinity,
      one = 0,
      ax = 0,
      ay = 0,
      bx = 0,
      by = 0;
    for (let j = row0 - 2; j <= row0 + 2; j++)
      for (let i = col0 - 2; i <= col0 + 2; i++) {
        const turnsX = Math.floor(i / ACROSS),
          turnsY = Math.floor(j / DOWN),
          index = (j - turnsY * DOWN) * ACROSS + (i - turnsX * ACROSS),
          slab = slabs[index],
          sx = slab.x + turnsX * WIDTH,
          sy = slab.y + turnsY * HEIGHT,
          far = (px - sx) ** 2 + ((py - sy) * 1.12) ** 2;
        if (far < near) {
          next = near;
          bx = ax;
          by = ay;
          near = far;
          ax = sx;
          ay = sy;
          one = index;
        } else if (far < next) {
          next = far;
          bx = sx;
          by = sy;
        }
      }
    const span = Math.hypot(bx - ax, by - ay) || 1,
      // How far it is from the line between the two.
      inside = (((ax + bx) / 2 - px) * (bx - ax) + ((ay + by) / 2 - py) * (by - ay)) / span,
      edge = inside + (chip(u, v) - 0.5) * 9,
      half = 3 + joint(u, v) * 5,
      stone = smooth(half, half + 1.4, edge),
      slab = slabs[one],
      top =
        6 +
        slab.lift * 3.5 +
        (px - ax) * slab.lean[0] +
        (py - ay) * slab.lean[1] +
        swell(u, v) * 3.4 +
        grit(u, v) * 1.3 +
        worn(u, v) * 2.2,
      ground = soil(u, v) * 3.2 + grit(u, v) * 1.2,
      grows = patches(u, v) + (tuft(u, v) - 0.5) * 0.3,
      green = Math.max(
        (1 - stone) * smooth(0.3, 0.44, grows),
        smooth(half + 30, half + 2, edge) * smooth(0.5, 0.64, grows),
      ),
      round = smooth(half - 1, half + 6, edge);
    let h = ground + (top - ground) * (1 - (1 - round) ** 2);
    h += green * (Math.max(0, top - h) * 0.8 + 0.6 + tuft(u, v) ** 2 * 5);
    height[at] = h;
    moss[at] = green;
    rock[at] = stone;
    which[at] = one;
  }
const high = (x, y) => height[((y + HEIGHT) % HEIGHT) * WIDTH + ((x + WIDTH) % WIDTH)];

/* One picture of it. The sun or the moon is far away, `turn` degrees around from the right
 * of the picture and `up` degrees over the ground; what it does not reach has the colour of
 * the sky. Shadows are found by walking from each point towards the light. */
async function ground(file, { turn, up, sun, sky, gain }) {
  const a = (turn * Math.PI) / 180,
    e = (up * Math.PI) / 180,
    L = [Math.cos(a) * Math.cos(e), -Math.sin(a) * Math.cos(e), Math.sin(e)],
    rise = Math.tan(e),
    out = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const at = y * WIDTH + x,
        u = x / WIDTH,
        v = y / HEIGHT,
        nx = (high(x - 1, y) - high(x + 1, y)) * 0.5,
        ny = (high(x, y - 1) - high(x, y + 1)) * 0.5,
        size = Math.hypot(nx, ny, 1),
        lit = Math.max(0, (nx * L[0] + ny * L[1] + L[2]) / size);
      let open = 1;
      for (let step = 1; step <= 26; step++) {
        const far = step * 1.3,
          over = high(Math.round(x + L[0] * far), Math.round(y + L[1] * far)) - (height[at] + far * rise);
        if (over > 0) open = Math.min(open, Math.max(0, 1 - over / 1.8));
        if (!open) break;
      }
      // How much of the sky a point sees: less in a joint.
      const hollow = smooth(
        -4,
        3,
        height[at] - (high(x - 5, y) + high(x + 5, y) + high(x, y - 5) + high(x, y + 5)) / 4,
      );
      const slab = slabs[which[at]],
        wet = smooth(0.5, 0.75, damp(u, v)),
        lichen = smooth(0.63, 0.69, spots(u, v)) * rock[at] * (1 - moss[at]) * 0.55,
        speck = 0.86 + grit(u, v) * 0.28,
        body = slab.shade * (0.84 + tone(u, v) * 0.32) * speck * (1 - wet * 0.22),
        grey = [116 + slab.warm * 10, 113 + slab.warm * 4, 108 - slab.warm * 8],
        pale = [150, 156, 128],
        earth = [50, 41, 33].map((c) => c * (0.7 + soil(u, v) * 0.6) * (1 - wet * 0.25)),
        leaf = tuft(u, v),
        green = [38 + leaf * 44, 54 + leaf * 52, 22 + leaf * 22];
      for (let c = 0; c < 3; c++) {
        const stone = mix(grey[c] * body, pale[c] * speck, lichen),
          paint = mix(mix(earth[c], stone, rock[at]), green[c], moss[at]),
          shine = wet * rock[at] * (1 - moss[at]) * lit * open * 10,
          value = paint * (sky[c] * (0.64 + 0.36 * hollow) + sun[c] * lit * open) * gain + shine * sun[c];
        out[at * 3 + c] = Math.max(0, Math.min(255, Math.round(value)));
      }
    }
  await sharp(out, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .webp({ quality: 78, effort: 6 })
    .toFile(file);
  console.log(file, fs.statSync(file).size);
}
await ground("img/modes/horde-night.webp", {
  turn: 128,
  up: 24,
  sun: [0.62, 0.78, 1.05],
  sky: [0.2, 0.27, 0.36],
  gain: 0.95,
});
await ground("img/modes/horde-dawn.webp", {
  turn: 82,
  up: 13,
  sun: [1.3, 1.04, 0.8],
  sky: [0.4, 0.4, 0.5],
  gain: 1,
});

/* ---- The mist ---- */

const WIDE = 768,
  TALL = 256,
  veil = clouds(2, 4, 0.5, 3),
  wisps = clouds(5, 3, 0.5, 6),
  mist = Buffer.alloc(WIDE * TALL * 4);
for (let y = 0; y < TALL; y++)
  for (let x = 0; x < WIDE; x++) {
    const u = x / WIDE,
      v = y / TALL,
      // Stretched along the ground, thicker near the person and thin at the far edge.
      body = smooth(0.4, 0.74, veil(u, v) * 0.7 + wisps(u, v) * 0.3 + (v - 0.55) * 0.34),
      at = (y * WIDE + x) * 4;
    mist[at] = 196;
    mist[at + 1] = 208;
    mist[at + 2] = 214;
    mist[at + 3] = Math.round(body * smooth(0, 0.3, v) * 120);
  }
await sharp(mist, { raw: { width: WIDE, height: TALL, channels: 4 } })
  .webp({ quality: 70, alphaQuality: 80, effort: 6 })
  .toFile("img/modes/mist.webp");
console.log("img/modes/mist.webp", fs.statSync("img/modes/mist.webp").size);
