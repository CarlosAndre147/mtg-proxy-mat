"use strict";

/* ------------------------------------------------------------
 * Cards with the person's own picture and name.
 *
 * The photos stay in this browser, in a database of their own: they never go
 * into the account or a link, and leave it only inside a deck file the person
 * downloads. What the deck keeps is which photo it is and how it was placed
 * (core/custom-art.js); without the photo the card shows its printed art.
 * ---------------------------------------------------------- */

const TITLE_FONT = '"Card Title", Overpass, sans-serif',
  letterFont = (size, lettering) =>
    lettering ? `${lettering.weight} ${size}px "${lettering.family}", ${TITLE_FONT}` : `700 ${size}px ${TITLE_FONT}`;

// One line of the title font with capitals `cap` pixels high, squeezed a
// little before it gets smaller when the name is long.
// `lettering` is for the editions with letters of their own (core/card-lettering.js), as
// `wide` as they are printed.
function titleLine(ctx, text, cap, room, lettering) {
  const { wide = 1 } = lettering || {},
    font = (size) => letterFont(size, lettering);
  // Any spacing at all keeps "Th" from being drawn as a single letter.
  ctx.letterSpacing = "0.1px";
  ctx.font = font(100);
  const height = ctx.measureText("H").actualBoundingBoxAscent || 66;
  let size = (cap / height) * 100;
  ctx.font = font(size);
  let width = ctx.measureText(text).width * wide,
    squeeze = Math.min(1, room / width);
  if (squeeze < 0.86) {
    size *= squeeze / 0.86;
    squeeze = 0.86;
    ctx.font = font(size);
    width = ctx.measureText(text).width * wide;
  }
  return { size, squeeze: squeeze * wide, width: width * squeeze };
}

// The pieces of a text with the size of each, for capitals of two sizes.
function capitalPieces(text, small) {
  if (!small) return [[text, 1]];
  return (text.match(/\p{Ll}+|\P{Ll}+/gu) || []).map((piece) =>
    /^\p{Ll}/u.test(piece) ? [piece.toUpperCase(), small] : [piece, 1],
  );
}
// One line with capitals `cap` pixels high, no longer than `room`, whose small letters
// are capitals too when `small` says how large. Drawn from its left end.
function capitalsLine(ctx, text, { small, cap, room, font = `700 SIZEpx ${TITLE_FONT}` }) {
  const use = (size) => {
    ctx.letterSpacing = "0.1px";
    ctx.font = font.replace("SIZE", size);
  };
  use(100);
  const size = (cap / (ctx.measureText("H").actualBoundingBoxAscent || 66)) * 100,
    pieces = capitalPieces(text, small).map(([letters, scale]) => {
      use(size * scale);
      return { letters, scale, width: ctx.measureText(letters).width };
    }),
    width = pieces.reduce((sum, piece) => sum + piece.width, 0),
    fit = Math.min(1, room / width);
  return {
    width: width * fit,
    draw(x, y) {
      ctx.textBaseline = "alphabetic";
      for (const { letters, scale, width: wide } of pieces) {
        use(size * scale * fit);
        ctx.fillText(letters, x, y);
        x += wide * fit;
      }
    },
  };
}

// The frame as it is on this scan, or null when its lines are not there: an
// edition drawn some other way, which only takes a picture of the whole card.
function frameOnScan(canvas, frame) {
  const { WIDTH, HEIGHT } = CardScan,
    small = document.createElement("canvas");
  small.width = WIDTH;
  small.height = HEIGHT;
  const pen = small.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
  const { art, sure } = CardScan.findWindow(
    pen.getImageData(0, 0, WIDTH, HEIGHT).data,
    frame,
  );
  releaseImage(small);
  if (!sure) return null;
  // What hangs from the window goes along with it.
  const down = art[1] - frame.art[1],
    across = (art[0] + art[2] - frame.art[0] - frame.art[2]) / 2,
    [left, top, right, bottom] = frame.title;
  return {
    ...frame,
    art,
    title: [left + across, top + down, right + across, bottom + down],
    text: frame.text + across,
    base: frame.base + down,
    plaque: frame.plaque + down,
  };
}

