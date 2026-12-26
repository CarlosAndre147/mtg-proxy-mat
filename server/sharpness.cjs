/* Sharpness of a Scryfall scan (the "large" image, 672×936).
 *
 * art and text are the variance of the Laplacian over the artwork and the
 * printed areas (name, type line and text box). They depend on what is drawn, so
 * they only compare printings of the same card: a replacement needs at least 1.3×.
 *
 * "soft" cannot depend on the drawing and uses two measures of the printed areas:
 *   edge: 75th percentile of (gradient / step) on strong edges. The step is the
 *         difference between light and dark along the gradient, so the ratio is
 *         the inverse of the edge width (0.5 is a perfect edge).
 *   black: 1st percentile of luminance. A washed-out scan never gets near black.
 *   soft = edge − 0.001 × min(black, 40) < 0.470
 *
 * Calibrated with scripts/calibrate-sharpness.mjs: 74 of 79 cards from SCD, NCC,
 * DMC and ONC are flagged, against 3 of 80 from good sets. It errs on cards with
 * no dark printed text (full art with a white name over the artwork), and some
 * ONC scans, which are only washed out, get through. */
"use strict";

// Changes when the measure changes: stored rows of another version are redone.
const VERSION = 2;
const LIMIT = 0.47;
const W = 672,
  H = 936;
const ART = [[56, 110, 560, 400]];
const PRINTED = [
  [56, 590, 560, 250],
  [56, 48, 480, 42],
  [56, 532, 480, 40],
];
const TEXT_BOX = { left: 56, top: 590, width: 560, height: 260 };

function measureRegions(pixels, regions) {
  const at = (x, y) => pixels[y * W + x];
  const ratios = [],
    histogram = new Uint32Array(256);
  let count = 0,
    sum = 0,
    squares = 0;
  // Follows the light or dark side of an edge while luminance keeps going.
  const walk = (x, y, dx, dy, direction) => {
    let last = at(x, y);
    for (let s = 1; s <= 6; s++) {
      const v = at(Math.round(x + dx * s), Math.round(y + dy * s));
      if ((v - last) * direction <= 0) break;
      last = v;
    }
    return last;
  };
  for (const [x0, y0, width, height] of regions)
    for (let y = y0; y < y0 + height; y++)
      for (let x = x0; x < x0 + width; x++) {
        const v = at(x, y);
        const l =
          at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * v;
        count++;
        sum += l;
        squares += l * l;
        histogram[v]++;
        const gx = (at(x + 1, y) - at(x - 1, y)) / 2,
          gy = (at(x, y + 1) - at(x, y - 1)) / 2,
          m = Math.hypot(gx, gy);
        if (m < 8) continue;
        const step =
          walk(x, y, gx / m, gy / m, 1) - walk(x, y, -gx / m, -gy / m, -1);
        if (step >= 50) ratios.push(m / step);
      }
  let dark = 0,
    seen = 0;
  while (dark < 255 && (seen += histogram[dark]) < count * 0.01) dark++;
  ratios.sort((a, b) => a - b);
  return {
    variance: squares / count - (sum / count) ** 2,
    edge: ratios.length ? ratios[Math.floor(0.75 * (ratios.length - 1))] : 0,
    black: dark,
    edges: ratios.length,
  };
}

const isSoft = ({ edge, black }) => edge - 0.001 * Math.min(black, 40) < LIMIT;

const gray = (sharp, pixels, width, height) =>
  sharp(pixels, { raw: { width, height, channels: 1 } });

// Without toColourspace, sharp returns three channels after extract.
const textBox = (sharp, pixels) =>
  gray(sharp, pixels, W, H)
    .extract(TEXT_BOX)
    .toColourspace("b-w")
    .raw()
    .toBuffer();

// image is the downloaded file. sharp is passed in so the module loads without it.
async function measure(sharp, image) {
  const input = sharp(image, { limitInputPixels: 4_000_000 });
  const pixels = await input
    .clone()
    .resize(W, H, { fit: "fill" })
    .greyscale()
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const art = measureRegions(pixels, ART),
    printed = measureRegions(pixels, PRINTED);
  const thumb = (pipeline, width, height) =>
    pipeline
      .resize(width, height, { fit: "fill" })
      .normalise()
      .toColourspace("b-w")
      .raw()
      .toBuffer();
  // Two passes: sharp applies only one resize per pipeline.
  const card = await thumb(gray(sharp, pixels, W, H), 24, 34);
  const { width, height } = TEXT_BOX;
  const box = await thumb(
    gray(sharp, await textBox(sharp, pixels), width, height),
    48,
    16,
  );
  return {
    art: Math.round(art.variance),
    text: Math.round(printed.variance),
    soft: isSoft(printed),
    signal: Buffer.concat([card, box]).toString("base64"),
    edge: printed.edge,
    black: printed.black,
  };
}

module.exports = { VERSION, LIMIT, TEXT_BOX, measure, textBox, isSoft };
