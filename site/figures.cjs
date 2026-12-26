"use strict";
// The guide's drawings. Everything is seen from straight above, lying on the
// cutting mat, in real millimeters: one unit of a drawing is 1 mm and the mat
// grid is 10 mm. The light comes from the top left, so shadows fall down and to
// the right. Only numbers are written, so one drawing serves every language.

const r = (v) => +v.toFixed(2);
const rect = (cls, x, y, w, h, rx = 0, more = "") =>
  `<rect${cls ? ` class="${cls}"` : ""} x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}"${rx ? ` rx="${rx}"` : ""}${more}/>`;
const path = (cls, d, more = "") => `<path${cls ? ` class="${cls}"` : ""} d="${d}"${more}/>`;
const at = (x, y, body, more = "") =>
  `<g transform="translate(${r(x)} ${r(y)})${more}">${body}</g>`;

// A plate is a piece of the mat with its printed grid.
function plate(name, width, height, body) {
  let fine = "",
    bold = "";
  for (let x = 10; x < width; x += 10)
    x % 50 ? (fine += `M${x} 0V${height}`) : (bold += `M${x} 0V${height}`);
  for (let y = 10; y < height; y += 10)
    y % 50 ? (fine += `M0 ${y}H${width}`) : (bold += `M0 ${y}H${width}`);
  return `<svg class="plate fig-${name}" viewBox="0 0 ${width} ${height}" aria-hidden="true">${path("grid", fine)}${path("grid bold", bold)}${body}</svg>`;
}

// What lies on something throws a short shadow on it. `lift` is how far its
// top is from that surface: a sheet of paper barely has one, a knife has more.
const shadow = (shape, lift = 1) =>
  `<g class="sh" transform="translate(${r(0.4 * lift)} ${r(0.55 * lift)})">${shape}</g>` +
  `<g class="sh far" transform="translate(${r(1.1 * lift)} ${r(1.5 * lift)})">${shape}</g>`;
const lying = (shape, lift, cls) => shadow(shape(""), lift) + shape(cls);

// ---- Cards ----
// Seven invented cards on one anatomy: border, name, picture, type line and
// rules text. Each has its own picture and colors: frame, sky, near, far, light.
const ART_X = 5.4,
  ART_Y = 12.6,
  ART_W = 52.2,
  ART_H = 36;
const conifers = (xs, top, half) =>
  xs.map((x) => `M${r(x - half)} 33L${x} ${top}l${half} ${33 - top}z`).join("");
const CARDS = [
  // Peaks at dusk.
  ["#a4553d", "#efd2aa", "#7c3a2b", "#c0765a", "#fbf0d8", '<circle class="a3" cx="38" cy="11" r="5"/><path class="a2" d="M0 36V24l8-7 7 5 9-12 8 9 6-5 14.200 11V36z"/><path class="a1" d="M0 36v-6l10-6 9 4 11-9 12 8 10.200-4V36z"/>'],
  // Sea under the moon.
  ["#41708e", "#d3e3e6", "#2d5873", "#6a9ab0", "#fbf7ea", '<circle class="a3" cx="13" cy="10" r="4.500"/><path class="a2" d="M0 20h52.200v16H0z"/><path class="a1" d="M0 27q6.500-3 13 0t13 0 13 0 13.200 0V36H0z"/>'],
  // Conifers.
  ["#557f4f", "#e3e8c8", "#2f5636", "#7fa368", "#fbf7ea", `<path class="a2" d="${conifers([5, 15.5, 26, 36.5, 47], 9, 4.6)}"/><path class="a1" d="${conifers([10.5, 21, 31.5, 42], 15, 5)}M0 32h52.200v4H0z"/>`],
  // A tower at night.
  ["#5d5876", "#34314d", "#16151f", "#4b4767", "#ece5c6", '<circle class="a3" cx="40" cy="9.500" r="4.500"/><circle class="a0" cx="42.200" cy="8.300" r="4"/><path class="a2" d="M0 36v-8q14-8 28-3t24.200 1v10z"/><path class="a1" d="M20.500 29l1.300-15.500h-1.300V9h1.700v1.600h1.600V9h1.900v1.600h1.600V9H29v4.500h-1.300L29 29z"/>'],
  // A volcano.
  ["#5a5552", "#f0d6b0", "#3a3331", "#c9623a", "#b9aea4", '<path class="a3" d="M22 15c-5-2-3-8 2-8 2-5 10-4 10 1 4 1 3 7-2 7z"/><path class="a1" d="M0 36l17-19h18l17.200 19z"/><path class="a2" d="M20 17h12l-3 5-3-2-3 4z"/>'],
  // Dunes.
  ["#b48f41", "#f4e4b8", "#b07f35", "#d7ad5c", "#fff6dc", '<circle class="a3" cx="27" cy="16" r="7"/><path class="a2" d="M0 36V24q13-8 26 0t26.200-2v14z"/><path class="a1" d="M0 36v-5q10-7 22-1t30.200-4v10z"/>'],
  // Fields: the card to spare that goes behind the paper.
  ["#7d9659", "#dbe8ee", "#86a85c", "#b4cc82", "#fff8dc", '<circle class="a3" cx="12" cy="10" r="5"/><path class="a2" d="M0 36V22q26-7 52.200 0v14z"/><path class="a1" d="M0 36v-8q22-6 52.200 2v6z"/>'],
];
const FIELDS = 6;
const PLATE = "#efe8d6",
  BOX = "#f4efe2",
  NAME = "#2a2b2d",
  TEXT = "#8f8877",
  FOOT = "#707274";
