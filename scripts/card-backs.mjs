/* Draws the backs of the cards of the game: node scripts/card-backs.mjs
 *
 * The person's and the horde's are the same drawing in two inks, each in two sizes: whole,
 * for a card face down on the mat, and plain, for a pile some 40 to 100 px wide.
 *
 * Everything is worked out from the middle of the card, which is 0,0. What repeats is drawn
 * in one quarter and mirrored, and the five colours are 72 degrees apart on a circle, so no
 * drawing here leans to a side. tests/card-backs.test.cjs compares each with its mirror. */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const W = 630,
  H = 880,
  TAU = 2 * Math.PI;
const INKS = {
  "card-back": {
    paper: "#e2e4d4",
    field: "#133a43",
    line: "#dcddc9",
    soft: "#1c5563",
    colors: ["#f3f1e4", "#2f7290", "#1d2327", "#b04c38", "#47805a"],
  },
  "horde-back": {
    paper: "#ddd6bd",
    field: "#36161e",
    line: "#d6cdb2",
    soft: "#5a2832",
    colors: ["#f0ead6", "#33687f", "#1b1618", "#a8402f", "#4d7350"],
  },
};

const n = (value) => String(+value.toFixed(2) || 0),
  at = (x, y) => `${n(x)} ${n(y)}`,
  stroke = (color, width) => `fill="none" stroke="${color}" stroke-width="${width}"`,
  path = (d, look) => `<path d="${d}" ${look}/>`,
  oval = (a, b, look) => `<ellipse rx="${a}" ry="${b}" ${look}/>`,
  // `inset` is the distance from the edge of the card, the same on the four sides.
  sheet = (inset, look) =>
    `<rect x="${inset - W / 2}" y="${inset - H / 2}" width="${W - 2 * inset}" height="${H - 2 * inset}" ${look}/>`,
  mirrored = (id, quarter) =>
    `<g id="${id}">${quarter}</g>` +
    ["-1 1", "1 -1", "-1 -1"].map((by) => `<use href="#${id}" transform="scale(${by})"/>`).join("");

/** Points of a quarter of an oval in equal lengths of its line, each with what points outwards. */
function quarterOf(a, b, count) {
  const FINE = 20000,
    point = (t) => [a * Math.cos(t), b * Math.sin(t)],
    length = [0];
  let before = point(0);
  for (let i = 1; i <= FINE; i++) {
    const now = point(((i / FINE) * TAU) / 4);
    length.push(length[i - 1] + Math.hypot(now[0] - before[0], now[1] - before[1]));
    before = now;
  }
  let k = 0;
  return Array.from({ length: count + 1 }, (_, i) => {
    const wanted = (i / count) * length[FINE];
    while (k < FINE - 1 && length[k + 1] < wanted) k++;
    const t = (((k + (wanted - length[k]) / (length[k + 1] - length[k])) / FINE) * TAU) / 4,
      out = [Math.cos(t) / a, Math.sin(t) / b],
      size = Math.hypot(...out);
    return { x: a * Math.cos(t), y: b * Math.sin(t), outX: out[0] / size, outY: out[1] / size };
  });
}
/** Threads that wave along an oval, `waves` to a quarter. Each phase comes with its opposite, so
 * that a thread goes on as the other one where the quarters meet. */