// The windows of a card with two halves as they are on this scan, or null when it has none
// (core/half-windows.js). `turned` for a scan that lies on its side.
function halvesOnScan(canvas, print, turned) {
  if (!HalfWindows.of(print).length) return null;
  const { WIDTH, HEIGHT } = CardScan,
    upright = turned ? turnedCanvas(canvas, 270, HEIGHT, WIDTH) : turnedCanvas(canvas, 0, WIDTH, HEIGHT),
    { data } = upright.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT);
  releaseImage(upright);
  return HalfWindows.find(data, print);
}
// Opens a window in the frame, but for what the frame has over it.
function clearWindow(ctx, { art: [left, top, right, bottom], keep }) {
  const { width: W, height: H } = ctx.canvas;
  ctx.save();
  if (keep) {
    const around = new Path2D();
    around.rect(0, 0, W, H);
    keep.forEach(([x, y], i) => around[i ? "lineTo" : "moveTo"](x * W, y * H));
    ctx.clip(around, "evenodd");
  }
  ctx.clearRect(left * W, top * H, (right - left) * W, (bottom - top) * H);
  ctx.restore();
}
// Takes the old art out from behind the glass of a Room, under each window of `areas`.
function clearGlass(ctx, areas, layers) {
  const { width: W, height: H } = ctx.canvas,
    scan = ctx.getImageData(0, 0, W, H);
  for (const { glass } of areas) HalfWindows.clearGlass(scan.data, W, H, layers, glass);
  ctx.putImageData(scan, 0, 0);
}

// Clears the title bar. Gives back where the name stood and its colour.
function eraseTitle(ctx, W, H, frame, { mana, printed = [], tall = false, gold = false }) {
  const [left, top, right, bottom] = frame.title,
    // The strip goes down to the window, for the tails of g, y and p.
    x = Math.round(left * W),
    y = Math.round(top * H),
    w = Math.round(right * W) - x,
    h = Math.round((Math.min(frame.art[1], bottom + 0.016) - 0.001) * H) - y,
    cap = frame.cap * H,
    [insideLeft, insideRight] = frame.inside || [frame.art[0], frame.art[2]],
    strip = ctx.getImageData(x, y, w, h),
    area = {
      cap,
      // Rounded apart, the bar could end a row below the strip.
      bottom: Math.min(h, Math.round((bottom - top) * H)),
      inside: [
        Math.max(0, Math.round((insideLeft - 0.012) * W) - x),
        Math.min(w, Math.round((insideRight + 0.012) * W) - x),
      ],
    };
  // The costs end where the bar does. The letters of the printed name
  // say how far it goes.
  const costs = (mana ? right - 0.005 - mana * 0.052 - 0.012 : right - 0.006) * W - x,
    text = frame.text * W - x,
    length = printed.length
      ? Math.max(
          ...printed.map((name) => titleLine(ctx, name, cap, Infinity).width),
        ) *
          frame.wide *
          1.07 +
        cap * 0.25
      : Infinity;
  const options = {
    bar: [0, area.bottom],
    inside: area.inside,
    text,
    slack: (frame.slack || 0.0075) * W,
    above: /[À-ÖØ-Þ]/.test(printed.join("")) ? 1.5 : 1.32,
    cap,
    base: frame.base * H - y,
    reach: (frame.bevel ? 0.008 : 0.0055) * H,
    room: costs,
    length,
    tall,
    light: !!frame.shadow,
    gold: gold && !!frame.shadow,
  };
  let found = CardScan.findName(strip.data, w, h, options);
  // Much shorter than the name: its letters have some of the colour of the bar.
  if (length < Infinity && found.right - found.left < length * 0.6)
    found = CardScan.findName(strip.data, w, h, { ...options, plain: true });
  const { base, left: first } = found,
    ink = CardScan.inkColor(strip.data, found.mask, found.shades, !!frame.shadow);
  CardScan.erase(strip.data, w, h, found, Math.round((W / 480) * found.soft), area);
  ctx.putImageData(strip, x, y);
  return {
    strip,
    x,
    y,
    base: y + base,
    // The old frames were not always printed in the same place.
    start: x + (frame.shadow && first !== null ? first : text),
    right: x + costs,
    ink: `rgb(${ink.join(" ")})`,
    // From the first letter to the last, in pixels.
    from: first === null ? null : x + first,
    to: first === null ? null : x + found.right,
  };
}
function paintTitle(ctx, W, H, frame, text, { base, start, right, ink }) {
  const name = CardLettering.inLetters(text, frame.lettering),
    line = titleLine(ctx, name, frame.cap * H, right - 0.02 * W - start, frame.lettering);
  ctx.save();
  ctx.translate(start, base);
  ctx.scale(line.squeeze, 1);
  ctx.textBaseline = "alphabetic";
  if (frame.shadow) {
    ctx.fillStyle = "rgb(0 0 0 / 0.85)";
    ctx.fillText(name, frame.shadow * W, Math.abs(frame.shadow) * W);
  }
  if (frame.outline) {
    ctx.lineJoin = "round";
    ctx.lineWidth = frame.outline.width * 2;
    ctx.strokeStyle = frame.outline.ink;
    ctx.strokeText(name, 0, 0);
  }
  ctx.fillStyle = frame.ink || ink;
  ctx.fillText(name, 0, 0);
  ctx.restore();
}

