"use strict";

/* ------------------------------------------------------------
 * The window of the planeswalkers (core/walker-frame.js, core/walker-glass.js): loads the
 * clean pictures of their frame, finds it on the scan and takes the art out of it.
 * ---------------------------------------------------------- */

// Below this the frame is drawn some other way, or the scan is of something else.
const WALKER_SURE = 0.62;
// The letters of the font of the names. In any other a line would not look as printed.
const WALKER_LETTERS = /^[\u0020-\u024f\u2010-\u2027]*$/;

const colourPicture = async (name, rows) =>
  loadDisplayImage(`/img/molds/${name}.webp`).then((image) => {
    const data = pixelsOf(image, WalkerScan.WIDTH, rows);
    releaseImage(image);
    return data;
  });

// The clean frame of a card of these colours in one of its two shapes, with what goes with it.
async function walkerFrame(kind, colours, compleated) {
  const { rows } = WalkerFrame.KINDS[kind],
    [mask, glass, gold, parts, veins, ...pictures] = await Promise.all([
      moldLayer(`walker-${kind}`),
      moldLayer(`glass-walker-${kind}`),
      moldLayer(`gold-walker-${kind}`),
      moldLayer("walker-parts"),
      compleated && colourPicture("walker-tall-veins", rows),
      ...colours.map((colour) => colourPicture(`walker-${kind}-${colour}`, rows)),
    ]);
  return {
    kind,
    layers: { mask, glass, parts },
    picture: WalkerFrame.compose(
      Object.fromEntries(colours.map((colour, i) => [colour, pictures[i]])),
      colours,
      gold,
      veins && Uint8Array.from({ length: veins.length / 4 }, (_, i) => veins[i * 4]),
    ),
  };
}

// Where the letters of one line are, on a card of 672 x 936: the column it ends at, and the
// ones of the letters that go below the line. `start` and `cap` are fractions of the card.
function lettersAt(ctx, text, start, cap) {
  const line = titleLine(ctx, text, cap * 936, Infinity),
    from = start * 672,
    // Printed a little wider or narrower than this font.
    at = (count) => ctx.measureText(text.slice(0, count)).width * line.squeeze;
  return {
    end: from + line.width,
    tails: [...text.matchAll(/[gjpqyJQ,;]/g)].map(({ index }) => [
      from + at(index) * 0.97 - 2,
      from + at(index + 1) * 1.03 + 2,
    ]),
  };
}

// The symbols of a text as they are drawn on the card, in pictures of `size` pixels.
async function walkerSymbols(text, size, tap) {
  const found = {};
  await preloadSymbols([{ text }], tap);
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = canvas.height = size;
  ctx.imageSmoothingQuality = "high";
  for (const code of new Set(WalkerFrame.symbolsIn(text))) {
    const picture = symbolFor(code, tap);
    if (!picture) continue;
    ctx.fillStyle = "#cac5c0";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(picture, 0, 0, size, size);
    found[code] = ctx.getImageData(0, 0, size, size).data;
  }
  releaseImage(canvas);
  return found;
}

