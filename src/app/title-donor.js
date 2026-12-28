"use strict";

/* ------------------------------------------------------------
 * On many cards with the art behind the frame a sword, a horn or some hair goes over the
 * title bar, and cannot be told from it once the art is gone. Another edition of the
 * same card in the same frame often has that bar whole, and lends it. When none does, a
 * clean bar of the same colour (img/molds) fills in what the art hides.
 * ---------------------------------------------------------- */

// As far down as the crown goes, of the height of the card.
const TITLE_BAND = 120 / 936;

// The editions that may lend their title bar, the ones of the same set first.
async function titleDonors(entry, print, side, name) {
  // A deck from a file or a link comes with the chosen edition alone.
  const { prints } = entry.catalogPartial ? await completePrintCatalog({ ...entry }).catch(() => entry) : entry,
    face = (each) => each.card_faces?.[side] || each,
    titleOf = (each) =>
      [each.lang, each.layout, face(each).printed_name || "", each.flavor_name || face(each).flavor_name || ""].join("|");
  return prints
    .filter(
      (each) =>
        each.id !== print.id &&
        titleOf(each) === titleOf(print) &&
        faceImageUrls(each)[side] &&
        CardMolds.of(each, side).includes(name),
    )
    .sort((one, other) => (other.set === print.set) - (one.set === print.set))
    .slice(0, 4);
}

// What gives a scan a clean title bar, and how far it is from its place in parts of the
// card: { image, dx, dy }. A bar without words comes with the colour of its `glass`. Null
// when nothing can be done.
async function cleanTitle(entry, print, side, { mold, name, place }, pixels) {
  for (const donor of await titleDonors(entry, print, side, name)) {
    const image = await loadFaceImage(faceImageUrls(donor)[side]).catch(() => null);
    if (!image) continue;
    const theirs = pixelsOf(image, CardMold.WIDTH, CardMold.HEIGHT),
      look = CardMold.edgesOf(theirs),
      there = CardMold.find(look, mold, donor);
    if (CardMold.fits(there, mold, look) && !CardMold.isTitleCovered(theirs, there))
      return { image, dx: (place.dx - there.dx) / CardMold.WIDTH, dy: (place.dy - there.dy) / CardMold.HEIGHT };
    releaseImage(image);
  }
  const names = CardMolds.barsOf(print, side, name),
    bar = names.length && (await plainBar(names, pixels, mold, place).catch(() => null));
  if (!bar) return null;
  // The sign of a card with two sides lies over the bar, and stays.
  const sign = CardMolds.SIGNS[CardMolds.shapesOn(print, side).find((shape) => shape in CardMolds.SIGNS)];
  if (sign) cutOut(bar, sign);
  return {
    image: bar,
    glass: CardMolds.glassOf(names),
    dx: place.dx / CardMold.WIDTH,
    dy: place.dy / CardMold.HEIGHT,
  };
}

// A copy of the scan with that bar on it. The art that comes along goes with the rest.
function withTitle(scan, { image, glass, dx, dy }) {
  const { width: W, height: H } = scan,
    canvas = turnedCanvas(scan, 0, W, H),
    ctx = canvas.getContext("2d");
  if (glass) ctx.drawImage(image, dx * W, dy * H, W, (H * image.height) / CardMold.HEIGHT);
  else ctx.drawImage(image, 0, 0, image.width, image.height * TITLE_BAND, dx * W, dy * H, W, H * TITLE_BAND);
  return canvas;
}

function cutOut(canvas, corners) {
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  for (const [x, y] of corners) ctx.lineTo(x, y);
  ctx.fill();
  ctx.restore();
}

// Where the frame is at each end of the title bar, which the art seldom reaches.
const BAR_ENDS = [
  [22, 90],
  [582, 650],
];

// The clean bar of a frame, over the places where the scan has something else. On a frame
// of two colours it is half of each, and which goes on which side is seen on the scan.
async function plainBar(names, pixels, mold, place) {
  const layers = await Promise.all(
      names.map(async (name) => {
        const image = await loadDisplayImage(`/img/molds/${name}.webp`),
          { naturalWidth: w, naturalHeight: h } = image;
        return { w, h, data: pixelsOf(image, w, h) };
      }),
    ),
    { w, h } = layers[0],
    scanAt = (i) => ((Math.max(0, Math.floor(i / w) + place.dy) * w + Math.min(w - 1, Math.max(0, (i % w) + place.dx))) * 4),
    apart = (data, i) => {
      const at = scanAt(i);
      return Math.hypot(data[i * 4] - pixels[at], data[i * 4 + 1] - pixels[at + 1], data[i * 4 + 2] - pixels[at + 2]);
    },
    // How far a bar is from the scan at one end, by the points that are closest.
    far = ({ data }, [from, to]) => {
      const all = [];
      for (let y = 62; y < 112; y += 2)
        for (let x = from; x < to; x += 2) {
          const i = y * w + x;
          if (mold.mask[i] < 10 && mold.glass[i] < 10) all.push(apart(data, i));
        }
      return all.sort((one, other) => one - other)[Math.floor(all.length * 0.3)] ?? 0;
    },
    [LEFT, RIGHT] = BAR_ENDS;
  let [left, right = left] = layers;
  if (far(left, LEFT) + far(right, RIGHT) > far(right, LEFT) + far(left, RIGHT)) [left, right] = [right, left];
  // The frame has some other colour than the card.
  if (Math.min(far(left, LEFT), far(right, RIGHT)) > 60) return null;

  // The same colour is a little lighter or darker on each set.
  const shift = [0, 1, 2].map((k) => {
    const all = [];
    for (let i = 0; i < w * h; i += 3) {
      const { data } = i % w < w / 2 ? left : right;
      if (mold.mask[i] < 10 && mold.glass[i] < 10 && data[i * 4 + 3] > 250 && apart(data, i) < 62)
        all.push(pixels[scanAt(i) + k] - data[i * 4 + k]);
    }
    return all.sort((one, other) => one - other)[all.length >> 1] || 0;
  });

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d"),
    bar = ctx.createImageData(w, h),
    hidden = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const part = Math.min(1, Math.max(0, ((i % w) / w - 0.42) / 0.16));
    for (let k = 0; k < 4; k++) bar.data[i * 4 + k] = left.data[i * 4 + k] * (1 - part) + right.data[i * 4 + k] * part;
    for (let k = 0; k < 3; k++) bar.data[i * 4 + k] += shift[k];
    if (bar.data[i * 4 + 3] > 200 && apart(bar.data, i) > 50) hidden[i] = 1;
  }
  // Where the frame of the scan can be seen it stays, as its texture is its own. A lone
  // point that differs is only grain, and around the others the bar fades in.
  const near = CardMold.blur(hidden, w, h, 5);
  for (let i = 0; i < near.length; i++) bar.data[i * 4 + 3] *= Math.min(1, Math.max(0, (near[i] - 0.04) * 9));
  ctx.putImageData(bar, 0, 0);
  return canvas;
}
