"use strict";

/* Where the printed name and type line are on a scan, found by drawing the same words
 * and looking for them (core/letter-match.js). For the frames where the lines of the
 * bars do not say it. */

const SEARCH_WIDTH = 672,
  // Less than this is some other thing with dark and light in it.
  SURE_MATCH = 0.42,
  CLOSE_MATCH = 0.36;

// The words drawn on their own, as LetterMatch wants them: `ahead` is how far the ink
// starts from where the pen did, and `natural` how long it is.
function inkOfWords(text, cap, lettering) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    margin = Math.ceil(cap);
  canvas.width = Math.ceil(titleLine(ctx, text, cap, Infinity, lettering).width) + margin * 2;
  canvas.height = Math.ceil(cap * 3);
  titleLine(ctx, text, cap, Infinity, lettering);
  ctx.textBaseline = "alphabetic";
  const base = Math.round(cap * 2);
  ctx.fillText(text, margin, base);
  const { width, height } = canvas,
    { data } = ctx.getImageData(0, 0, width, height),
    ink = Float32Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] / 255);
  releaseImage(canvas);
  let left = width,
    right = 0;
  for (let i = 0; i < ink.length; i++)
    if (ink[i] > 0.5) {
      left = Math.min(left, i % width);
      right = Math.max(right, i % width);
    }
  return left < right
    ? { ink, width, height, left, right, base, cap, ahead: left - margin, natural: right - left }
    : null;
}

// Looks for `text` where a bar would have it, in the letters of the edition or in the
// usual ones: { start, base, cap, length, light, lettering } as fractions of the card, or
// null when it is not there.
function findPrinted(ctx, bar, text, reach = bar.what === "type" ? 0.06 : 0.026) {
  const { width: W, height: H } = ctx.canvas,
    scale = SEARCH_WIDTH / W,
    tall = H * scale,
    down = reach * tall,
    across = 0.05 * SEARCH_WIDTH,
    usualBase = (bar.top + bar.base) * tall,
    letterings = [...(bar.letterings || []), undefined],
    // Only the name can have a place of its own.
    placed = (lettering) => (bar.what === "name" && lettering) || {},
    bases = letterings.map((lettering) => (placed(lettering).base ? placed(lettering).base * tall : usualBase)),
    highest = bar.cap * tall * Math.max(...letterings.map((lettering) => lettering?.tall || 1)),
    top = Math.max(0, Math.floor(Math.min(...bases) - down - highest * 1.6)),
    height = Math.min(Math.ceil(Math.max(...bases) + down + highest * 0.8 - top), Math.floor(tall - top)),
    small = document.createElement("canvas");
  small.width = SEARCH_WIDTH;
  small.height = height;
  const pen = small.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(ctx.canvas, 0, top / scale, W, height / scale, 0, 0, SEARCH_WIDTH, height);
  const { data } = pen.getImageData(0, 0, SEARCH_WIDTH, height),
    lum = Float32Array.from({ length: SEARCH_WIDTH * height }, (_, i) =>
      lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]),
    );
  releaseImage(small);
  let best = { score: 0 };
  for (const [i, lettering] of letterings.entries()) {
    const words = CardLettering.inLetters(text, lettering),
      cap = bar.cap * tall * (lettering?.tall || 1),
      drawn = inkOfWords(words, cap, lettering);
    if (!drawn) continue;
    const points = LetterMatch.pointsOf(drawn);
    // Some cards with a sign before the name have none on these frames.
    const { center, start: starts = center && [center - (drawn.ahead + drawn.natural / 2) / SEARCH_WIDTH] } =
      placed(lettering);
    for (const start of starts ||
      (bar.start > 0.12
        ? [bar.start, 0.0872]
        : reach > 0.05 && bar.what === "name"
          ? [bar.start, 0.037]
          : [bar.start])) {
      const found = LetterMatch.find(lum, SEARCH_WIDTH, height, points, {
        x: start * SEARCH_WIDTH + drawn.ahead,
        base: bases[i] - top,
        cap,
        length: drawn.natural,
        // Its place is known better than its size.
        across: lettering ? across * 0.4 : across,
        down,
        sizes: [0.88, 1, 1.12],
        // A font that is only close may be a good deal wider than the printed one.
        widths: lettering ? [0.77, 0.88, 1, 1.12] : [0.88, 1, 1.12],
      });
      if (Math.abs(found.score) > Math.abs(best.score)) best = { ...found, words, usual: cap, drawn, lettering };
    }
  }
  // The font of an edition is not quite the printed one.
  if (Math.abs(best.score) < (best.lettering ? CLOSE_MATCH : SURE_MATCH)) return null;
  const { words, usual, drawn, lettering } = best,
    size = best.length / drawn.natural;
  return {
    text: words,
    across: size,
    up: best.cap / usual,
    drawn: usual / tall,
    start: (best.x - drawn.ahead * size) / SEARCH_WIDTH,
    base: (best.base + top) / tall,
    // How long they are says the size of the usual letters better than how tall.
    cap: (lettering ? best.cap : Math.min(1.12, Math.max(0.88, size)) * usual) / tall,
    length: best.length / SEARCH_WIDTH,
    light: best.score > 0,
    lettering: lettering && { ...lettering, wide: Math.min(1.05, size / (best.cap / usual)) },
  };
}