// The face without its border, which is round on a card and square on a sheet.
// The colors are written on the shapes: a face is drawn once and placed with
// <use>, and the page's style rules do not reach inside a <use>.
const filled = (fill, x, y, w, h, rx) => rect("", x, y, w, h, rx, ` fill="${fill}"`);
const face = ([frame, ...art]) =>
  filled(frame, 2.6, 2.6, 57.8, 80.6, 1.6) +
  filled(PLATE, 4.4, 4.4, 54.2, 6.8, 1) +
  filled(art[0], ART_X, ART_Y, ART_W, ART_H) +
  at(ART_X, ART_Y, art[4].replace(/class="a(\d)"/g, (_, i) => `fill="${art[i]}"`)) +
  filled(PLATE, 4.4, 50, 54.2, 6, 1) +
  filled(BOX, ART_X, 57.4, ART_W, 23.4) +
  `<g stroke-linecap="round">` +
  path("", "M7.200 7.800h24M7.200 53h17", ` stroke="${NAME}" stroke-width="1.5"`) +
  path("", "M8.600 62h45.600M8.600 66.400h45.600M8.600 70.800h39M8.600 75.200h27", ` stroke="${TEXT}" stroke-width="1.2"`) +
  path("", "M5.400 85.400h13", ` stroke="${FOOT}" stroke-width="0.9"`) +
  "</g>";
// Each drawing carries the faces it uses, under its own prefix.
const faces = (prefix, ids) =>
  `<defs>${ids.map((i) => `<g id="${prefix}${i}">${face(CARDS[i])}</g>`).join("")}</defs>`;
const faceAt = (prefix, i, x, y) => `<use href="#${prefix}${i}" x="${r(x)}" y="${r(y)}"/>`;
// A real card: two sheets glued together, with round corners.
const card = (prefix, i, x, y) =>
  lying((cls) => rect(cls, x, y, 63, 88, 3), 0.9, "c-border") + faceAt(prefix, i, x, y);
// A card printed and cut out: the corners come square from the sheet.
const print = (prefix, i, x, y, lift = 0.5, more = "") =>
  lying((cls) => rect(cls, x, y, 63, 88), lift, "paper") +
  `<g class="print${more}">${rect("c-border", x, y, 63, 88)}${faceAt(prefix, i, x, y)}</g>`;

