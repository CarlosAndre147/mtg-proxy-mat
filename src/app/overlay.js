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

// One letter and the punctuation that may not start a line.
const EAST_LETTER = /([\u3040-\u30ff\u3400-\u9fff][\u3001\u3002\u300d\u300f\uff01\uff09\uff0c\uff1a\uff1b\uff1f]*)/;
// Split a paragraph into wrappable atoms of {text}/{sym} segments.
// `glue` means "no space before this atom" (used for CJK, split per char).
function atomize(paragraph) {
  const segs = [];
  let last = 0;
  for (const m of paragraph.matchAll(/\{([^}]+)\}/g)) {
    if (m.index > last) segs.push({ text: paragraph.slice(last, m.index) });
    segs.push({ sym: m[1] });
    last = m.index + m[0].length;
  }
  if (last < paragraph.length) segs.push({ text: paragraph.slice(last) });

  const atoms = [];
  let current = { segs: [], glue: false },
    afterEast = false;
  const flush = (glueNext) => {
    if (current.segs.length) atoms.push(current);
    current = { segs: [], glue: !!glueNext };
  };
  for (const seg of segs) {
    if (seg.sym) {
      current.segs.push(seg);
      continue;
    }
    seg.text.split(" ").forEach((word, i) => {
      if (i > 0) flush(false);
      // Chinese and Japanese break between any two letters.
      for (const part of word.split(EAST_LETTER)) {
        if (!part) continue;
        const east = EAST_LETTER.test(part);
        if (current.segs.length && (east || afterEast)) flush(true);
        current.segs.push({ text: part });
        afterEast = east;
      }
    });
  }
  flush();
  return atoms;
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

// Fill / ink colors for a box, matched to the area it covers so it blends
// with the frame: the dark title bar of a black card gets a dark box with
// light text, not a glaring cream rectangle.
function boxStyle(ctx, x0, y0, x1, y1) {
  let base = null;
  try {
    base = regionBaseColor(ctx, x0, y0, x1, y1);
  } catch {
    /* keep the parchment default */
  }
  if (!base) return { fill: "#f3eedf", ink: "#141210" };
  const fill = `rgb(${Math.round(base.r)}, ${Math.round(base.g)}, ${Math.round(base.b)})`;
  const lum = lightOf(base.r, base.g, base.b);
  return { fill, ink: lum < 130 ? "#f3efe6" : "#141210" };
}

// Framed overlay boxes (name / type bars, text box) are drawn slightly
// smaller than the region they cover, so a sliver of the original frame's
// border stays visible around them. The clickable edit region and the text
// layout still use the full region (the inset is smaller than the text pad).
const BOX_INSET = 0.008; // fraction of W

// `sampleY0` overrides the top of the color-sampling region (not the fill):
// old-frame name bars sit right against the outer border, and sampling the
// full box would let that uniform border (black or white) win the modal color
// vote and tint the box the wrong shade. Sampling only the lower half keeps
// the fill matched to the frame background it covers.
function paintParchment(ctx, W, x0, y0, x1, y1, sampleY0 = null) {
  const style = boxStyle(ctx, x0, sampleY0 == null ? y0 : sampleY0, x1, y1);
  const d = BOX_INSET * W;
  const ix0 = x0 + d,
    iy0 = y0 + d,
    ix1 = x1 - d,
    iy1 = y1 - d;
  ctx.fillStyle = style.fill; // fully opaque or the English text ghosts through
  ctx.beginPath();
  ctx.roundRect(
    ix0,
    iy0,
    Math.max(0, ix1 - ix0),
    Math.max(0, iy1 - iy0),
    0.01 * W,
  );
  ctx.fill();
  return style;
}

// Single line, shrunk to fit, vertically centered in its bar
// (horizontally centered too with `center` — token frames center the name)
function paintBarText(
  ctx,
  W,
  text,
  x0,
  y0,
  x1,
  y1,
  style,
  center = false,
  sampleY0 = null,
) {
  const box = paintParchment(ctx, W, x0, y0, x1, y1, sampleY0);
  const pad = 0.015 * W;
  const maxW = x1 - x0 - 2 * pad;
  let size = (y1 - y0) * 0.62;
  for (;;) {
    ctx.font = `${style}${size}px Georgia, "Times New Roman", serif`;
    if (ctx.measureText(text).width <= maxW || size < (y1 - y0) * 0.3) break;
    size *= 0.94;
  }
  ctx.fillStyle = box.ink;
  ctx.textBaseline = "middle";
  const x = center
    ? x0 + pad + Math.max(0, (maxW - ctx.measureText(text).width) / 2)
    : x0 + pad;
  // Nudge down ~0.04em: with the "middle" baseline, capital-heavy titles
  // otherwise render slightly above the true visual center of the bar.
  ctx.fillText(text, x, (y0 + y1) / 2 + 0.04 * (y1 - y0), maxW);
}

