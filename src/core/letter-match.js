/* Finds words on a scan when it is known what they say: the same words are drawn apart,
 * and the place is where dark and light fall as they do on the drawing. It works on frames
 * never seen before, as it does not ask how the bar around the words looks. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LetterMatch = factory();
})(globalThis, function () {
  "use strict";
  // Points of the drawing that are looked at: as many on its letters as right beside them,
  // and only one in a few of them until the place is about right.
  const POINTS = 600,
    ROUGH = 5;

  // A drawing of words, `ink` from 0 to 1 on `width` x `height` pixels, as points around
  // the start of its base line. `x` goes from 0 to 1 along the words and `y` is in capitals.
  function pointsOf({ ink, width, height, left, right, base, cap }) {
    const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : ink[y * width + x]),
      letters = [],
      gaps = [],
      reach = Math.max(2, Math.round(cap * 0.16));
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const point = [(x - left) / (right - left), (y - base) / cap];
        if (at(x, y) > 0.9) {
          if (at(x - 1, y) > 0.6 && at(x + 1, y) > 0.6) letters.push(point);
        } else if (at(x, y) < 0.05) {
          const near = (by) => at(x - by, y) > 0.5 || at(x + by, y) > 0.5 || at(x, y - by) > 0.5 || at(x, y + by) > 0.5,
            beside = near(reach) || near(reach - 1);
          if (beside && !near(1)) gaps.push(point);
        }
      }
    const some = (all) => {
      const step = Math.max(1, all.length / (POINTS / 2));
      return Array.from({ length: Math.min(all.length, POINTS / 2) }, (_, n) => all[Math.floor(n * step)]);
    };
    const points = { letters: some(letters), gaps: some(gaps) },
      few = (all) => all.filter((_, n) => n % ROUGH === 0);
    return { ...points, rough: { letters: few(points.letters), gaps: few(points.gaps) } };
  }

  // How well the points fall on the scan, from -1 to 1: above zero for letters lighter than
  // what is around them.
  function fit(lum, W, H, { letters, gaps }, x, base, cap, length) {
    let count = 0,
      sum = 0,
      squares = 0,
      own = 0,
      ownCount = 0;
    const read = (points, isLetter) => {
      for (const [px, py] of points) {
        const column = Math.round(x + px * length),
          row = Math.round(base + py * cap);
        if (column < 0 || row < 0 || column >= W || row >= H) continue;
        const value = lum[row * W + column];
        count++;
        sum += value;
        squares += value * value;
        if (isLetter) {
          own += value;
          ownCount++;
        }
      }
    };
    read(letters, true);
    read(gaps, false);
    if (count < (letters.length + gaps.length) * 0.9 || !ownCount) return 0;
    const share = ownCount / count,
      spread = Math.sqrt(Math.max(1, squares / count - (sum / count) ** 2));
    return ((own / ownCount - (sum - own) / (count - ownCount)) * Math.sqrt(share * (1 - share))) / spread;
  }

  // Looks for the words near a place: `x` where they would start, `base` the line they stand
  // on, `cap` how high their capitals are and `length` how long they are, all in pixels, and
  // how far from each of those they may be. Gives back the best place with its `score`.
  function find(lum, W, H, points, { x, base, cap, length, across, down, sizes, widths }) {
    const step = Math.max(1, cap * 0.09),
      // Far from where they should start it has to be clearer.
      worth = (score, at) => Math.abs(score) - (Math.abs(at.x - x) / across) * 0.05,
      tries = [];
    for (const size of sizes)
      for (const wide of widths) {
        let own = null;
        for (let dy = -down; dy <= down; dy += step)
          for (let dx = -across; dx <= across; dx += step) {
            const at = { x: x + dx, base: base + dy, cap: cap * size, length: length * size * wide },
              value = worth(fit(lum, W, H, points.rough, at.x, at.base, at.cap, at.length), at);
            if (value > (own?.value ?? 0)) own = { at, value };
          }
        if (own) tries.push(own);
      }
    const ends = tries
      .sort((a, b) => b.value - a.value)
      .slice(0, 4)
      .map(({ at }) => settle(lum, W, H, points, at, step, worth));
    return ends.reduce((best, one) => (one.value > best.value ? one : best), { score: 0, value: 0 });
  }
  // Closer and closer to the best place around one, a measure at a time.
  function settle(lum, W, H, points, from, step, worth) {
    let best = { ...from, score: 0, value: 0 };
    const look = (at) => {
      const score = fit(lum, W, H, points, at.x, at.base, at.cap, at.length),
        value = worth(score, at);
      if (value > best.value) best = { ...at, score, value };
    };
    look(from);
    for (let by = step / 2; by >= 0.25; by /= 2)
      for (let turn = 0; turn < 3; turn++) {
        for (const move of [-by, by]) {
          const at = best;
          look({ ...at, x: at.x + move });
          look({ ...at, base: at.base + move });
          look({ ...at, length: at.length + move * 2 });
          look({ ...at, x: at.x + move, length: at.length - move });
          look({ ...at, cap: at.cap + move / 2 });
        }
      }
    return best;
  }

  return { pointsOf, find };
});