function woven(id, { a, b, height, waves, phases }, look) {
  const STEPS = 16,
    points = quarterOf(a, b, waves * STEPS);
  const thread = (phase) =>
    "M" +
    points
      .map(({ x, y, outX, outY }, i) => {
        const far = height * Math.cos((TAU * i) / STEPS + phase);
        return at(x + outX * far, y + outY * far);
      })
      .join("L");
  return mirrored(id, path(phases.map(thread).join(""), `${look} stroke-linecap="round" stroke-linejoin="round"`));
}
/** Five places on a circle, the first at the top and the others in mirrored pairs. */
function fiveOn(radius) {
  const [right, low] = [1, 2].map((i) => [radius * Math.sin((i * TAU) / 5), -radius * Math.cos((i * TAU) / 5)]);
  return [[0, -radius], right, low, [-low[0], low[1]], [-right[0], right[1]]];
}
const discs = (radius, size, ring, gap, { paper, field, colors }) =>
  fiveOn(radius)
    .map(([x, y], i) =>
      [
        [size + ring, field],
        [size + gap, paper],
        [size, colors[i]],
      ]
        .map(([r, color]) => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${color}"/>`)
        .join(""),
    )
    .join("");

function whole(ink) {
  const { paper, field, line, soft } = ink,
    thin = stroke(line, 3.6);
  // The ruler of the cutting mat, from the middle of each side.
  const STEP = 28,
    right = W / 2 - 29,
    low = H / 2 - 29,
    long = (i) => (i % 5 ? 9 : 17);
  let ruler = "";
  for (let i = 0; i * STEP < right - 20; i++) ruler += `M${at(i * STEP, low)}V${n(low - long(i))}`;
  for (let i = 0; i * STEP < low - 20; i++) ruler += `M${at(right, i * STEP)}H${n(right - long(i))}`;
  // Quarter circles in the corner of the inner frame.
  const [x, y] = [W / 2 - 56, H / 2 - 56],
    bow = (r) => `M${at(x - r, y)}A${r} ${r} 0 0 1 ${at(x, y - r)}`;
  const corner =
    path(ruler, stroke(line, 4)) +
    path(bow(38) + bow(58), thin) +
    path(bow(78), stroke(line, 5)) +
    path(`${bow(22)}V${y}Z`, `fill="${line}"`);
  // The five colours, on the points of a star drawn with one line.
  const RADIUS = 92,
    five = fiveOn(RADIUS),
    joined = (order) => `M${order.map((i) => at(...five[i])).join("L")}Z`;
  return (
    sheet(0, `fill="${paper}"`) +
    sheet(16, `fill="${field}"`) +
    sheet(27, stroke(line, 4)) +
    sheet(56, thin) +
    mirrored("c", corner) +
    woven("w", { a: 194, b: 316, height: 17, waves: 7, phases: [1, 3, 5, 7].map((i) => (i * TAU) / 8) }, stroke(line, 4.2)) +
    oval(172, 294, `fill="${paper}"`) +
    oval(162, 284, stroke(field, 3.6)) +
    woven("t", { a: 146, b: 268, height: 8, waves: 8, phases: [0, TAU / 2] }, stroke(soft, 3.6)) +
    `<circle r="${RADIUS}" ${stroke(field, 4)}/>` +
    path(joined([0, 2, 4, 1, 3]), `${stroke(field, 4)} stroke-linejoin="round"`) +
    discs(RADIUS, 27, 8.5, 3.5, ink)
  );
}
const plain = (ink) =>
  sheet(0, `fill="${ink.paper}"`) +
  sheet(30, `fill="${ink.field}"`) +
  oval(219, 334, `fill="${ink.line}"`) +
  oval(205, 320, `fill="${ink.field}"`) +
  oval(188, 303, `fill="${ink.paper}"`) +
  discs(100, 38, 18, 8, ink);

/** Every file, by its name. */
export function cardBacks() {
  const files = {};
  for (const [name, ink] of Object.entries(INKS))
    for (const [end, draw] of [
      ["", whole],
      ["-small", plain],
    ])
      files[`${name}${end}.svg`] =
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-W / 2} ${-H / 2} ${W} ${H}" width="${W}" height="${H}">${draw(ink)}</svg>\n`;
  return files;
}
/** The five colours of each, for a test to paint them all the same. */
export const colorsOf = (name) => INKS[name.replace(/(-small)?\.svg$/, "")].colors;

if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const [name, svg] of Object.entries(cardBacks())) {
    fs.writeFileSync(new URL(`../img/${name}`, import.meta.url), svg);
    console.log(name, `${(svg.length / 1024).toFixed(1)} KB`);
  }