// Wrapped rules text, shrunk to fit its box, with {X} tokens drawn as
// game symbols (call preloadSymbols() on the text beforehand).
function paintTextBox(ctx, W, baseFontSize, text, x0, y0, x1, y1) {
  const pad = 0.018 * W;
  // Rules text sits a little below the box top (like a printed card), rather
  // than crammed against it — proportional so small boxes get a small margin.
  const topMargin = 0.08 * (y1 - y0);
  const box = paintParchment(ctx, W, x0, y0, x1, y1);
  const boxW = x1 - x0 - 2 * pad;
  const boxH = y1 - y0 - topMargin - pad;

  const atomWidth = (segs, symW) => {
    let w = 0;
    for (const s of segs) {
      w += s.sym
        ? symbolFor(s.sym)
          ? symW
          : ctx.measureText(`{${s.sym}}`).width
        : ctx.measureText(s.text).width;
    }
    return w;
  };

  // Wrap into lines of atoms, shrinking the font until the text fits
  let fontSize = baseFontSize;
  let lines;
  for (;;) {
    ctx.font = `${fontSize}px Georgia, "Times New Roman", serif`;
    const symW = fontSize * 1.02;
    const spaceW = ctx.measureText(" ").width;
    lines = [];
    for (const paragraph of text.split("\n")) {
      if (!paragraph.trim()) {
        lines.push([]);
        continue;
      }
      let line = [],
        lineW = 0;
      for (const atom of atomize(paragraph)) {
        const aw = atomWidth(atom.segs, symW);
        const gap = line.length && !atom.glue ? spaceW : 0;
        if (line.length && lineW + gap + aw > boxW) {
          lines.push(line);
          line = [{ ...atom, glue: true }];
          lineW = aw;
        } else {
          line.push(atom);
          lineW += gap + aw;
        }
      }
      lines.push(line);
    }
    if (
      lines.length * fontSize * 1.25 <= boxH ||
      fontSize < baseFontSize * 0.35
    )
      break;
    fontSize *= 0.93;
  }

  ctx.fillStyle = box.ink;
  ctx.textBaseline = "top";
  const symW = fontSize * 1.02;
  const spaceW = ctx.measureText(" ").width;
  let y = y0 + topMargin;
  for (const line of lines) {
    let x = x0 + pad;
    line.forEach((atom, i) => {
      if (i > 0 && !atom.glue) x += spaceW;
      for (const seg of atom.segs) {
        if (seg.sym) {
          const img = symbolFor(seg.sym);
          if (img) {
            ctx.drawImage(img, x, y + fontSize * 0.06, symW, symW);
            x += symW;
          } else {
            const t = `{${seg.sym}}`;
            ctx.fillText(t, x, y);
            x += ctx.measureText(t).width;
          }
        } else {
          ctx.fillText(seg.text, x, y);
          x += ctx.measureText(seg.text).width;
        }
      }
    });
    y += fontSize * 1.25;
  }
}

// Game-aid helper cards (The Monarch, City's Blessing…): a black rounded
// title bar with a freeform text panel below it, at a different height on
// each card — every known helper has its own calibrated regions (fractions
// of the card height, calibrated on the newest printing, which is the one
// selected by default). `box: null` = full-art helper, name bar only.
// Official localized names for the game-aid helpers — fixed game
// vocabulary, so machine translation (which can drift) is never used.
const HELPER_NAMES = {
  "City's Blessing": {
    fr: "Agrément de la cité",
    de: "Segen der Stadt",
    es: "El beneplácito de la ciudad",
    it: "Benedizione della città",
    pt: "Bênção da cidade",
    ja: "都市の承認",
  },
  "The Monarch": {
    fr: "Le monarque",
    de: "Der Monarch",
    es: "El monarca",
    it: "Il monarca",
    pt: "O monarca",
    ja: "統治者",
  },
  "The Initiative": {
    fr: "L'initiative",
    de: "Die Initiative",
    es: "La iniciativa",
    it: "L'iniziativa",
    pt: "A iniciativa",
    ja: "イニシアチブ",
  },
  "Energy Reserve": {
    fr: "Réserve d'énergie",
    de: "Energiereserve",
    es: "Reserva de energía",
    it: "Riserva di energia",
    pt: "Reserva de energia",
  },
  "The Ring": {
    fr: "l'Anneau",
    de: "Der Ring",
    es: "El Anillo",
    it: "L'Anello",
    pt: "O Anel",
    ja: "指輪",
  },
  "The Ring Tempts You": { fr: "l'Anneau vous tente" },
};

const HELPER_GEOM = {
  "The Monarch": { bar: [0.569, 0.621], box: [0.628, 0.922] },
  "City's Blessing": { bar: [0.68, 0.732], box: null }, // flavor only: kept as printed
  "The Initiative": { bar: [0.569, 0.621], box: [0.628, 0.922] },
  "Start Your Engines!": { bar: [0.674, 0.73], box: [0.737, 0.922] },
  "Max Speed": { bar: [0.056, 0.107], box: null },
  "Energy Reserve": { bar: [0.056, 0.107], box: null },
  // The Ring emblem (LTR): title bar over the art, then one box for its 4
  // abilities. The reminder back ("The Ring Tempts You") is all text (no
  // art), so one box covers its reminder + clarifications.
  "The Ring": { bar: [0.406, 0.476], box: [0.478, 0.936] },
  "The Ring Tempts You": { bar: [0.05, 0.132], box: [0.13, 0.918] },
};

function drawHelperOverlay(bitmap, tr, geom) {
  // The new text comes out sharp even over a small scan.
  const W = Math.max(PAINTED_WIDTH, bitmap.width),
    H = Math.round((W * bitmap.height) / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, W, H);

  if (tr.name) {
    paintBarText(
      ctx,
      W,
      tr.name,
      0.085 * W,
      geom.bar[0] * H,
      0.915 * W,
      geom.bar[1] * H,
      "bold ",
      true,
    );
  }
  if (tr.text && geom.box) {
    paintTextBox(
      ctx,
      W,
      0.03 * H,
      tr.text,
      0.08 * W,
      geom.box[0] * H,
      0.92 * W,
      geom.box[1] * H,
    );
  }

  return canvasJpeg(canvas);
}