// What the person wrote on each face of one image: { name, text, flavor } with only
// what is not as printed. The other half has its own.
function ownWords(entry, index, side) {
  const words = [];
  CardPlaces.facesOn(entry.english, index).forEach((face, place) => {
    const part = place ? side.second : side;
    if (!part) return;
    const source = printedTextOf(entry, face),
      said = textOn(part, source);
    words[face] = {
      ...(part.name && part.name !== source.name && {
        name: part.name,
        ...(part.plate === false && { plate: false }),
      }),
      ...(part.lettering && { lettering: part.lettering }),
      // The flavor text is on the card once, with the first face.
      ...(said && { text: said.rules, flavor: place ? "" : said.flavor }),
    };
  });
  return words;
}
// Those words on the scan, for the cards where a window, a bar and a box are not all
// there is: { canvas, plaques }, or null when it is drawn in a way that is not known.
function writeWords(scan, words, { entry, index, size, memo, finish, walker, costs, probe }) {
  const print = printOn(entry, index),
    card = entry.english,
    faces = card.card_faces?.length ? card.card_faces : [card],
    sources = faces.map((_, face) => printedTextOf(entry, face)),
    about = { print, side: index, lang: sources[index]?.lang || entry.lang, own: true, size, memo, finish, costs, probe },
    lying = !!entry.rotated;
  if (/^199/.test(print.frame)) return null;
  if (/\bPlaneswalker\b/.test(faces[index]?.type_line || ""))
    return paintWalker(
      scan,
      words[index] || {},
      { name: sources[index].name, type: faces[index].type_line, text: sources[index].rules },
      { ...about, walker, mana: (faces[index].mana_cost || "").match(/{[^}]+}/g)?.length || 0 },
    );
  return paintWords(lying ? turnedCanvas(scan, 270, size[1], size[0]) : scan, {
    ...about,
    card,
    lying,
    texts: words,
    printed: sources.map((source) => ({ name: source.name, text: source.rules })),
  });
}

/* ---- Frames whose window is not a rectangle (core/card-molds.js) ---- */

const moldLayers = new Map();
// One of the pictures of a mold, as the light of each pixel.
function moldLayer(name) {
  if (!moldLayers.has(name))
    moldLayers.set(
      name,
      loadDisplayImage(`/img/molds/${name}.png`)
        .then((image) => {
          const data = pixelsOf(image, CardMold.WIDTH, CardMold.HEIGHT);
          return Uint8Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]);
        })
        .catch((error) => {
          moldLayers.delete(name);
          throw error;
        }),
    );
  return moldLayers.get(name);
}
// Where the lines of some frames are (core/molds-full-art.js), all in one file.
let moldGuides = null;
const readGuides = () =>
  (moldGuides ||= fetch("/img/molds/guides.json")
    .then((response) => {
      if (!response.ok) throw new Error(`Guides of the frames: ${response.status}`);
      return response.json();
    })
    .catch((error) => {
      moldGuides = null;
      throw error;
    }));
async function loadMold(name) {
  const mold = CardMolds.MOLDS[name],
    [mask, glass, shade, drawn, panes, guides] = await Promise.all([
      moldLayer(name),
      mold.glass && moldLayer(`glass-${mold.glass}`),
      mold.shade && moldLayer(`shade-${mold.shade}`),
      mold.drawn && moldLayer(`drawn-${mold.drawn}`),
      mold.panes && moldLayer(`panes-${mold.panes}`),
      mold.guides && readGuides(),
    ]);
  return { ...mold, mask, glass, shade, drawn, panes, guides: guides?.[mold.guides] };
}
function pixelsOf(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  releaseImage(canvas);
  return data;
}
// The mold that fits this scan and where it lies on it, or null when none does.
async function moldOnScan(scan, entry, print, side) {
  const names = CardMolds.of(print, side);
  if (!names.length) return null;
  if (names[0] === WalkerMolds.NAME) return walkerOnFrame(scan, entry, print, side);
  const molds = await Promise.all(
      names.map(async (name) => ({ name, mold: await loadMold(name) })),
    ),
    pixels = pixelsOf(scan, CardMold.WIDTH, CardMold.HEIGHT),
    look = CardMold.edgesOf(pixels);
  let best = null;
  for (const { name, mold } of molds) {
    const place = CardMold.find(look, mold, print);
    if (!CardMold.fits(place, mold, look)) continue;
    if (!(best?.place.score >= place.score)) best = { name, mold, place };
    if (mold.first) break;
  }
  if (!best) return null;
  const borderless = best.name.startsWith("borderless"),
    covered = borderless && CardMold.isTitleCovered(pixels, best.place),
    title = covered && (await cleanTitle(entry, print, side, best, pixels));
  return { ...best, covered, title, area: CardMold.areaOf(best.mold, best.place) };
}
// Takes the old art out of the scan. `bare` when its text box has no words left.
function cutMold(ctx, { mold, place, walker }, { print, face, bare, glass }) {
  if (walker) return cutWalker(ctx, walker, bare);
  const { width: W, height: H } = ctx.canvas,
    { title } = CardMolds.signsOn(print, face),
    scan = ctx.getImageData(0, 0, W, H);
  CardMold.cut(scan.data, W, H, mold, place, {
    shapes: [...CardMolds.shapesOn(print, face), ...CardMolds.setsOn(print)],
    signs: bare ? { title } : CardMolds.signsOn(print, face),
    glassOf: { title: glass },
  });
  ctx.putImageData(scan, 0, 0);
}

