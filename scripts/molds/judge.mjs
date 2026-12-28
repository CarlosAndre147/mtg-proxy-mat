// Whether a mold is good enough to be used without anyone looking at every card: the figures
// that go over the frame, the least score that keeps other cards out, and how clean its edge
// is. The numbers come from the molds that were made and checked one by one.
import { HEIGHT, SIZE, WIDTH, blur, onLines, open, patches, widen } from "./measure.mjs";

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
    const odd = other[n].map((times) => (times >= Math.max(2, partners[n] * 0.8) ? 1 : 0));
    return {
      partners: partners[n],
      count: patches(open(odd, 3)).reduce((sum, patch) => sum + (patch.length >= 60 ? patch.length : 0), 0),
    };
  });
}

// Where the text goes. [left, top, right, bottom]
const PANES = {
  "title bar": [60, 52, 600, 94],
  "type bar": [60, 535, 530, 575],
  "text box": [60, 605, 610, 825],
};

// The panes that are glass, with the old picture behind the words: scans that share a frame
// differ there by more than the grain of the print.
export function glassIn(veil, picture, mask) {
  const even = blur(picture, 1.2),
    grains = [];
  for (let i = 0; i < SIZE; i += 7) if (even[i] < 0.12) grains.push(veil[i]);
  const grain = grains.sort((a, b) => a - b)[grains.length >> 1] ?? 0,
    limit = Math.max(grain * 2, grain + 4),
    shares = {};
  for (const [name, [left, top, right, bottom]] of Object.entries(PANES)) {
    let through = 0,
      count = 0;
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const i = y * WIDTH + x;
        if (mask[i] > 0.02) continue;
        count++;
        if (veil[i] > limit) through++;
      }
    shares[name] = count ? through / count : 0;
  }
  return shares;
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
  const marked = mask.map((value) => (value > 0.5 ? 1 : 0)),
    smooth = open(marked, 2.5),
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
