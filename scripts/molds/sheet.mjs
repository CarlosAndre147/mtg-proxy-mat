// The sheet to look at before a mold goes in: cards of the frame with the picture taken out,
// over a pink that no card has, and pieces of the edge three times as large. Anything of the
// old picture, and any bite into the frame, stands out on it.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { HEIGHT, WIDTH } from "./measure.mjs";
import { CardMold, CardMolds, withAlpha } from "./site.mjs";

const PINK = [255, 0, 170],
  CARD = [440, 613],
  PIECE = [96, 72],
  ZOOM = 3,
  GAP = 8,
  COLUMNS = 4;

// A scan without its picture, as the site cuts it: at twice the size.
export async function cutOut({ rgb, print, side }, mold, place) {
  const [wide, high] = [WIDTH * 2, HEIGHT * 2],
    data = withAlpha(await image(rgb).resize(wide, high, { kernel: "mitchell" }).raw().toBuffer());
  CardMold.cut(data, wide, high, mold, place, {
    shapes: [...CardMolds.shapesOn(print, side), ...CardMolds.setsOn(print)],
    signs: CardMolds.signsOn(print, side),
  });
  const out = Buffer.alloc(wide * high * 3);
  for (let i = 0; i < wide * high; i++)
    for (let k = 0; k < 3; k++)
      out[i * 3 + k] = Math.round((data[i * 4 + k] * data[i * 4 + 3] + PINK[k] * (255 - data[i * 4 + 3])) / 255);
  return sharp(out, { raw: { width: wide, height: high, channels: 3 } })
    .resize(WIDTH, HEIGHT)
    .raw()
    .toBuffer();
}

// Places along the outline as far from each other as they can be.
export function spread(points, count) {
  if (!points.length) return [];
  const chosen = [points[0]],
    far = points.map(({ x, y }) => Math.hypot(x - points[0].x, y - points[0].y));
  while (chosen.length < Math.min(count, points.length)) {
    const next = far.indexOf(Math.max(...far));
    chosen.push(points[next]);
    points.forEach(({ x, y }, n) => {
      far[n] = Math.min(far[n], Math.hypot(x - points[next].x, y - points[next].y));
    });
  }
  return chosen;
}

const image = (data) => sharp(data, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } });

// `cards` are { scan, place, score }, the ones with the least score first.
export async function writeSheet(file, title, cards, mold) {
  const shown = [
      ...cards.slice(0, 4),
      ...Array.from({ length: 4 }, (_, n) => cards[Math.floor(4 + ((n + 0.5) * (cards.length - 4)) / 4)]).filter(
        Boolean,
      ),
    ].slice(0, 8),
    cuts = await Promise.all(shown.map(({ scan, place }) => cutOut(scan, mold, place))),
    pieces = spread(mold.outline, 24),
    wide = COLUMNS * (CARD[0] + GAP) + GAP,
    layers = [],
    label = (text, left, top) =>
      layers.push({
        input: Buffer.from(
          `<svg width="${wide}" height="26"><text x="0" y="19" font-family="sans-serif" font-size="16" fill="#fff">${text.replace(/[&<>]/g, " ")}</text></svg>`,
        ),
        left,
        top,
      });
  let top = 40;
  label(title, GAP, 8);
  for (const [n, { scan, score, place }] of shown.entries()) {
    const left = GAP + (n % COLUMNS) * (CARD[0] + GAP),
      row = top + Math.floor(n / COLUMNS) * (CARD[1] + 30);
    label(
      `${scan.print.set} ${scan.print.collector_number}, score ${score.toFixed(2)}, at ${place.dx}, ${place.dy}`,
      left,
      row,
    );
    layers.push({
      input: await image(cuts[n])
        .resize(...CARD)
        .png()
        .toBuffer(),
      left,
      top: row + 24,
    });
  }
  top += Math.ceil(shown.length / COLUMNS) * (CARD[1] + 30) + 8;
  // Each piece twice: as printed, and without the picture.
  const across = 3,
    size = PIECE.map((value) => value * ZOOM),
    step = (wide - GAP) / across;
  for (const [n, { x, y }] of pieces.entries()) {
    const at = n % shown.length,
      { place, scan } = shown[at],
      area = {
        left: Math.max(0, Math.min(WIDTH - PIECE[0], Math.round(x + place.dx - PIECE[0] / 2))),
        top: Math.max(0, Math.min(HEIGHT - PIECE[1], Math.round(y + place.dy - PIECE[1] / 2))),
        width: PIECE[0],
        height: PIECE[1],
      },
      left = Math.round(GAP + (n % across) * step),
      row = top + Math.floor(n / across) * (size[1] + GAP);
    for (const [half, data] of [scan.rgb, cuts[at]].entries())
      layers.push({
        input: await image(data).extract(area).resize(size[0], size[1], { kernel: "nearest" }).png().toBuffer(),
        left: left + half * (size[0] + 2),
        top: row,
      });
  }
  top += Math.ceil(pieces.length / across) * (size[1] + GAP);
  await mkdir(path.dirname(file), { recursive: true });
  await sharp({ create: { width: wide, height: top, channels: 3, background: "#26262b" } })
    .composite(layers)
    .jpeg({ quality: 88 })
    .toFile(file);
}