// The card with a hole where the picture goes, and the new name on it. Kept
// apart from the picture so that dragging only has to draw that again. The
// canvas takes along the windows the pictures have to fill, in `areas`, and where the first
// of them is in `area`. `holes` says which ones have a picture.
function paintFrame(
  scan,
  side,
  { entry, print, face = 0, turned = false, original, english, mana, holes, source, known = {}, probe = false },
) {
  const canvas = document.createElement("canvas");
  // Twice what Scryfall serves, so that the new letters come out sharp.
  canvas.width = turned ? 1872 : 1344;
  canvas.height = turned ? 1344 : 1872;
  const setAreas = (areas) => Object.assign(canvas, { areas, area: areas[0]?.art || null });
  if (side.fit === "card" || !scan) {
    const area = CustomArt.windowOf(side, print, face);
    setAreas(area ? [{ art: area }] : []);
    return canvas;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true }),
    { width: W, height: H } = canvas;
  // The scan at this size, where things are on it, and its title bar without the name
  // are the slow part: `known` keeps them for the next time.
  known.scan ??= turnedCanvas(scan, 0, W, H);
  if (known.frame === undefined) {
    const frame = CustomArt.frameOf(print, face);
    known.frame = frame && frameOnScan(known.scan, frame);
    known.halves = halvesOnScan(known.scan, print, turned);
  }
  const { frame, mold, halves } = known,
    // Whether the words can be written with the measures of the frame.
    measured = frame && !frame.own,
    box = CustomArt.boxOf(print, face),
    size = turned ? [H, W] : [W, H],
    // Without a window there is only the scan to go by, and the other half of a card
    // is never where the first one is.
    rest = ownWords(entry, face, side).map((words, i) => {
      if (i !== face || !measured) return words;
      const { name, plate, text, ...others } = words;
      return box ? {} : { ...others, ...(text !== undefined && { text }) };
    }),
    // On a frame made whole the bars that lost their letters are already clear.
    walkerOn = (from) => mold?.walker && (from === scan ? { ...mold.walker, again: {} } : walkerFor(mold.walker, rest[face])),
    write = (words, kept, from = scan) =>
      writeWords(from, words, { entry, index: face, size, walker: walkerOn(from), costs: (known.costs ??= []), ...kept });
  const areas = halves || [frame?.art || mold?.area].filter(Boolean).map((art) => ({ art, soft: !frame && mold?.walker?.soft })),
    // One picture for both halves opens the two windows.
    whole = side.fit === "both" && HalfWindows.across(areas),
    opened = whole ? areas.map(() => holes[0]) : holes,
    [hole] = opened,
    open = areas.filter((_, i) => opened[i]),
    panes = open.filter(({ glass }) => glass);
  setAreas(whole ? [whole] : areas);
  // Whether there is a place for the words, tried with the printed ones.
  if (probe) canvas.writes = known.writes ??= placesOnScan(write, { entry, print, face, frame: measured, box });
  // The old art goes before the new words are written, so that they stay whole. What
  // is left of the scan is kept as well, apart for each thing taken from it.
  const cut = hole && !frame && mold,
    // Half hidden, the printed name is written again on the clean bar.
    walker = walkerFor(cut?.walker, rest[face]),
    again = (cut?.title?.glass || walker?.again.name) && !rest[face]?.name,
    base = walker
      ? mendedOf(known, walker)
      : cut?.title
        ? (known.mended ??= withTitle(known.scan, cut.title))
        : known.scan,
    signs = { print, face, turned, probe, known },
    numbers = { entry, print, face, probe, known },
    own = cut && hasOwnArtist(side, print, face) && (side.artist ? "signed" : "unsigned"),
    kept = {
      memo: ((known.bares ??= {})[cut ? "cut " + own + (walker?.bars || "") : panes.length ? "glass " + opened : "whole"] ??= bareScans()),
      finish(bare, glass = cut?.title?.glass) {
        if (!cut && !panes.length) return;
        const ctx = bare.getContext("2d", { willReadFrequently: true });
        if (panes.length) return clearGlass(ctx, panes, known.glass);
        if (own) takeCredit(ctx, W, H, print, face, side.artist, (known.credits ??= {}));
        cutMold(ctx, mold, { print, face, bare: rest[face]?.text !== undefined, glass });
      },
    },
    texts = walker
      ? rest.with(face, wordsAgain(walker, rest[face]))
      : again
        ? rest.with(face, { ...rest[face], name: aliasOn(print, face) || original })
        : rest,
    worded = texts.some((words) => words && Object.keys(words).length),
    mark = worded && JSON.stringify([cut && own, !!cut, walker?.bars, panes.length && opened, texts]);
  if (worded && known.rest?.mark !== mark) {
    releaseImage(known.rest?.canvas);
    known.rest = { mark, ...write(texts, kept, base === known.scan ? scan : base) };
  }
  const { plaques = [], canvas: written } = (worded && known.rest) || {},
    plain = () => {
      const canvas = turnedCanvas(base, 0, W, H);
      kept.finish(canvas, null);
      return { canvas };
    };
  ctx.drawImage(written || (cut || panes.length ? kept.memo.get("plain", plain).canvas : known.scan), 0, 0);
  const signed = cut ? signCut(canvas, side, { ...signs, own }) : signFrame(canvas, side, signs);
  canvas.written = !!written || signed;
  if (!cut) for (const area of open) clearWindow(ctx, area);
  if (!measured) {
    // The plate of a card sold under another name goes with the art, and comes back.
    const alias = cut && !side.name && aliasOn(print, face) && (print.card_faces?.[face] || print).name,
      plates = alias ? [{ turn: 0, text: alias, top: walker ? (walker.kind === "old" ? 0.0975 : 0.0935) : 0.11, middle: 0.5, room: 0.8 }] : again ? [] : plaques;
    paintNamePlates(ctx, plates, turned, source?.lang, mold?.mold.plate && {
      row: (mold.mold.plate + mold.place.dy) / CardMold.HEIGHT,
      plain: mold.covered,
    });
    return numberFrame(canvas, side, numbers);
  }
  if (side.name && side.name !== original) {
    if (known.bar) ctx.putImageData(known.bar.strip, known.bar.x, known.bar.y);
    else
      known.bar = eraseTitle(ctx, W, H, frame, {
        mana,
        // Scryfall shows the English card for the old ones it has no scan of,
        // and does not always know the name of the others.
        printed:
          print.lang === "en"
            ? [aliasOn(print, face) || original]
            : print.printed_name || print.card_faces?.[face]?.printed_name
              ? [original, english]
              : [],
        // Chinese and Japanese names fill the bar, with their reading above.
        tall: /^(ja|zh)/.test(print.lang),
        gold: (print.card_faces?.[face]?.colors || print.colors)?.length > 1,
      });
    paintTitle(ctx, W, H, frame, side.name, known.bar);
    const { middle, room, top } = { middle: 0.5, room: 0.8, top: frame.plaque, ...frame.plate };
    if (side.plate !== false)
      paintNamePlate(
        ctx,
        canvas,
        H,
        frame.shadow
          ? { top: top * H, mid: middle * W, room: (frame.art[2] - frame.art[0]) * W, window: frame.art[1] * H }
          : { top: top * H, mid: middle * W, room: room * W },
        original,
        source?.lang,
      );
  }
  paintNamePlates(ctx, plaques, turned, source?.lang);
  const words = source && textOn(side, source);
  if (box && words) {
    // The box is where the window is on this scan.
    const at = CustomArt.frameOf(print, face).art,
      placed = moveBox(
        box,
        (frame.art[0] + frame.art[2] - at[0] - at[2]) / 2,
        frame.art[1] - at[1],
      );
    if (known.box) ctx.putImageData(known.box.strip, known.box.x, known.box.y);
    else known.box = eraseText(ctx, W, H, placed, source.marks);
    paintText(ctx, W, H, placed, {
      ...words,
      like: (source.rules + source.flavor).length,
      frame,
      erased: known.box,
      tap: source.tap,
      lang: source.lang,
    });
  }
  return numberFrame(canvas, side, numbers);
}
// The pictures in their windows, on a canvas of any size, with the frame over them:
// `photo` as `side` says, and `other` in the window of the other half.
function paintFace(ctx, frame, photo, side, other = null) {
  const { width: W, height: H } = ctx.canvas,
    pictures = [
      [photo, side],
      [other, side.second],
    ];
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, W, H);
  for (const [i, area] of frame.areas.entries())
    if (pictures[i]?.[0]) {
      paintPicture(ctx, area, ...pictures[i]);
      if (area.soft) paintBehindBars(ctx, area.soft, ctx.canvas);
    }
  ctx.drawImage(frame, 0, 0, W, H);
}
function paintPicture(ctx, { art, fill = art, turn }, photo, place) {
  const { width: W, height: H } = ctx.canvas,
    [left, top, right, bottom] = fill,
    size = [(right - left) * W, (bottom - top) * H],
    [width, height] = turn ? size.reverse() : size,
    part = CustomArt.crop(photo, { width, height }, place);
  ctx.save();
  if (turn) {
    // To the side the second half of an aftermath card is read from.
    ctx.translate(right * W, top * H);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(photo, part.x, part.y, part.w, part.h, 0, 0, width, height);
  } else ctx.drawImage(photo, part.x, part.y, part.w, part.h, left * W, top * H, width, height);
  ctx.restore();
}

