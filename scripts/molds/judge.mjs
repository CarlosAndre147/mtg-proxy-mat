// Whether a mold is good enough to be used without anyone looking at every card: the figures
// that go over the frame, the least score that keeps other cards out, and how clean its edge
// is. The numbers come from the molds that were made and checked one by one.
import { HEIGHT, SIZE, WIDTH, blur, median, onLines, open, patches, widen } from "./measure.mjs";

// The cost, the set symbol, the text, the power and the foot: other things on every card.
// [left, top, right, bottom]
const CHANGING = [
  [430, 38, 645, 108],
  [540, 500, 655, 640],
  [36, 580, 655, 936],
  [0, 880, 672, 936],
];

// For each scan, how many pixels of its frame are not as on the others: a figure that goes
// over the edge of the window, or a frame that is another one. `count` is in patches larger
// than a stroke of a letter.
export function strangersOn({ scans, pairs, same, view }, picture, mask) {
  const near = widen(
      mask.map((value) => (value > 0.02 ? 1 : 0)),
      2,
    ),
    even = blur(picture, 1.2),
    solid = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    const x = i % WIDTH,
      y = Math.floor(i / WIDTH);
    if (near[i] || even[i] > 0.3 || x < 12 || y < 12 || x > WIDTH - 13 || y > HEIGHT - 13) continue;
    if (!CHANGING.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom)) solid[i] = 1;
  }
  const partners = scans.map(() => 0),
    other = scans.map(() => new Uint8Array(SIZE));
  for (const pair of pairs) {
    const a = view(scans, pair),
      b = scans[pair.j].rgb;
    partners[pair.i]++;
    partners[pair.j]++;
    for (let i = 0, p = 0; i < SIZE; i++, p += 3)
      if (
        solid[i] &&
        Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])) > same * 1.3
      ) {
        other[pair.i][i]++;
        other[pair.j][i]++;
      }
  }
  return scans.map((_, n) => {
    // With a single partner there is no telling which of the two is the odd one.
    if (partners[n] < 2) return { partners: partners[n], count: 0 };
    const odd = other[n].map((times) => (times >= Math.max(2, partners[n] * 0.8) ? 1 : 0)),
      own = patches(open(odd, 3)).filter(
        (patch) => patch.length >= 60 && !isLetter(patch) && !isShared(scans, n, patch, same * 1.3),
      );
    return { partners: partners[n], count: own.reduce((sum, patch) => sum + patch.length, 0) };
  });
}

// Whether a patch is only a letter of a name or a type longer than the others.
const LINES_OF_TEXT = [
    [44, 40, 645, 100],
    [44, 535, 655, 582],
  ],
  isLetter = (patch) =>
    patch.length < 500 &&
    LINES_OF_TEXT.some(([left, top, right, bottom]) =>
      patch.every((i) => {
        const x = i % WIDTH,
          y = Math.floor(i / WIDTH);
        return x >= left && x < right && y >= top && y < bottom;
      }),
    );

// Whether another card has the very same there, as the crown of the legendary ones: that is
// frame, and a figure is only on its own card.
const isShared = (scans, n, patch, same) =>
  scans.some(
    ({ rgb, name, picture }) =>
      name !== scans[n].name &&
      (!picture || picture !== scans[n].picture) &&
      patch.filter((i) => [0, 1, 2].every((k) => Math.abs(rgb[i * 3 + k] - scans[n].rgb[i * 3 + k]) <= same)).length >=
        patch.length * 0.85,
  );

// Where the text goes. [left, top, right, bottom]
const PANES = {
  "title bar": [60, 52, 600, 94],
  "type bar": [60, 535, 530, 575],
  "text box": [60, 605, 610, 825],
};

// Sums of a layer over squares of nine pixels.
function sumsOf(layer, wide, tall, reach = 4) {
  let from = layer;
  for (const [step, length] of [
    [1, wide],
    [wide, tall],
  ]) {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      const at = step === 1 ? i % wide : Math.floor(i / wide);
      for (let k = Math.max(-reach, -at); k <= Math.min(reach, length - 1 - at); k++) to[i] += from[i + k * step];
    }
    from = to;
  }
  return from;
}