// ---- The printed sheet ----
// As the PDF lays it out: cards touching, a hairline between them, cut marks in
// the margin and the 100 mm ruler under the last row.
const ORDER = [0, 1, 2, 3, 4, 5, 2, 0, 3, 5, 1, 4, 3, 5, 1, 4, 2, 0];
function printed(prefix, columns, { ticks = 5, leftMargin = true } = {}) {
  const w = columns * 70,
    mx = (w - columns * 63) / 2,
    my = 16.5;
  let cards = "",
    lines = "",
    marks = "";
  for (let i = 0; i < columns * 3; i++)
    cards += faceAt(prefix, ORDER[i], mx + 63 * (i % columns), my + 88 * Math.floor(i / columns));
  for (let c = 0; c <= columns; c++) {
    const x = r(mx + c * 63);
    if (c && c < columns) lines += `M${x} ${my}v264`;
    marks += `M${x} ${my - 6}v6M${x} ${my + 264}v6`;
  }
  for (let row = 0; row <= 3; row++) {
    const y = my + row * 88;
    if (row && row < 3) lines += `M${mx} ${y}h${columns * 63}`;
    marks += `${leftMargin ? `M${r(mx - 6)} ${y}h6` : ""}M${r(mx + columns * 63)} ${y}h6`;
  }
  return (
    rect("c-border", mx, my, columns * 63, 264) +
    cards +
    path("hair", lines) +
    path("mark", marks) +
    printedRuler((w - 100) / 2, 297 - my + 9.4, ticks)
  );
}
// The ruler the PDF prints: a line with marks growing up from it.
function printedRuler(x, y, step = 1) {
  let d = `M${r(x)} ${r(y)}h100`;
  for (let mm = 0; mm <= 100; mm += step)
    d += `M${r(x + mm)} ${r(y)}v${mm % 10 ? (mm % 5 ? -1.08 : -1.68) : -2.4}`;
  return path("mark ruler", d);
}
const SHEET_FACES = [0, 1, 2, 3, 4, 5];
const paperSheet = (x, y, w, h) => lying((cls) => rect(cls, x, y, w, h), 0.5, "paper");

// The two sheets of the price calculator are the paper itself, at one scale.
const bareSheet = (name, prefix, columns) =>
  `<svg class="fig-${name}" viewBox="0 0 ${columns * 70} 297" aria-hidden="true">${faces(prefix, SHEET_FACES)}${rect("paper", 0, 0, columns * 70, 297)}${printed(prefix, columns)}</svg>`;
const sheetA4 = bareSheet("sheet", "a4", 3),
  sheetA3 = bareSheet("sheet", "a3", 6);

// ---- Tools ----
// A 30 cm steel rule, zero at the origin, lying along x. At these sizes only
// the 5 and 10 mm marks can be told apart.
function steelRule() {
  let marks = "";
  for (let mm = 0; mm <= 300; mm += 5) {
    const size = mm % 10 ? 3.2 : mm % 50 ? 5 : 6.6;
    marks += `M${mm} 0v${size}M${mm} 26v-${size}`;
  }
  // Square at zero and round at the far end, where the hole to hang it is.
  const body = "M-6 0h311a13 13 0 010 26H-6a1 1 0 01-1-1V1a1 1 0 011-1zM307 9.600a3.400 3.400 0 100 6.800 3.400 3.400 0 000-6.800z";
  return (cls) =>
    cls
      ? path("steel", body, ' fill-rule="evenodd"') +
        path("steel-light", "M-6.500 0.400H305") +
        path("steel-dark", "M-6.500 25.600H305") +
        path("steel-mark", marks)
      : path("", body, ' fill-rule="evenodd"');
}
// The rule standing on the page, its marked edge on the line at x.
const ruleDown = (x, y) => {
  const rule = steelRule(),
    turn = (body) => at(x, y, body, " rotate(90)");
  return shadow(turn(rule("")), 1.2) + turn(rule("steel"));
};
// A snap-off knife, tip at the origin, lying along y.
function knife() {
  const body = "M-4.500 0l9 7.500V24h2v107a4 4 0 01-4 4h-5a4 4 0 01-4-4V24h2z";
  return (cls) =>
    cls
      ? path("blade", "M-4.500 0l9 7.500V26h-9z") +
        path("blade-score", "M-4.500 7l9 7.500M-4.500 14l9 7.500") +
        rect("holder", -5.2, 19, 10.4, 16) +
        rect("handle", -6.5, 27, 13, 108, 4) +
        path("handle-dark", "M3.400 31v100a3 3 0 01-3 3h2a4 4 0 004-4V31z") +
        path("handle-slot", "M0 62v52") +
        rect("grip", -3.6, 42, 7.2, 14, 1.6) +
        path("grip-rib", "M-2.200 45.500h4.400M-2.200 49h4.400M-2.200 52.500h4.400") +
        path("grip", "M-6.500 122h13v9a4 4 0 01-4 4h-5a4 4 0 01-4-4z")
      : path("", body);
}
const knifeAt = (x, y, turn) => {
  const k = knife(),
    place = (body) => at(x, y, body, ` rotate(${turn})`);
  return shadow(place(k("")), 3) + place(k("knife"));
};

