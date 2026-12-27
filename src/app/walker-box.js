"use strict";

/* ------------------------------------------------------------
 * The translated text of a planeswalker, over its scan. Each ability goes
 * next to its cost, on the bands and the art that are there: only the printed
 * letters are taken out (core/walker-scan.js says where everything is).
 * ---------------------------------------------------------- */

// Fractions of the card.
const WALKER = {
  left: 0.13,
  right: 0.921,
  // The colon stays with its cost, and what an ability does comes after it.
  colon: 0.1735,
  beside: 0.181,
  // Where a text without a cost starts.
  alone: 0.1385,
  bottom: 0.903,
  // The loyalty it starts with, and a little lower until 2014.
  loyalty: [0.8, 0.884, 1, 1],
  oldLoyalty: [0.8, 0.8905, 1, 1],
  size: 0.0305,
};

// The new groups in the places of the printed ones, or null when a translation came
// back with something missing. The costs are on the card, so what a person wrote goes
// beside them in order.
function walkerTexts(groups, text, own) {
  const translated = WalkerScan.groupsOf(text);
  if (own) return evened(translated, groups).map((group) => group.text);
  if (translated.length !== groups.length) return null;
  return translated.every((group, i) => !group.cost === !groups[i].cost)
    ? translated.map((group) => group.text)
    : null;
}

// Where things are on this scan, or null for a frame drawn some other way.
function walkerOnScan(bitmap, printed, text, own) {
  const { WIDTH, HEIGHT } = WalkerScan,
    small = document.createElement("canvas");
  small.width = WIDTH;
  small.height = HEIGHT;
  const pen = small.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, 0, 0, WIDTH, HEIGHT);
  const found = WalkerScan.find(pen.getImageData(0, 0, WIDTH, HEIGHT).data, printed);
  releaseImage(small);
  const texts = found && walkerTexts(found.groups, text, own);
  return texts && { ...found, texts };
}

function paintWalkerText(ctx, { bar, groups, middles, texts }, { old, lang }) {
  const { width: W, height: H } = ctx.canvas,
    top = bar[1] + 0.013,
    rows = WalkerScan.rowsOf(groups, middles, top, WALKER.bottom),
    shield = old ? WALKER.oldLoyalty : WALKER.loyalty,
    box = {
      area: [WALKER.left, bar[1] + 0.0065, WALKER.right, old ? 0.907 : 0.9095],
      size: WALKER.size,
      avoid: [
        shield,
        ...middles.map((at) => [0, at - 0.031, WALKER.colon, at + 0.031]),
      ],
    };
  const erased = eraseText(ctx, W, H, box, {
      symbols: groups.some((group) => /\{/.test(group.text)),
      // The art shows through the bands.
      watermark: true,
    }),
    pen = textPen(ctx, APART, lang);
  const lay = (size) =>
    texts.map((text, i) =>
      CardText.fit(text, "", {
        size,
        leading: LEADING,
        left: (groups[i].cost ? WALKER.beside : WALKER.alone) * W,
        // Two full ones still stand apart.
        top: (rows[i][0] + 0.003) * H,
        right: (WALKER.right - 0.012) * W,
        bottom: (rows[i][1] - 0.003) * H,
        avoid: [[shield[0] * W, shield[1] * H, W, H]],
        measure: pen.measure,
      }),
    );
  // All of them in the size of the one that needs the smallest.
  const size = Math.min(...lay((WALKER.size * H) / LEADING).map((laid) => laid.size)),
    laid = lay(size * 1.0001);
  ctx.save();
  ctx.fillStyle = erased.ink;
  laid.forEach((each, i) =>
    drawLines(ctx, each, pen, () => (groups[i].cost ? WALKER.beside : WALKER.alone) * W),
  );
  ctx.restore();
}

// A name or a type line in place of the printed one, on the bar as it is.
function paintBar(ctx, text, printed, { top, base, end, cap, start }) {
  const { width: W, height: H } = ctx.canvas,
    bottom = top + 0.0475,
    frame = {
      title: [start - 0.012, top, end, bottom],
      art: [0, bottom + 0.001, 1, 1],
      text: start,
      cap,
      wide: 1.01,
      base,
    };
  paintTitle(ctx, W, H, frame, text, eraseTitle(ctx, W, H, frame, { mana: 0, printed: [printed] }));
}

// The whole face on a canvas, with the places for a small plate as paintWords gives
// them, or null when the text has no place of its own on this scan. `printed` has the
// words on it, and what `words` does not have stays.
function paintWalker(bitmap, words, printed, { print, side = 0, lang, mana = 0, own = false, size }) {
  const places = walkerOnScan(bitmap, printed.text, words.text ?? printed.text, own);
  if (!places) return null;
  const canvas = document.createElement("canvas"),
    plaques = [];
  // Letters are taken out better from a large scan.
  canvas.width = size?.[0] || Math.max(1344, bitmap.width);
  canvas.height = size?.[1] || Math.round((canvas.width * bitmap.height) / bitmap.width);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  // Until 2014 the bars stood a little further in.
  const old = print.frame === "2003",
    // The sign of a card with two sides.
    sign = CustomArt.hasIcon(print, side),
    [top, bottom] = places.bar,
    { width: W, height: H } = canvas;
  const alias = aliasOn(print, side);
  if (words.name && (own || !alias)) {
    paintBar(ctx, words.name, alias || printed.name, {
      top: old ? 0.043 : 0.039,
      base: old ? 0.0785 : 0.0745,
      end: mana ? 0.919 - mana * 0.052 : 0.92,
      cap: 0.0258,
      start: sign ? 0.167 : old ? 0.0905 : 0.0845,
    });
    plaques.push({ turn: 0, text: printed.name, top: old ? 0.0975 : 0.0935, middle: 0.5, room: 0.71 });
  }
  if (words.type)
    paintBar(ctx, words.type, printed.type, {
      top: top + 0.004,
      base: top + (old ? 0.038 : 0.0405),
      end: typeLineEnd(ctx, W, 0.925 * W, top * H, bottom * H) / W,
      cap: 0.0225,
      start: old ? 0.102 : 0.0855,
    });
  if (!own || words.text !== undefined) paintWalkerText(ctx, places, { old, lang });
  return { canvas, plaques };
}
function drawWalkerOverlay(bitmap, words, mana, english, about) {
  const painted = paintWalker(
    bitmap,
    words,
    { name: english.name, type: english.type_line, text: english.oracle_text },
    { ...about, mana },
  );
  return painted && canvasJpeg(painted.canvas);
}
