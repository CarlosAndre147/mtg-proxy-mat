"use strict";

/* ------------------------------------------------------------
 * The power and toughness of a card, or the loyalty of a planeswalker, written again.
 * The printed number is found by drawing it in the figures cards are printed in
 * (core/number-shapes.js) and looking for it. Only its own ink is taken away, so that
 * the box it is in, with its texture and its border, stays as printed.
 * ---------------------------------------------------------- */

// Where the frames have it, as fractions of the upright card: the `middle` of the number
// or its `right` end, the line it stands on and how tall it is. `half` is how much room
// there is to each side of the middle. The figures of the old frames are light over a
// shadow, that falls so many capitals to the right and down, and how alike they are to
// the drawing depends on the texture they are printed on: `sure` is the least of it.
const BOXED = { base: 0.931, cap: 0.0256, half: 0.0655, sure: 0.87 },
  STATS_PLACES = {
    2015: { ...BOXED, sets: ["modern"], middle: 0.8605 },
    2003: { ...BOXED, sets: ["classic", "late"], middle: 0.837, sure: 0.8 },
    future: { ...BOXED, sets: ["classic", "late"], middle: 0.8395 },
    1997: { sets: ["old", "first"], right: 0.9105, base: 0.934, cap: 0.0288, shadow: [0.107, 0.098], sure: 0.66 },
    1993: { sets: ["first", "old"], right: 0.918, base: 0.933, cap: 0.026, shadow: [0.083, 0.083], sure: 0.66 },
  },
  // The shield of a planeswalker and the star of a battle, that lies down.
  LOYALTY = { middle: 0.8755, half: 0.044 },
  DEFENSE = { middle: 0.939, base: 0.94, half: 0.0225 },
  // Beside the type line of each half, and the first of the boxes of a card that levels up.
  FLIP = [
    { middle: 0.8705, base: 0.2888, cap: 0.0235, half: 0.05 },
    { middle: 0.869, base: 0.3175, cap: 0.0235, half: 0.05 },
  ],
  LEVELER = { middle: 0.8395, base: 0.7 },
  // In the last bar of a spacecraft, as high as what it says there is long.
  SPACECRAFT = { middle: 0.8705, base: 0.8805, cap: 0.0217, down: 18 },
  // Some editions have the box elsewhere. There it takes more to be sure.
  BOXED_SETS = ["modern", "classic", "late"],
  SURE_ELSEWHERE = 0.92;

function statsPlace(print, face, kind) {
  const usual = STATS_PLACES[print.frame] || STATS_PLACES[2015],
    { layout } = print,
    type = print.card_faces?.[face]?.type_line || print.type_line || "",
    own =
      kind === "defense"
        ? DEFENSE
        : usual.shadow
          ? null
          : kind === "loyalty"
            ? LOYALTY
            : layout === "leveler"
              ? LEVELER
              : /\bSpacecraft\b/.test(type) && SPACECRAFT,
    place = { ...usual, ...(layout === "flip" ? FLIP[face] : own) };
  // The two stars of the frame of today: its own time first.
  if (place.sets[0] === "modern")
    place.sets = print.released_at >= "2024-08" ? ["recent", "modern"] : ["modern", "recent"];
  // Some of these have figures of their own, not unlike the usual ones.
  if (CardLettering.of(print).length) Object.assign(place, { sure: 0.95, widths: [0.95, 1.05] });
  place.fixed = place.shadow ? false : /^(flip|leveler)$/.test(layout) || kind === "defense";
  return place;
}

/* ---- Drawing a number ---- */

const figurePaths = new Map();
const pathOfFigure = (outline) => {
  if (!figurePaths.has(outline)) figurePaths.set(outline, new Path2D(outline));
  return figurePaths.get(outline);
};
// How a number goes in the figures of a `set`: how long it is in capitals, and how to draw
// it from the start of its ink.
function numberLine(text, set) {
  const found = NumberShapes.layout(text, set);
  return (
    found && {
      width: found.width,
      draw(ctx) {
        ctx.scale(1 / NumberShapes.UNITS, 1 / NumberShapes.UNITS);
        for (const { x, path } of found.line) {
          ctx.save();
          ctx.translate(x * NumberShapes.UNITS, 0);
          ctx.fill(pathOfFigure(path), "evenodd");
          ctx.restore();
        }
      },
    }
  );
}
// Draws a number whose ink starts at `x`, with figures `cap` high and `wide` times as wide
// as usual.
function drawNumber(ctx, text, { set, x, base, cap, wide = 1 }) {
  ctx.save();
  ctx.translate(x, base);
  ctx.scale(cap * wide, cap);
  numberLine(text, set).draw(ctx);
  ctx.restore();
}

