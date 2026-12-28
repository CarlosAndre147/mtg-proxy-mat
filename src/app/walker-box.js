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
  // The loyalty it starts with, a little lower until 2014.
  loyalty: [0.8, 0.884, 1, 1],
  size: 0.0305,
};
// Until 2014 the box ended a little before, and a text without a cost started with the others.
const OLD_WALKER = { ...WALKER, right: 0.9105, alone: WALKER.beside, loyalty: [0.8, 0.8905, 1, 1] };

// The new groups in the places of the printed ones, or null when a translation came
// back with something missing. The costs are on the card, so what a person wrote goes
// beside them (core/card-parts.js).
function walkerTexts(groups, text, own, printed) {
  const parts = own ? CardParts.read("walker", text, printed) : [];
  if (parts.length === groups.length) return parts.map((part) => WalkerScan.capital(part.text));
  const translated = WalkerScan.groupsOf(CardParts.plain(text));
  if (own) return evened(translated, groups).map((group) => group.text);
  if (translated.length !== groups.length) return null;
  return translated.every((group, i) => !group.cost === !groups[i].cost)
    ? translated.map((group) => group.text)
    : null;
}

// Where things are on this scan, or null for a frame drawn some other way.
function walkerOnScan(bitmap, printed) {
  const { WIDTH, HEIGHT } = WalkerScan,
    small = document.createElement("canvas");
  small.width = WIDTH;
  small.height = HEIGHT;
  const pen = small.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, 0, 0, WIDTH, HEIGHT);
  const found = WalkerScan.find(pen.getImageData(0, 0, WIDTH, HEIGHT).data, printed);
  releaseImage(small);
  return found;
}

// The symbols among light letters, as [x, y, radius] in parts of the card. On dark glass their
// discs are no lighter than it, so they are looked for as they are drawn.
function symbolsOn(ctx, groups, rows) {
  const { WIDTH, HEIGHT } = WalkerScan,
    { SIDE, signsOn } = WalkerGlass,
    drawings = symbolPictures(groups.map((group) => group.text).join(""), SIDE);
  return signsOn(
    WalkerFrame.lightOf(pixelsOf(ctx.canvas, WIDTH, HEIGHT), WIDTH * HEIGHT),
    groups,
    rows.map((ends) => ends.map((value) => value * HEIGHT)),
    Object.fromEntries(Object.entries(drawings).map(([code, data]) => [code, WalkerFrame.lightOf(data, SIDE ** 2)])),
    { dx: 0, dy: 0, sx: 1, sy: 1 },
  ).map(({ x, y, reach }) => [(x + 0.5) / WIDTH, (y + 0.5) / HEIGHT, (reach + 1.5) / WIDTH]);
}