/* ---- Putting it on the card ---- */

// The name printed on one side of the card, the one the small plate shows.
function nameOnSide(entry, side, full = entry.printedName || entry.name) {
  const names = full.split(" // ");
  if (names.length === 2 && entry.english?.card_faces?.length === 2)
    return names[side] || names[0];
  return full;
}
const readyFont = (text) =>
  document.fonts.load(`700 40px ${TITLE_FONT}`, text).catch(() => {});
// Those of the edition, for `text` and for what is printed.
const readyLetters = (print, text) =>
  Promise.all(
    CardLettering.of(print).flatMap((lettering) => [
      document.fonts.load(letterFont(40, lettering), CardLettering.inLetters(text, lettering)).catch(() => {}),
      lettering.text && document.fonts.load(`40px "${lettering.text.family}"`, text + text.toUpperCase()).catch(() => {}),
    ]),
  );
// The credit is in the font of the names, and on the old frames in the one of the text.
const readyCredit = (artists) =>
  Promise.all([
    readyFont(artists.toUpperCase() + artists),
    document.fonts.load('40px "Card Text"', `Illus. ©${artists}`).catch(() => {}),
  ]);
// The font of the text and the mana symbols on it.
const readyText = ({ rules, flavor }, { tap, lang }) =>
  Promise.all([
    preloadSymbols([{ text: rules + flavor }], tap),
    ...["", "italic "].map((style) =>
      document.fonts.load(`${style}40px ${textFont(lang)}`, rules + flavor || "a").catch(() => {}),
    ),
  ]);

