// What the mats of the ways to play are made of (img/modes/, used by src/styles/play-modes.css):
//   node scripts/mode-scenes.mjs [--carve cut.png] [--slate slab.png]
// The mat on the other side of the table is the same cloth as the person's, so its weave is
// taken from the file of that one (img/playmat-knit.webp, scripts/playmat-textures.mjs)
// and kept without its colour: the page gives the colour, and changes it with the game.
// Over it go the wear of a mat that was used and, in one of the looks, a print of one ink.
// `--slate` turns a render of scripts/mode-slate.py into the picture of the third look.
import fs from "node:fs";
import sharp from "sharp";

fs.mkdirSync("img/modes", { recursive: true });
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const size = (file) => console.log(file, fs.statSync(file).size);

/* ---- The weave: the light of each point of the person's cloth, over its graphite ---- */

const GRAPHITE = [43, 48, 50],
  OVER = 1.3, // the page multiplies it by a colour that is this much lighter
  { data, info } = await sharp("img/playmat-knit.webp").raw().toBuffer({ resolveWithObject: true }),
  weave = Buffer.alloc(info.width * info.height);
for (let at = 0; at < weave.length; at++) {
  let light = 0;
  for (let c = 0; c < 3; c++) light += data[at * info.channels + c] / GRAPHITE[c] / 3;
  weave[at] = Math.max(0, Math.min(255, Math.round((255 * light) / OVER)));
}
await sharp(weave, { raw: { width: info.width, height: info.height, channels: 1 } })
  .webp({ quality: 94, effort: 6 })
  .toFile("img/modes/weave.webp");
size("img/modes/weave.webp");

/* ---- The wear: where cards were slid for years the face is a little paler ---- */

function lattice(cells, high) {
  const grid = Float32Array.from({ length: cells * high }, random),
    at = (x, y) => grid[Math.min(high - 1, y) * cells + Math.min(cells - 1, x)],
    ease = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * (cells - 1),
      y = v * (high - 1),
      i = Math.floor(x),
      j = Math.floor(y),
      a = ease(x - i),
      b = ease(y - j);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}
const WIDE = 1024,
  TALL = 256,
  rubbed = lattice(9, 4),
  scuffs = lattice(40, 12),
  wear = Buffer.alloc(WIDE * TALL);
for (let y = 0; y < TALL; y++)
  for (let x = 0; x < WIDE; x++) {
    const u = x / WIDE,
      v = y / TALL,
      // More in the middle, where the cards lie, and none by the seam.
      lane = Math.sin(Math.PI * v) ** 0.8 * Math.sin(Math.PI * u) ** 0.3,
      pale = (rubbed(u, v) * 0.75 + scuffs(u, v) * 0.25) * lane;
    wear[y * WIDE + x] = Math.round(255 * (0.9 + 0.1 * pale));
  }
await sharp(wear, { raw: { width: WIDE, height: TALL, channels: 1 } })
  .webp({ quality: 88, effort: 6 })
  .toFile("img/modes/wear.webp");
size("img/modes/wear.webp");

/* ---- The print of the horde: a churchyard on the horizon, drawn in lines like an old
 * engraving. Only paths; the page uses it as the shape of an ink a little paler than the
 * cloth, under the weave. ---- */

const W = 3200,
  H = 300,
  GROUND = 196,
  n = (v) => Math.round(v * 10) / 10,
  between = (a, b) => a + random() * (b - a),
  lines = {},
  draw = (width, d) => (lines[width] ||= []).push(d);
