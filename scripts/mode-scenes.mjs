// The pictures of the places of the ways to play (img/modes/, used by src/styles/play-modes.css):
//   node scripts/mode-scenes.mjs
// The ground of the horde is one relief, a tile without a seam: damp earth, moss and flat
// stones. It is lit twice, by a low moon and by the first sun, so that going from one
// picture to the other on the page is the light changing over the same ground. The mist is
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

const SIDE = 640,
  lumps = clouds(4, 5, 0.52),
  grit = clouds(48, 3, 0.6),
  patches = clouds(3, 4, 0.5),
  damp = clouds(5, 3, 0.5),
  tone = clouds(7, 3, 0.5);
// Stones: flat ones pressed into the earth and pebbles. Each has an uneven outline.
const stones = Array.from({ length: 150 }, (_, i) => {
  const flat = i < 9;
  return {
    x: random() * SIDE,
    y: random() * SIDE,
    r: flat ? 26 + random() * 30 : 2.2 + random() ** 2 * 9,
    wide: 0.7 + random() * 0.6,
    turn: random() * Math.PI,
    flat,
    shade: 0.8 + random() * 0.4,
    wobble: random() * 100,
  };
});
const outline = clouds(6, 2, 0.5);
const height = new Float32Array(SIDE * SIDE),
  moss = new Float32Array(SIDE * SIDE),
  rock = new Float32Array(SIDE * SIDE),
  light = new Float32Array(SIDE * SIDE);
for (let y = 0; y < SIDE; y++)
  for (let x = 0; x < SIDE; x++) {
    const u = x / SIDE,
      v = y / SIDE,
      at = y * SIDE + x;
    let h = lumps(u, v) * 26 + grit(u, v) * 2.6;
    const green = smooth(0.52, 0.66, patches(u, v) + (grit(u, v) - 0.5) * 0.16);
    h += green * (2.2 + grit(u * 2, v * 2) * 3.4);
    let stone = 0,
      shade = 1;
    for (const one of stones) {
      // The nearest copy of it, since the tile goes around.
      let dx = x - one.x,
        dy = y - one.y;
      dx -= Math.round(dx / SIDE) * SIDE;
      dy -= Math.round(dy / SIDE) * SIDE;
      if (Math.abs(dx) > one.r * 1.6 || Math.abs(dy) > one.r * 1.6) continue;
      const cos = Math.cos(one.turn),
        sin = Math.sin(one.turn),
        px = (dx * cos + dy * sin) / one.wide,
        py = (-dx * sin + dy * cos) * one.wide,
        edge =
          one.r * (0.82 + 0.36 * outline((Math.atan2(py, px) / (Math.PI * 2) + 1 + one.wobble) % 1, one.wobble % 1)),
        far = Math.hypot(px, py) / edge;
      if (far >= 1) continue;
      const dome = one.flat
        ? smooth(1, 0.78, far) * 4.5 + grit(u * 1.7, v * 1.7) * 1.4
        : Math.sqrt(1 - far * far) * one.r * 0.55;
      const top = lumps(u, v) * 26 + (one.flat ? 1.5 : 0) + dome;
      if (top > h) {
        h = top;
        stone = smooth(1, 0.9, far);
        shade = one.shade;
      }
    }
    height[at] = h;
    moss[at] = green * (1 - stone * 0.75);
    rock[at] = stone;
    light[at] = shade;
  }
const high = (x, y) => height[((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)];

/* One picture of it. The sun or the moon is far away, `turn` degrees around from the right
 * of the picture and `up` degrees over the ground; what it does not reach has the colour of
 * the sky. Shadows are found by walking from each point towards the light. */
async function ground(file, { turn, up, sun, sky, gain }) {
  const a = (turn * Math.PI) / 180,
    e = (up * Math.PI) / 180,
    L = [Math.cos(a) * Math.cos(e), -Math.sin(a) * Math.cos(e), Math.sin(e)],
    rise = Math.tan(e),
    out = Buffer.alloc(SIDE * SIDE * 3);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const at = y * SIDE + x,
        u = x / SIDE,
        v = y / SIDE,
        nx = (high(x - 1, y) - high(x + 1, y)) * 0.5,
        ny = (high(x, y - 1) - high(x, y + 1)) * 0.5,
        size = Math.hypot(nx, ny, 1),
        lit = Math.max(0, (nx * L[0] + ny * L[1] + L[2]) / size);
      let open = 1;
      for (let step = 1; step <= 22; step++) {
        const far = step * 1.6,
          over = high(Math.round(x + L[0] * far), Math.round(y + L[1] * far)) - (height[at] + far * rise);
        if (over > 0) open = Math.min(open, Math.max(0, 1 - over / 2.4));
        if (!open) break;
      }
      // How much of the sky a point sees: less in a hollow.
      const hollow = smooth(
        -5,
        5,
        height[at] - (high(x - 6, y) + high(x + 6, y) + high(x, y - 6) + high(x, y + 6)) / 4,
      );
      const wet = smooth(0.5, 0.72, damp(u, v)) * (1 - rock[at]),
        earth = [mix(58, 40, wet), mix(47, 33, wet), mix(38, 28, wet)].map((c) => c * (0.82 + tone(u, v) * 0.36)),
        green = [50 + grit(u, v) * 22, 66 + grit(u, v) * 26, 34 + grit(u, v) * 10],
        grey = [104, 106, 100].map((c) => c * light[at] * (0.9 + grit(u * 0.6, v * 0.6) * 0.2));
      for (let c = 0; c < 3; c++) {
        const paint = mix(mix(earth[c], green[c], moss[at] * 0.85), grey[c], rock[at]),
          shine = wet * lit * open * 14,
          value = paint * (sky[c] * (0.55 + 0.45 * hollow) + sun[c] * lit * open) * gain + shine * sun[c];
        out[at * 3 + c] = Math.max(0, Math.min(255, Math.round(value)));
      }
    }
  await sharp(out, { raw: { width: SIDE, height: SIDE, channels: 3 } })
    .webp({ quality: 82, effort: 6 })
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
  sun: [1.7, 1.08, 0.6],
  sky: [0.42, 0.36, 0.44],
  gain: 1,
});

/* ---- The mist ---- */

const WIDE = 768,
  TALL = 256,
  veil = clouds(4, 5, 0.55, 2),
  wisps = clouds(9, 3, 0.5, 3),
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
    mist[at + 3] = Math.round(body * smooth(0, 0.3, v) * 150);
  }
await sharp(mist, { raw: { width: WIDE, height: TALL, channels: 4 } })
  .webp({ quality: 70, alphaQuality: 80, effort: 6 })
  .toFile("img/modes/mist.webp");
console.log("img/modes/mist.webp", fs.statSync("img/modes/mist.webp").size);