// The last card changed: while a name is typed only the name is drawn again.
let lastScan = null;
async function scanFor(url, native, print) {
  if (lastScan?.url === url && lastScan.print === print) return lastScan;
  const image = await (native ? loadFaceImage(url) : loadDisplayImage(url));
  if (lastScan) {
    const { rest, bares = {}, scan, mended, mold } = lastScan.known;
    for (const old of [lastScan.image, rest?.canvas, scan, mended, mold?.title?.image]) releaseImage(old);
    for (const each of Object.values(bares)) each.clear();
  }
  return (lastScan = { url, print, image, known: {} });
}

// The frame of one side, ready to go over a picture. One at a time: they all work on
// the last scan, and the next one lets go of it.
const oneFrame = createLimiter(1);
const sideFrame = (...of) => oneFrame(() => makeSideFrame(...of));
async function makeSideFrame(entry, faces, native, index, side, holes, probe = false) {
  // One for each window; a single one goes for the first.
  holes = [].concat(holes);
  const [hole] = holes,
    print = printOn(entry, index),
    printed = print.card_faces?.[index] || print,
    original = nameOnSide(entry, index);
  const source = printedTextOf(entry, index);
  if (side.fit !== "card") {
    const words = ownWords(entry, index, side).filter(Boolean),
      names = words.map((each) => each.name || "").join(""),
      [rules, flavor] = ["text", "flavor"].map((key) => words.map((each) => each[key] || "").join("\n"));
    if (names) {
      const printed = nameOnSide(entry, 0) + nameOnSide(entry, 1);
      await Promise.all([
        readyFont(names + printed),
        readyLetters(print, names + printed),
        document.fonts.load(`italic 40px ${textFont(source.lang)}`, printed).catch(() => {}),
      ]);
    }
    if (probe) await readyLetters(print, original);
    if (probe || hasOwnArtist(side, print, index)) await readyCredit(artistOf(print, index) + (side.artist || ""));
    if (words.some((each) => each.text !== undefined)) await readyLetters(print, rules + flavor);
    if (probe || words.some((each) => each.text !== undefined)) await readyText({ rules: rules + source.rules, flavor }, source);
  }
  // A picture of the whole card needs no scan underneath.
  const scan =
    side.fit === "card"
      ? null
      : await scanFor(faces[index], native, printed);
  if (scan && scan.known.mold === undefined)
    scan.known.mold = CustomArt.frameOf(print, index) || entry.rotated ? null : await moldOnScan(scan.image, entry, print, index);
  if (hole && scan?.known.mold) {
    // The names that go back on a bar cleared of the art.
    const names = original + (aliasOn(print, index) || "") + printed.name;
    await Promise.all([
      readyFont(names),
      document.fonts.load(`italic 40px ${textFont(source.lang)}`, names).catch(() => {}),
    ]);
  }
  if (scan && holes.some(Boolean) && HalfWindows.hasGlass(print))
    scan.known.glass ??= await Promise.all(["glass-room", "shade-room", "words-room"].map(moldLayer));
  return paintFrame(scan?.image, side, {
    entry,
    probe,
    print,
    face: index,
    turned: !!entry.rotated,
    original,
    english: nameOnSide(entry, index, entry.english?.name || entry.name),
    holes,
    known: scan?.known,
    source,
    mana: (printed.mana_cost ?? print.mana_cost ?? "").match(/{[^}]+}/g)?.length || 0,
  });
}