const groundAt = (x) => GROUND + Math.sin(x / 190) * 5 + Math.sin(x / 61 + 2) * 2.2;
// The line of the ground and the strokes that shade it.
{
  let d = `M0 ${n(groundAt(0))}`;
  for (let x = 16; x <= W; x += 16) d += `L${x} ${n(groundAt(x))}`;
  draw(2.4, d);
  for (let row = 1; row <= 4; row++)
    for (let x = between(0, 30); x < W; x += between(10, 38) * row) {
      const y = groundAt(x) + row * 9 + between(-2, 2),
        long = between(14, 46) / Math.sqrt(row);
      draw(0.8, `M${n(x)} ${n(y)}h${n(long)}`);
    }
}
// A stone seen from the front, leaning a little: its outline, then the shade on its right.
function stone(x, kind, w, h, lean) {
  // Its shadow on the ground, to the right.
  for (let i = 0; i < 6; i++)
    draw(0.8, `M${n(x + w * 0.3 + i * 3)} ${n(groundAt(x) + 3 + i * 2.2)}h${n(w * (1.1 - i * 0.12))}`);
  const y = groundAt(x) + 2,
    cos = Math.cos(lean),
    sin = Math.sin(lean),
    at = (px, py) => `${n(x + px * cos + py * sin)} ${n(y - py * cos + px * sin)}`,
    left = -w / 2,
    right = w / 2;
  if (kind === "cross") {
    const arm = w * 0.5,
      t = w * 0.2;
    draw(
      1.6,
      `M${at(-t, 0)}L${at(-t, h * 0.62)}L${at(-arm, h * 0.62)}L${at(-arm, h * 0.62 + t * 2)}L${at(-t, h * 0.62 + t * 2)}L${at(-t, h)}L${at(t, h)}L${at(t, h * 0.62 + t * 2)}L${at(arm, h * 0.62 + t * 2)}L${at(arm, h * 0.62)}L${at(t, h * 0.62)}L${at(t, 0)}`,
    );
    for (let py = 4; py < h - 2; py += 4.5) draw(1, `M${at(t * 0.25, py)}L${at(t - 1.2, py)}`);
    return;
  }
  if (kind === "obelisk") {
    draw(1.6, `M${at(left, 0)}L${at(left * 0.72, h * 0.82)}L${at(0, h)}L${at(right * 0.72, h * 0.82)}L${at(right, 0)}`);
    draw(1.6, `M${at(left * 1.25, 0)}L${at(left * 1.25, 7)}L${at(right * 1.25, 7)}L${at(right * 1.25, 0)}`);
    for (let py = 11; py < h * 0.8; py += 4.5) {
      const reach = right * (1 - (0.28 * py) / (h * 0.82));
      draw(1, `M${at(reach * 0.3, py)}L${at(reach - 1.5, py)}`);
    }
    return;
  }
  // A slab with a round or a shouldered top.
  const top = h - w / 2,
    steps = 10;
  let d = `M${at(left, 0)}L${at(left, top)}`;
  for (let i = 1; i <= steps; i++) {
    const a = Math.PI - (Math.PI * i) / steps;
    d += `L${at((Math.cos(a) * w) / 2, top + ((Math.sin(a) * w) / 2) * (kind === "low" ? 0.55 : 1))}`;
  }
  draw(1.6, d + `L${at(right, 0)}`);
  // The face, in fine lines across it.
  for (let py = 5; py < top; py += 3.2) draw(0.5, `M${at(left + 2, py)}L${at(w * 0.12, py)}`);
  for (let px = w * 0.14; px < w / 2 - 1.5; px += 3.6) {
    const a = Math.acos(Math.min(1, px / (w / 2))),
      high = top + ((Math.sin(a) * w) / 2) * (kind === "low" ? 0.55 : 1);
    draw(0.8, `M${at(px, 3)}L${at(px, high - 2.5)}`);
  }
  for (let py = 4; py < top; py += 3.2) draw(0.5, `M${at(w * 0.14, py)}L${at(right - 1.5, py)}`);
  // What is cut on it: two short lines.
  draw(1, `M${at(left * 0.55, top * 0.78)}L${at(-1, top * 0.78)}`);
  draw(1, `M${at(left * 0.55, top * 0.78 - 6)}L${at(left * 0.1, top * 0.78 - 6)}`);
}
// A dead tree: every branch is one stroke, thinner the further from the trunk.
function tree(x, tall) {
  const widths = [4.4, 3, 2, 1.4, 1, 0.8, 0.6, 0.5];
  (function grow(px, py, angle, long, depth) {
    const bend = between(-0.16, 0.16),
      mx = px + Math.sin(angle + bend) * long * 0.5,
      my = py - Math.cos(angle + bend) * long * 0.5,
      ex = px + Math.sin(angle) * long,
      ey = py - Math.cos(angle) * long;
    draw(widths[depth], `M${n(px)} ${n(py)}Q${n(mx)} ${n(my)} ${n(ex)} ${n(ey)}`);
    if (depth >= 7 || long < 5) return;
    const many = depth < 1 ? 2 : random() < 0.6 ? 2 : 3;
    for (let i = 0; i < many; i++) {
      const side = many === 2 ? (i ? 1 : -1) : i - 1;
      grow(ex, ey, angle + side * between(0.28, 0.62) + between(-0.1, 0.1), long * between(0.62, 0.8), depth + 1);
    }
  })(x, groundAt(x) + 3, between(-0.08, 0.08), tall * 0.36, 0);
  // The bark, in strokes along the trunk.
  for (let i = -1; i <= 1; i += 2) draw(0.5, `M${n(x + i * 1.1)} ${n(groundAt(x))}v${n(-tall * 0.3)}`);
}
// An iron fence: spears between two rails, some of them leaning.
function fence(from, to) {
  for (let x = from; x <= to; x += 15) {
    const y = groundAt(x) + 1,
      tilt = random() < 0.12 ? between(-5, 5) : 0,
      high = 52 + (Math.round((x - from) / 15) % 6 === 0 ? 12 : 0);
    draw(1.2, `M${n(x)} ${n(y)}L${n(x + tilt)} ${n(y - high)}`);
    draw(
      1,
      `M${n(x + tilt - 2.6)} ${n(y - high + 2)}L${n(x + tilt)} ${n(y - high - 7)}L${n(x + tilt + 2.6)} ${n(y - high + 2)}`,
    );
  }
  for (const up of [14, 40]) {
    let d = "";
    for (let x = from; x <= to; x += 15) d += `${d ? "L" : "M"}${x} ${n(groundAt(x) + 1 - up)}`;
    draw(1.2, d);
  }
}
// From side to side: the middle of it is what a phone shows.
for (const [from, to] of [
  [40, 520],
  [1010, 1330],
  [1905, 2300],
  [2760, 3160],
])
  fence(from, to);