// Whether each pane of the text is glass, with the old picture behind the words: how far two
// cards are from each other there, in soft shapes. The letters are left out, the grain of the
// print is gone in the sums, and what a whole row differs by is only the tone of a scan.
export function glassIn({ scans, pairs, view }, mask) {
  const own = pairs.filter(({ i, j }) => scans[i].colour === scans[j].colour),
    from = own.length >= 3 ? own : pairs,
    some = from.filter((_, n) => n % Math.ceil(from.length / 40) === 0),
    soft = {};
  for (const [name, [left, top, right, bottom]] of Object.entries(PANES)) {
    const wide = right - left,
      tall = bottom - top,
      at = (n) => (top + Math.floor(n / wide)) * WIDTH + left + (n % wide),
      inks = new Map(),
      far = [];
    const inkOf = ({ rgb }, n) => {
      if (inks.has(n)) return inks.get(n);
      const light = Float32Array.from({ length: wide * tall }, (_, k) => {
          const p = at(k) * 3;
          return 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2];
        }),
        ink = new Uint8Array(SIZE);
      for (let y = 0; y < tall; y++) {
        const ground = median([...light.subarray(y * wide, (y + 1) * wide)]);
        for (let k = y * wide; k < (y + 1) * wide; k++) if (Math.abs(light[k] - ground) > 45) ink[at(k)] = 1;
      }
      inks.set(n, widen(ink, 3.5));
      return inks.get(n);
    };
    for (const pair of some) {
      const a = view(scans, pair),
        b = scans[pair.j].rgb,
        inkA = inkOf(scans[pair.i], pair.i),
        inkB = inkOf(scans[pair.j], pair.j),
        free = Float32Array.from({ length: wide * tall }, (_, n) =>
          mask[at(n)] > 0.02 || inkA[at(n)] || inkB[at(n)] ? 0 : 1,
        );
      if (free.reduce((sum, value) => sum + value) < free.length * 0.1) continue;
      const count = sumsOf(free, wide, tall),
        most = new Float32Array(free.length);
      for (let k = 0; k < 3; k++) {
        const sums = sumsOf(
          free.map((value, n) => value && a[at(n) * 3 + k] - b[at(n) * 3 + k]),
          wide,
          tall,
        );
        for (let y = 0; y < tall; y++) {
          const row = [];
          for (let n = y * wide; n < (y + 1) * wide; n++) if (free[n] && count[n] > 25) row.push(n);
          const tone = row.length ? median(row.map((n) => sums[n] / count[n])) : 0;
          for (const n of row) most[n] = Math.max(most[n], Math.abs(sums[n] / count[n] - tone));
        }
      }
      for (let n = 0; n < free.length; n += 5) if (free[n] && count[n] > 25) far.push(most[n]);
    }
    // Without a place free of letters on two cards, there is no pane.
    soft[name] = far.length ? median(far) : Infinity;
  }
  return soft;
}

// The least score to accept, between the cards it is good for and everything else, or null
// when they cannot be told apart. `kept` is how many of the good ones have it.
export function leastScore(good, others, { apart = 0.04, floor = 0.55 } = {}) {
  const high = Math.max(floor - apart, ...others),
    kept = good.filter((score) => score >= high + apart);
  if (!kept.length) return null;
  const low = Math.min(...kept),
    // Closer to its own cards than to the others, as a new one may have a little less.
    accept = Math.floor((low - Math.min(0.05, (low - high) * 0.4)) * 100) / 100;
  return { accept, kept: kept.length, high };
}