// ---- Marks of the drawing itself ----
// A cut still to make. On paper it is the dark red, off it the light one.
const cutLine = (x1, y1, x2, y2, from, to) => {
  const vertical = x1 === x2,
    on = vertical ? `M${x1} ${from}V${to}` : `M${from} ${y1}H${to}`;
  return path("cut on-mat", `M${x1} ${y1}L${x2} ${y2}`) + path("cut", on);
};
// The one thing to do, in yellow: a straight arrow from a to b.
const arrow = (x1, y1, x2, y2, head = 5) => {
  const a = Math.atan2(y2 - y1, x2 - x1),
    p = (d, side) => `${r(x2 - d * Math.cos(a) + side * Math.sin(a))} ${r(y2 - d * Math.sin(a) - side * Math.cos(a))}`,
    d = `M${x1} ${y1}L${p(head * 0.8, 0)}M${x2} ${y2}L${p(head, head * 0.5)}L${p(head, -head * 0.5)}z`;
  return path("do-edge", d) + path("do", d);
};
// A measure, printed on the mat like its grid.
const measure = (x1, y1, x2, y2, label, gap = 2.6) =>
  x1 === x2
    ? path("dim", `M${x1} ${y1}V${y2}M${x1 - 1.6} ${y1}h3.200M${x1 - 1.6} ${y2}h3.200`) +
      `<text class="dim-n" x="${r(x1 + gap)}" y="${r((y1 + y2) / 2)}" dy="0.36em">${label}</text>`
    : path("dim", `M${x1} ${y1}H${x2}M${x1} ${y1 - 1.6}v3.200M${x2} ${y1 - 1.6}v3.200`) +
      `<text class="dim-n mid" x="${r((x1 + x2) / 2)}" y="${r(y1 + gap)}" dy="0.76em">${label}</text>`;
// An enlarged view of the spot the line leads to.
function loupe(id, cx, cy, radius, tx, ty, body) {
  const a = Math.atan2(ty - cy, tx - cx),
    dot = 2.2;
  return (
    path("lead", `M${r(tx - dot * Math.cos(a))} ${r(ty - dot * Math.sin(a))}L${r(cx + radius * Math.cos(a))} ${r(cy + radius * Math.sin(a))}`) +
    `<circle class="lead" cx="${tx}" cy="${ty}" r="${dot}"/>` +
    `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${radius}"/></clipPath>` +
    `<circle class="lens" cx="${cx}" cy="${cy}" r="${radius}"/>` +
    `<g clip-path="url(#${id})">${body}</g>` +
    `<circle class="lens-ring" cx="${cx}" cy="${cy}" r="${radius}"/>`
  );
}

// ---- Sleeves ----
// The back of a sleeve is opaque. The clear front stops a little short of it,
// which is where the card goes in. Whatever is inside is drawn between the two.
const SLEEVE_W = 66,
  SLEEVE_H = 91,
  LIP = 1.6;
const sleeveBack = (x, y, w = SLEEVE_W, h = SLEEVE_H) =>
  lying((cls) => rect(cls, x, y, w, h, 1), 0.6, "sleeve-back");
