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

async function loadSymbolImage(code) {
  const key = symbolKey(code);
  if (symbolCache.has(key)) return;
  let result = null;
  try {
    const resp = await fetchRetry(
      `https://svgs.scryfall.io/card-symbols/${encodeURIComponent(key)}.svg`,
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
        c.width = c.height = 64;
        c.getContext("2d").drawImage(img, 0, 0, 64, 64);
        result = c;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  } catch {
    /* unknown symbol: keep the {X} text form */
  }
  symbolCache.set(key, result);
}

function symbolFor(code) {
  return symbolCache.get(symbolKey(code)) || null;
}

async function preloadSymbols(texts) {
  const codes = new Set();
  for (const t of texts || []) {
    for (const m of (t?.text || "").matchAll(/\{([^}]+)\}/g)) codes.add(m[1]);
  }
  await Promise.all([...codes].map(loadSymbolImage));
}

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

  const hasSpaces = paragraph.includes(" ");
  const atoms = [];
  let current = { segs: [], glue: false };
  const flush = (glueNext) => {
    if (current.segs.length) atoms.push(current);
    current = { segs: [], glue: !!glueNext };
  };
  for (const seg of segs) {
    if (seg.sym) {
      current.segs.push(seg);
      continue;
    }
    if (hasSpaces) {
      seg.text.split(" ").forEach((word, i) => {
        if (i > 0) flush(false);
        if (word) current.segs.push({ text: word });
      });
    } else {
      for (const ch of seg.text) {
        flush(true);
        current.segs.push({ text: ch });
      }
    }
  }
  flush();
  return atoms;
}

// Borderless parchment fill, for blanking leftover original text
// While buildFaces paints a face, every parchment rectangle is logged here
// (as width/height fractions) — the grid uses it to make exactly the
// repainted areas clickable for manual text editing.
let regionLog = null;
function logRegion(ctx, x0, y0, x1, y1) {
  if (!regionLog) return;
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  regionLog.push([x0 / W, y0 / H, x1 / W, y1 / H]);
}

// Dominant color of the card area a box is about to cover, sampled from the
// canvas before painting (downscaled, then a coarse color histogram — the
// text glyphs on top of the background land in their own buckets and are
// outvoted, so the winner is the background of the covered box itself).
function regionBaseColor(ctx, x0, y0, x1, y1) {
  const S = 32;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const cx = c.getContext("2d");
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
  const buckets = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++;
    b.r += d[i];
    b.g += d[i + 1];
    b.b += d[i + 2];
    buckets.set(key, b);
  }
  let best = null;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n };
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
  const lum = 0.299 * base.r + 0.587 * base.g + 0.114 * base.b;
  return { fill, ink: lum < 130 ? "#f3efe6" : "#141210" };
}

// `fill` overrides the sampled color (used to continue the text box's fill
// into the strip beside the P/T box so the two read as one panel).
function paintPatch(ctx, x0, y0, x1, y1, fill) {
  logRegion(ctx, x0, y0, x1, y1);
  const style = fill ? { fill } : boxStyle(ctx, x0, y0, x1, y1);
  ctx.fillStyle = style.fill; // fully opaque or the English text ghosts through
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  return style;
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
  logRegion(ctx, x0, y0, x1, y1);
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

// Draw a mana cost with the official symbol images, right-aligned at xRight.
function drawManaCost(ctx, manaCost, xRight, yCenter, size) {
  const syms = (manaCost || "").match(/\{([^}]+)\}/g) || [];
  let x = xRight - syms.length * size * 1.1;
  for (const s of syms) {
    const img = symbolFor(s.replace(/[{}]/g, ""));
    if (img) ctx.drawImage(img, x, yCenter - size / 2, size, size);
    x += size * 1.1;
  }
}