// Where words can be written on this scan: for the name of the card, and for the rules
// and the flavor text of each face on it, or false for the other half.
function placesOnScan(write, { entry, print, face, frame, box }) {
  const card = entry.english,
    faces = CardPlaces.facesOn(card, face),
    sources = (card.card_faces?.length ? card.card_faces : [card]).map((_, i) => printedTextOf(entry, i)),
    walker = /\bPlaneswalker\b/.test(sources[face]?.about.type || ""),
    fields = walker
      ? [{ text: true, flavor: false }]
      : CardPlaces.fieldsOf(card, print, face, sources.map((source) => source.rules)),
    all = frame && box && faces.length === 1,
    tried =
      !all &&
      fields &&
      write(faces.reduce((words, i) => Object.assign(words, { [i]: { name: sources[i].name } }), []), { probe: true });
  return faces.map((_, i) => {
    const simple = !i && frame;
    if (!simple && !tried) return null;
    return {
      ...(simple && box ? { text: true, flavor: true } : tried && !tried.lost ? fields[i] : { text: false, flavor: false }),
      ...(tried?.lettered && { lettering: true }),
      ...(tried?.costs && { costs: tried.costs }),
    };
  });
}

// Puts the person's picture and name over the printed faces. `plainFaces`
// keeps those, to go back to and to save in the account; `customArtState` says
// why a picture does not show: it is in another browser, or this edition has
// no window for it.
async function applyCustomArt(entry, faces) {
  entry.plainFaces = entry.plainNative = entry.customArtState = undefined;
  if (!entry.customArt) return faces;
  entry.customArt = CustomArt.clean(entry.customArt);
  if (!entry.customArt) return faces;
  const painted = [];
  let state;
  for (const [index, side] of entry.customArt.entries()) {
    if (!side || !faces[index]) continue;
    const print = printOn(entry, index);
    const photo = await ArtPhotos.bitmap(side.photo),
      other = await ArtPhotos.bitmap(side.second?.photo);
    if ((side.photo && !photo) || (side.second?.photo && !other)) state = "missing";
    if (
      !photo &&
      !other &&
      !hasOwnArtist(side, print, index) &&
      !ownStats(entry, index, side).some(Boolean) &&
      !ownWords(entry, index, side).some((words) => words && Object.keys(words).length)
    )
      continue;
    const frame = await sideFrame(
        entry,
        faces,
        entry.nativeFaces,
        index,
        side,
        [!!photo, !!other],
      ),
      canvas = document.createElement("canvas");
    // An edition drawn some other way, seen only on the scan.
    const [first, second] = frame.areas;
    if ((photo && !first) || (other && !second) || (!first && !frame.written)) state = "unfit";
    if (!frame.area && !frame.written) {
      releaseImage(frame);
      continue;
    }
    canvas.width = frame.width;
    canvas.height = frame.height;
    paintFace(canvas.getContext("2d"), frame, photo, side, other);
    releaseImage(frame);
    painted[index] = canvasJpeg(canvas);
  }
  entry.customArtState = state;
  entry.plainFaces = faces;
  entry.plainNative = !!entry.nativeFaces;
  if (!painted.some(Boolean)) return faces;
  const result = [];
  for (const [index, url] of faces.entries()) {
    if (painted[index] || !entry.nativeFaces) result.push(painted[index] || url);
    else {
      // The PDF takes the faces of a card all the same way.
      const scan = await loadFaceImage(url);
      try {
        result.push(bitmapToDataUrl(scan));
      } finally {
        releaseImage(scan);
      }
    }
  }
  entry.nativeFaces = false;
  return result;
}

