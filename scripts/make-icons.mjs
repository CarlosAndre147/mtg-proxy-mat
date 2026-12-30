// The pictures of the logo, in site/img: node scripts/make-icons.mjs
//
// The name has a card where its O was, and the icon is how it starts: the P and the card. The card
// is 63 by 88 with corners of 3, and the letters are Barlow ExtraBold (SIL Open Font License),
// drawn as curves in index.html. In 16 pixels there is no room for curves, so that one is made
// of whole pixels.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const MAT = "#1c5563",
  CREAM = "#f1efdc",
  YELLOW = "#f5c400",
  dir = new URL("../site/img/", import.meta.url),
  // The first letter of the name, 14 high.
  html = await readFile(new URL("../index.html", import.meta.url), "utf8"),
  P = /class="brand-mark"[\s\S]*? d="([^"]+)"/.exec(html)[1],
  [WIDE, TALL] = [10.62, 14],
  GAP = 1.05;

const n = (value) => +value.toFixed(3);
// The P and the card in the middle of a square, `high` out of `side`.
function drawing(side, high) {
  const k = high / TALL,
    card = (high * 63) / 88,
    left = (side - (WIDE + GAP) * k - card) / 2,
    top = (side - high) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}"><path fill="${MAT}" d="M0 0h${side}v${side}H0z"/><path fill="${CREAM}" transform="translate(${n(left)} ${n(top)}) scale(${n(k)})" d="${P}"/><rect fill="${YELLOW}" x="${n(left + (WIDE + GAP) * k)}" y="${n(top)}" width="${n(card)}" height="${n(high)}" rx="${n((high * 3) / 88)}"/></svg>`;
}
const SMALL = [
  "PPPPP..YYYYYYY",
  "PPPPPP.YYYYYYY",
  "PP..PP.YYYYYYY",
  "PP..PP.YYYYYYY",
  "PPPPPP.YYYYYYY",
  "PPPPP..YYYYYYY",
  "PP.....YYYYYYY",
  "PP.....YYYYYYY",
  "PP.....YYYYYYY",
  "PP.....YYYYYYY",
];
const small = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="${MAT}" d="M0 0h16v16H0z"/>${SMALL.flatMap(
  (row, y) =>
    [...row].map((c, x) => (c === "." ? "" : `<path fill="${c === "P" ? CREAM : YELLOW}" d="M${x + 1} ${y + 3}h1v1h-1z"/>`)),
).join("")}</svg>`;

const png = (svg, size) =>
  sharp(Buffer.from(svg), { density: 72 * Math.max(1, size / 128) }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
// An .ico is a list of pictures, and each may be a PNG.
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(([size, data], i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size, o);
    head.writeUInt8(size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...pictures.map(([, data]) => data)]);
}

const save = (name, data) => writeFile(new URL(name, dir), data),
  icon = drawing(128, 66),
  middle = drawing(32, 18);
await save("icon.svg", icon);
// The one of 48 is what Google shows, cut in a circle, so it has more room around.
await save("favicon.ico", ico([[16, await png(small, 16)], [32, await png(middle, 32)], [48, await png(drawing(48, 22), 48)]]));
await save("apple-touch-icon.png", await png(icon, 180));
for (const size of [192, 512]) await save(`icon-${size}.png`, await png(icon, size));
// Android cuts a circle out of this one: all of it is inside the four fifths that stay.
await save("icon-maskable.png", await png(drawing(128, 54), 512));