function sleeveFront(id, x, y, w = SLEEVE_W, h = SLEEVE_H, cls = "film") {
  const top = y + LIP,
    slant = (from, width) => `M${x + from} ${top}h${width}l-${r(h * 0.42)} ${h}h-${width}z`;
  return (
    `<clipPath id="${id}">${rect("", x, top, w, h - LIP, 1)}</clipPath>` +
    rect(cls, x, top, w, h - LIP, 1) +
    `<g clip-path="url(#${id})">${path("shine", slant(46, 11) + slant(62, 3.5))}</g>` +
    path("weld", `M${x + 0.9} ${top}V${y + h - 0.9}H${x + w - 0.9}V${top}`) +
    path("mouth", `M${x + 0.4} ${top}h${w - 0.8}`)
  );
}

// ---- Three ways to make the card ----
// The edge of the pile forty times larger, front on top: film, what was
// printed, the card with its dark core, film. Thicknesses in millimeters.
const ZOOM = 40;
function pile(cx, cy, layers, from = -40, to = 40) {
  const total = layers.reduce((sum, [, mm]) => sum + mm * ZOOM, 0);
  let y = cy - total / 2,
    out = "";
  for (const [kind, mm, x1 = from, x2 = to] of layers) {
    const h = mm * ZOOM;
    if (kind === "card")
      out +=
        rect("edge-card", cx + x1, y, x2 - x1, h) +
        rect("edge-core", cx + x1, y + h / 2 - 0.9, x2 - x1, 1.8) +
        rect("edge-ink", cx + x1, y, x2 - x1, 0.7);
    else if (kind === "paper")
      out += rect("edge-paper", cx + x1, y, x2 - x1, h) + rect("edge-ink", cx + x1, y, x2 - x1, 0.7);
    else if (kind !== "air") out += rect(`edge-${kind}`, cx + x1, y, x2 - x1, h);
    y += h;
  }
  return out;
}
const FILM = 0.05,
  AIR = 0.035,
  WAY_W = 190,
  WAY_H = 162,
  LENS = [146, 104, 34];
const way = (name, prefix, ids, body) => plate(name, WAY_W, WAY_H, faces(prefix, ids) + body);

// Thin paper in front of a card to spare, both going into the sleeve.
const front = way(
  "front",
  "fr",
  [1, FIELDS],
  sleeveBack(20, 62) +
    card("fr", FIELDS, 21.5, 8) +
    print("fr", 1, 21.5, 35, 0.5, " plain") +
    sleeveFront("fr-s", 20, 62) +
    arrow(100, 14, 100, 50) +
    loupe(
      "fr-l",
      ...LENS,
      86,
      62 + LIP,
      pile(LENS[0], LENS[1], [["film", FILM], ["air", AIR], ["paper", 0.1], ["air", AIR], ["card", 0.31], ["air", AIR], ["back", FILM]]),
    ),
);
// Cardstock goes in alone.
const thick = way(
  "thick",
  "th",
  [3],
  sleeveBack(20, 62) +
    print("th", 3, 21.5, 24, 0.8) +
    sleeveFront("th-s", 20, 62) +
    arrow(100, 14, 100, 50) +
    loupe(
      "th-l",
      ...LENS,
      86,
      62 + LIP,
      pile(LENS[0], LENS[1], [["film", FILM], ["air", AIR], ["paper", 0.29], ["air", AIR], ["back", FILM]]),
    ),
);
// The sticker is cut 1.5 mm larger all around and trimmed after it is down.
// One corner is still up, with the card showing under it.
const adhesive = (() => {
  const x = 20,
    y = 36,
    w = 66,
    h = 91,
    ax = x + w - 30,
    by = y + 28,
    // The lifted corner, mirrored over the fold.
    dx = 30,
    dy = 28,
    k = (2 * (dx * dy)) / (dx * dx + dy * dy),
    fx = r(x + w - k * dy),
    fy = r(y + k * dx),
    stuck = `M${x} ${y}H${ax}L${x + w} ${by}V${y + h}H${x}z`,
    flap = `M${ax} ${y}L${x + w} ${by}Q${r(fx + 9)} ${r(fy - 1)} ${fx} ${fy}Q${r(fx - 1)} ${r(fy - 9)} ${ax} ${y}z`,
    cx = x + 1.5,
    cy = y + 1.5,
    trim = [
      [cx, cy, -1, -1],
      [cx, cy + 88, -1, 1],
      [cx + 63, cy + 88, 1, 1],
    ]
      .map(([px, py, sx, sy]) => `M${px} ${py + sy * 3.5}v${sy * 5}M${px + sx * 3.5} ${py}h${sx * 5}`)
      .join("");
  return way(
    "adhesive",
    "ad",
    [4, FIELDS],
    card("ad", FIELDS, cx, cy) +
      shadow(path("", stuck), 0.35) +
      `<clipPath id="ad-s">${path("", stuck)}</clipPath>` +
      `<g clip-path="url(#ad-s)">${rect("paper", x, y, w, h)}${rect("c-border", cx, cy, 63, 88)}${faceAt("ad", 4, cx, cy)}</g>` +
      path("paper-edge", stuck) +
      shadow(path("", flap), 1.6) +
      path("sticker-back", flap) +
      path("cut on-mat", trim) +
      arrow(105, 25, 89, 41) +
      loupe(
        "ad-l",
        ...LENS,
        x + w,
        104,
        pile(LENS[0], LENS[1], [["paper", 0.1, -40, 40], ["card", 0.31, -40, 2]]) +
          path("cut on-mat", `M${LENS[0] + 2} ${LENS[1] - 16}v32`, ' stroke-dasharray="2.400 1.600"'),
      ),
  );
})();