// Takes the abilities off, and gives back what writes others beside their costs.
function clearWalkerText(ctx, { bar, groups, middles, light }, { old, lang }) {
  const { width: W, height: H } = ctx.canvas,
    { left, right, beside, alone, loyalty: shield } = old ? OLD_WALKER : WALKER,
    top = bar[1] + 0.013,
    rows = WalkerScan.rowsOf(groups, middles, top, WALKER.bottom),
    box = {
      // Light letters go closer to the edge of their glass.
      area: [left, bar[1] + (light ? 0.0085 : 0.0065), light ? 0.9285 : right, light ? 0.9145 : old ? 0.9055 : 0.9095],
      size: WALKER.size,
      avoid: [
        // White as the letters, its rim is kept whole.
        light ? [0.796, 0.873, 1, 1] : shield,
        ...middles.map((at) => [0, at - 0.031, WALKER.colon, at + 0.031]),
      ],
    };
  const erased = eraseText(ctx, W, H, box, {
    symbols: !light && groups.some((group) => /\{/.test(group.text)),
    // The art shows through the bands.
    watermark: true,
    ...(light && { light: "sure", discs: symbolsOn(ctx, groups, rows) }),
  });
  return (ctx, texts) => {
    const pen = textPen(ctx, APART, lang);
    const lay = (size) =>
      texts.map((text, i) =>
        CardText.fit(text, "", {
          size,
          leading: LEADING,
          left: (groups[i].cost ? beside : alone) * W,
          // Two full ones still stand apart.
          top: (rows[i][0] + 0.003) * H,
          right: (right - 0.012) * W,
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
      drawLines(ctx, each, pen, () => (groups[i].cost ? beside : alone) * W),
    );
    ctx.restore();
  };
}

/* ---- What an ability costs ---- */

// Where the number is in its shield, whose middle is known, in parts of the card.
const COST = { sets: ["modern"], middle: 0.1025, half: 0.036, cap: 0.0203, fixed: true, sure: 0.82, widths: [0.85, 1.25] },
  UNDER = 0.0105;

// The number printed in each shield, as it is read in app/card-stats.js, or null where it is
// not found for sure. `known` keeps them.
function walkerCosts(canvas, { groups, middles }, known = []) {
  if (known.length) return known;
  const ctx = canvas.getContext("2d", { willReadFrequently: true }),
    { width: W, height: H } = canvas,
    costs = groups.map((group) => group.cost).filter(Boolean);
  costs.forEach((cost, i) => {
    const place = { ...COST, base: middles[i] + UNDER },
      found = costsWritten(cost)
        .map((text) => findStats(ctx, W, H, place, text))
        .reduce((best, one) => (one?.light && !(best?.score >= one.score) ? one : best), null);
    known.push(found && readStats(ctx, W, H, found));
  });
  return known;
}
// A cost in the signs there are figures for. The first cards had a shorter minus.
const costsWritten = (cost) => {
  const text = cost.normalize("NFKC").replace(/\s/g, "").toUpperCase(),
    number = text.replace(/^[^0-9X]/, "");
  return { "+": ["+" + number], "−": ["−" + number, "-" + number] }[CardParts.signOf(cost)] || [number];
};
// Writes the costs that are not as printed.
function paintCosts(ctx, printed, text, found) {
  const own = CardParts.read("walker", text, printed).filter((part) => part.type === "cost"),
    was = CardParts.read("walker", printed, printed).filter((part) => part.type === "cost");
  own.forEach(({ mark }, i) => {
    const number = found[i];
    if (!number || mark === was[i].mark) return;
    paintStats(ctx, number, costsWritten(mark)[number.text.startsWith("-") ? 1 : 0]);
  });
}

// Takes a name or a type line off its bar, and gives back what writes another there. A bar
// that is `clear` says where its line goes and in what colour (app/walker-window.js).
function clearBar(ctx, printed, { top, base, end, cap, start }, clear) {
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
  const erased = clear
    ? { base: clear.base * H, start: clear.start * W, right: (clear.end + 0.02) * W, ink: clear.ink }
    : eraseTitle(ctx, W, H, frame, { mana: 0, printed: [printed] });
  return (ctx, text) => paintTitle(ctx, W, H, frame, text, erased);
}

// The scan without the words that change, with what writes others in their places.
function clearWalker(bitmap, places, { name, type, text }, printed, { print, side, lang, mana, size, walker }) {
  const canvas = document.createElement("canvas"),
    writers = {},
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
    clear = (line) => walker?.again[line] && { ...walker.lines[line], ink: walker.ink },
    [top, bottom] = places.bar,
    { width: W, height: H } = canvas;
  if (name) {
    writers.name = clearBar(ctx, aliasOn(print, side) || printed.name, {
      top: old ? 0.043 : 0.039,
      base: old ? 0.0785 : 0.0745,
      end: mana ? 0.919 - mana * 0.052 : 0.92,
      cap: 0.0258,
      start: sign ? 0.167 : old ? 0.0905 : 0.0845,
    }, clear("name"));
    plaques.push({ turn: 0, text: printed.name, top: old ? 0.0975 : 0.0935, middle: 0.5, room: 0.8 });
  }
  if (type)
    writers.type = clearBar(ctx, printed.type, {
      top: top + 0.004,
      base: top + (old ? 0.038 : 0.0405),
      end: typeLineEnd(ctx, W, 0.925 * W, top * H, bottom * H) / W,
      cap: 0.0225,
      start: old ? 0.102 : 0.0855,
    }, clear("type"));
  if (text) writers.text = clearWalkerText(ctx, places, { old, lang });
  return { canvas, writers, plaques };
}

// The whole face on a canvas, with the places for a small plate as paintWords gives
// them, or null when the text has no place of its own on this scan. `printed` has the
// words on it, and what `words` does not have stays. `memo` as in paintWords.
function paintWalker(bitmap, words, printed, about) {
  const { print, side = 0, mana = 0, own = false, memo, finish, walker, costs, probe } = about,
    find = () => walkerOnScan(bitmap, printed.text) || walker?.places,
    places = memo ? memo.get("places", find) : find(),
    texts = places && walkerTexts(places.groups, words.text ?? printed.text, own, printed.text);
  if (!texts) return null;
  // Another cost leaves the abilities as they were printed.
  const written = own && words.text !== undefined,
    reworded = written && String(texts) !== String(walkerTexts(places.groups, printed.text, own, printed.text));
  const changed = {
      name: !!words.name && (own || !aliasOn(print, side)),
      type: !!words.type,
      text: !own || reworded,
    },
    key = JSON.stringify(changed),
    clear = () => {
      const bare = clearWalker(bitmap, places, changed, printed, { ...about, side, mana });
      finish?.(bare.canvas);
      return bare;
    },
    bare = memo ? memo.get(key, clear) : clear(),
    canvas = memo ? turnedCanvas(bare.canvas, 0, bare.canvas.width, bare.canvas.height) : bare.canvas,
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  bare.writers.name?.(ctx, words.name);
  bare.writers.type?.(ctx, words.type);
  bare.writers.text?.(ctx, texts);
  const numbers = own && (probe || written) ? walkerCosts(bare.canvas, places, costs) : [];
  if (written) paintCosts(ctx, printed.text, words.text, numbers);
  return { canvas, plaques: words.plate === false ? [] : bare.plaques, costs: numbers.map(Boolean) };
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
