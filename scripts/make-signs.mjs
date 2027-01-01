// Writes src/play/signs.js: the signs of the abilities and counters of Magic, taken from the
// Mana font of Andrew Gioia (https://github.com/andrewgioia/mana, SIL OFL 1.1). The drawings are
// of Wizards of the Coast. Usage: node scripts/make-signs.mjs <folder with mana.svg and mana.css>
import fs from "node:fs";
import path from "node:path";

const from = process.argv[2],
  font = fs.readFileSync(path.join(from, "mana.svg"), "utf8"),
  css = fs.readFileSync(path.join(from, "mana.css"), "utf8");
/* The one of summoning sickness has more rings than a disc of 20 px can show, and they run into
 * each other. This is the same whirl with fewer turns: a line that opens evenly and gets wider,
 * worked out here. With this `start` the middle of its ink is also the middle of its box, and it
 * ends far from where a 6 or a 9 does. */
function spiral({ turns, from, to, start, reach = 100, steps = 28 }) {
  const angle = turns * 2 * Math.PI,
    near = from * 0.55,
    far = reach - to / 2,
    opens = (far - near) / angle,
    count = Math.round(turns * steps),
    outer = [],
    inner = [];
  for (let i = 0; i <= count; i++) {
    const part = i / count,
      a = part * angle,
      r = near + opens * a,
      half = (from + (to - from) * part) / 2,
      along = [opens * Math.cos(a) - r * Math.sin(a), opens * Math.sin(a) + r * Math.cos(a)],
      length = Math.hypot(...along),
      across = [(along[1] / length) * half, (-along[0] / length) * half];
    outer.push([r * Math.cos(a) + across[0], r * Math.sin(a) + across[1]]);
    inner.unshift([r * Math.cos(a) - across[0], r * Math.sin(a) - across[1]]);
  }
  // A round end, from one side of the line to the other.
  const end = ([ax, ay], [bx, by]) =>
    Array.from({ length: 9 }, (_, i) => {
      const turn = ((i + 1) / 10) * Math.PI,
        x = (ax - bx) / 2,
        y = (ay - by) / 2;
      return [(ax + bx) / 2 + x * Math.cos(turn) - y * Math.sin(turn), (ay + by) / 2 + x * Math.sin(turn) + y * Math.cos(turn)];
    });
  const all = [...outer, ...end(outer.at(-1), inner[0]), ...inner, ...end(inner.at(-1), outer[0])];
  const turned = (start * Math.PI) / 180,
    line = all.map(([x, y]) => [x * Math.cos(turned) - y * Math.sin(turned), x * Math.sin(turned) + y * Math.cos(turned)]),
    [left, right, low, high] = [0, 1].flatMap((axis) => [Math.min(...line.map((p) => p[axis])), Math.max(...line.map((p) => p[axis]))]);
  return {
    d: `M${line.map(([x, y]) => `${x.toFixed(1)} ${(-y).toFixed(1)}`).join("L")}z`,
    // The outlines of the font have up as more.
    circle: [(left + right) / 2, -(low + high) / 2, Math.max(right - left, high - low) / 2],
  };
}
/* The game has no sign for experience. This is a star, worked out here. */
function star({ points, inner, reach = 100 }) {
  const line = Array.from({ length: points * 2 }, (_, i) => {
    const angle = Math.PI / 2 + (i * Math.PI) / points,
      r = reach * (i % 2 ? inner : 1);
    return `${(r * Math.cos(angle)).toFixed(1)} ${(r * Math.sin(angle)).toFixed(1)}`;
  });
  return { d: `M${line.join("L")}z`, circle: [0, 0, reach] };
}
/* Something is left for the person to do. A bar that gets narrower over a dot, worked out here. */
function mark({ reach = 100, top = 92, foot = -22, wide = 19, narrow = 12, dot = 19, sides = 32 }) {
  const n = (value) => (value + 0).toFixed(1),
    round = Array.from({ length: sides }, (_, i) => {
      const angle = (i * 2 * Math.PI) / sides;
      return `${n(dot * Math.cos(angle))} ${n(dot - top + dot * Math.sin(angle))}`;
    });
  return { d: `M${n(-wide)} ${n(top)}L${n(wide)} ${n(top)}L${n(narrow)} ${n(foot)}L${n(-narrow)} ${n(foot)}zM${round.join("L")}z`, circle: [0, 0, reach] };
}
// What the game calls it, and its class in the font or its own outline.
const SIGNS = {
  flying: "ability-flying",
  "first strike": "ability-first-strike",
  "double strike": "ability-double-strike",
  deathtouch: "ability-deathtouch",
  haste: "ability-haste",
  hexproof: "ability-hexproof",
  indestructible: "ability-indestructible",
  lifelink: "ability-lifelink",
  menace: "ability-menace",
  reach: "ability-reach",
  trample: "ability-trample",
  vigilance: "ability-vigilance",
  unblockable: "ability-unblockable",
  ward: "ability-ward",
  protection: "ability-protection",
  shroud: "ability-shroud",
  stay: "ability-cannot-untap",
  sick: spiral({ turns: 1.6, from: 22, to: 30, start: 358 }),
  todo: mark({}),
  kept: "ability-detain",
  charge: "counter-charge",
  time: "counter-time",
  stun: "counter-stun",
  shield: "counter-shield",
  finality: "counter-finality",
  poison: "ability-toxic",
  energy: "energy",
  rad: "counter-rad",
  ticket: "ticket",
  experience: star({ points: 5, inner: 0.45 }),
};
const escaped = (text) => text.replace(/[-]/g, "\\$&"),
  glyphs = new Map([...font.matchAll(/<glyph unicode="&#x([0-9a-f]+);"[^>]*?\sd="([^"]*)"/g)].map(([, code, d]) => [code, d]));

// Every point the outline goes through, along its curves, to know where its ink ends.
function pointsOf(d) {
  const SIZE = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, z: 0 },
    points = [];
  let x = 0, y = 0, sx = 0, sy = 0, last = null;
  for (const [, letter, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const kind = letter.toLowerCase(),
      own = letter === kind,
      all = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
    if (!(kind in SIZE)) throw Error("Unknown " + letter);
    if (kind === "z") { [x, y] = [sx, sy]; last = null; continue; }
    for (let i = 0; i < all.length; i += SIZE[kind]) {
      const n = all.slice(i, i + SIZE[kind]),
        at = [];
      if (kind === "h") at.push([own ? x + n[0] : n[0], y]);
      else if (kind === "v") at.push([x, own ? y + n[0] : n[0]]);
      else for (let j = 0; j < n.length; j += 2) at.push(own ? [x + n[j], y + n[j + 1]] : [n[j], n[j + 1]]);
      if (kind === "t" || kind === "s") at.unshift(last ? [2 * x - last[0], 2 * y - last[1]] : [x, y]);
      const curve = [[x, y], ...at];
      for (let step = 1; step <= 16; step++) {
        let line = curve;
        while (line.length > 1)
          line = line.slice(1).map(([a, b], k) => [line[k][0] + (a - line[k][0]) * (step / 16), line[k][1] + (b - line[k][1]) * (step / 16)]);
        if (kind !== "m") points.push(line[0]);
      }
      last = at.length > 1 ? at.at(-2) : null;
      [x, y] = at.at(-1);
      if (kind === "m" && !i) [sx, sy] = [x, y];
      points.push([x, y]);
    }
  }
  return points;
}
// The smallest circle with all the points in it (Welzl): the disc a sign sits in is round, so this
// is what has to be in its middle. The middle of the box leaves a pointed drawing to one side.
function circleOf(points) {
  const far = ([x, y, r], [a, b]) => Math.hypot(a - x, b - y) > r + 1e-7,
    two = ([a, b], [c, d]) => [(a + c) / 2, (b + d) / 2, Math.hypot(a - c, b - d) / 2];
  const three = ([a, b], [c, d], [e, f]) => {
    const w = 2 * (a * (d - f) + c * (f - b) + e * (b - d));
    if (!w) return null;
    const [p, q, s] = [a * a + b * b, c * c + d * d, e * e + f * f],
      x = (p * (d - f) + q * (f - b) + s * (b - d)) / w,
      y = (p * (e - c) + q * (a - e) + s * (c - a)) / w;
    return [x, y, Math.hypot(a - x, b - y)];
  };
  let circle = [...points[0], 0];
  points.forEach((p, i) => {
    if (!far(circle, p)) return;
    circle = [...p, 0];
    for (let j = 0; j < i; j++) {
      if (!far(circle, points[j])) continue;
      circle = two(p, points[j]);
      for (let k = 0; k < j; k++) if (far(circle, points[k])) circle = three(p, points[j], points[k]) || circle;
    }
  });
  return circle;
}
const lines = Object.entries(SIGNS).map(([name, className]) => {
  const code = !className.d && new RegExp(`\\.ms-${escaped(className)}(?::|,|\\s)[^}]*?content: ?"\\\\([0-9a-f]+)"`).exec(css)?.[1],
    d = className.d || glyphs.get(code);
  if (!d) throw Error("No " + className);
  return `  ${JSON.stringify(name)}: [${(className.circle || circleOf(pointsOf(d))).map((n) => Math.round(n * 10) / 10).join(", ")}, ${JSON.stringify(d.trim())}],`;
});
/* The land of the turn (play.css), as a mask: the sign of the lands, whole, and with a check cut
 * out of its middle for when no other one can be played. */
const LAND = glyphs.get("e622"),
  all = pointsOf(LAND),
  [low, high, foot, top] = [0, 1].flatMap((axis) => [Math.min(...all.map((p) => p[axis])), Math.max(...all.map((p) => p[axis]))]),
  // Where the mountain is widest there is room for the check.
  [cx, cy] = [(low + high) / 2 - 30, foot + (top - foot) * 0.33],
  check = `M${cx - 215} ${cy + 20}L${cx - 60} ${cy - 135}L${cx + 235} ${cy + 175}`,
  mask = (cut) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[low, -top, high - low, top - foot].map((n) => n.toFixed(1)).join(" ")}">${
      cut ? `<mask id="m"><path fill="#fff" transform="scale(1 -1)" d="${LAND}"/><path fill="none" stroke="#000" stroke-width="118" transform="scale(1 -1)" d="${check}"/></mask><path fill="#000" mask="url(#m)" d="M${low} ${-top}H${high}V${-foot}H${low}z"/>` : `<path transform="scale(1 -1)" d="${LAND}"/>`
    }</svg>\n`;
fs.writeFileSync("img/play/land.svg", mask(false));
fs.writeFileSync("img/play/land-played.svg", mask(true));
fs.writeFileSync(
  "src/play/signs.js",
  `/* The signs of abilities and counters, as the digital games show them. Written by
 * scripts/make-signs.mjs from the Mana font of Andrew Gioia (fonts/mana-OFL.txt); the drawings are of
 * Wizards of the Coast, all but those of summoning sickness, experience and what is left to do. Each one has its middle, how far its ink goes from it, and the outline,
 * which has up as more. */