// Draw the English card, then paint the translated name, type line and
// rules text over their respective areas of a standard frame.
// `manaSymbols` = number of mana symbols, kept uncovered in the title bar.
// `hasPT` shrinks the text box so the power/toughness box stays visible.
// `frame` is Scryfall's frame year: the pre-modern frames ("1993"/"1997")
// have a shorter text box and put the P/T in the bottom border (outside the
// text box), so they get their own geometry and skip the P/T handling.
function drawWithOverlay(
  bitmap,
  tr,
  manaSymbols,
  hasPT,
  frame,
  isPW,
  pwRows = 3,
) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  const old = frame === "1993" || frame === "1997";
  // Planeswalker type line moves up as ability rows are added (the art window
  // shrinks): calibrated so the box covers the printed type bar — 3 rows →
  // 0.560, 4 rows → 0.494.
  const pwTypeTop = Math.min(0.62, Math.max(0.44, 0.56 - 0.066 * (pwRows - 3)));

  if (tr.name) {
    // Leave the mana cost (right side of the title bar) fully visible. The
    // title bar is taller than it looks — extend down so no English shows.
    // Planeswalker names sit a touch higher.
    const x1 =
      (manaSymbols > 0 ? 0.925 - manaSymbols * 0.052 - 0.012 : 0.93) * W;
    // Old frames (esp. artifacts, whose name sits on the border rather than a
    // plate) print the name high, just inside the outer border. Across prints
    // the black border ends ~0.039, the frame's bright top edge line sits at
    // ~0.040, and the name cap-tops start ~0.044 (4ED) to ~0.050 (classic).
    // Set the box top so the painted edge (after the ~0.006 inset) lands ~0.042
    // — below the border and frame line so neither is covered, above the name
    // caps so no English peeks. On old frames also sample the fill color from
    // the box's lower half so the outer border (black or white) doesn't hijack
    // the box's color (see paintParchment).
    const nameY = isPW ? [0.038, 0.096] : old ? [0.036, 0.088] : [0.046, 0.108];
    const nameSampleY0 =
      old && !isPW ? (nameY[0] + 0.45 * (nameY[1] - nameY[0])) * H : null;
    paintBarText(
      ctx,
      W,
      tr.name,
      0.068 * W,
      nameY[0] * H,
      x1,
      nameY[1] * H,
      "bold ",
      false,
      nameSampleY0,
    );
  }
  if (tr.type) {
    // Leave the set symbol (right side of the type bar) fully visible. On old
    // frames the expansion symbol sits further left than on the modern frame,
    // so pull the type box's right edge in more to avoid covering it.
    const typeY = isPW
      ? [pwTypeTop, pwTypeTop + 0.052]
      : old
        ? [0.548, 0.6]
        : [0.565, 0.624];
    const typeX1 = (old && !isPW ? 0.8 : 0.845) * W;
    paintBarText(
      ctx,
      W,
      tr.type,
      0.068 * W,
      typeY[0] * H,
      typeX1,
      typeY[1] * H,
      "bold ",
    );
  }
  if (tr.text) {
    if (old) {
      // Old frames keep the P/T in the bottom border, outside the text box:
      // no shrink, no patch — just fill the (shorter, narrower) beige box.
      // Keep the fill well inside the printed beige box (interior ~0.12–0.88 W
      // depending on print) so no parchment spills onto the surrounding frame
      // border. The 0.008 W inset pulls the painted edges in a touch further.
      paintTextBox(
        ctx,
        W,
        0.032 * H,
        tr.text,
        0.118 * W,
        0.603 * H,
        0.882 * W,
        0.892 * H,
      );
    } else if (isPW) {
      // Planeswalker: the ability box starts flush below the type line; shrink
      // above the loyalty count (bottom-right) so it stays visible, and
      // continue the fill down the left strip beside it.
      const tx0 = 0.07 * W,
        ty0 = (pwTypeTop + 0.052) * H,
        tx1 = 0.93 * W,
        ty1 = 0.878 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W;
      paintPatch(ctx, tx0 + d, 0.872 * H, 0.78 * W, 0.925 * H - d, boxColor);
    } else if (hasPT) {
      // Shrink the box above the P/T (kept visible), then continue that same
      // fill down the strip left of the P/T box so they read as one panel.
      const tx0 = 0.07 * W,
        ty0 = 0.626 * H,
        tx1 = 0.93 * W,
        ty1 = 0.892 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.034 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W; // match the text box's inset edges
      paintPatch(ctx, tx0 + d, 0.886 * H, 0.72 * W, 0.925 * H - d, boxColor);
    } else {
      paintTextBox(
        ctx,
        W,
        0.034 * H,
        tr.text,
        0.07 * W,
        0.626 * H,
        0.93 * W,
        0.925 * H,
      );
    }
  }

  return canvasJpeg(canvas);
}