/* ---- Decks that come back without the painted faces ---- */

const CustomArtDecks = (() => {
  const waiting = new Map(),
    painting = createLimiter(2);
  const pending = (card) => card.customArt && !card.plainFaces;

  async function paint(card) {
    const turn = takeCardTurn(card);
    try {
      const draft = { ...card };
      draft.faces = await applyCustomArt(draft, card.faces);
      if (!turn.isCurrent()) return;
      for (const key of [
        "customArt",
        "customArtState",
        "faces",
        "plainFaces",
        "plainNative",
        "nativeFaces",
      ])
        if (draft[key] === undefined) delete card[key];
        else card[key] = draft[key];
    } finally {
      turn.end();
    }
    updateCardTile(card);
  }
  // Paints what is missing in these decks, a card at a time.
  function settle(decks) {
    for (const card of decks.flatMap((deck) => deck.cards || []))
      if (pending(card) && !waiting.has(card))
        waiting.set(
          card,
          painting(() => paint(card))
            .catch((error) => console.warn(`No picture on ${card.name}:`, error))
            .finally(() => waiting.delete(card)),
        );
  }
  // Resolves when all of them are painted; null when there is nothing to wait for.
  const settled = () => (waiting.size ? Promise.all(waiting.values()) : null);

  /* A deck file carries the pictures inside: the person downloads it and
   * hands it over, and whoever opens it has the same cards. */
  const usedBy = (decks) => [
    ...new Set(
      decks.flatMap((deck) =>
        deck.cards.flatMap((card) => CustomArt.photosOf(card.customArt)),
      ),
    ),
  ];
  // The pictures that anything saved here still points to, in any version of
  // any deck. The list of editions of a card is large and has none.
  function photosWithin(value, found = new Set()) {
    if (!value || typeof value !== "object") return found;
    if (/^[0-9a-f]{40}$/.test(value.photo)) found.add(value.photo);
    for (const [key, inner] of Object.entries(value))
      if (key !== "prints") photosWithin(inner, found);
    return found;
  }
  async function tidy(decks) {
    const inUse = photosWithin(decks);
    for (const store of ["state", "decks", "history"])
      await ProxyStorage.each(store, (row) => photosWithin(row, inUse));
    await ArtPhotos.prune(inUse);
  }
  // Once a day, when there is nothing else to do.
  function tidySoon(decks) {
    const DAY = 86400000,
      KEY = "proxy-photos-tidied";
    let last;
    try {
      last = Number(localStorage.getItem(KEY)) || 0;
    } catch {
      return; // nothing is kept in this browser
    }
    if (Date.now() - last < DAY) return;
    (window.requestIdleCallback || setTimeout)(() =>
      tidy(decks)
        .then(() => localStorage.setItem(KEY, String(Date.now())))
        .catch((error) => console.warn("Pictures not tidied:", error)),
    );
  }

  const toDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  async function pack(data, decks) {
    const photos = {};
    for (const id of usedBy(decks)) {
      const blob = await ArtPhotos.get(id);
      if (blob) photos[id] = await toDataUrl(blob);
    }
    return {
      ...data,
      decks: data.decks.map((deck, d) => ({
        ...deck,
        cards: deck.cards.map((card, c) => {
          const art = CustomArt.clean(decks[d].cards[c].customArt);
          return art ? { ...card, customArt: art } : card;
        }),
      })),
      ...(Object.keys(photos).length ? { photos } : {}),
    };
  }
  // What a file says of the pictures of each card, checked: `sides` follows
  // the decks and cards of the file.
  function unpack(file) {
    const photos = new Map(
      Object.entries(file?.photos || {}).filter(
        ([id, url]) =>
          /^[0-9a-f]{40}$/.test(id) &&
          typeof url === "string" &&
          url.length < 12e6 &&
          /^data:image\/(webp|jpeg|png);base64,/.test(url),
      ),
    );
    const sides = (file?.decks || []).map((deck) =>
      (deck?.cards || []).map((card) => CustomArt.clean(card?.customArt)),
    );
    return { photos, sides };
  }
  // Keeps the pictures of a file. They are named after what is in them, so one
  // that does not match its name is left out.
  async function keepPhotos(photos) {
    for (const [id, url] of photos) {
      const blob = await (await fetch(url)).blob();
      const image = await createImageBitmap(blob).catch(() => null);
      if (!image) continue;
      releaseImage(image);
      const kept = await ArtPhotos.store(blob);
      if (kept !== id) console.warn("A picture of the file was changed", id);
    }
  }
  return { settle, settled, usedBy, tidySoon, pack, unpack, keepPhotos };
})();
