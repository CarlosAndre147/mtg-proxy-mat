/* The panes of a frame that let the old art through and have an outline of their own
 * (core/card-mold.js): the picture `panes-` of the mold says where they are. Each is
 * painted anew in one colour, and its letters are laid on it again. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./mold-layer.js"));
  else root.MoldPane = factory(root.MoldLayer);
})(globalThis, function (MoldLayer) {
  "use strict";
  const { WIDTH, clamp, widen, blur } = MoldLayer;
  const middle = (values) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;

  const farOf = (one, two) => Math.hypot(one[0] - two[0], one[1] - two[1], one[2] - two[2]);
  const TURNS = Array.from({ length: 32 }, (_, n) => [Math.cos((n * Math.PI) / 16), Math.sin((n * Math.PI) / 16)]);
  // The colours of the discs of mana, as scans have them.
  const DISCS = [
    [203, 191, 198],
    [245, 242, 225],
    [203, 225, 249],
    [222, 175, 158],
    [172, 200, 180],
  ];

  // Paints one pane. It has:
  // - `inside`, a rectangle about it: [left, top, right, bottom];
  // - `light`, when its letters are lighter than it;
  // - `mana`, the middle of the last symbol of the cost, and `count` says how many there are;
  // - `text`, for the rules, with `signs` symbols among them;
  // - `discs`, where those symbols are on each card, as [x, y, radius], for a pane so clear
  //   that the art behind the words looks like them;
  // - `words`, where there may be letters, for a pane with a shadow at its sides;
  // - `other`, where the power of the other side is, lighter or darker than the pane;
  // - `halves`, where the first colour of a card of two ends and the second begins;
  // - `falls`, when its colour goes evenly from one at the top to another at the foot.
  function paint(data, W, H, panes, pane, { dx, dy, sx = 1, sy = 1 }, { count = 0, signs = 0, shapes = [] } = {}) {
    const scale = W / WIDTH,
      column = (x) => clamp(Math.round((x * sx + dx + 0.5) * scale), 0, W),
      row = (y) => clamp(Math.round((y * sy + dy + 0.5) * scale), 0, H),
      place = ([left, top, right, bottom]) => [column(left), row(top), column(right), row(bottom)],
      [left, top, right, bottom] = place(pane.inside),
      w = right - left,
      h = bottom - top,
      size = w * h,
      spots = Int32Array.from({ length: size }, (_, i) => ((top + Math.floor(i / w)) * W + left + (i % w)) * 4),
      part = Float32Array.from(spots, (p) => panes[p / 4]),
      box = { data, spots, part, w, h, scale };

    const other = pane.other && shapes.includes("front") && place(pane.other),
      words = pane.words && place(pane.words),
      isIn = (i, [x0, y0, x1, y1]) => {
        const x = left + (i % w),
          y = top + Math.floor(i / w);
        return x >= x0 && x < x1 && y >= y0 && y < y1;
      },
      isOther = (i) => other && isIn(i, other),
      letters = lettersOf(box, pane.light, (i) => !isOther(i) && (!words || isIn(i, words))),
      others = other ? lettersOf(box, isLighter(box, isOther), isOther) : null;

    // The mana stays as printed.
    const kept = new Uint8Array(size);
    for (let n = 0; pane.mana && n < count; n++) {
      const x0 = column(pane.mana[0] - n * 34.7) - left,
        y0 = row(pane.mana[1]) - top,
        // With the shadow it throws to the left and down.
        reach = 16 * scale;
      for (let i = 0; i < size; i++) {
        const x = (i % w) - x0,
          y = Math.floor(i / w) - y0;
        if (Math.hypot(x, y) <= reach || Math.hypot(x + 1.5 * scale, y - 2 * scale) <= reach) kept[i] = 1;
      }
    }
    if (pane.discs && signs)
      for (const [x, y, r] of shapes.flatMap((name) => pane.discs[name] || []))
        for (let i = 0; i < size; i++)
          if (Math.hypot((i % w) + left - column(x), Math.floor(i / w) + top - row(y)) <= r * scale) kept[i] = 1;
    if (pane.text && signs && !pane.discs) keepDiscs(box, letters, kept, signs);

    const about = widen(
        letters.part.map((value, i) => (value > 0 || others?.part[i] > 0 || kept[i] ? 1 : 0)),
        w,
        h,
        Math.round(scale),
      ),
      // Where one half ends and the next begins, or the whole pane as both.
      halves = pane.halves && shapes.includes("pair") ? pane.halves.map((x) => column(x) - left) : [w, w + 1],
      colours = [
        [0, halves[0]],
        [halves[1], w],
      ].map(([from, to]) => {
        const clear = [[], [], []];
        for (let i = 0; i < size; i++)
          if (part[i] > 0.98 && !about[i] && i % w >= from && i % w < to)
            for (let k = 0; k < 3; k++) clear[k].push(data[spots[i] + k]);
        return clear.map(middle);
      }),
      fall = pane.falls && fallOf(box, about),
      stays = blur(Float32Array.from(kept), w, h, Math.max(1, Math.round(0.6 * scale)));
    for (let i = 0; i < size; i++) {
      const amount = part[i] * (1 - stays[i]),
        along = clamp(((i % w) - halves[0]) / (halves[1] - halves[0]), 0, 1),
        second = along * along * (3 - 2 * along);
      if (amount > 0)
        for (let k = 0; k < 3; k++) {
          const p = spots[i] + k,
            ink = letters.part[i],
            more = others ? others.part[i] : 0,
            clear = fall
              ? fall[k][0] + fall[k][1] * Math.floor(i / w)
              : colours[0][k] * (1 - second) + colours[1][k] * second,
            value = clear * (1 - ink - more) + letters.colour[k] * ink + (others ? others.colour[k] * more : 0);
          data[p] = data[p] * (1 - amount) + value * amount;
        }
    }
  }

  // The line that goes by the middle colour of each row, as [at the top, more for each row]:
  // what the old art did to a part of the pane is lost in the rest of it.
  function fallOf({ data, spots, part, w, h }, about) {
    return [0, 1, 2].map((k) => {
      const points = [];
      for (let y = 0; y < h; y++) {
        const row = [];
        for (let i = y * w; i < (y + 1) * w; i++) if (part[i] > 0.98 && !about[i]) row.push(data[spots[i] + k]);
        if (row.length > w / 8) points.push([y, middle(row)]);
      }
      const count = Math.max(1, points.length),
        y0 = points.reduce((sum, [y]) => sum + y, 0) / count,
        c0 = points.reduce((sum, [, c]) => sum + c, 0) / count,
        over = points.reduce((sum, [y, c]) => sum + (y - y0) * (c - c0), 0),
        by =
          over /
          Math.max(
            1,
            points.reduce((sum, [y]) => sum + (y - y0) ** 2, 0),
          );
      return [c0 - by * y0, by];
    });
  }

  // Whether the letters of a part of a pane are the lighter side of it.
  function isLighter({ data, spots, part }, isHere) {
    const values = Array.from(spots, (p, i) => (part[i] > 0.98 && isHere(i) ? data[p + 1] : -1))
        .filter((value) => value >= 0)
        .sort((a, b) => a - b),
      at = (share) => values[Math.floor((values.length - 1) * share)];
    return at(0.98) - at(0.5) > at(0.5) - at(0.02);
  }

  // How much of each pixel is a letter, and the colour they have. What is left of the old
  // art is told from them by being weaker, and wider than any line of a letter.
  function lettersOf({ data, spots, part, w, h, scale }, light, isHere) {
    const inside = Uint8Array.from(part, (value, i) => (value > 0.5 && isHere(i) ? 1 : 0)),
      values = Float32Array.from(spots, (p) => {
        const value = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        return light ? 255 - value : value;
      }),
      behind = close(values, inside, w, h, Math.round(5 * scale)),
      steps = Float32Array.from(values, (value, i) => (inside[i] ? behind[i] - value : 0)),
      sorted = Float32Array.from(steps.filter((value) => value > 25)).sort(),
      deep = (sorted[Math.floor(sorted.length * 0.99)] ?? Infinity) * 0.9,
      ends = [0, 1, 2].map(() => []);
    for (let i = 0; i < steps.length; i++)
      if (steps[i] >= deep) for (let k = 0; k < 3; k++) ends[k].push(data[spots[i] + k]);
    const colour = ends.map(middle),
      own = 0.299 * colour[0] + 0.587 * colour[1] + 0.114 * colour[2],
      darkest = light ? 255 - own : own,
      share = steps.map((step, i) => (step > 0 ? step / Math.max(30, behind[i] - darkest) : 0)),
      strong = joined(share, w, 0.45, 0.7),
      near = widen(strong, w, h, Math.round(scale));
    return {
      colour,
      strong,
      part: share.map((value, i) => (near[i] ? clamp((value - 0.12) / 0.8, 0, 1) : 0)),
    };
  }

  // Keeps the mana among the rules: the `most` signs that lie most plainly on a disc.
  function keepDiscs({ data, spots, part, w, h, scale }, letters, kept, most) {
    const found = [];
    for (const { left, right, top, bottom } of piecesOf(letters.strong, w, h)) {
      const size = Math.max(right - left, bottom - top) / scale;
      if (size < 7 || size > 26) continue;
      let best = { score: 0 };
      for (let r = 9.5; r <= 13.5; r += 0.5)
        for (let my = -3; my <= 3; my++)
          for (let mx = -3; mx <= 3; mx++) {
            if (size / 2 > r + 0.5) continue;
            const x0 = (left + right) / 2 + mx * scale,
              y0 = (top + bottom) / 2 + my * scale,
              score = discAt(x0, y0, r);
            if (score > best.score) best = { score, x0, y0, r };
          }
      if (best.score) found.push(best);
    }
    // How much a circle looks like a disc: it has the colour of one inside, and another
    // one right outside.
    function discAt(x0, y0, r) {
      const ring = (by) =>
        TURNS.map(([c, s]) => {
          const x = Math.round(x0 + c * by * scale),
            y = Math.round(y0 + s * by * scale),
            i = y * w + x;
          if (x < 0 || x >= w || y < 0 || y >= h || part[i] < 0.5 || letters.part[i] > 0.05) return null;
          return [data[spots[i]], data[spots[i] + 1], data[spots[i] + 2]];
        });
      const edge = ring(r - 1.2),
        within = [...edge, ...ring(r - 2.5), ...ring(r - 4)].filter(Boolean);
      if (within.length < 24) return 0;
      const own = [0, 1, 2].map((k) => middle(within.map((colour) => colour[k]))),
        off = Math.min(...DISCS.map((colour) => farOf(colour, own)));
      if (off > 45) return 0;
      const like = within.filter((colour) => farOf(colour, own) < 26).length / within.length,
        beyond = ring(r + 1.4).filter(Boolean);
      if (like < 0.7 || beyond.length < 12) return 0;
      const away = beyond.reduce((sum, colour) => sum + Math.min(40, farOf(colour, own)), 0) / beyond.length;
      return like * (1 - off / 60) * away * Math.sqrt(r);
    }
    found.sort((a, b) => b.score - a.score);
    const taken = [];
    for (const disc of found) {
      if (taken.length === most) break;
      if (taken.some((one) => Math.hypot(one.x0 - disc.x0, one.y0 - disc.y0) < 14 * scale)) continue;
      taken.push(disc);
      const far = (disc.r + 0.3) * scale;
      for (let i = 0; i < kept.length; i++)
        if (Math.hypot((i % w) - disc.x0, Math.floor(i / w) - disc.y0) <= far) kept[i] = 1;
    }
  }

  // The box about each piece of a mask.
  function piecesOf(mask, w, h) {
    const seen = new Uint8Array(w * h),
      pieces = [];
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || seen[start]) continue;
      const queue = [start],
        piece = { left: w, right: 0, top: h, bottom: 0 };
      seen[start] = 1;
      for (let n = 0; n < queue.length; n++) {
        const x = queue[n] % w,
          y = (queue[n] - x) / w;
        piece.left = Math.min(piece.left, x);
        piece.right = Math.max(piece.right, x);
        piece.top = Math.min(piece.top, y);
        piece.bottom = Math.max(piece.bottom, y);
        for (const near of [x && queue[n] - 1, x < w - 1 && queue[n] + 1, queue[n] - w, queue[n] + w])
          if (near > 0 && mask[near] && !seen[near]) {
            seen[near] = 1;
            queue.push(near);
          }
      }
      pieces.push(piece);
    }
    return pieces;
  }

  // Fills what is darker than its surroundings and thinner than twice `by`.
  function close(values, inside, w, h, by) {
    const run = (from, pick, none) => {
      let line = from.map((value, i) => (inside[i] ? value : none));
      for (const [next, stride, count, lines] of [
        [1, w, w, h],
        [w, 1, h, w],
      ]) {
        const to = new Float32Array(line.length);
        for (let n = 0; n < lines; n++)
          for (let at = 0; at < count; at++) {
            let best = none;
            for (let near = Math.max(0, at - by); near <= Math.min(count - 1, at + by); near++)
              best = pick(best, line[n * stride + near * next]);
            to[n * stride + at * next] = best;
          }
        line = to;
      }
      return line;
    };
    return run(run(values, Math.max, -Infinity), Math.min, Infinity);
  }

  // What is over `low` and touches something over `high`, bigger than a speck.
  function joined(values, w, low, high) {
    const marks = new Uint8Array(values.length),
      queue = [],
      around = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
    for (let i = 0; i < values.length; i++)
      if (values[i] > high && around.filter((step) => values[i + step] > low).length > 1) {
        marks[i] = 1;
        queue.push(i);
      }
    for (let n = 0; n < queue.length; n++)
      for (const step of around) {
        const near = queue[n] + step;
        if (values[near] > low && !marks[near]) {
          marks[near] = 1;
          queue.push(near);
        }
      }
    return marks;
  }

  return { paint };
});
