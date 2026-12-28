"use strict";

/* ------------------------------------------------------------
 * The window of the planeswalkers (core/walker-frame.js, core/walker-glass.js, and
 * core/walker-open.js for those without a border): loads the clean pictures of their frame,
 * finds it on the scan and takes the art out of it.
 * ---------------------------------------------------------- */

// Below this the frame is drawn some other way, or the scan is of something else.
const WALKER_SURE = 0.62,
  // The art goes over a part of it on the ones without a border.
  WALKER_OPEN_SURE = 0.56;
// The letters of the font of the names. In any other a line would not look as printed.
const WALKER_LETTERS = /^[\u0020-\u024f\u2010-\u2027]*$/;

const colourPicture = async (name, rows) =>
  loadDisplayImage(`/img/molds/${name}.webp`).then((image) => {
    const data = pixelsOf(image, WalkerScan.WIDTH, rows);
    releaseImage(image);
    return data;
  });

// The shapes of the frame on a card without a border.
const openShapes = async (kind) => {
  const [shape, feet] = await Promise.all([
    moldLayer(`walker-open-${kind}`),
    loadDisplayImage("/img/molds/walker-open-feet.png").then((image) => {
      const data = pixelsOf(image, WalkerScan.WIDTH, 1000);
      releaseImage(image);
      return Uint8Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]);
    }),
  ]);
  return { shape, feet };
};

