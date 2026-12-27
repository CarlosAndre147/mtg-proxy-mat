"use strict";

/* ------------------------------------------------------------
 * Translated-text overlay, painted over the scan (see images.js)
 * ---------------------------------------------------------- */

/* ------------------------------------------------------------
 * Mana / game symbols: "{T}", "{2}{G}", "{W/U}"… are rendered with
 * Scryfall's official symbol SVGs, rasterized once and cached.
 * ---------------------------------------------------------- */

const symbolCache = new Map();

function symbolKey(code) {
  return code.toUpperCase().replace(/\//g, "");
}

// `tap` is the look of {T} on the card, which changed over the years.
const symbolPlace = (code, tap) =>
  symbolKey(code) === "T" ? `T ${tap}` : symbolKey(code);

async function loadSymbolImage(code, tap) {
  const place = symbolPlace(code, tap);
  if (symbolCache.has(place)) return;
  let result = null;
  try {
    const resp = await fetchRetry(
      CardSymbols.pictureOf(symbolKey(code), tap),
      undefined,
      2,
    );
    if (resp.ok) {
      const url = URL.createObjectURL(await resp.blob());
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = url;
        });
        const c = document.createElement("canvas");
        c.width = c.height = 128;
        c.getContext("2d").drawImage(img, 0, 0, 128, 128);
        result = c;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  } catch {
    // It did not come this time: the card shows {X}, and the next one asks again.
    return;
  }
  symbolCache.set(place, result);
}

function symbolFor(code, tap = "now") {
  return symbolCache.get(symbolPlace(code, tap)) || null;
}

async function preloadSymbols(texts, tap = "now") {
  const codes = new Set();
  for (const t of texts || []) {
    for (const m of (t?.text || "").matchAll(/\{([^}]+)\}/g)) codes.add(m[1]);
  }
  await Promise.all([...codes].map((code) => loadSymbolImage(code, tap)));
}

const lightOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// Dominant color of the card area a box is about to cover, sampled from the
// canvas before painting (downscaled, then the tone most pixels are close to —
// the text glyphs on top of the background are outvoted, so the winner is the
// background of the covered box itself). A grainy scan spreads its paper
// over many tones while the letters all go to pure black, so what counts is
// how many pixels are near a tone, not how many have exactly the same.
function regionBaseColor(ctx, x0, y0, x1, y1) {
  const S = 32;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const cx = c.getContext("2d");
  cx.imageSmoothingQuality = "high";
  cx.drawImage(
    ctx.canvas,
    x0,
    y0,
    Math.max(1, x1 - x0),
    Math.max(1, y1 - y0),
    0,
    0,
    S,
    S,
  );
  const d = cx.getImageData(0, 0, S, S).data;
  const REACH = 28;
  const light = (i) => lightOf(d[i], d[i + 1], d[i + 2]);
  const tones = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    const tone = Math.round(light(i));
    for (let t = Math.max(0, tone - REACH); t <= Math.min(255, tone + REACH); t++)
      tones[t] += REACH + 1 - Math.abs(t - tone);
  }
  const best = tones.indexOf(Math.max(...tones));
  let n = 0;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(light(i) - best) > REACH / 2) continue;
    n++;
    for (let c = 0; c < 3; c++) sum[c] += d[i + c];
  }
  return { r: sum[0] / n, g: sum[1] / n, b: sum[2] / n };
}

// How far a type line may go: up to the clear gap before the set symbol, looked for
// the right `end` of the bar.
function typeLineEnd(ctx, W, end, y0, y1) {
  // Seen small, so that the grain of the scan does not pass for ink, and
  // only the middle of the bar, away from the lines around it.
  const scale = 480 / W,
    from = end - 0.165 * W,
    width = Math.round(0.158 * 480),
    height = Math.round(0.4 * (y1 - y0) * scale),
    { r, g, b } = regionBaseColor(ctx, end - 0.62 * W, y0, from, y1),
    paper = lightOf(r, g, b),
    small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const pen = small.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(
    ctx.canvas,
    from,
    y0 + 0.3 * (y1 - y0),
    width / scale,
    height / scale,
    0,
    0,
    width,
    height,
  );
  const { data } = pen.getImageData(0, 0, width, height),
    GAP = 5;
  releaseImage(small);
  let clear = 0,
    symbol = null;
  for (let i = width - 1; i >= 0; i--) {
    let marks = 0;
    for (let j = 0; j < height; j++) {
      const at = (j * width + i) * 4;
      if (Math.abs(lightOf(data[at], data[at + 1], data[at + 2]) - paper) > 45) marks++;
    }
    // A speck is not a symbol.
    if (marks > 1) {
      symbol = i;
      clear = 0;
    } else if (++clear === GAP && symbol !== null) return from + (symbol - 2) / scale;
  }
  // Nothing there, or letters all the way.
  return symbol === null ? end : end - 0.08 * W;
}