/* ---- Finding the printed one ---- */

// The points of a number that LetterMatch looks for, kept as they are always the same.
const numberPoints = new Map();
function pointsOfNumber(text, set, shadow) {
  const key = `${set} ${text} ${shadow}`;
  if (!numberPoints.has(key)) {
    const cap = 60,
      { width: natural } = numberLine(text, set),
      width = Math.ceil((natural + 2) * cap),
      height = cap * 3,
      place = { set, x: cap, base: cap * 2, cap },
      [letters, under] = [0, cap * 0.13].map((by) => numberOver({ x: -by, y: -by, w: width, h: height }, text, place)),
      // With a shadow what is beside a letter only counts where the shadow falls: to the
      // other side there can be a ground as light as the letters.
      ink = Float32Array.from(letters, (value, i) => (shadow && value < 128 && under[i] < 128 ? 0.3 : value / 255));
    numberPoints.set(key, {
      points: LetterMatch.pointsOf({ ink, width, height, left: cap, right: cap + natural * cap, base: cap * 2, cap }),
      natural,
    });
  }
  return numberPoints.get(key);
}

// The light of a part of the card, `scale` times as large.
function lightsOn(ctx, { x, y, w, h }, scale = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(ctx.canvas, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const { width, height } = canvas,
    { data } = pen.getImageData(0, 0, width, height),
    lum = Float32Array.from({ length: width * height }, (_, i) =>
      lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]),
    );
  releaseImage(canvas);
  return { lum, width, height };
}

// Looks for the printed number. Null when it is not there for sure.
function findStats(ctx, W, H, place, text) {
  const { sets, middle, right, base, cap, shadow, fixed, down = 12, widths = [0.85, 1.18] } = place;
  if (!NumberShapes.layout(text, "modern")) return null;
  // The scan is looked at in the size Scryfall serves it.
  const tall = 936,
    scale = tall / Math.max(W, H),
    high = cap * tall,
    top = Math.max(0, Math.round(base * H - (high * 2.5 + 66) / scale)),
    { lum, width, height } = lightsOn(
      ctx,
      { x: 0, y: top, w: W, h: Math.min(H - top, Math.round((high * 4 + 132) / scale)) },
      scale,
    );
  let best = null;
  const look = (set, across, down, sure) => {
    const { points, natural } = pointsOfNumber(text, set, !!shadow),
      length = natural * high,
      found = LetterMatch.find(lum, width, height, points, {
        x: middle ? middle * W * scale - length / 2 : right * W * scale - length,
        base: (base * H - top) * scale,
        cap: high,
        length,
        across,
        down,
        sizes: [0.9, 1, 1.1],
        widths: [0.94, 1.06],
      }),
      wide = found.length / natural / found.cap,
      score = Math.abs(found.score);
    if (score < sure || wide < widths[0] || wide > widths[1] || (shadow && found.score < 0)) return;
    // The thin figures fall on the heavy ones as well as their own do.
    if (score > (best ? Math.abs(best.score) + (shadow ? 0.05 : 0) : 0)) best = { ...found, set, natural, points };
  };
  for (const set of sets) if (!best || shadow || Math.abs(best.score) < 0.94) look(set, 16, down, place.sure);
  if (!best && !fixed)
    for (const set of shadow ? sets : BOXED_SETS)
      look(set, shadow ? 40 : 70, shadow ? 30 : 60, Math.max(SURE_ELSEWHERE, place.sure));
  if (!best) return null;
  // Closer, on the scan at the size it is painted.
  const { natural, points } = best,
    near = { x: best.x / scale, base: best.base / scale + top, cap: best.cap / scale, length: best.length / scale },
    margin = near.cap * 0.7,
    area = {
      x: Math.round(near.x - margin),
      y: Math.round(near.base - near.cap - margin),
      w: Math.round(near.length + margin * 2),
      h: Math.round(near.cap + margin * 2),
    },
    close = lightsOn(ctx, area),
    // How long it is says how large it is better than how tall.
    closer = [near.cap, (near.length / natural) * 0.99]
      .map((cap) =>
        LetterMatch.find(close.lum, close.width, close.height, points, {
          ...near,
          x: near.x - area.x,
          base: near.base - area.y,
          cap,
          across: 3,
          down: 3,
          sizes: [1],
          widths: [1],
        }),
      )
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];
  return {
    text,
    set: best.set,
    score: best.score,
    light: best.score > 0,
    x: closer.x + area.x,
    base: closer.base + area.y,
    cap: closer.cap,
    wide: closer.length / natural / closer.cap,
    length: closer.length,
    place,
  };
}