// Sagas: the art is on the right half; the left column holds the reminder
// text and the chapter abilities (with I/II/III markers), and the type line
// ("Enchantment — Saga") sits in a bar along the bottom. Region fractions
// calibrated on Scryfall "large" saga scans. The chapter markers are covered
// by the text box, but the translated oracle text keeps its "I, II —"/"III —"
// labels, so the chapters stay identifiable.
function drawSagaOverlay(bitmap, tr, manaSymbols) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  if (tr.name) {
    const x1 =
      (manaSymbols > 0 ? 0.925 - manaSymbols * 0.052 - 0.012 : 0.93) * W;
    paintBarText(ctx, W, tr.name, 0.068 * W, 0.046 * H, x1, 0.104 * H, "bold ");
  }
  if (tr.text) {
    // Left column: reminder + chapters as one box.
    paintTextBox(
      ctx,
      W,
      0.03 * H,
      tr.text,
      0.048 * W,
      0.116 * H,
      0.492 * W,
      0.85 * H,
    );
  }
  if (tr.type) {
    // Type bar along the bottom; leave the set symbol (bottom-right) visible.
    paintBarText(
      ctx,
      W,
      tr.type,
      0.058 * W,
      0.856 * H,
      0.85 * W,
      0.91 * H,
      "bold ",
    );
  }

  return canvasJpeg(canvas);
}

// Adventure cards: the text area is split into the adventure half (left
// column, with its own name/type/mana) and the creature text (right column).
// Region fractions calibrated on Scryfall "large" adventure scans.
function drawAdventureOverlay(bitmap, texts, engFaces, hasPT) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  const creature = texts[0] || {},
    adventure = texts[1] || {};
  const creatureMana =
    (engFaces[0]?.mana_cost || "").match(/{[^}]+}/g)?.length || 0;

  // Creature: standard name and type bars, text in the right column
  if (creature.name) {
    const x1 =
      (creatureMana > 0 ? 0.925 - creatureMana * 0.052 - 0.012 : 0.93) * W;
    paintBarText(
      ctx,
      W,
      creature.name,
      0.068 * W,
      0.048 * H,
      x1,
      0.1 * H,
      "bold ",
    );
  }
  if (creature.type) {
    paintBarText(
      ctx,
      W,
      creature.type,
      0.068 * W,
      0.563 * H,
      0.845 * W,
      0.61 * H,
      "bold ",
    );
  }
  // Adventure half (left column): name bar with the adventure's own mana
  // cost redrawn beside it, then type bar and text
  if (adventure.name) {
    paintBarText(
      ctx,
      W,
      adventure.name,
      0.078 * W,
      0.622 * H,
      0.512 * W,
      0.672 * H,
      "bold ",
    );
    paintParchment(ctx, W, 0.512 * W, 0.622 * H, 0.64 * W, 0.684 * H);
    drawManaCost(ctx, engFaces[1]?.mana_cost, 0.632 * W, 0.651 * H, 0.034 * H);
  }
  if (adventure.type) {
    paintBarText(
      ctx,
      W,
      adventure.type,
      0.078 * W,
      0.678 * H,
      0.508 * W,
      0.726 * H,
      "bold ",
    );
  }
  if (adventure.text) {
    paintTextBox(
      ctx,
      W,
      0.028 * H,
      adventure.text,
      0.078 * W,
      0.732 * H,
      0.505 * W,
      0.918 * H,
    );
  }

  // Creature text (right column): starts below the adventure header row —
  // blank the original first line beside the header, and the flavor area
  // above the P/T box
  if (creature.text) {
    paintPatch(ctx, 0.643 * W, 0.618 * H, 0.925 * W, 0.682 * H);
    paintPatch(
      ctx,
      0.52 * W,
      0.868 * H,
      hasPT ? 0.72 * W : 0.925 * W,
      0.922 * H,
    );
    const y1 = hasPT ? 0.885 : 0.915;
    paintTextBox(
      ctx,
      W,
      0.028 * H,
      creature.text,
      0.52 * W,
      0.678 * H,
      0.925 * W,
      y1 * H,
    );
  }

  return canvasJpeg(canvas);
}

