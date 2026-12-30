// What the mats of the ways to play are made of (img/modes/, used by src/styles/play-modes.css):
//   node scripts/mode-scenes.mjs
// The mat on the other side of the table is the same cloth as the person's, so its weave is
// taken from the file of that one (img/playmat-knit.webp, scripts/playmat-textures.mjs)
// and kept without its colour: the page gives the colour, and changes it with the game.
// Over it goes the wear of a mat that was used. What is printed on the mat of the horde is
// made by scripts/horde-ink/ink.mjs; what is printed on the one of the race, here.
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

/* ---- The race: three lanes between a start and a finish ---- */

// What is printed on its mat, kept as the ink alone: the page gives it the colour. Both ends
// have the same chequered band, three squares wide, and two lines part the lanes. The band
// is a tile of two rows, and the mat is an odd number of squares high and no square is cut
// (modes/race-stage.js), so each band is its own reflection both ways and that of the other.
// On a phone lying down the mat stands on its side, with the same prints turned.
const SQUARE = 16,
  WIDE_AT = 3,
  ROWS = 9,
  LINE = 2, // the lines, in the same measure
  PALE = [169, 172, 160], // the ink where the page does not colour it: the sheet of the ways
  ink = async (file, wide, high, isInk) => {
    const at = Buffer.alloc(wide * high * 4);
    for (let y = 0; y < high; y++)
      for (let x = 0; x < wide; x++) at.set([...PALE, isInk(x, y) ? 255 : 0], (y * wide + x) * 4);
    await sharp(at, { raw: { width: wide, height: high, channels: 4 } })
      .webp({ lossless: true, effort: 6 })
      .toFile(file);
    size(file);
  },
  band = (x, y) => (Math.floor(x / SQUARE) + Math.floor(y / SQUARE)) % 2 === 0,
  // The middle of each line is where two of the three lanes meet.
  lane = (_, y) => [1, 2].some((n) => Math.abs(y + 0.5 - (n * ROWS * SQUARE) / 3) < LINE / 2);
await ink("img/modes/race-band.webp", WIDE_AT * SQUARE, 2 * SQUARE, band);
await ink("img/modes/race-lanes.webp", SQUARE, ROWS * SQUARE, lane);
await ink("img/modes/race-band-lying.webp", 2 * SQUARE, WIDE_AT * SQUARE, band);
await ink("img/modes/race-lanes-lying.webp", ROWS * SQUARE, SQUARE, (x, y) => lane(y, x));