/* ---- Taking it away ---- */

// Which pixels of a strip of the card a number covers, from 0 to 255.
function numberOver({ x, y, w, h }, text, found) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = w;
  canvas.height = h;
  drawNumber(ctx, text, { ...found, x: found.x - x, base: found.base - y });
  const { data } = ctx.getImageData(0, 0, w, h);
  releaseImage(canvas);
  return Uint8Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]);
}
const shifted = (mask, w, h, across, down) =>
  mask.map((_, i) => {
    const x = (i % w) - across,
      y = Math.floor(i / w) - down;
    return x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0;
  });

// The shadow light figures were printed with, as how far it falls and its colour, or null.
// Where the ground is too dark to see it, the old frames have the `usual` one.
function shadowOf(data, lum, w, h, letters, { cap, place: { shadow: usual } }) {
  const step = cap * 0.045,
    near = CardScan.widen(letters, w, h, Math.round(cap * 0.2)),
    rim = CardScan.widen(letters, w, h, 1),
    ring = Array.from(lum.keys()).filter((i) => near[i] && !rim[i]),
    count = ring.length,
    mean = ring.reduce((sum, i) => sum + lum[i], 0) / count,
    spread = Math.sqrt(ring.reduce((sum, i) => sum + (lum[i] - mean) ** 2, 0) / count) || 1;
  let best = { score: 0 };
  for (let down = 1; down <= 4; down++)
    for (let across = -4; across <= 4; across++) {
      const [dx, dy] = [across * step, down * step].map(Math.round),
        under = ring.filter((i) => letters[i - dy * w - dx]);
      if (under.length < count * 0.05) continue;
      const dark = under.reduce((sum, i) => sum + lum[i], 0) / under.length,
        rest = (mean * count - dark * under.length) / (count - under.length),
        share = under.length / count,
        score = ((rest - dark) * Math.sqrt(share * (1 - share))) / spread;
      if (score > best.score) best = { score, dx, dy, under, deep: rest - dark };
    }
  if (best.score < 0.4 || best.deep < 12) {
    if (!usual) return null;
    const [dx, dy] = usual.map((by) => Math.round(by * cap));
    best = { dx, dy, under: ring.filter((i) => letters[i - dy * w - dx]) };
  }
  const darkest = best.under.sort((a, b) => lum[a] - lum[b]).slice(0, Math.ceil(best.under.length / 2));
  return { dx: best.dx, dy: best.dy, ink: `rgb(${colourOf(data, darkest).join(" ")})` };
}

// Gives what was filled in the grain of what is around it: that of the closest pixel as
// far to the other side of the edge of the hole. `rows` are those of the figures, where
// there is no line of the box.
function fillGrain(data, w, h, hole, by, rows) {
  const count = w * h,
    // Running sums, of the pixels that are not in the hole.
    sums = [0, 1, 2, 3].map(() => new Float64Array((w + 1) * (h + 1))),
    grain = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const to = i + w + 2 + Math.floor(i / w);
    for (let c = 0; c < 4; c++)
      sums[c][to] =
        (hole[i] ? 0 : c < 3 ? data[i * 4 + c] : 1) + sums[c][to - 1] + sums[c][to - w - 1] - sums[c][to - w - 2];
  }
  for (let i = 0; i < count; i++) {
    if (hole[i]) continue;
    const x = i % w,
      y = (i - x) / w,
      [left, right] = [Math.max(0, x - by), Math.min(w, x + by + 1)],
      [above, below] = [Math.max(0, y - by), Math.min(h, y + by + 1)].map((row) => row * (w + 1)),
      within = (sum) => sum[below + right] - sum[above + right] - sum[below + left] + sum[above + left],
      share = within(sums[3]);
    for (let c = 0; c < 3; c++) grain[i * 3 + c] = data[i * 4 + c] - within(sums[c]) / share;
  }
  const near = CardScan.widen(hole, w, h, by * 2),
    sizes = [];
  for (let i = rows[0] * w; i < rows[1] * w; i++) if (near[i] && !hole[i]) sizes.push(Math.abs(grain[i * 3 + 1]));
  // What stands out more is a line of the frame, not its grain.
  const most = middleOf(sizes) * 3,
    steps = [-1, 1, -w, w];
  for (let i = 0; i < count; i++) {
    if (!hole[i]) continue;
    const x = i % w,
      y = (i - x) / w,
      room = [x, w - 1 - x, y - rows[0], rows[1] - 1 - y];
    let from = -1,
      least = Infinity;
    steps.forEach((step, side) => {
      let far = 1;
      while (far <= room[side] && far < least && hole[i + step * far]) far++;
      // Right beside the figures there is still something of them.
      const other = far * 2 + 1;
      if (far >= least || other > room[side] || hole[i + step * other]) return;
      if (Math.abs(grain[(i + step * other) * 3 + 1]) > most) return;
      least = far;
      from = i + step * other;
    });
    if (from >= 0) for (let c = 0; c < 3; c++) data[i * 4 + c] += grain[from * 3 + c];
  }
}

