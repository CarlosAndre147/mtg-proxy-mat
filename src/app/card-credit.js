"use strict";

/* ------------------------------------------------------------
 * The credit of the artist at the bottom of a card, written again for whoever put
 * their own picture on it. It is found on the scan by where each frame prints it.
 * ---------------------------------------------------------- */

// Fractions of the upright card: `start` is where the name begins and `sign` the small
// brush before it, `base` between which heights the letters stand and `cap` how tall the
// capitals are. `end` is where something else can follow.
const CREDITS = {
  // White capitals of two sizes, before the notice of the publisher.
  2015: { start: 0.2225, sign: 0.19, end: 0.594, base: [0.9605, 0.973], cap: 0.0118, below: 0.0042, small: 0.8 },
  2003: { start: 0.157, sign: 0.081, end: 0.72, base: [0.931, 0.943], usual: 0.935, cap: 0.0149, below: 0.0066 },
  // "Illus." and the name, light over a shadow.
  1997: { start: 0.1, end: 0.79, base: [0.9165, 0.9265], cap: 0.0187, below: 0.0078, shadow: 0.0014 },
  1993: { start: 0.1, end: 0.79, base: [0.916, 0.945], cap: 0.0195, below: 0.008, shadow: -0.0014 },
};
// From 1998 on the old frame has it in the middle.
const CREDIT_MIDDLE = 0.4965;

// Two faces on one image have a single credit, with the names of both.
function artistOf(print, side = 0) {
  const face = print.card_faces?.[side];
  return (face?.image_uris && face.artist) || print.artist || face?.artist || "";
}

const creditLine = (ctx, text, { small, shadow }, cap, room) =>
  capitalsLine(ctx, text, { small, cap, room, ...(shadow && { font: '400 SIZEpx "Card Text", Georgia, serif' }) });

// The line the letters stand on, as a fraction: the first of the rows between two heights
// with much ink over it and hardly any under. `wide` is how long the credit is.
function creditBase(ctx, W, H, start, { base: [low, high], usual, cap }, wide) {
  const x = Math.round((start + 0.006) * W),
    w = Math.round(Math.min(0.11, wide || 0.11) * W),
    over = Math.round(cap * 0.5 * H),
    under = Math.round(cap * 0.3 * H),
    from = Math.round(low * H),
    rows = Math.round(high * H) - from,
    y = from - over,
    h = over + rows + under,
    { data } = ctx.getImageData(x, y, w, h),
    lum = Float32Array.from({ length: w * h }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])),
    paper = lum.slice().sort()[lum.length >> 1],
    ink = Array.from({ length: h }, (_, j) => {
      let sum = 0;
      for (let i = 0; i < w; i++) sum += Math.abs(lum[j * w + i] - paper);
      return sum / w;
    }),
    mean = (a, b) => ink.slice(a, b).reduce((sum, value) => sum + value, 0) / (b - a),
    // The tail of a "y" looks like a line of its own, only too far down.
    far = (j) => (usual ? Math.max(0, Math.abs((from + j) / H - usual) - 0.0025) * 95 : 0),
    scores = Array.from(
      { length: rows },
      (_, j) => (mean(j, j + over) - mean(j + over + 1, j + over + under) * 1.4) * (1 - far(j)),
    ),
    best = Math.max(...scores);
  let at = scores.findIndex((score) => score > best * 0.7);
  while (scores[at + 1] > scores[at]) at++;
  return (from + at) / H;
}