for (const [x, tall] of [
  [610, 160],
  [1480, 150],
  [1700, 118],
  [2440, 165],
  [2700, 110],
  [200, 125],
  [900, 105],
  [3000, 140],
])
  tree(x, tall);
const KINDS = ["slab", "slab", "low", "cross", "slab", "obelisk", "low", "cross"];
for (let x = 560, i = 0; x < W - 30; i++) {
  const kind = KINDS[Math.floor(random() * KINDS.length)],
    w = kind === "cross" ? between(26, 34) : kind === "obelisk" ? between(20, 26) : between(26, 40),
    h = kind === "obelisk" ? between(80, 104) : kind === "cross" ? between(54, 74) : between(40, 62);
  if (
    ![
      [1010, 1330],
      [1905, 2300],
      [2760, 3160],
    ].some(([a, b]) => x > a - 20 && x < b + 20)
  )
    stone(x, kind, w, h, between(-0.09, 0.09));
  x += between(44, 150);
}
const print =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">` +
  Object.entries(lines)
    .map(([width, all]) => `<path stroke-width="${width}" d="${all.join("")}"/>`)
    .join("") +
  "</svg>";
fs.writeFileSync("img/modes/horde-print.svg", print);
size("img/modes/horde-print.svg");

/* ---- The slab of slate: what is cut in it, then the picture from its render ---- */

// The same drawing as lines cut in the stone, with a double line around: white is deep.
const carve = process.argv.indexOf("--carve");
if (carve > 0) {
  const lines = await sharp(Buffer.from(print.replace('stroke="#000"', 'stroke="#fff"')))
      .resize({ width: 4608 })
      .toBuffer(),
    frame = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="4608" height="768" fill="none" stroke="#fff">' +
        '<rect x="40" y="40" width="4528" height="688" stroke-width="5"/>' +
        '<rect x="54" y="54" width="4500" height="660" stroke-width="2"/></svg>',
    );
  await sharp({ create: { width: 4608, height: 768, channels: 3, background: "#000" } })
    .composite([
      { input: lines, left: 0, top: 150 },
      { input: frame, left: 0, top: 0 },
    ])
    .blur(1.1)
    .png()
    .toFile(process.argv[carve + 1]);
  console.log("carved", process.argv[carve + 1]);
}

const slate = process.argv.indexOf("--slate");
if (slate > 0) {
  await sharp(process.argv[slate + 1])
    .webp({ quality: 86, effort: 6 })
    .toFile("img/modes/horde-slate.webp");
  size("img/modes/horde-slate.webp");
}