// How far a longer number can go on the row of the printed one, from `start` to `end`: up
// to where the ground stops being what it is around the figures.
function roomOf(ctx, W, { x, length, base, cap, place: { half, right } }, { strip, gone }) {
  if (right) return { start: 0.7 * W, end: x + length };
  const middle = x + length / 2,
    // Down the middle of the figures, away from the bevels.
    y = Math.round(base - cap * 0.8),
    tall = Math.round(cap * 0.6),
    from = Math.round(middle - half * W),
    wide = Math.round(half * W * 2),
    { data } = ctx.getImageData(from, y, wide, tall),
    ground = [];
  strip.data.forEach((value, i) => {
    if (i % 4 === 0 && gone[i / 4]) ground.push(lightOf(value, strip.data[i + 1], strip.data[i + 2]));
  });
  const usual = middleOf(ground),
    other = Array.from({ length: wide }, (_, column) => {
      let sum = 0;
      for (let row = 0; row < tall; row++) {
        const i = (row * wide + column) * 4;
        sum += lightOf(data[i], data[i + 1], data[i + 2]);
      }
      return Math.abs(sum / tall - usual) > 34;
    }),
    beside = cap * 0.12;
  let start = x - beside - from,
    end = x + length + beside - from;
  while (start > 0 && !other[Math.floor(start)]) start--;
  while (end < wide && !other[Math.ceil(end)]) end++;
  // It stays in the middle, however uneven the walls.
  const reach = Math.min(middle - from - start, from + end - middle) - cap * 0.14;
  return { start: middle - reach, end: middle + reach };
}

// Takes along what is left of the ink beside a hole: a sign printed a little out of place
// has an end that the drawn number does not cover. Only between two rows, as the lines of
// the box can be of the same colour.
function followInk(lum, w, h, hole, ink, rows, grow) {
  const ground = [];
  for (let i = rows[0] * w; i < rows[1] * w; i++) if (!hole[i]) ground.push(lum[i]);
  const usual = middleOf(ground),
    isInk = (i) => (lum[i] - usual) / (ink - usual) > 0.45,
    more = new Uint8Array(w * h),
    next = [];
  const reach = (i) => {
    for (const to of [i - 1, i + 1, i - w, i + w])
      if (to >= rows[0] * w && to < rows[1] * w && !hole[to] && !more[to] && isInk(to)) {
        more[to] = 1;
        next.push(to);
      }
  };
  hole.forEach((value, i) => value && reach(i));
  const found = next.length;
  while (next.length) reach(next.pop());
  if (found)
    CardScan.widen(more, w, h, grow).forEach((value, i) => {
      if (value) hole[i] = 1;
    });
}

// Reads a number that was found: its colour, its shadow, the pixels to put in its place
// for it to be gone and how much room a longer one has.
function readStats(ctx, W, H, found) {
  const { cap, base, x: from, length, place } = found,
    x = Math.max(0, Math.round(from - cap * 1.2)),
    y = Math.max(0, Math.round(base - cap * 1.7)),
    w = Math.min(W, Math.round(from + length + cap * 1.2)) - x,
    h = Math.min(H, Math.round(base + cap * 0.8)) - y,
    strip = ctx.getImageData(x, y, w, h),
    { data } = strip,
    lum = Float32Array.from({ length: w * h }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])),
    cover = numberOver({ x, y, w, h }, found.text, found),
    letters = cover.map((value) => (value > 90 ? 1 : 0)),
    core = Array.from(lum.keys())
      .filter((i) => cover[i] > 250)
      .sort((a, b) => (found.light ? lum[b] - lum[a] : lum[a] - lum[b])),
    ink = colourOf(data, core.slice(0, Math.ceil(core.length / 2))),
    shadow = found.light ? shadowOf(data, lum, w, h, letters, found) : null,
    grow = Math.max(2, Math.round(cap * 0.1)),
    gone = CardScan.widen(letters, w, h, grow);
  if (shadow)
    CardScan.widen(shifted(letters, w, h, shadow.dx, shadow.dy), w, h, grow).forEach((value, i) => {
      if (value) gone[i] = 1;
    });
  const rows = [base - cap * 1.12, base + cap * 0.2].map((row) => Math.round(row) - y);
  if (!shadow) followInk(lum, w, h, gone, lightOf(...ink), rows, grow);
  SoftFill.fill(data, w, h, gone);
  fillGrain(data, w, h, gone, Math.round(cap * 0.15), rows);
  const cleared = { strip, gone, left: x, top: y };
  return { ...found, ...cleared, ink: `rgb(${ink.join(" ")})`, shadow, room: roomOf(ctx, W, found, cleared), place };
}