// The first letter after the brush: a bare gap with ink right after it, near where it
// is printed on the editions from before or after Kamigawa.
function afterBrush(ctx, W, H, { start, cap }, base, early) {
  const from = Math.round((start - 0.022) * W),
    wide = Math.round(0.04 * W),
    y = Math.round((base - cap * 0.96) * H),
    tall = Math.round(cap * 0.92 * H),
    { data } = ctx.getImageData(from, y, wide, tall),
    lum = Float32Array.from({ length: wide * tall }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])),
    paper = lum.slice().sort()[lum.length >> 1],
    ink = Array.from({ length: wide }, (_, x) => {
      let sum = 0;
      for (let j = 0; j < tall; j++) sum += Math.abs(lum[j * wide + x] - paper);
      return sum / tall;
    }),
    mean = (a, b) => ink.slice(a, b).reduce((sum, value) => sum + value, 0) / (b - a),
    gap = Math.max(2, Math.round(0.0032 * W)),
    stem = Math.round(0.005 * W);
  const usual = (start + (early ? -0.003 : 0.0015)) * W - from,
    scores = ink.map((_, x) =>
      x < gap || x >= wide - stem
        ? -Infinity
        : mean(x, x + stem) - mean(x - gap, x) * 1.6 - Math.abs(x - usual) * 1.3,
    ),
    at = scores.indexOf(Math.max(...scores));
  return (from + at) / W;
}

// Takes the credit off the scan. Gives back the strip without it and where it was, or
// null when it is not where this frame has it.
function eraseCredit(ctx, W, H, print, side, { sign = false } = {}) {
  const place = CREDITS[print.frame],
    artist = artistOf(print, side);
  if (!place || !artist || print.border_color === "gold") return null;
  const old = !!place.shadow,
    widthOf = (text) => creditLine(ctx, text, place, place.cap * H, Infinity).width / W,
    said = old ? [`Illus. ${artist}`, `Illus. © ${artist}`, `Illus. © 1994 ${artist}`].slice(0, print.frame === "1993" ? 3 : 1) : [artist],
    widths = said.map(widthOf),
    // The names of the two artists of a split card can be longer than usual.
    end = Math.max(place.end, place.start + Math.max(...widths) + 0.012),
    titles = said.map((text) => titleLine(ctx, text, place.cap * H, Infinity).width / W),
    before = ctx.getImageData(0, Math.round(0.88 * H), W, Math.round(0.1 * H));
  const attempt = (start, slack, which) => {
    const natural = widths[which],
      base = creditBase(ctx, W, H, start, place, natural),
      top = base - place.cap * 1.5,
      bottom = base + place.below,
      frame = {
        title: [start - 0.014, top, end, bottom],
        art: [0, bottom + 0.0015, 1, 1],
        text: start,
        cap: place.cap,
        base,
        wide: natural / titles[which],
        slack,
        shadow: place.shadow,
      },
      found = eraseTitle(ctx, W, H, frame, { mana: 0, printed: natural ? [said[which]] : [] });
    // The names of some artists are printed in two alphabets or not the way the lists
    // have them, so on the plain border what counts is where it starts.
    const wide = found.from === null ? 0 : (found.to - found.from) / W,
      off = natural ? Math.abs(wide - natural) / Math.max(natural, 0.09) : 0,
      ok = found.from !== null && Math.abs(found.from / W - start) < slack + 0.004 && (natural ? off < 0.22 : wide > 0.02);
    if (ok) return { ...found, wide, place, middle: null };
    ctx.putImageData(before, 0, Math.round(0.88 * H));
    return null;
  };
  if (sign) return attempt(place.sign, 0.008);
  if (print.frame === "2015") return attempt(place.start, 0.006);
  if (print.frame === "2003") return attempt(afterBrush(ctx, W, H, place, creditBase(ctx, W, H, place.start, place, widths[0]), print.released_at < "2004-09"), 0.0035, 0);
  let best = null;
  const keep = (found, more) => {
    if (!found) return;
    ctx.putImageData(before, 0, Math.round(0.88 * H));
    // What ends further away is the whole of it.
    if (!best || found.wide > best.wide) best = { ...found, ...more };
  };
  for (const which of widths.keys()) keep(attempt(0.095, 0.012, which));
  if (!best && print.frame === "1997") keep(attempt(CREDIT_MIDDLE - widths[0] / 2, 0.02, 0), { middle: CREDIT_MIDDLE * W });
  if (best) ctx.putImageData(best.strip, best.x, best.y);
  return best;
}