// The clean frame of a card of these colours in one of its two shapes, with what goes with it.
async function walkerFrame(kind, colours, compleated, open, side = "") {
  const { rows } = WalkerFrame.KINDS[kind],
    [mask, glass, gold, parts, shapes, veins, ...pictures] = await Promise.all([
      moldLayer(`walker-${kind}`),
      moldLayer(`glass-walker-${kind}${side}`),
      moldLayer(`gold-walker-${kind}`),
      moldLayer(kind === "old" ? "walker-parts-old" : "walker-parts"),
      open && openShapes(kind),
      compleated && colourPicture("walker-tall-veins", rows),
      ...colours.map((colour) => colourPicture(`walker-${kind}-${colour}`, rows)),
    ]);
  return {
    kind,
    layers: { mask: shapes ? WalkerOpen.maskOf(shapes) : mask, glass, parts, ...shapes },
    picture: WalkerFrame.compose(
      Object.fromEntries(colours.map((colour, i) => [colour, pictures[i]])),
      colours,
      gold,
      veins && Uint8Array.from({ length: veins.length / 4 }, (_, i) => veins[i * 4]),
      kind,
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

// The same line drawn, to tell the letters of a scan from what covers them: how much of each
// pixel is ink, on a strip 50 high with the feet of the letters on row 34.
function lettersDrawn(text, start, cap) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  [canvas.width, canvas.height] = [672, 50];
  const { squeeze } = titleLine(ctx, text, cap * 936, Infinity);
  ctx.setTransform(squeeze, 0, 0, 1, start * 672, 34);
  ctx.fillText(text, 0, 0);
  const { data } = ctx.getImageData(0, 0, 672, 50);
  releaseImage(canvas);
  return Uint8Array.from({ length: 672 * 50 }, (_, i) => data[i * 4 + 3]);
}

// The symbols of a text as they are drawn on the card, in pictures of `size` pixels.
async function walkerSymbols(text, size, tap) {
  await preloadSymbols([{ text }], tap);
  return symbolPictures(text, size, tap);
}
function symbolPictures(text, size, tap) {
  const found = {},
    canvas = document.createElement("canvas"),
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
    open = WalkerMolds.isOpen(print),
    old = print.frame === "2003",
    colours = WalkerFrame.coloursOf(print, side),
    dotted = !!side && !mana.length && !!(face.color_indicator || face.colors)?.length,
    pixels = pixelsOf(scan, WalkerScan.WIDTH, WalkerScan.HEIGHT),
    [frames, symbols, drawings] = await Promise.all([
      Promise.all(
        (old
          ? [["old", false, print.layout === "transform" ? (side ? "-back" : "-front") : ""]]
          : [["short"], ["tall"], ...(/^Compleated\b/.test(english) ? [["tall", true]] : [])]
        ).map(([kind, compleated, turned]) => walkerFrame(kind, colours, compleated, open, turned)),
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
  const { kind, layers, place } = best,
    picture = old ? WalkerFrame.toned(pixels, best.picture, kind, layers, place) : best.picture,
    faded = print.image_status === "lowres";
  // The thin strokes of these writings do not come out of the glass of a small scan, nor any
  // letter out of the one of 2003, that hides less of the art.
  if (place.score < (open ? WALKER_OPEN_SURE : WALKER_SURE) || (faded && (old || source.marks.dense))) return null;
  const box = WalkerGlass.readBox(pixels, english, kind, layers, place, {
    flagged: print.layout === "modal_dfc",
    sided: print.layout === "transform",
    bare: old && !!side,
    faded,
    symbols: Object.fromEntries(
      Object.entries(symbols).map(([code, data]) => [code, WalkerFrame.lightOf(data, WalkerGlass.SIDE ** 2)]),
    ),
  });
  if (!box) return null;
  const signs = WalkerFrame.signsAt(pixels, place, print.layout, kind),
    { words, title, type: lower } = WalkerFrame.KINDS[kind],
    starts = { name: signs.left ? words.sign : words.name, type: dotted ? words.dot : words.type },
    canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d"),
    line = type || source.about.type,
    said = {
      name: lettersAt(ctx, name, starts.name, 0.0258),
      type: { ...lettersAt(ctx, line, starts.type, 0.0225), tall: !WALKER_LETTERS.test(type || "") },
      mana,
      drawings,
      signs,
      dotted,
      hidden: WalkerMolds.hiddenOn(print, side),
      outline: best.picture,
    };
  releaseImage(canvas);
  if (open) {
    said.name.drawn = lettersDrawn(name, starts.name, 0.0258);
    said.type.drawn = lettersDrawn(line, starts.type, 0.0225);
    said.starts = { name: starts.name * WalkerScan.WIDTH, type: starts.type * WalkerScan.WIDTH };
  }
  const cover = open
    ? WalkerOpen.read(pixels, picture, kind, layers, place, box, colours, said)
    : WalkerFrame.coverOf(pixels, picture, kind, layers, place, { ...said, shields: box.shields });
  if (!cover) return null;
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
    area: open
      ? [0, 0, 1, 1]
      : old
        ? [column(50), row(91), column(621), row(855)]
        : [column(41), row(90), column(631), row(868)],
    walker: {
      kind,
      picture,
      layers,
      place,
      box,
      cover,
      open,
      soft: open && WalkerOpen.softOf(cover),
      again,
      words: { name, type },
      // For the words that are written on it, in parts of the card.
      places: {
        bar: [row(bar), row(bar + (old ? 46 : 50))],
        groups: box.groups,
        middles: box.shields.map((middle) => under(box.place, middle)),
      },
      lines: {
        name: { base: row(title.base), start: column(starts.name * WIDTH), end: cover.rooms.name / WIDTH },
        type: { base: row(bar + lower.base), start: column(starts.type * WIDTH), end: cover.rooms.type / WIDTH },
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
// The same window for these words: on a frame without a border a name or a type of the person's
// own goes on a clean bar too, as there may be some of the art between the printed letters.
function walkerFor(walker, own = {}) {
  if (!walker?.open) return walker;
  const again = { name: walker.again.name || !!own.name, type: walker.again.type || !!own.type };
  return { ...walker, again, cover: { ...walker.cover, again }, bars: JSON.stringify(again) };
}
// A copy of the scan with the frame whole.
function mendWalker(scan, { picture, kind, place, cover, open }) {
  const { width: W, height: H } = scan,
    canvas = turnedCanvas(scan, 0, W, H),
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    image = ctx.getImageData(0, 0, W, H);
  if (open) WalkerOpen.mend(image.data, W, H, cover);
  else WalkerFrame.mend(image.data, W, H, picture, kind, place, cover);
  ctx.putImageData(image, 0, 0);
  return canvas;
}
// The last one made is kept with the scan.
function mendedOf(known, walker) {
  if (known.mended && known.bars !== walker.bars) {
    releaseImage(known.mended);
    known.mended = null;
  }
  known.bars = walker.bars;
  return (known.mended ??= mendWalker(known.scan, walker));
}
// Opens the window on it. `bare` when its abilities are not there any more.
function cutWalker(ctx, { layers, place, box, cover, open }, bare) {
  const { width: W, height: H } = ctx.canvas,
    image = ctx.getImageData(0, 0, W, H);
  if (open) WalkerOpen.cut(image.data, W, H, cover, bare);
  else WalkerGlass.cut(image.data, W, H, layers, place, box, bare);
  ctx.putImageData(image, 0, 0);
}
// What is behind the bars of a frame without a border shows through them, but out of focus.
function paintBehindBars(ctx, bars, picture) {
  const { width: W, height: H } = ctx.canvas,
    small = document.createElement("canvas"),
    pen = small.getContext("2d");
  for (const [left, top, right, bottom] of bars) {
    const [x, y, w, h] = [left * W, top * H, (right - left) * W, (bottom - top) * H],
      // Some of what is around it, so that its sides are like the rest.
      more = 0.02 * W,
      size = [w + 2 * more, h + 2 * more],
      step = W / 48;
    [small.width, small.height] = size.map((side) => Math.max(1, Math.round(side / step)));
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, x - more, y - more, ...size, 0, 0, small.width, small.height);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 0.021 * W);
    ctx.clip();
    ctx.drawImage(small, x - more, y - more, ...size);
    ctx.restore();
  }
  releaseImage(small);
}