// ---- Print at 100% ----
// The first sheet with a steel rule laid on the ruler the PDF prints in its
// margin, zero on zero, and the far end under the loupe. Printed at 100% the
// two agree. Fitted to the page everything shrinks toward the middle of the
// sheet and the printed 100 mm stop at 97.
const scale = (() => {
  const top = 34,
    zoom = 4,
    radius = 52,
    sheetAt = (x, k, label, cls) => {
      const zero = 105 - 50 * k,
        line = 148.5 + 141.4 * k,
        end = zero + 100 * k,
        ink = printed("sc", 3, { ticks: 1 }),
        content =
          rect("paper", 0, 0, 210, 297) +
          (k === 1 ? ink : `<g transform="translate(105 148.500) scale(${k}) translate(-105 -148.500)">${ink}</g>`) +
          `<image href="/img/ruler-3x.webp" x="${r(zero - 3)}" y="${r(line + 0.4)}" width="178" height="21"/>` +
          (k < 1 ? path("cut gap", `M${r(end)} ${r(line - 4.6)}v4M${zero + 100} ${r(line - 4.6)}v4M${r(end)} ${r(line - 3.4)}H${zero + 100}`) : ""),
        cx = x + 105,
        cy = top + 176;
      return (
        `<text class="step ${cls}" x="${cx}" y="23">${label}</text>` +
        at(x, top, shadow(rect("", 0, 0, 210, 297), 0.5) + content) +
        loupe(
          `sc-${k < 1 ? "b" : "a"}`,
          cx,
          cy,
          radius,
          x + zero + 100,
          top + line + 0.4,
          `<g transform="translate(${cx} ${cy}) scale(${zoom}) translate(${r(-zero - 99)} ${r(-line - 2)})">${content}</g>`,
        )
      );
    };
  return plate("scale", 494, 354, faces("sc", SHEET_FACES) + sheetAt(14, 1, "100%", "do-text") + sheetAt(254, 0.97, "97%", "cut-text"));
})();