function paintCredit(ctx, W, H, credit, artist) {
  const { place, middle, base, ink, from } = credit,
    text = place.shadow ? `Illus. ${artist}` : artist,
    start = place.shadow ? from : Math.max(from, 0),
    room = middle ? 0.6 * W : (place.end - 0.008) * W - start,
    line = creditLine(ctx, text, place, place.cap * H, room),
    x = middle ? middle - line.width / 2 : start;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  if (place.shadow) {
    ctx.fillStyle = "rgb(0 0 0 / 0.8)";
    line.draw(x + place.shadow * W, base + Math.abs(place.shadow) * W);
  }
  ctx.fillStyle = ink;
  line.draw(x, base);
  ctx.restore();
}

// Where the credit is on this scan, looked for once and kept in `known`: its letters, or
// with `bare` also the brush before them.
function creditOn(ctx, W, H, print, side, known, bare = false) {
  const key = bare ? "bare" : "credit";
  if (known[key] === undefined) {
    const y = Math.round(0.88 * H),
      before = ctx.getImageData(0, y, W, Math.round(0.1 * H));
    known[key] = eraseCredit(ctx, W, H, print, side, { sign: bare });
    ctx.putImageData(before, 0, y);
  }
  return known[key];
}

// Takes the printed credit away to write `artist` there, or with its brush when there is
// to be none. Gives back where it was, or null when it is not found.
function takeCredit(ctx, W, H, print, side, artist, known) {
  const bare = !artist && !!CREDITS[print.frame]?.sign,
    credit = (bare && creditOn(ctx, W, H, print, side, known, true)) || creditOn(ctx, W, H, print, side, known);
  if (credit) ctx.putImageData(credit.strip, credit.x, credit.y);
  return credit;
}
// Says whether it could write it.
function writeCredit(ctx, W, H, print, side, artist, known = {}) {
  const credit = takeCredit(ctx, W, H, print, side, artist, known);
  if (credit && artist) paintCredit(ctx, W, H, credit, artist);
  return !!credit;
}

// Whether the person wrote another artist than the printed one.
const hasOwnArtist = (side, print, index) => side.artist !== undefined && side.artist !== artistOf(print, index);

// The same for the frame of a custom card, that can lie down while its credit does not.
// With `probe` the canvas also says whether there is a place for it, in `signs`.
function signFrame(canvas, side, { print, face, turned, probe, known }) {
  const own = hasOwnArtist(side, print, face);
  if (!own && !probe) return false;
  const { width, height } = canvas,
    sheet = turned ? turnedCanvas(canvas, 270, width, height) : canvas,
    { width: W, height: H } = sheet,
    ctx = sheet.getContext("2d", { willReadFrequently: true });
  known.credits ??= {};
  if (probe) canvas.signs = !!creditOn(ctx, W, H, print, face, known.credits);
  const signed = own && writeCredit(ctx, W, H, print, face, side.artist, known.credits);
  if (turned) {
    if (signed) {
      const back = turnedCanvas(sheet, 90, W, H);
      canvas.getContext("2d").drawImage(back, 0, 0);
      releaseImage(back);
    }
    releaseImage(sheet);
  }
  return signed;
}
// On a frame whose art was cut out the printed credit is already gone with it (`own`),
// and only the new one is left to write.
function signCut(canvas, side, { print, face, probe, known, own }) {
  const { width: W, height: H } = canvas,
    credits = (known.credits ??= {}),
    ctx = known.scan.getContext("2d", { willReadFrequently: true }),
    found = (own || probe) && (credits.credit ?? creditOn(ctx, W, H, print, face, credits));
  if (probe) canvas.signs = !!found;
  if (own === "signed" && found) paintCredit(canvas.getContext("2d"), W, H, found, side.artist);
  return !!own && !!found;
}
