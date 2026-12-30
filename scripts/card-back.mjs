// The back of the cards on the table to play on, made here:
//   node scripts/card-back.mjs
// Built as the printed backs of the 1860s to the 1880s were: a margin of bare paper, a
// rule, a band of repeated ornament with a block in each corner, a field engraved all over
// and a medallion, the same with either end up. One dark ink on cream and a little brass.
// The star, the palmettes and the light margin are what is seen on a pile of sixty pixels;
// the scales, the ribs and the double rules only appear when the card is large.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const W = 630,
  H = 880,
  X = W / 2,
  Y = H / 2,
  INK = "#11353f",
  PAPER = "#eceadb",
  BRASS = "#b3924f",
  GROUND = "#8b9995", // the scales, thinner than the paper's own white
  EDGE = 30, // of the printed part
  BAND = 66,
  IN = EDGE + BAND,
  RAD = Math.PI / 180,
  UP = -90 * RAD;

const n = (value) => String(Math.round(value * 10) / 10 || 0),
  pair = ([x, y]) => `${n(x)} ${n(y)}`,
  at = (x, y, far, angle) => [x + far * Math.cos(angle), y + far * Math.sin(angle)],
  lines = (points, closed) => "M" + points.map(pair).join("L") + (closed ? "z" : ""),
  rect = (inset, w = W, h = H) => `M${n(inset)} ${n(inset)}h${n(w - 2 * inset)}v${n(h - 2 * inset)}H${n(inset)}z`,
  box = (x, y, half) => `M${n(x - half)} ${n(y - half)}h${n(half * 2)}v${n(half * 2)}h${n(-half * 2)}z`,
  disc = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`,
  fill = (color, d) => `<path fill="${color}" d="${d}"/>`,
  line = (color, width, d) => `<path fill="none" stroke="${color}" stroke-width="${width}" d="${d}"/>`;

// A petal from its foot: `wide` across, and widest at `belly` of its length.
function petal([x, y], angle, long, wide, belly = 0.66) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)],
    p = (along, across) => pair([x + c * along * long - s * across * wide, y + s * along * long + c * across * wide]);
  return (
    `M${p(0, 0)}C${p(belly * 0.55, 0.36)} ${p(belly * 0.7, 0.5)} ${p(belly, 0.5)}S${p(0.9, 0.2)} ${p(1, 0)}` +
    `C${p(0.9, -0.2)} ${p(belly + 0.15, -0.5)} ${p(belly, -0.5)}S${p(belly * 0.55, -0.36)} ${p(0, 0)}z`
  );
}
// A palmette: petals from one foot, shorter towards the sides, and the rib of each one.
const spread = (count, open) =>
  Array.from({ length: count }, (_, i) => (i / (count - 1)) * 2 - 1).map((k) => [k * open * RAD, 1 - 0.3 * k * k]);
const fan = ([x, y], angle, long, wide, count, open) =>
  spread(count, open)
    .map(([turn, share]) => petal([x, y], angle + turn, long * share, wide))
    .join("");
const ribs = ([x, y], angle, long, count, open) =>
  spread(count, open)
    .map(([turn, share]) => lines([0.3, 0.78].map((far) => at(x, y, long * share * far, angle + turn))))
    .join("");
const around = (count, draw, first = 0) =>
  Array.from({ length: count }, (_, i) => draw((first + (i * 360) / count) * RAD)).join("");

/* ---- One quarter of the card, the upper left one. The others are its reflections. ---- */

const wide = W - 2 * IN,
  tall = H - 2 * IN;
let quarter = "";

// The scales of the ground, two rules to each.
{
  const SIDE = 30,
    STEP = 16.8;
  let d = "";
  for (let row = 0, y = Y; y > IN; y -= STEP, row++)
    for (let x = X - (row % 2 ? SIDE / 2 : 0); x > IN - SIDE; x -= SIDE)
      d += `M${n(x - 15)} ${n(y)}a15 15 0 0 1 30 0m-5 0a10 10 0 0 0-20 0`;
  quarter += `<clipPath id="f"><path d="M${IN} ${IN}H${X}V${Y}H${IN}z"/></clipPath><g clip-path="url(#f)">${line(GROUND, 1.3, d)}</g>`;
}
// The band: palmettes, each under its arch.
{
  let arches = "",
    leaves = "",
    veins = "";
  const row = (middle, out, count, length) => {
    const unit = length / count,
      along = [-Math.sin(out), Math.cos(out)],
      away = [Math.cos(out), Math.sin(out)];
    for (let i = 0; i < count / 2; i++) {
      const s = (i + 0.5 - count / 2) * unit * (out === UP ? 1 : -1),
        half = unit / 2 - 1.5,
        p = (far, across) => [0, 1].map((k) => middle[k] + along[k] * (s + across) + away[k] * far);
      leaves += fan(p(-24, 0), out, 45, 11, 5, 60);
      veins += ribs(p(-24, 0), out, 45, 5, 60);
      arches += `M${pair(p(-25, -half))}C${pair(p(12, -half))} ${pair(p(25, -half * 0.6))} ${pair(p(25, 0))}S${pair(p(12, half))} ${pair(p(-25, half))}`;
    }
  };
  row([X, EDGE + BAND / 2], UP, 6, wide);
  row([EDGE + BAND / 2, Y], 180 * RAD, 10, tall);
  quarter += line(PAPER, 2.6, arches) + fill(PAPER, leaves) + line(INK, 1.3, veins);
}
// Its rules, and the block where the two rows meet.
{
  const side = (inset) => `M${X} ${inset}H${inset}V${Y}`,
    middle = EDGE + BAND / 2 + 1;
  quarter += line(INK, 12, side(IN + 4)) + line(PAPER, 5, side(IN)) + line(PAPER, 1.6, side(IN + 9));
  quarter += line(PAPER, 1.8, side(EDGE + 5));
  quarter += fill(PAPER, box(middle, middle, 30)) + fill(INK, box(middle, middle, 26));
  quarter += fill(PAPER, around(8, (angle) => petal([middle, middle], angle, 22.5, 11, 0.62)));
  quarter += fill(INK, disc(middle, middle, 6)) + fill(BRASS, disc(middle, middle, 4));
}
// A palmette in the corner of the field, and the large one at its head.
{
  const corner = [IN + 21, IN + 21];
  quarter += fill(INK, fan(corner, 45 * RAD, 98, 32, 5, 40)) + fill(PAPER, fan(corner, 45 * RAD, 87, 21, 5, 40));
  quarter += line(INK, 1.7, ribs(corner, 45 * RAD, 87, 5, 40));
  const foot = [X, Y - 222];
  quarter += fill(INK, fan([X, Y - 216], UP, 122, 45, 7, 72)) + fill(PAPER, fan(foot, UP, 107, 31, 7, 72));
  quarter += line(INK, 2, ribs(foot, UP, 107, 7, 72));
  quarter += fill(INK, disc(X, Y - 224, 27)) + fill(BRASS, disc(X, Y - 224, 20)) + fill(INK, disc(X, Y - 224, 9));
}

/* ---- The star: two square straps, each over the other by turns ---- */

const STAR = 188,
  corners = (first) => [0, 1, 2, 3].map((i) => at(X, Y, STAR, (first + i * 90) * RAD)),
  upright = corners(45),
  tilted = corners(0);
const strap = (d) => line(INK, 26, d) + line(PAPER, 17, d) + line(INK, 1.8, d);
let star = fill(INK, lines(upright, true) + lines(tilted, true)) + strap(lines(upright, true)) + strap(lines(tilted, true));
// Where the upright one passes over: once on each side, always at the first crossing.
{
  const over = (half) =>
    upright
      .map((from, i) => {
        const to = upright[(i + 1) % 4],
          long = Math.hypot(to[0] - from[0], to[1] - from[1]),
          unit = [(to[0] - from[0]) / long, (to[1] - from[1]) / long],
          // The tilted one cuts a side of the upright one this far from its corner.
          cut = STAR * (Math.SQRT2 - 1),
          spot = [from[0] + unit[0] * cut, from[1] + unit[1] * cut];
        return lines([-half, half].map((far) => [spot[0] + unit[0] * far, spot[1] + unit[1] * far]));
      })
      .join("");
  star += line(INK, 26, over(27)) + line(PAPER, 17, over(29)) + line(INK, 1.8, over(29));
}
star += fill(
  BRASS,
  around(8, (angle) => petal(at(X, Y, 145, angle), angle, 25, 17, 0.42)),
);

/* ---- The medallion ---- */

const leaf = (angle) =>
  lines([at(X, Y, 44, angle), at(X, Y, 78, angle)]) +
  [-1, 1].map((s) => lines([at(X, Y, 46, angle + s * 7 * RAD), at(X, Y, 70, angle + s * 8 * RAD)])).join("");
const medallion =
  fill(PAPER, disc(X, Y, 108)) +
  fill(INK, disc(X, Y, 101)) +
  fill(
    BRASS,
    around(8, (angle) => petal(at(X, Y, 52, angle), angle, 46, 15, 0.5), 22.5),
  ) +
  fill(
    PAPER,
    around(8, (angle) => petal([X, Y], angle, 92, 40)),
  ) +
  line(INK, 1.8, around(8, leaf)) +
  fill(INK, disc(X, Y, 30)) +
  fill(PAPER, disc(X, Y, 25)) +
  fill(INK, disc(X, Y, 20)) +
  fill(
    PAPER,
    around(8, (angle) => petal([X, Y], angle, 17, 7.5, 0.6), 22.5),
  );

const flip = (x, y) => `<use href="#q" transform="matrix(${x} 0 0 ${y} ${x < 0 ? W : 0} ${y < 0 ? H : 0})"/>`,
  svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
    fill(PAPER, `M0 0h${W}v${H}H0z`) +
    line(INK, 2.5, rect(22)) +
    fill(INK, rect(EDGE)) +
    `<g id="q">${quarter}</g>${flip(-1, 1)}${flip(1, -1)}${flip(-1, -1)}${star}${medallion}</svg>`;
writeFileSync(new URL("../img/card-back.svg", import.meta.url), svg);
console.log(`img/card-back.svg ${svg.length} bytes, ${gzipSync(svg).length} compressed`);
