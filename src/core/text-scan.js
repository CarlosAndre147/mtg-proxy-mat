/* Taking the printed text out of the text box of a scan: only what is ink
 * changes, and behind it goes the paper around it with its own grain, so that
 * watermarks, borders and torn edges stay as they are. It works on plain pixels,
 * with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TextScan = factory();
})(globalThis, function () {
  "use strict";
  const quantile = (values, part) => {
    const sorted = Float32Array.from(values).sort();
    return sorted.length
      ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]
      : 0;
  };
  // Every so many values are enough to tell how they are spread.
  const sample = (values, count = 20000) => {
    const every = Math.max(1, Math.floor(values.length / count));
    return values.filter((_, i) => i % every === 0);
  };

  // The largest value within `by` pixels, along rows and columns, or the smallest with
  // a `sign` of -1: the best of each stretch from both of its ends covers any place in
  // between.
  function spread(values, W, H, by, sign) {
    const side = 2 * by + 1,
      longest = Math.max(W, H) + 2 * by,
      row = new Float32Array(longest),
      ahead = new Float32Array(longest),
      back = new Float32Array(longest);
    const line = (from, to, count, start, step) => {
      const length = count + 2 * by;
      for (let k = 0; k < length; k++)
        row[k] = sign * from[start + Math.min(count - 1, Math.max(0, k - by)) * step];
      for (let k = 0; k < length; k++) {
        const here = row[k];
        ahead[k] = k % side && ahead[k - 1] > here ? ahead[k - 1] : here;
      }
      for (let k = length - 1; k >= 0; k--) {
        const here = row[k];
        back[k] = (k + 1) % side && k + 1 < length && back[k + 1] > here ? back[k + 1] : here;
      }
      for (let k = 0; k < count; k++) {
        const one = back[k],
          other = ahead[k + 2 * by];
        to[start + k * step] = sign * (one > other ? one : other);
      }
    };
    const along = new Float32Array(W * H),
      out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) line(values, along, W, y * W, 1);
    for (let x = 0; x < W; x++) line(along, out, H, x, W);
    return out;
  }
  // How much darker each pixel is than what lies on both sides of it: the
  // strokes of the letters, and not the bands and stains of the paper.
  function strokes(lum, W, H, by) {
    const closed = spread(spread(lum, W, H, by, 1), W, H, by, -1);
    return closed.map((value, i) => value - lum[i]);
  }

  // The sum around each pixel, `by` to every side.
  function around(values, W, H, by) {
    const along = new Float32Array(W * H),
      out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      let sum = 0;
      const row = y * W;
      for (let x = 0; x < Math.min(W, by); x++) sum += values[row + x];
      for (let x = 0; x < W; x++) {
        if (x + by < W) sum += values[row + x + by];
        if (x - by - 1 >= 0) sum -= values[row + x - by - 1];
        along[row + x] = sum;
      }
    }
    const sums = new Float64Array(W);
    for (let y = 0; y < Math.min(H, by); y++)
      for (let x = 0; x < W; x++) sums[x] += along[y * W + x];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (y + by < H) sums[x] += along[(y + by) * W + x];
        if (y - by - 1 >= 0) sums[x] -= along[(y - by - 1) * W + x];
        out[y * W + x] = sums[x];
      }
    return out;
  }

  // The groups of touching pixels of a mask, with the box around each.
  function groups(mask, W, H) {
    const seen = new Uint8Array(W * H),
      found = [];
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || seen[start]) continue;
      const pixels = [start],
        group = { pixels, left: W, right: 0, top: H, bottom: 0 };
      seen[start] = 1;
      for (let k = 0; k < pixels.length; k++) {
        const x = pixels[k] % W,
          y = (pixels[k] - x) / W;
        group.left = Math.min(group.left, x);
        group.right = Math.max(group.right, x);
        group.top = Math.min(group.top, y);
        group.bottom = Math.max(group.bottom, y);
        for (let j = -1; j <= 1; j++)
          for (let q = -1; q <= 1; q++) {
            const X = x + q,
              Y = y + j,
              i = Y * W + X;
            if (X < 0 || Y < 0 || X >= W || Y >= H || seen[i] || !mask[i]) continue;
            seen[i] = 1;
            pixels.push(i);
          }
      }
      group.width = group.right - group.left + 1;
      group.height = group.bottom - group.top + 1;
      found.push(group);
    }
    return found;
  }

  // The colour of the paper away from anything small on it, in tiles: what most
  // of a wide surrounding looks like.
  const TILE = 8;
  function paperOf(data, taken, W, H, line) {
    const w = Math.ceil(W / TILE),
      h = Math.ceil(H / TILE),
      tiles = [];
    for (let v = 0; v < h; v++)
      for (let u = 0; u < w; u++) {
        const sum = [0, 0, 0];
        let n = 0;
        for (let y = v * TILE; y < Math.min(H, (v + 1) * TILE); y += 2)
          for (let x = u * TILE; x < Math.min(W, (u + 1) * TILE); x += 2) {
            const i = y * W + x;
            if (taken[i]) continue;
            n++;
            for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c];
          }
        tiles.push(n > 3 ? sum.map((value) => value / n) : null);
      }
    const reach = Math.max(4, Math.round((line * 1.1) / TILE)),
      paper = tiles.map((_, at) => {
        const u = at % w,
          v = (at - u) / w,
          near = [];
        for (let j = Math.max(0, v - reach); j <= Math.min(h - 1, v + reach); j++)
          for (let q = Math.max(0, u - reach); q <= Math.min(w - 1, u + reach); q++)
            if ((j + q) % 2 === 0 && tiles[j * w + q]) near.push(tiles[j * w + q]);
        return near.length
          ? [0, 1, 2].map((c) => quantile(near.map((tile) => tile[c]), 0.5))
          : null;
      });
    return (x, y) => paper[Math.floor(y / TILE) * w + Math.floor(x / TILE)];
  }

  // Half the size, which is what most scans really have: four times less to go
  // through, and the letters are as clear.
  function shrink(data, W, H) {
    const w = W >> 1,
      h = H >> 1,
      small = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * 2 * W + x * 2) * 4,
          to = (y * w + x) * 4;
        for (let c = 0; c < 3; c++)
          small[to + c] =
            (data[i + c] + data[i + 4 + c] + data[i + W * 4 + c] + data[i + W * 4 + 4 + c]) / 4;
      }
    return { data: small, W: w, H: h };
  }

  // The rows that line takes above and below its darkest one.
  const RULE = [6, 3];

  /* Finds the printed text of a box. `line` is about how far apart its lines
   * are, `avoid` has the corners that belong to something else, `symbols` says
   * that there are mana symbols in it, and `bar` that a thin line may stand
   * before the flavor text; `dense` is for Chinese, Japanese and Korean, and `light`
   * for a frame with light text over the art, or "sure" when it was seen to be light.
   * `discs` are the symbols that were already found, each as [x, y, radius]. */
  function find(pixels, fullW, fullH, { line: gap, avoid: corners = [], symbols = false, bar = false, dense = false, light: pale = false, discs = [] }) {
    const small = shrink(pixels, fullW, fullH),
      { data, W, H } = small,
      line = gap / 2,
      avoid = corners.map((corner) => corner.map((value) => value / 2));
    const lum = new Float32Array(W * H);
    for (let i = 0; i < lum.length; i++)
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    // On a small scan a Chinese character is one grey patch.
    const by = Math.round(line * (dense ? 0.3 : 0.12)),
      dark = strokes(lum, W, H, by),
      light = strokes(lum.map((value) => 255 - value), W, H, by),
      contrast = (hat) => quantile(sample(hat), 0.97),
      // On the dark frames the text is light.
      middle = quantile(sample(lum), 0.5),
      inverted = pale === "sure" || (pale ? middle < 150 : middle < 70 && contrast(light) > contrast(dark)),
      // White letters are as strong where the glass is lighter.
      hat = pale === "sure" ? light.map((value, i) => (value * 150) / Math.max(40, 235 - lum[i] + value)) : inverted ? light : dark,
      strong = quantile(sample(hat), 0.992),
      // An embossed paper has strokes of its own.
      weak = Math.max(7, strong * 0.2, quantile(sample(hat), 0.5) * 2.5),
      closed = new Uint8Array(W * H);
    for (const [left, top, right, bottom] of avoid)
      for (let y = Math.max(0, Math.floor(top)); y < Math.min(H, bottom); y++)
        closed.fill(1, y * W + Math.max(0, Math.floor(left)), y * W + Math.min(W, Math.ceil(right)));

    // A line across the whole box, fainter than the letters.
    let rule = null;
    if (bar) {
      const from = Math.round(W * 0.2),
        to = Math.round(W * 0.8),
        edge = Math.round(line * 0.3);
      let best = 3;
      for (let y = edge; y < H - edge; y++) {
        // As dark almost all along, which a row of letters never is.
        const row = hat.subarray(y * W + from, y * W + to),
          low = quantile(row, 0.2);
        if (low > best && quantile(row, 0.85) < low * 2) {
          best = low;
          rule = y;
        }
      }
    }

    // The letters: what has a strong stroke, with the weaker ones it touches.
    const mask = new Uint8Array(W * H),
      ink = hat.map((value) => (value > weak ? 1 : 0)),
      letters = [];
    if (rule !== null)
      for (let y = rule - RULE[0]; y <= rule + RULE[1]; y++)
        for (let x = 0; x < W; x++) if (hat[y * W + x] < strong * 0.6) ink[y * W + x] = 0;
    const take = (group, parted) => {
      const { left, right, top, bottom, width, height, pixels } = group,
        edge = Math.min(left, top, W - 1 - right, H - 1 - bottom);
      // The frame comes in from outside, or runs just inside.
      // White ones come down to it, clear of the sides.
      const low = pale === "sure" && Math.min(left, top, W - 1 - right) > line && width < line && height > line * 0.3;
      if (!edge && !low) return false;
      // The dot of an i in the first line is as close, but round.
      const dot = width < line * 0.25 && height < line * 0.25 && width < height * 2;
      // Nor does the frame stand across its own side, as the broken stem of an l.
      const across = Math.min(top, H - 1 - bottom) === edge ? height > width : width > height;
      if (edge < line * 0.12 && height < line * 0.3 && !dot && !across) return false;
      if (width > line * 1.6 && height < line * 0.12) return false;
      // Nor is it text when all in a corner that belongs to something else.
      if (pixels.every((i) => closed[i])) return false;
      if (!parted && (height > line * 1.9 || width > line * 9)) return false;
      for (const i of pixels) mask[i] = 1;
      letters.push(group);
      return true;
    };
    const joined = new Uint8Array(W * H);
    for (const group of groups(ink, W, H))
      if (group.pixels.some((i) => hat[i] > strong * 0.5) && !take(group))
        // Letters that touch the frame, or one another through the grain of the
        // paper, come apart by their darker part.
        for (const i of group.pixels) if (hat[i] > strong * 0.36 && !closed[i]) joined[i] = 1;
    if (joined.includes(1)) {
      const parted = new Uint8Array(W * H);
      for (const group of groups(joined, W, H))
        if (group.pixels.length > 3 && take(group, true))
          for (const i of group.pixels) parted[i] = 1;
      grow(parted, W, H, Math.max(1, Math.round(line * 0.06))).forEach((value, i) => {
        if (value && ink[i]) mask[i] = 1;
      });
    }

    for (const [x, y, reach] of discs.map((disc) => disc.map((value) => value / 2)))
      for (let Y = Math.max(0, Math.ceil(y - reach)); Y <= Math.min(H - 1, y + reach); Y++)
        for (let X = Math.max(0, Math.ceil(x - reach)); X <= Math.min(W - 1, x + reach); X++)
          if ((X - x) ** 2 + (Y - y) ** 2 <= reach * reach) mask[Y * W + X] = 1;
    // The mana symbols, by the colour of their discs.
    if (symbols) {
      const soft = grow(mask, W, H, Math.max(1, Math.round(line * 0.04))),
        taken = soft.map((value, i) => value || closed[i]),
        paper = paperOf(data, taken, W, H, line),
        off = new Float32Array(W * H).fill(-1),
        lighter = new Float32Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            base = paper(x, y);
          if (closed[i] || !base) continue;
          for (let c = 0; c < 3; c++)
            off[i] = Math.max(off[i], Math.abs(data[i * 4 + c] - base[c]));
          lighter[i] = lum[i] - (0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]);
        }
      // On a smooth paper even the faint ones show.
      const usual = quantile(sample(off).filter((value) => value >= 0), 0.4),
        limit = Math.min(14, Math.max(8, usual * 4)),
        far = off.map((value) => (value > limit ? 1 : 0)),
        // The disc itself is not dark, unlike a tangle of letters.
        pale = off.map((value, i) => (value > limit && hat[i] < strong * 0.12 ? 1 : 0));
      // Only the middle of a disc has all of it around: a letter is too thin, and
      // a watermark has far more of these places.
      const inner = Math.round(line * 0.2),
        reach = line * 0.46,
        filled = around(far, W, H, inner),
        faint = around(pale, W, H, inner),
        // Blurred scans have holes in the disc, but only a disc is lighter than the
        // paper all around a drawing.
        bright = around(lighter.map((value) => (value > limit ? 1 : 0)), W, H, inner),
        drawn = around(mask, W, H, inner),
        whole = (2 * inner + 1) ** 2,
        middles = filled.map((sum, i) =>
          (sum > whole * 0.88 && faint[i] > whole * 0.16) ||
          (bright[i] > whole * 0.3 && drawn[i] > whole * 0.15 && bright[i] + drawn[i] > whole * 0.75)
            ? 1
            : 0,
        );
      for (const group of groups(middles, W, H)) {
        if (group.height > line * 0.62 || group.width > line * 0.62) continue;
        const x = (group.left + group.right) / 2,
          y = (group.top + group.bottom) / 2;
        if (Math.min(x, y, W - 1 - x, H - 1 - y) < reach * 0.7) continue;
        for (let Y = Math.max(0, Math.ceil(y - reach)); Y <= Math.min(H - 1, y + reach); Y++)
          for (let X = Math.max(0, Math.ceil(x - reach)); X <= Math.min(W - 1, x + reach); X++)
            if ((X - x) ** 2 + (Y - y) ** 2 <= reach * reach && !closed[Y * W + X]) mask[Y * W + X] = 1;
      }
    }
    const { left, right, pitch } = measures(letters, W, H, line),
      words = new Uint8Array(W * H);
    // Not a stretch of the ribbon beside them, taller than a line and thin.
    for (const { pixels, width, height } of letters)
      if (height < line * 1.25 || width > height * 0.2) for (const i of pixels) words[i] = 1;
    return {
      small,
      mask,
      words,
      hat,
      strong,
      inverted,
      rule,
      left: left === null ? null : left * 2,
      right: right === null ? null : right * 2,
      pitch: pitch === null ? null : pitch * 2,
    };
  }

  // Where the lines start and end, and how far apart they are.
  function measures(letters, W, H, line) {
    const tall = letters.filter((group) => group.height > line * 0.22);
    if (!tall.length) return { left: null, right: null, pitch: null };
    const rows = new Float32Array(H);
    for (const group of tall)
      for (const i of group.pixels) rows[Math.floor(i / W)]++;
    const mean = rows.reduce((sum, n) => sum + n, 0) / H;
    let pitch = null,
      best = 0;
    for (let step = Math.round(line * 0.55); step < line * 1.7; step++) {
      let sum = 0;
      for (let y = 0; y + step < H; y++) sum += (rows[y] - mean) * (rows[y + step] - mean);
      if (sum > best) {
        best = sum;
        pitch = step;
      }
    }
    return {
      left: Math.min(...tall.map((group) => group.left)),
      right: Math.max(...tall.map((group) => group.right)),
      pitch,
    };
  }

  // Where each of `count` printed paragraphs is, as [top, bottom] in the box: the
  // widest gaps between lines are the ones between paragraphs. Null when there are
  // not as many lines. They go by the letters: what looks like a symbol between two of
  // them can be a spot of the art.
  const paragraphs = ({ mask, words, small, pitch }, count) =>
    (words && paragraphsIn(words, small, count, pitch)) || paragraphsIn(mask, small, count, pitch);
  function paragraphsIn(mask, { W, H }, count, pitch) {
    const lines = [];
    for (let y = 0; y < H; y++) {
      let marks = 0;
      for (let x = 0; x < W; x++) marks += mask[y * W + x];
      if (marks < 2) continue;
      const last = lines.at(-1);
      if (last && y - last[1] <= 2) last[1] = y;
      else lines.push([y, y]);
    }
    // A comma or an accent by itself goes with the line next to it, and one that is by
    // no line is a bit of the frame. Lines that touch count as one very tall one.
    const heights = lines.map(([top, bottom]) => bottom - top),
      tall = Math.min(quantile(heights, 0.7), quantile(heights, 0.5) * 1.5, (pitch || Infinity) * 0.45);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i][1] - lines[i][0] > tall * 0.4 || lines.length < 2) continue;
      const up = i ? lines[i][0] - lines[i - 1][1] : Infinity,
        down = i + 1 < lines.length ? lines[i + 1][0] - lines[i][1] : Infinity;
      if (Math.min(up, down) > tall * 0.4) {
        lines.splice(i--, 1);
        continue;
      }
      if (up <= down) lines[i - 1][1] = lines[i][1];
      else lines[i + 1][0] = lines[i][0];
      lines.splice(i--, 1);
    }
    if (lines.length < count) return null;
    const cuts = lines
      .slice(1)
      .map(([top], i) => ({ i: i + 1, gap: top - lines[i][1] }))
      .sort((a, b) => b.gap - a.gap)
      .slice(0, count - 1)
      .map((cut) => cut.i)
      .sort((a, b) => a - b);
    return [0, ...cuts].map((from, k) => [
      lines[from][0] * 2,
      lines[(cuts[k] ?? lines.length) - 1][1] * 2,
    ]);
  }

  function grow(mask, W, H, by) {
    const wide = new Uint8Array(W * H),
      round = [];
    for (let j = -by; j <= by; j++)
      for (let q = -by; q <= by; q++) if (j * j + q * q <= by * by + 1) round.push([q, j]);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        // Only the rim of a letter has anything to add.
        if (!mask[i]) continue;
        if (x && y && x < W - 1 && y < H - 1 && mask[i - 1] && mask[i + 1] && mask[i - W] && mask[i + W]) {
          wide[i] = 1;
          continue;
        }
        for (const [q, j] of round)
          if (x + q >= 0 && x + q < W && y + j >= 0 && y + j < H) wide[(y + j) * W + x + q] = 1;
      }
    return wide;
  }

  // The colour of the letters, from the middle of their strokes.
  function inkColor({ small: { data }, mask, hat, strong, inverted }) {
    const cores = [];
    for (let i = 0; i < mask.length; i++) if (mask[i] && hat[i] > strong * 0.85) cores.push(i);
    if (!cores.length) return [20, 18, 16];
    return [0, 1, 2].map((c) =>
      Math.round(quantile(sample(cores).map((i) => data[i * 4 + c]), inverted ? 0.7 : 0.3)),
    );
  }

  // The first dual lands have one frame inside another, the same on both sides:
  // what is behind a letter shows on the other half of the box.
  function mirror({ data, W, H }, gone, base) {
    const places = [];
    for (let i = 0; i < gone.length; i += 37) if (!gone[i]) places.push(i);
    const green = (i) => data[i * 4 + 1];
    // How different the two halves are when folded there: twice the middle.
    const folded = (sum, upright) => {
      let off = 0,
        n = 0;
      for (const i of places) {
        const x = i % W,
          y = (i - x) / W,
          X = upright ? x : sum - x,
          Y = upright ? sum - y : y;
        if (X < 0 || Y < 0 || X >= W || Y >= H || gone[Y * W + X]) continue;
        off += Math.abs(green(i) - green(Y * W + X));
        n++;
      }
      return n > 200 ? off / n : Infinity;
    };
    const best = (size, upright) => {
      let at = size - 1,
        least = Infinity;
      for (let sum = size - 1 - 16; sum <= size - 1 + 16; sum++) {
        const off = folded(sum, upright);
        if (off < least) [at, least] = [sum, off];
      }
      return [at, least];
    };
    const values = places.map(green),
      middle = quantile(values, 0.5),
      varied = values.reduce((sum, value) => sum + Math.abs(value - middle), 0) / values.length,
      [across, offAcross] = best(W, false),
      [down, offDown] = best(H, true);
    if (varied < 12 || Math.max(offAcross, offDown) > varied * 0.6) return;
    for (let i = 0; i < gone.length; i++) {
      if (!gone[i]) continue;
      const x = i % W,
        y = (i - x) / W,
        same = [
          [across - x, y],
          [x, down - y],
          [across - x, down - y],
        ].filter(([X, Y]) => X >= 0 && Y >= 0 && X < W && Y < H && !gone[Y * W + X]);
      if (!same.length) continue;
      for (let c = 0; c < 3; c++)
        base[c][i] =
          same.reduce((sum, [X, Y]) => sum + data[(Y * W + X) * 4 + c], 0) / same.length;
    }
  }

  // Puts paper where the text was. Gives back what the line before the flavor
  // text takes from it, to be drawn again somewhere else.
  function erase(whole, fullW, fullH, { small, mask, rule }, { line: gap, avoid = [], bands = false, watermark = false, halo = false }) {
    const { data, W, H } = small,
      line = gap / 2,
      thick = Math.ceil(line * 0.15),
      gone = grow(mask, W, H, Math.max(2, Math.round(line * 0.07)) + (halo ? 1 : 0));
    if (rule !== null)
      for (let y = Math.max(0, rule - RULE[0]); y <= Math.min(H - 1, rule + RULE[1]); y++)
        gone.fill(1, y * W + thick, (y + 1) * W - thick);
    // The last letters before such a corner lose their halo too.
    for (const [left, top, right, bottom] of halo ? [] : avoid)
      for (let y = Math.max(0, Math.floor(top / 2)); y < Math.min(H, bottom / 2); y++)
        for (let x = Math.max(0, Math.floor(left / 2)); x < Math.min(W, right / 2); x++)
          if (!mask[y * W + x]) gone[y * W + x] = 0;

    // Between the letters there are specks too small to be the paper: they have
    // the soft edge of the print all over.
    const specks = Uint8Array.from(gone, (value) => 1 - value);
    for (const group of groups(specks, W, H))
      if (group.pixels.length < (line * 0.3) ** 2) for (const i of group.pixels) gone[i] = 1;

    // The rim of the box, where its frame shows.
    const rim = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (Math.min(x, y, W - 1 - x, H - 1 - y) < thick) rim[y * W + x] = 1;
    for (const [left, top, right, bottom] of avoid)
      for (let y = Math.max(0, Math.floor(top / 2 - thick)); y < Math.min(H, bottom / 2 + thick); y++)
        for (let x = Math.max(0, Math.floor(left / 2 - thick)); x < Math.min(W, right / 2 + thick); x++)
          rim[y * W + x] = 1;

    // The paper without its grain, from the bare pixels ever closer by.
    const base = [0, 1, 2].map(() => new Float32Array(W * H)),
      settle = (bare, reach, first) => {
      const by = Math.max(1, Math.round(line * reach)),
        weight = around(bare, W, H, by),
        full = (2 * by + 1) ** 2;
      for (let c = 0; c < 3; c++) {
        const sum = around(bare.map((value, i) => value * data[i * 4 + c]), W, H, by);
        for (let i = 0; i < sum.length; i++) {
          if (weight[i] < 1) continue;
          const sure = first ? 1 : Math.min(1, weight[i] / full / 0.22);
          base[c][i] += (sum[i] / weight[i] - base[c][i]) * sure;
        }
      }
    };
    // First only from where nothing but paper can be.
    const beside = grow(gone, W, H, Math.round(line * 0.3)),
      mixed = watermark || bands,
      open = Float32Array.from(gone, (value, i) => (value || rim[i] || (beside[i] && !mixed) ? 0 : 1));
    settle(open, 6, true);
    settle(open, 1.6);
    settle(open, 0.7);
    const strays = (i) =>
      Math.max(...[0, 1, 2].map((c) => Math.abs(data[i * 4 + c] - base[c][i])));
    const free = [];
    for (let i = 0; i < open.length; i += 7) if (open[i]) free.push(strays(i));
    const usual = Math.min(quantile(free, 0.97), halo ? 16 : Infinity),
      bare = Float32Array.from(gone, (value) => 1 - value);
    for (let i = 0; i < gone.length; i++) {
      if (gone[i]) continue;
      // The frame says nothing about the paper next to it.
      if (rim[i]) bare[i] = strays(i) > Math.max(10, usual * 1.2) ? 0 : 1;
      // Around the letters of a blurred scan there is a shade of them.
      else if (beside[i] && !mixed && strays(i) > usual * 1.2) bare[i] = 1 - (gone[i] = 1);
    }
    for (const reach of [0.7, 0.3, 0.14, 0.06]) settle(bare, reach);

    // How rough the paper is.
    const rough = [];
    for (let i = 0; i < gone.length; i += 13)
      if (!gone[i]) rough.push(Math.abs(data[i * 4 + 1] - base[1][i]));
    const grainy = quantile(rough, 0.95);

    // Where a watermark ends behind a letter, the paper goes on in the direction
    // in which both sides of the letter are the same.
    const bareNear = (x, y, q, j) => {
      for (let k = 1; k < line; k++) {
        const X = x + q * k,
          Y = y + j * k;
        if (X < 0 || Y < 0 || X >= W || Y >= H) return null;
        if (!gone[Y * W + X]) return { far: k, i: (Y * W + X) * 4 };
      }
      return null;
    };
    const apart = (a, b) =>
      a && b
        ? Math.max(...[0, 1, 2].map((c) => Math.abs(data[a.i + c] - data[b.i + c])))
        : Infinity;
    for (let y = 0; watermark && y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!gone[i]) continue;
        const sides = [bareNear(x, y, -1, 0), bareNear(x, y, 1, 0)],
          ends = [bareNear(x, y, 0, -1), bareNear(x, y, 0, 1)],
          across = apart(...sides),
          down = apart(...ends);
        if (Math.max(across, down) < Math.max(30, grainy * 6)) continue;
        if (Math.min(across, down) > Math.max(6, grainy * 1.5)) continue;
        const [a, b] = across < down ? sides : ends;
        // The dark edge of the box is no part of the glass.
        if (halo && (rim[a.i / 4] || rim[b.i / 4])) continue;
        for (let c = 0; c < 3; c++)
          base[c][i] = (data[a.i + c] * b.far + data[b.i + c] * a.far) / (a.far + b.far);
      }

    if (bands) mirror(small, gone, base);

    // Between the pixels of the small one.
    const baseAt = (x, y, c) => {
      const u = Math.min(W - 1, Math.max(0, x / 2 - 0.25)),
        v = Math.min(H - 1, Math.max(0, y / 2 - 0.25)),
        left = Math.floor(u),
        top = Math.floor(v),
        right = Math.min(W - 1, left + 1),
        bottom = Math.min(H - 1, top + 1),
        across = u - left,
        down = v - top;
      return (
        (base[c][top * W + left] * (1 - across) + base[c][top * W + right] * across) * (1 - down) +
        (base[c][bottom * W + left] * (1 - across) + base[c][bottom * W + right] * across) * down
      );
    };
    const isBare = (x, y) =>
      x >= 0 && y >= 0 && x < fullW && y < fullH && x >> 1 < W && y >> 1 < H && !gone[(y >> 1) * W + (x >> 1)];

    // And the grain, from a bare spot not far away.
    const out = new Uint8ClampedArray(whole),
      CELL = Math.max(6, Math.round(gap * 0.3)),
      offsets = [],
      most = halo ? quantile(rough, 0.5) * 4 : Math.max(8, grainy * 1.5),
      grain = new Float64Array(3),
      here = new Float64Array(3);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 24; k++) {
      const angle = random() * Math.PI * 2,
        far = gap * (0.35 + 0.12 * k);
      offsets.push([Math.round(Math.cos(angle) * far), Math.round(Math.sin(angle) * far)]);
    }
    for (let y = 0; y < fullH; y++)
      for (let x = 0; x < fullW; x++) {
        if (isBare(x, y)) continue;
        const first = Math.floor(y / CELL) * 7 + Math.floor(x / CELL) * 3,
          i = (y * fullW + x) * 4;
        // The last odd row or column is not in the small one.
        if (!gone[Math.min(H - 1, y >> 1) * W + Math.min(W - 1, x >> 1)]) continue;
        grain.fill(0);
        for (let k = 0; k < offsets.length; k++) {
          const X = x + offsets[(first + k) % offsets.length][0],
            Y = y + offsets[(first + k) % offsets.length][1];
          if (!isBare(X, Y) || rim[(Y >> 1) * W + (X >> 1)]) continue;
          const at = (Y * fullW + X) * 4;
          let far = 0;
          for (let c = 0; c < 3; c++) {
            here[c] = whole[at + c] - baseAt(X, Y, c);
            far = Math.max(far, Math.abs(here[c]));
          }
          // The edge of something is not grain.
          if (far > most) continue;
          grain.set(here);
          break;
        }
        for (let c = 0; c < 3; c++) out[i + c] = baseAt(x, y, c) + grain[c];
      }
    let bar = null;
    if (rule !== null) {
      const height = (RULE[0] + RULE[1] + 1) * 2,
        top = (rule - RULE[0]) * 2;
      bar = { height, middle: RULE[0] * 2 + 1, change: new Float32Array(fullW * height * 3) };
      for (let j = 0; j < height; j++)
        for (let x = 0; x < fullW; x++) {
          const i = ((top + j) * fullW + x) * 4,
            letter = mask[Math.min(H - 1, (top + j) >> 1) * W + Math.min(W - 1, x >> 1)];
          for (let c = 0; c < 3; c++)
            bar.change[(j * fullW + x) * 3 + c] = letter ? 0 : whole[i + c] - out[i + c];
        }
    }
    whole.set(out);
    return bar;
  }

  // How much darker the paper gets towards the fold of an open book, on the left:
  // for each of the first `across` columns and each colour. `shade` takes it off
  // the pixels, or puts it back.
  function foldOf(data, W, H, across) {
    const paper = Array.from({ length: across + 1 }, (_, x) =>
      [0, 1, 2].map((c) => {
        const column = [];
        for (let y = 0; y < H; y += 2) column.push(data[(y * W + x) * 4 + c]);
        // Most of a column is paper, which is lighter than the letters.
        return quantile(column, 0.7);
      }),
    );
    const around = (x, c) => {
      const near = paper.slice(Math.max(0, x - 2), x + 3);
      return near.reduce((sum, value) => sum + value[c], 0) / near.length;
    };
    const flat = [0, 1, 2].map((c) => around(across, c));
    return paper.slice(0, across).map((_, x) => flat.map((value, c) => value - around(x, c)));
  }
  function shade(data, W, H, fold, by) {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < fold.length; x++)
        for (let c = 0; c < 3; c++) data[(y * W + x) * 4 + c] += by * fold[x][c];
  }

  return { find, paragraphs, inkColor, erase, foldOf, shade };
});