// The frame of a planeswalker as it is on this scan, as moldOnScan gives the others, with in
// `walker` what it takes to open its window. Null when it cannot be done well.
async function walkerOnFrame(scan, entry, print, side) {
  const face = print.card_faces?.[side] || print,
    source = printedTextOf(entry, side),
    english = face.oracle_text || print.oracle_text || "",
    cost = face.mana_cost ?? (side ? "" : print.mana_cost) ?? "",
    mana = WalkerFrame.symbolsIn(cost),
    name = source.alias || source.name,
    translated = printNeedsOverlay(asSide(entry, side)) && entry.overlayTexts?.[side]?.type,
    type = translated || WalkerMolds.typeOn(print, side, source.about.type),
    dotted = !!side && !mana.length && !!(face.color_indicator || face.colors)?.length,
    pixels = pixelsOf(scan, WalkerScan.WIDTH, WalkerScan.HEIGHT),
    [frames, symbols, drawings] = await Promise.all([
      Promise.all(
        [["short"], ["tall"], ...(/^Compleated\b/.test(english) ? [["tall", true]] : [])].map(([kind, compleated]) =>
          walkerFrame(kind, WalkerFrame.coloursOf(print, side), compleated),
        ),
      ),
      walkerSymbols(english, WalkerGlass.SIDE, source.tap),
      walkerSymbols(cost, WalkerFrame.DRAWN),
      readyFont(name + (type || "")),
    ]);
  let best = null;
  for (const frame of frames) {
    const place = WalkerFrame.find(pixels, frame.picture, frame.kind, frame.layers);
    if (!(best?.place.score >= place.score)) best = { ...frame, place };
  }
  const { kind, layers, picture, place } = best,
    faded = print.image_status === "lowres";
  // The thin strokes of these writings do not come out of the glass of a small scan.
  if (place.score < WALKER_SURE || (faded && source.marks.dense)) return null;
  const box = WalkerGlass.readBox(pixels, english, kind, layers, place, {
    flagged: print.layout === "modal_dfc",
    sided: print.layout === "transform",
    faded,
    symbols: Object.fromEntries(
      Object.entries(symbols).map(([code, data]) => [code, WalkerFrame.lightOf(data, WalkerGlass.SIDE ** 2)]),
    ),
  });
  if (!box) return null;
  const signs = WalkerFrame.signsAt(pixels, place, print.layout),
    starts = { name: signs.left ? 0.167 : 0.0845, type: dotted ? 0.1225 : 0.0855 },
    canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d"),
    cover = WalkerFrame.coverOf(pixels, picture, kind, layers, place, {
      name: lettersAt(ctx, name, starts.name, 0.0258),
      type: {
        ...lettersAt(ctx, type || source.about.type, starts.type, 0.0225),
        tall: !WALKER_LETTERS.test(type || ""),
      },
      mana,
      drawings,
      signs,
      dotted,
      shields: box.shields,
    });
  releaseImage(canvas);
  // What was hidden is written again, when it is known and in letters like the printed ones.
  const { again } = cover;
  if ((again.name && !WALKER_LETTERS.test(name)) || (again.type && !(type && WALKER_LETTERS.test(type)))) return null;
  const { WIDTH, HEIGHT, KINDS } = { ...WalkerScan, ...WalkerFrame },
    { bar } = KINDS[kind],
    row = (y) => (y * place.sy + place.dy) / HEIGHT,
    column = (x) => (x * place.sx + place.dx) / WIDTH,
    under = ({ dy, sy }, y) => (y * sy + dy) / HEIGHT;
  return {
    name: WalkerMolds.NAME,
    mold: {},
    place,
    area: [column(41), row(90), column(631), row(868)],
    walker: {
      kind,
      picture,
      layers,
      place,
      box,
      cover,
      again,
      words: { name, type },
      // For the words that are written on it, in parts of the card.
      places: {
        bar: [row(bar), row(bar + 50)],
        groups: box.groups,
        middles: box.shields.map((middle) => under(box.place, middle)),
      },
      lines: {
        name: { base: row(69.7), start: column(starts.name * WIDTH), end: cover.rooms.name / WIDTH },
        type: { base: row(bar + 37), start: column(starts.type * WIDTH), end: cover.rooms.type / WIDTH },
      },
      ink: `rgb(${cover.ink.join(" ")})`,
    },
  };
}

// The words an open window needs besides those of the person, as part of them was under the art.
function wordsAgain({ again, words }, own = {}) {
  return {
    ...own,
    ...(again.name && !own.name && { name: words.name }),
    ...(again.type && { type: words.type }),
  };
}
// A copy of the scan with the frame whole.
function mendWalker(scan, { picture, kind, place, cover }) {
  const { width: W, height: H } = scan,
    canvas = turnedCanvas(scan, 0, W, H),
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    image = ctx.getImageData(0, 0, W, H);
  WalkerFrame.mend(image.data, W, H, picture, kind, place, cover);
  ctx.putImageData(image, 0, 0);
  return canvas;
}
// Opens the window on it. `bare` when its abilities are not there any more.
function cutWalker(ctx, { layers, place, box }, bare) {
  const { width: W, height: H } = ctx.canvas,
    image = ctx.getImageData(0, 0, W, H);
  WalkerGlass.cut(image.data, W, H, layers, place, box, bare);
  ctx.putImageData(image, 0, 0);
}