const middleOf = (values) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
// The colour in the middle of those of some pixels.
const colourOf = (data, pixels) => [0, 1, 2].map((c) => middleOf(pixels.map((i) => data[i * 4 + c])));

// Which pixels of a strip of the card the words cover, from 0 to 255.
function printedOver({ x, y, w, h }, W, H, { text, start, base, drawn, across, up, lettering }) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = w;
  canvas.height = h;
  titleLine(ctx, text, drawn * H, Infinity, lettering && { ...lettering, wide: 1 });
  ctx.textBaseline = "alphabetic";
  ctx.translate(start * W - x, base * H - y);
  ctx.scale(across, up);
  ctx.fillText(text, 0, 0);
  const { data } = ctx.getImageData(0, 0, w, h);
  releaseImage(canvas);
  return Uint8Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]);
}

// Takes words that were found off the `area` of the card they are on, as fractions, and
// their outline with them. Gives back the colour they had, and that outline if any.
function erasePrinted(ctx, [left, top, right, bottom], found) {
  const { width: W, height: H } = ctx.canvas,
    x = Math.round(left * W),
    y = Math.round(top * H),
    w = Math.round(right * W) - x,
    h = Math.round(bottom * H) - y,
    strip = ctx.getImageData(x, y, w, h),
    { data } = strip,
    cap = found.cap * H,
    base = found.base * H - y,
    lum = Float32Array.from({ length: w * h }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])),
    cover = printedOver({ x, y, w, h }, W, H, found),
    letters = cover.map((value) => (value > 90 ? 1 : 0)),
    around = (by) => CardScan.widen(letters, w, h, Math.max(1, Math.round(cap * by))),
    where = (test) => Array.from(lum.keys()).filter(test),
    [touching, near, far, further] = [0.07, 0.15, 0.3, 0.6].map(around);
  // The half of them that is most of the colour of the letters.
  const core = where((i) => cover[i] > 250).sort((a, b) => (found.light ? lum[b] - lum[a] : lum[a] - lum[b])),
    ink = colourOf(data, core.slice(0, Math.ceil(core.length / 2))),
    ring = where((i) => near[i] && !touching[i]),
    ground = where((i) => further[i] && !far[i]),
    ringInk = colourOf(data, ring),
    contrast = Math.abs(lightOf(...ink) - lightOf(...ringInk)),
    // On art the letters have a line around them, further from their colour than the art is.
    away = Math.abs(lightOf(...ink) - lightOf(...colourOf(data, ground))),
    // Only light ones: around dark letters it would be the light middle of the bar.
    outlined = found.light && contrast > 90 && contrast - away > 30,
    reach = outlined ? around(0.4) : around(found.lettering ? 0.35 : 0.2),
    // What is left of a letter that is not quite where it was drawn.
    mask = letters.map((value, i) =>
      value || (reach[i] && (outlined || Math.abs(lum[i] - lightOf(...ink)) < contrast * 0.6)) ? 1 : 0,
    ),
    off = lum.slice();
  // The first and the last letter can stand a little further out than they were drawn.
  let first = Infinity;
  if (!outlined) {
    const inky = lum.map((value) => (Math.abs(value - lightOf(...ink)) < contrast * 0.45 ? 1 : 0)),
      further = found.lettering ? 0.6 : 0.4,
      from = found.start * W - x - cap * (0.45 + further),
      to = found.start * W - x + found.length * W + cap * (0.9 + further);
    for (const piece of CardScan.pieces(inky, w, h)) {
      const { left, right, top, bottom } = piece,
        letter = right - left < cap * 1.3 && top > base - cap * 1.5 && bottom < base + cap * 0.5 && bottom < h - 1;
      if (!letter || top === 0 || left < from || right > to) continue;
      // An ornament beside the name is not quite of its colour.
      if (
        !piece.pixels.some((i) => letters[i]) &&
        Math.abs(middleOf(piece.pixels.map((i) => lum[i])) - lightOf(...ink)) > contrast * 0.25
      )
        continue;
      for (const i of piece.pixels) mask[i] = 1;
      if (bottom - top > cap * 0.6) first = Math.min(first, left);
    }
  }
  for (let row = 0; row < h; row++) {
    const usual = middleOf(Array.from(lum.subarray(row * w, (row + 1) * w)));
    for (let i = row * w; i < (row + 1) * w; i++) off[i] -= usual;
  }
  if (outlined || found.lettering)
    SoftFill.fill(data, w, h, outlined ? mask : CardScan.widen(mask, w, h, Math.round(W / 336)));
  else
    CardScan.erase(
      data,
      w,
      h,
      { mask, off, limit: 40, room: w + cap * 0.35, high: Math.max(0, base - cap * 1.45), base },
      Math.max(2, Math.round(W / 480)),
      { bottom: h, inside: [0, w], cap },
    );
  ctx.putImageData(strip, x, y);
  return {
    ink: `rgb(${ink.join(" ")})`,
    // Where the first letter is, when the words were not quite where they were drawn.
    first: first < Infinity && (found.lettering || x + first < found.start * W - cap * 0.3) ? (x + first) / W : null,
    outline: outlined ? { ink: `rgb(${ringInk.join(" ")})`, width: cap * 0.14 } : null,
  };
}