// ---- How to cut ----
// 1: the long cuts, rule on the line, the margin already off. 2: each strip
// across. 3: the corner, eight times larger, with the 3 mm round.
const cut = (() => {
  const top = 34,
    // The left margin is cut off and moved aside; the rest starts at the first card.
    rest = 24,
    line = (c) => rest + 63 * c,
    pending = [1, 2, 3].map((c) => cutLine(line(c), top - 7, line(c), top + 304, top, top + 297)).join(""),
    one = at(10, top, paperSheet(0, 0, 10.5, 297) + path("mark", [0, 1, 2, 3].map((row) => `M4.500 ${16.5 + 88 * row}h6`).join(""))) +
      at(rest - 10.5, top, `${lying((cls) => rect(cls, 10.5, 0, 199.5, 297), 0.5, "paper")}${printed("ct", 3, { leftMargin: false })}`) +
      pending +
      ruleDown(line(1), top - 4) +
      knifeAt(line(1) + 5.2, top + 22, -9),
    // One strip, its top margin already off.
    sx = 262,
    cards = [3, 0, 5],
    two = at(sx, top, paperSheet(0, 0, 63, 16.5)) +
      at(
        sx,
        top + 20,
        paperSheet(0, 0, 63, 280.5) +
          rect("c-border", 0, 0, 63, 264) +
          cards.map((id, i) => faceAt("ct", id, 0, 88 * i)).join("") +
          path("hair", "M0 88h63M0 176h63") +
          // The part of the printed ruler that falls in the middle column.
          path("mark ruler", `M0 273.400h63${[...Array(13)].map((_, i) => `M${1.5 + 5 * i} 273.400v${i % 2 ? -1.68 : -2.4}`).join("")}`),
      ) +
      [1, 2, 3].map((i) => cutLine(sx - 7, top + 20 + 88 * i, sx + 70, top + 20 + 88 * i, sx, sx + 63)).join(""),
    // A cut card and its corner under the loupe.
    tx = 372,
    lens = [404, 236, 60],
    zoom = 8,
    corner = [lens[0] + 20, lens[1] + 20],
    three = print("ct", 2, tx, top) +
      loupe(
        "ct-l",
        ...lens,
        tx + 63,
        top + 88,
        `<g transform="translate(${corner[0] - 63 * zoom} ${corner[1] - 88 * zoom}) scale(${zoom})">${rect("paper", 0, 0, 63, 88)}${rect("c-border", 0, 0, 63, 88)}${faceAt("ct", 2, 0, 0)}</g>` +
          path("cut on-mat thick", `M${corner[0]} ${corner[1] - 3 * zoom}A${3 * zoom} ${3 * zoom} 0 01${corner[0] - 3 * zoom} ${corner[1]}`),
      ) +
      `<text class="radius cut-text" x="${corner[0] + 5}" y="${corner[1] + 17}">R3</text>`;
  const steps = [117, sx + 31.5, lens[0]].map((x, i) => `<text class="step" x="${x}" y="22">${i + 1}</text>`).join("");
  return plate("cut", 478, 352, faces("ct", SHEET_FACES) + one + two + three + steps);
})();

// ---- Which sleeves to use ----
// A card, the inner sleeve that hugs it and the regular sleeve, side by side
// on one line, each with its width and height.
const measures = (() => {
  const base = 112,
    item = (x, w, h, body) =>
      body(x, base - h) + measure(x, base + 5, x + w, base + 5, w) + measure(x + w + 5, base - h, x + w + 5, base, h);
  return plate(
    "measures",
    284,
    134,
    faces("ms", [5]) +
      item(14, 63, 88, (x, y) => card("ms", 5, x, y)) +
      item(105, 64, 89, (x, y) => lying((cls) => rect(cls, x, y, 64, 89, 1), 0.3, "film clear") + sleeveFront("ms-i", x, y - LIP, 64, 89 + LIP, "none")) +
      item(197, 66, 91, (x, y) => sleeveBack(x, y) + sleeveFront("ms-o", x, y)),
  );
})();

// ---- How to cut an A3 sheet ----
// The whole sheet with the rule on the middle line. Six columns of 63 mm leave
// 21 mm on each side and none in the middle: each half is an A4 sheet whose
// cards reach the cut.
const half = (() => {
  const x = 15,
    y = 30,
    mid = x + 210,
    name = (from) =>
      path("dim", `M${from} ${y + 310}h210M${from} ${y + 307}v6M${from + 210} ${y + 307}v6`) +
      `<text class="step mid" x="${from + 105}" y="${y + 329}">A4</text>`;
  return plate(
    "half",
    450,
    368,
    faces("hf", SHEET_FACES) +
      at(x, y, paperSheet(0, 0, 420, 297) + printed("hf", 6)) +
      cutLine(mid, y - 9, mid, y + 304, y, y + 297) +
      ruleDown(mid, y - 3) +
      knifeAt(mid + 5.2, y + 22, -9) +
      name(x) +
      name(mid),
  );
})();

module.exports = { scale, front, thick, adhesive, measures, cut, sheetA4, sheetA3, half };