window.PlaySigns = (() => {
  const SIGNS = {
${lines.map((line) => "  " + line).join("\n")}
  };
  // Phased out has no sign of its own. It is the four corners of a place with no card in it.
  const OUT = [1, -1].flatMap((x) => [1, -1].map((y) => \`M\${28 * x} \${72 * y}H\${52 * x}V\${40 * y}\`)).join("");
  let sheet = null;
  // They are drawn once in the page, and each card only points at them.
  function draw() {
    sheet = document.createElement("div");
    sheet.hidden = true;
    sheet.innerHTML = \`<svg>\${Object.entries(SIGNS)
      .map(
        ([name, [x, y, reach, d]]) =>
          \`<symbol id="\${idOf(name)}" viewBox="-100 -100 200 200"><path transform="scale(\${100 / reach} \${-100 / reach}) translate(\${-x} \${-y})" d="\${d}"/></symbol>\`,
      )
      .join("")}<symbol id="\${idOf("out")}" viewBox="-100 -100 200 200"><path d="\${OUT}" fill="none" stroke="currentColor" stroke-width="18"/></symbol></svg>\`;
    document.getElementById("play-mat").append(sheet);
  }
  const idOf = (name) => "play-sign-" + name.replace(" ", "-");
  // "ward 2" and "protection from red" have the sign of their first word.
  const known = (word) => (word in SIGNS || word === "out" ? word : word.split(" ")[0] in SIGNS ? word.split(" ")[0] : null);
  function make(word, className = "play-sign") {
    const name = known(word);
    if (!name) return null;
    if (!sheet) draw();
    const el = document.createElement("span");
    el.className = className;
    el.ariaHidden = "true";
    el.dataset.sign = name;
    el.innerHTML = \`<svg viewBox="0 0 200 200"><use href="#\${idOf(name)}"/></svg>\`;
    return el;
  }
  return { known, make };
})();
`,
);