// Split cards, drawn on the rotated (landscape) scan: each half is a small
// card frame. Region fractions calibrated on Scryfall "large" split scans;
// the pre-2003 frame has its type band and text box noticeably higher.
const SPLIT_GEOM = {
  old: { typeY: [0.487, 0.548], textY: [0.553, 0.945] }, // 1993/1997 frames
  modern: { typeY: [0.54, 0.6], textY: [0.605, 0.95] }, // 2003/2015 frames
};

function drawSplitOverlay(ctx, W, H, texts, engFaces, frame) {
  const HALVES = [
    { x0: 0.048, x1: 0.492 },
    { x0: 0.525, x1: 0.958 },
  ];
  const g =
    frame === "1997" || frame === "1993" ? SPLIT_GEOM.old : SPLIT_GEOM.modern;
  for (let i = 0; i < HALVES.length; i++) {
    const tr = texts[i];
    if (!tr) continue;
    const h = HALVES[i];
    const mana = (engFaces[i]?.mana_cost || "").match(/{[^}]+}/g)?.length || 0;
    // Text box first: it also covers any type-line text that sits lower on
    // some split frames; the type bar is then painted at its true position.
    if (tr.text) {
      paintTextBox(
        ctx,
        W,
        0.036 * H,
        tr.text,
        (h.x0 + 0.004) * W,
        g.textY[0] * H,
        (h.x1 - 0.008) * W,
        g.textY[1] * H,
      );
    }
    if (tr.type) {
      // Leave the set symbol (right end of the type bar) fully visible
      paintBarText(
        ctx,
        W,
        tr.type,
        (h.x0 + 0.004) * W,
        g.typeY[0] * H,
        (h.x1 - 0.07) * W,
        g.typeY[1] * H,
        "bold ",
      );
    }
    if (tr.name) {
      // Leave the mana cost fully visible
      const x1 = (mana > 0 ? h.x1 - mana * 0.054 - 0.012 : h.x1 - 0.005) * W;
      paintBarText(
        ctx,
        W,
        tr.name,
        (h.x0 + 0.004) * W,
        0.06 * H,
        x1,
        0.14 * H,
        "bold ",
      );
    }
  }
}

// Token / emblem frame (M15 token style): centered name in a rounded bar at
// the top, type bar and text box in the lower third (the art window is much
// taller than on a normal card). On textless (vanilla) tokens there is no
// text box at all and the type bar sits just above the P/T box. Region
// fractions calibrated on Scryfall "large" token scans.
function drawTokenOverlay(bitmap, tr, hasPT, textless = false) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  if (tr.name) {
    paintBarText(
      ctx,
      W,
      tr.name,
      0.085 * W,
      0.05 * H,
      0.915 * W,
      0.104 * H,
      "bold ",
      true,
    );
  }
  if (tr.type) {
    // Type bar (calibrated on the M15 token frame, which the app prefers).
    // Textless (vanilla) tokens have a taller art window, so their type bar
    // sits much lower, just above the P/T box.
    const typeY = textless ? [0.812, 0.878] : [0.678, 0.735];
    paintBarText(
      ctx,
      W,
      tr.type,
      0.075 * W,
      typeY[0] * H,
      0.84 * W,
      typeY[1] * H,
      "bold ",
    );
  }
  if (tr.text && !textless) {
    const tx0 = 0.075 * W,
      ty0 = 0.742 * H,
      tx1 = 0.925 * W;
    if (hasPT) {
      // Shrink above the P/T box, then continue the same fill down the strip
      // left of it so the two read as one panel (P/T stays visible).
      const ty1 = 0.888 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W;
      paintPatch(ctx, tx0 + d, 0.884 * H, 0.77 * W, 0.94 * H - d, boxColor);
    } else {
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, 0.94 * H);
    }
  }

  return canvasJpeg(canvas);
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
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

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