// What Scryfall says of all the cards of a frame and not of the rest of their set.
export function needsOf(own, rest) {
  const needs = {};
  for (const effect of ["showcase", "inverted", "legendary", "extendedart", "etched"]) {
    const has = (print) => !!print.frame_effects?.includes(effect),
      value = has(own[0]);
    if (!own.every((print) => has(print) === value) || rest.every((print) => has(print) === value)) continue;
    needs[effect] = value;
    rest = rest.filter((print) => has(print) === value);
  }
  return needs;
}
export const isAsNeeded = (print, needs = {}) =>
  Object.entries(needs).every(([effect, value]) => !!print.frame_effects?.includes(effect) === value);

// How many pixels one window has and the other does not, past the `reach` along their edges
// that a scan a little out of place explains.
export function farBetween(one, other, reach = 2.5) {
  const a = one.map((value) => (value > 0.5 ? 1 : 0)),
    b = other.map((value) => (value > 0.5 ? 1 : 0)),
    nearA = widen(a, reach),
    nearB = widen(b, reach);
  let count = 0;
  for (let i = 0; i < SIZE; i++) if ((a[i] && !nearB[i]) || (b[i] && !nearA[i])) count++;
  return count;
}

// How uneven the edge of a mask is, in pixels of nubs and dents for each 100 of its length.
export function raggedness(mask) {
  const marked = mask.map((value) => (value > 0.5 ? 1 : 0));
  // What an ornament closes off is all corners.
  for (const patch of patches(marked)) if (patch.length < 400) for (const i of patch) marked[i] = 0;
  const smooth = open(marked, 2.5),
    filled = open(
      marked.map((value) => 1 - value),
      2.5,
    );
  let uneven = 0,
    length = 0;
  for (let i = WIDTH; i < SIZE - WIDTH; i++) {
    const x = i % WIDTH;
    if (x < 3 || x > WIDTH - 4 || i < WIDTH * 3 || i > SIZE - WIDTH * 3) continue;
    if (marked[i] && (!marked[i - 1] || !marked[i + 1] || !marked[i - WIDTH] || !marked[i + WIDTH])) length++;
    if ((marked[i] && !smooth[i]) || (!marked[i] && !filled[i])) uneven++;
  }
  return (uneven / Math.max(1, length)) * 100;
}

// How much of the edge of a window is on a line of the frame, from 0 to 1. Where there is
// none the edge is only where the pictures of these cards happened to end.
export function edgeOnLines(mask, lines) {
  const near = widen(onLines(lines), 3);
  let on = 0,
    length = 0;
  for (let i = WIDTH * 4; i < SIZE - WIDTH * 4; i++) {
    const x = i % WIDTH;
    if (x < 4 || x > WIDTH - 5 || mask[i] <= 0.5) continue;
    if (Math.min(mask[i - 1], mask[i + 1], mask[i - WIDTH], mask[i + WIDTH]) > 0.5) continue;
    length++;
    if (near[i]) on++;
  }
  return length ? on / length : 0;
}

// How many bits of frame are loose in the window: with more than a few, they are letters
// printed on the picture.
export const looseIn = (mask) =>
  patches(mask.map((value) => (value > 0.5 ? 0 : 1))).filter((patch) => patch.length < 400).length;

// The mask without the coloured panes below the type bar, as the page of an adventure: with
// words on it and apart from the window, it only differs from card to card by its colour.
// A pane with the picture behind it is left for `glassIn` to tell.
export function offPanes(mask) {
  const isPane = (i) => i >= 565 * WIDTH && i < 885 * WIDTH && i % WIDTH >= 36 && i % WIDTH < 636,
    apart = patches(mask.map((value) => (value > 0.02 ? 1 : 0))).filter((patch) => patch.every(isPane)),
    out = mask.slice();
  for (const patch of apart) for (const i of patch) out[i] = 0;
  return looseIn(mask) > looseIn(out) ? out : mask;
}

// Whether the window goes over the places of the text, and there is no pane under it.
export function isUnderWords(mask) {
  let inside = 0,
    count = 0;
  for (const [left, top, right, bottom] of Object.values(PANES))
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        count++;
        if (mask[y * WIDTH + x] > 0.5) inside++;
      }
  return inside > count / 2;
}
