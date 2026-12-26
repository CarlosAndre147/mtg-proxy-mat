"use strict";
// The guide's drawings, in real millimeters. Only numbers, so they serve every language.
const svg = (width, height, body) =>
  `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true">${body}</svg>`;
// A 63 × 88 card: frame, art, type line and text.
const card = (x, y, zoom = 1, extra = "") =>
  `<g transform="translate(${x} ${y}) scale(${zoom})"><rect class="card" width="63" height="88" rx="3"/><path class="ink" d="M6 9h30"/><rect class="art" x="5" y="14" width="53" height="36"/><path class="ink" d="M6 56h36M6 64h50M6 70h50M6 76h32"/>${extra}</g>`;

// The ruler checks the card at 100% and shows what the shrunk one is missing.
const ruler = (x, y) => {
  let marks = "";
  for (let mm = 0; mm <= 70; mm++)
    marks += `M${x + mm} ${y}v${mm % 10 ? (mm % 5 ? 2 : 3.2) : 4.8}`;
  const numbers = [0, 1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<text x="${x + n * 10}" y="${y + 9.6}">${n}</text>`)
    .join("");
  return `<rect class="steel" x="${x - 4}" y="${y}" width="78" height="13" rx="1.5"/><path class="tick" d="${marks}"/>${numbers}`;
};
const scale = svg(
  190,
  123,
  `<text class="big ok" x="43.5" y="12">100%</text>${card(12, 19)}${ruler(12, 109)}<path class="ok-line" d="M75 19v90"/>` +
    `<text class="big" x="143.5" y="12">93%</text><rect class="ghost" x="112" y="19" width="63" height="88" rx="3"/>${card(112, 25.2, 0.93)}${ruler(112, 109)}<path class="bad-line" d="M170.6 25.2v83.8M175 19v90"/>`,
);

// The three ways to assemble a card, with the pieces pulled out of the sleeve.
const layer = (x, y, body) => `<g transform="translate(${x} ${y})">${body}</g>`;
const sleeve = layer(
  14,
  42,
  '<rect class="sleeve" width="66" height="92" rx="2.5"/><path class="lip" d="M0 6h66"/>',
);
const land =
  '<rect class="card" width="63" height="88" rx="3"/><rect class="art" x="5" y="14" width="53" height="36"/><path class="land" d="M5 50l15-21 9 12 9-16 20 25z"/><path class="ink" d="M6 9h22M6 56h30"/><circle class="land" cx="31.5" cy="71" r="7.5"/>';
const printed =
  '<path class="ink dark" d="M6 9h30M6 56h36M6 64h50M6 70h50M6 76h32"/><rect class="art print" x="5" y="14" width="53" height="36"/>';
const front = svg(
  190,
  138,
  sleeve +
    layer(62, 24, land) +
    layer(112, 6, `<rect class="paper" width="63" height="88"/>${printed}`) +
    '<path class="move" d="M168 101c-14 21-52 27-79 24M95 120.500l-6 4.500 7 3.500"/>',
);
// Thick paper shows its thickness at the edge.
const thick = svg(
  190,
  138,
  sleeve +
    layer(
      92,
      14,
      `<path class="edge" d="M0 88l2.600 2.600h63V2.600L63 0v88z"/><rect class="paper" width="63" height="88"/>${printed}`,
    ) +
    '<path class="move" d="M148 111c-14 16-36 18-59 14M95 120.500l-6 4.500 7 3.500"/>',
);
// The sticker comes out a bit larger than the card, one corner still loose.
const adhesive = svg(
  190,
  138,
  sleeve +
    layer(
      92,
      16,
      `${land}<path class="paper" d="M-1.500 -1.500h48l18 18v73h-66z"/><rect class="art print" x="5" y="17" width="53" height="33"/><path class="ink dark" d="M6 9h30M6 56h36M6 64h50M6 70h50M6 76h32"/><path class="edge" d="M46.500 -1.500c1 7 0 12-4 16.500 6-2.500 14-1.500 22 1.500z"/>`,
    ) +
    '<path class="move" d="M148 113c-14 15-36 17-59 13M95 121.500l-6 4.500 7 3.500"/>',
);
// Card, inner sleeve and regular sleeve, one inside the other.
const dimension = (x1, y1, x2, y2, n) =>
  x1 === x2
    ? `<path class="tick" d="M${x1} ${y1}V${y2}M${x1 - 1.2} ${y1}h2.400M${x1 - 1.2} ${y2}h2.400"/><text x="${x1 + 5}" y="${(y1 + y2) / 2 + 1.5}">${n}</text>`
    : `<path class="tick" d="M${x1} ${y1}H${x2}M${x1} ${y1 - 1.2}v2.400M${x2} ${y1 - 1.2}v2.400"/><text x="${(x1 + x2) / 2}" y="${y1 - 1.6}">${n}</text>`;
const measures = svg(
  108,
  126,
  [
    [66, 91, "sleeve", 2.5],
    [64, 89, "sleeve", 2],
  ]
    .map(
      ([w, h, kind, r]) =>
        `<rect class="${kind}" x="${38 - w / 2}" y="${76 - h / 2}" width="${w}" height="${h}" rx="${r}"/>`,
    )
    .join("") +
    layer(6.5, 32, card(0, 0)) +
    dimension(5, 7, 71, 7, 66) +
    dimension(6, 15.5, 70, 15.5, 64) +
    dimension(6.5, 24, 69.5, 24, 63) +
    dimension(76, 32, 76, 120, 88) +
    dimension(86, 31.5, 86, 120.5, 89) +
    dimension(96, 30.5, 96, 121.5, 91),
);

// The nine-card sheet: the long cuts first, then each strip, then the corners.
let nine = "";
for (let i = 0; i < 9; i++)
  nine += `<rect class="card flat" x="${10.5 + 63 * (i % 3)}" y="${16.5 + 88 * Math.floor(i / 3)}" width="63" height="88"/>`;
const cutLines = (tail, draw) => [0, 1, 2, 3].map(draw).join("") + tail;
const cut = svg(
  640,
  341,
  `<g transform="translate(6 38)"><rect class="paper" width="210" height="297"/>${nine}<path class="cut" d="${cutLines("", (i) => `M${10.5 + 63 * i} -6v309`)}"/></g><text class="step" x="111" y="22">1</text>` +
    `<g transform="translate(262 38)">${[0, 1, 2]
      .map(
        (c) =>
          `<g transform="translate(${c * 71} 16.500)">${[0, 1, 2].map((r) => `<rect class="card flat" y="${r * 88}" width="63" height="88"/>`).join("")}${c ? "" : `<path class="cut" d="M-7 0h77M-7 88h77M-7 176h77M-7 264h77"/>`}</g>`,
      )
      .join("")}</g><text class="step" x="364" y="22">2</text>` +
    `<g transform="translate(514 54.500) scale(1.900)"><path class="card flat" d="M6 0h51c3.300 0 6 2.700 6 6v76c0 3.300-2.700 6-6 6H6c-3.300 0-6-2.700-6-6V6c0-3.300 2.700-6 6-6z"/><path class="cut fine" d="M-3 7.500C-1.500 1.500 1.500-1.500 7.500-3M55.500-3C61.500-1.500 64.500 1.500 66 7.500M66 80.500C64.500 86.500 61.500 89.500 55.500 91M7.500 91C1.500 89.500-1.500 86.500-3 80.500"/></g><text class="step" x="573.800" y="22">3</text>`,
);

// The two sheets of the price calculator, same scale, and the A3 cut in half.
const grid = (columns, x0 = 21 * (columns / 6)) =>
  Array.from(
    { length: columns * 3 },
    (_, i) =>
      card(x0 + 63 * (i % columns), 16.5 + 88 * Math.floor(i / columns)),
  ).join("");
const sheet = (width, columns) =>
  svg(width, 297, `<rect class="paper" width="${width}" height="297"/>${grid(columns)}`);
const sheetA4 = sheet(210, 3),
  sheetA3 = sheet(420, 6);
const halfSheet = (x, x0) =>
  `<g transform="translate(${x} 14)"><rect class="paper" width="210" height="297"/>${grid(3, x0)}</g>`;
const half = svg(
  468,
  325,
  `${halfSheet(4, 21)}${halfSheet(254, 0)}<path class="cut" d="M234 2v321"/>`,
);

module.exports = { scale, front, thick, adhesive, measures, cut, sheetA4, sheetA3, half };
