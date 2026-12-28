/* The bars and boxes that let a little of the old art through, on tokens and full art
 * lands (core/card-mold.js). They are painted again in their own colour, and the letters
 * stay as printed. Also the mana down the side of the Future frame. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./mold-layer.js"));
  else root.MoldWipe = factory(root.MoldLayer);
})(globalThis, function (MoldLayer) {
  "use strict";
  const { WIDTH, clamp, widen, blur } = MoldLayer;

  // Rows of letters hide most of a text box, and what is seen between them may be the
  // old art: tall steps are not of the box. A thin line across it, or its edge, is.
  function steady(line, scale) {
    const edge = Math.round(8 * scale),
      size = line.length,
      middles = (reach) =>
        Float32Array.from(line, (_, y) => {
          const near = Array.from(line.subarray(Math.max(edge, y - reach), Math.min(size - edge, y + reach + 1))).sort(
            (a, b) => a - b,
          );
          return near.length ? near[near.length >> 1] : line[y];
        }),
      even = blur(middles(Math.round(20 * scale)), 1, size, Math.round(5 * scale)),
      calm = middles(Math.round(4 * scale)),
      next = Float32Array.from(line);
    for (let y = edge; y < size - edge; y++) {
      if (Math.abs(line[y] - even[y]) < 2) continue;
      let end = y;
      while (end < size - edge && Math.abs(line[end] - even[end]) >= 2) end++;
      if (end - y > 4 * scale) for (let at = y; at < end; at++) next[at] = even[at] + line[at] - calm[at];
      y = end;
    }
    return next;
  }

  // The grey discs of the mana symbols hardly differ from a grey box: they are known by
  // the round edge about their black sign.
  function keepDiscs({ data, spots, w, h, scale }, next, ink) {
    const seen = new Uint8Array(w * h),
      light = (i) => data[spots[i]] + data[spots[i] + 1] + data[spots[i] + 2];
    for (let start = 0; start < next.length; start++) {
      if (!next[start] || seen[start]) continue;
      const piece = [start];
      let left = w,
        right = 0,
        top = h,
        bottom = 0;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++) {
        const i = piece[n],
          x = i % w,
          y = (i - x) / w;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        for (const near of [x && i - 1, x < w - 1 && i + 1, i - w, i + w])
          if (near > 0 && near < next.length && next[near] && !seen[near]) {
            seen[near] = 1;
            piece.push(near);
          }
      }
      const size = Math.max(right - left, bottom - top) / scale;
      if (size < 7 || size > 24) continue;
      let best = { share: 0 };
      for (let r = 9; r <= 13.5; r += 0.5)
        for (let my = -2; my <= 2; my++)
          for (let mx = -2; mx <= 2; mx++) {
            const x0 = (left + right) / 2 + mx * scale,
              y0 = (top + bottom) / 2 + my * scale;
            if (size / 2 > r) continue;
            let more = 0,
              less = 0;
            for (let n = 0; n < 32; n++) {
              const a = (n * Math.PI) / 16,
                c = Math.cos(a),
                s = Math.sin(a),
                point = (by) =>
                  Math.min(h - 1, Math.max(0, Math.round(y0 + s * by * scale))) * w +
                  Math.min(w - 1, Math.max(0, Math.round(x0 + c * by * scale))),
                step = light(point(r - 1.2)) - light(point(r + 1.2));
              if (step > 9) more++;
              else if (step < -9) less++;
            }
            const share = Math.max(more, less) / 32;
            if (share > best.share) best = { share, x0, y0, r: r + 1.6 };
          }
      if (best.share < 0.8) continue;
      const far = best.r * scale;
      for (let y = Math.max(0, Math.floor(best.y0 - far)); y <= Math.min(h - 1, best.y0 + far); y++)
        for (let x = Math.max(0, Math.floor(best.x0 - far)); x <= Math.min(w - 1, best.x0 + far); x++)
          if ((x - best.x0) ** 2 + (y - best.y0) ** 2 <= far * far) ink[y * w + x] = 1;
    }
  }

  // Takes what is left of the old art out of a pane, a bar or a box that lets a tenth of it
  // through. A pane has:
  // - `inside`, where it is: [left, top, right, bottom];
  // - `shape`, its outline when that is not a rectangle;
  // - `symbol`, the column where the symbol of the set begins;
  // - `corner`, where the box of the power begins;
  // - `letters`, the only rows with any, and `dark` when they are darker than the pane;
  // - `text`, for a box with rules, which may have mana in it and the stamp under it;
  // - `reach`, how far along it the same colour is looked for.
  function wipe(data, W, H, pane, place, power, stamp) {
    const { dx, dy, sx = 1, sy = 1 } = place,
      { inside, symbol = WIDTH, corner, text, letters } = pane,
      scale = W / WIDTH,
      column = (x) => Math.round((x * sx + dx + 0.5) * scale),
      row = (y) => Math.round((y * sy + dy + 0.5) * scale),
      [left, top, right, bottom] = [column(inside[0]), row(inside[1]), column(inside[2]), row(inside[3])],
      w = right - left,
      h = bottom - top,
      size = w * h,
      spots = Int32Array.from({ length: size }, (_, i) => ((top + Math.floor(i / w)) * W + left + (i % w)) * 4),
      away = outsideOf(pane, place, { left, top, w, h, scale }),
      box = { data, spots, away, w, h, scale };

    // The power and the stamp stay as they are.
    const fixed = new Uint8Array(size),
      keep = (from, to, first) => {
        for (let y = Math.max(0, row(first) - top); y < h; y++)
          fixed.fill(1, y * w + Math.max(0, from), y * w + Math.min(w, to));
      };
    if (corner && power) keep(column(corner[0]) - left, w, corner[1]);
    if (text && stamp) keep(column(285) - left, column(388) - left, 843);

    // The letters are told by the colour of the pane, and that by where there are none.
    const lines = letters ? letters.map((y) => row(y) - top) : [0, h],
      mark = column(symbol) - left;
    let ink = fixed,
      colour;
    for (let turn = 0; turn < 3; turn++) {
      colour = colourOf(box, ink, pane, colour);
      ink = inkOf(box, colour, fixed, pane, { turn, lines, mark });
    }

    // The edge of what is kept melts into what is wiped.
    const kept = blur(Float32Array.from(ink), w, h, Math.max(1, Math.round(0.8 * scale))),
      outside = blur(Float32Array.from(away), w, h, Math.max(1, Math.round(0.5 * scale)));
    for (let i = 0; i < size; i++) {
      const y = Math.floor(i / w),
        x = i % w,
        fromSide = (Math.min(x, w - 1 - x) + 1) / (4 * scale),
        fromEnd = (Math.min(y, h - 1 - y) + 1) / scale,
        amount = (1 - clamp(kept[i] * 1.6, 0, 1)) * (1 - outside[i]) * Math.min(1, fromSide, fromEnd);
      if (amount > 0)
        for (let k = 0; k < 3; k++) {
          const p = spots[i] + k;
          data[p] = data[p] * (1 - amount) + clamp(colour.rows[k][y] + colour.along[k][x], 0, 255) * amount;
        }
    }
  }

  // Marks what is outside the outline of a pane.
  function outsideOf({ shape }, { dx, dy, sx = 1, sy = 1 }, { left, top, w, h, scale }) {
    const away = new Uint8Array(w * h);
    if (!shape) return away;
    const corners = shape.map(([x, y]) => [
      (x * sx + dx + 0.5) * scale - 0.5 - left,
      (y * sy + dy + 0.5) * scale - 0.5 - top,
    ]);
    for (let y = 0; y < h; y++) {
      const cuts = [];
      for (const [n, [ax, ay]] of corners.entries()) {
        const [bx, by] = corners[(n + 1) % corners.length];
        if (ay <= y !== by <= y) cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      for (let x = 0; x < w; x++) away[y * w + x] = cuts.filter((cut) => cut <= x).length % 2 ? 0 : 1;
    }
    return away;
  }

  // The colour of a pane without its letters: one for each row, and how it changes along it.
  function colourOf({ data, spots, away, w, h, scale }, ink, { text, reach: wide = 28 }, before) {
    const rows = [0, 1, 2].map((k) => {
      const line = new Float32Array(h);
      for (let y = 0; y < h; y++) {
        const values = [];
        for (let x = 0; x < w; x += 2) {
          const i = y * w + x;
          if (!ink[i] && !away[i]) values.push(data[spots[i] + k] - (before ? before.along[k][x] : 0));
        }
        line[y] = values.length > w * 0.06 ? values.sort((a, b) => a - b)[values.length >> 1] : NaN;
      }
      // A row with nothing but letters goes on as the one above.
      for (let y = 0; y < h; y++)
        if (Number.isNaN(line[y])) line[y] = line[y - 1] ?? line.find((value) => !Number.isNaN(value)) ?? 0;
      return text && h > 60 * scale ? steady(line, scale) : line;
    });
    const along = rows.map((line, k) => {
      const sums = new Float64Array(w + 1),
        counts = new Float64Array(w + 1);
      for (let x = 0; x < w; x++) {
        let sum = 0,
          count = 0;
        for (let y = 0; y < h; y++) {
          const i = y * w + x;
          if (ink[i] || away[i]) continue;
          sum += data[spots[i] + k] - line[y];
          count++;
        }
        sums[x + 1] = sums[x] + sum;
        counts[x + 1] = counts[x] + count;
      }
      return Float32Array.from({ length: w }, (_, x) => {
        let reach = Math.round(wide * scale),
          from,
          to;
        do {
          from = Math.max(0, x - reach);
          to = Math.min(w, x + reach + 1);
          reach *= 2;
        } while (counts[to] - counts[from] < h * 6 && reach < w * 2);
        return (sums[to] - sums[from]) / Math.max(1, counts[to] - counts[from]);
      });
    });
    return { rows, along };
  }

  // Marks the letters and symbols: what is far from the colour of the pane. The last of the
  // three turns is stricter, as by then that colour is known well.
  function inkOf(box, { rows, along }, fixed, { text, dark }, { turn, lines: [first, last], mark }) {
    const { data, spots, away, w, h, scale } = box,
      limit = turn ? (text ? 38 : 30) : 45,
      next = Uint8Array.from(fixed),
      far = new Uint8Array(w * h),
      counts = new Uint32Array(256);
    for (let i = 0; i < far.length; i++) {
      const y = Math.floor(i / w),
        x = i % w;
      let most = 0;
      for (let k = 0; k < 3; k++) {
        const more = data[spots[i] + k] - rows[k][y] - along[k][x];
        // With `dark` letters, what is lighter is never one.
        most = Math.max(most, dark ? -more : Math.abs(more));
      }
      far[i] = Math.min(255, most);
      if (!fixed[i] && !away[i]) counts[far[i]]++;
    }
    // A letter is strong somewhere; a weak patch alone is the old art showing.
    let strongest = 255;
    for (let left = far.length * 0.01; strongest > 0 && (left -= counts[strongest]) > 0;) strongest--;
    const strong = turn === 2 ? clamp(strongest * 0.6, limit, 80) : limit,
      near =
        strong > limit &&
        widen(
          far.map((value) => (value > strong ? 1 : 0)),
          w,
          h,
          Math.round(2 * scale),
        );
    for (let i = first * w; i < last * w; i++)
      if (!away[i] && far[i] > limit && (!near || near[i] || i % w >= mark)) next[i] = 1;
    const ink = widen(next, w, h, Math.round((text ? 1.5 : 2) * scale));
    if (text && turn === 2) keepDiscs(box, next, ink);
    // The symbol of the set has a wide edge of its own.
    if (mark < w) {
      const wide = widen(next, w, h, Math.round(6 * scale));
      for (let i = 0; i < ink.length; i++) if (i % w >= mark) ink[i] = wide[i];
    }
    return ink;
  }

  // The mana symbols down the side of the Future frame, over the art: as many as the
  // cost has. Each is a round edge near its known place; `count` settles it when known.
  function findPips(data, W, H, { pips: { spots, r } }, { dx, dy, sx = 1, sy = 1 }, count) {
    const scale = W / WIDTH,
      found = [],
      light = (x, y) => {
        const p =
          (Math.round((y * sy + dy + 0.5) * scale - 0.5) * W + Math.round((x * sx + dx + 0.5) * scale - 0.5)) * 4;
        return 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      },
      turns = Array.from({ length: 40 }, (_, n) => [Math.cos((n * Math.PI) / 20), Math.sin((n * Math.PI) / 20)]);
    for (const [n, [x0, y0]] of spots.entries()) {
      if (count != null && n >= count) break;
      let best = { sum: -1 },
        share = 0;
      for (let y = y0 - 5; y <= y0 + 4; y++)
        for (let x = x0 - 4; x <= x0 + 4; x++) {
          let sum = 0,
            most = 0;
          for (let reach = r - 4; reach <= r + 1; reach++) {
            let more = 0,
              less = 0,
              total = 0;
            for (const [c, s] of turns) {
              const step =
                light(x + (reach + 1) * c, y + (reach + 1) * s) - light(x + (reach - 1) * c, y + (reach - 1) * s);
              if (step > 5) more++;
              else if (step < -5) less++;
              total += clamp(step, -60, 60);
            }
            most = Math.max(most, more / 40, less / 40);
            sum = Math.max(sum, Math.abs(total) / 40);
          }
          share = Math.max(share, most);
          sum *= most * most;
          if (sum > best.sum) best = { sum, x, y, share: most };
        }
      if (count == null && share < 0.87) break;
      found.push({ x: best.x, y: best.y, r, share });
    }
    return found;
  }

  // Leaves a mana symbol over the art, with the shadow it throws.
  function layPip(art, shade, W, H, { x, y, r }, { dx, dy, sx = 1, sy = 1 }) {
    const scale = W / WIDTH,
      cx = (x * sx + dx + 0.5) * scale - 0.5,
      cy = (y * sy + dy + 0.5) * scale - 0.5,
      far = r + 6;
    for (let row = Math.floor(cy - far * scale); row <= cy + far * scale; row++)
      for (let column = Math.floor(cx - far * scale); column <= cx + far * scale; column++) {
        const i = row * W + column,
          away = Math.hypot(column - cx, row - cy) / scale - r;
        art[i] = Math.min(art[i], clamp(away * scale + 0.5, 0, 1));
        // The shadow falls down and to the right.
        const under = Math.hypot(column - cx - 1.3 * scale, row - cy - 1.3 * scale) / scale - r;
        if (shade && away > -1) shade[i] = Math.min(shade[i], (128 - 127 * 0.6 * clamp(1 - under / 3.2, 0, 1)) / 255);
      }
  }

  return { wipe, findPips, layPip };
});