// Takes the printed number off a canvas and writes `text` there.
function paintStats(ctx, found, text) {
  const { left, top, strip, gone, cap, wide, set, shadow, room, place: usual } = found,
    { width: w, height: h } = strip,
    now = ctx.getImageData(left, top, w, h);
  for (let i = 0; i < gone.length; i++)
    if (gone[i]) for (let c = 0; c < 3; c++) now.data[i * 4 + c] = strip.data[i * 4 + c];
  ctx.putImageData(now, left, top);
  if (!text.trim()) return;
  // A long one is squeezed a little before it gets smaller, as the names are.
  const natural = numberLine(text, set).width * cap * wide,
    fit = Math.min(1, (room.end - room.start) / natural),
    squeeze = Math.max(0.86, fit),
    size = Math.min(1, fit / squeeze),
    length = natural * squeeze * size,
    end = found.x + found.length,
    place = {
      set,
      x: usual.right ? end - length : found.x + found.length / 2 - length / 2,
      base: found.base - (cap - cap * size) / 2,
      cap: cap * size,
      wide: wide * squeeze,
    };
  ctx.save();
  if (shadow) {
    ctx.fillStyle = shadow.ink;
    drawNumber(ctx, text, { ...place, x: place.x + shadow.dx, base: place.base + shadow.dy });
  }
  ctx.fillStyle = found.ink;
  drawNumber(ctx, text, place);
  ctx.restore();
}

/* ---- On a card ---- */

// What the person wrote for each face of one image, where it is not as printed.
const ownStats = (entry, index, side) =>
  CardPlaces.facesOn(entry.english, index).map((face, place) => {
    const { stats } = (place ? side.second : side) || {},
      printed = stats && CustomArt.statsOf(printOn(entry, index), face);
    return printed && printed.text !== stats ? stats : null;
  });

// Whether the frame still has what a number is printed on, after the old art was cut out.
function hasGround(canvas, { left, top, gone, strip: { width, height }, turn }) {
  if (turn) return true;
  const { data } = canvas.getContext("2d", { willReadFrequently: true }).getImageData(left, top, width, height);
  return gone.every((value, i) => !value || data[i * 4 + 3] > 250);
}
// Writes them on a frame that is otherwise done. With `probe` it also says, for each face
// on it, whether there is a number that can be changed. `known` keeps what was read.
function numberFrame(canvas, side, { entry, print, face, probe, known }) {
  const own = ownStats(entry, face, side);
  if (!probe && !own.some(Boolean)) return canvas;
  known.stats ??= {};
  const { width, height } = canvas,
    found = CardPlaces.facesOn(entry.english, face).map((each, place) => {
      const printed = CustomArt.statsOf(print, each),
        // A battle lies on its side, and the other half of a flip card is upside down.
        turn = printed?.kind === "defense" ? 90 : print.layout === "flip" && each ? 180 : 0;
      if (!printed || entry.rotated || !(probe || own[place])) return null;
      if (known.stats[each] === undefined) {
        const sheet = turn ? turnedCanvas(known.scan, turn, width, height) : known.scan,
          ctx = sheet.getContext("2d", { willReadFrequently: true }),
          at = findStats(ctx, sheet.width, sheet.height, statsPlace(print, each, printed.kind), printed.text);
        known.stats[each] = at && { ...readStats(ctx, sheet.width, sheet.height, at), turn };
        if (sheet !== known.scan) releaseImage(sheet);
      }
      const number = known.stats[each];
      return number && hasGround(canvas, number) ? number : null;
    });
  if (probe) canvas.stats = found.map(Boolean);
  found.forEach((number, place) => {
    if (!number || !own[place]) return;
    const { turn } = number,
      sheet = turn ? turnedCanvas(canvas, turn, width, height) : canvas;
    paintStats(sheet.getContext("2d", { willReadFrequently: true }), number, own[place]);
    if (turn) {
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.rotate((-turn * Math.PI) / 180);
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(sheet, -sheet.width / 2, -sheet.height / 2);
      ctx.restore();
      releaseImage(sheet);
    }
    canvas.written = true;
  });
  return canvas;
}
