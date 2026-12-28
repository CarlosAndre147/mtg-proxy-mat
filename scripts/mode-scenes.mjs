// What the mats of the ways to play are made of (img/modes/, used by src/styles/play-modes.css):
//   node scripts/mode-scenes.mjs
// The mat on the other side of the table is the same cloth as the person's, so its weave is
// taken from the file of that one (img/playmat-knit.webp, scripts/playmat-textures.mjs)
// and kept without its colour: the page gives the colour, and changes it with the game.
// Over it goes the wear of a mat that was used. What is printed on the mat of the horde is
// made by scripts/horde-etching.mjs and scripts/horde-ink/ink.mjs.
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
