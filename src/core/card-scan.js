/* Reading a scan of a card: where the window of the art is on it, and which
 * pixels are the printed name. Scans are not aligned with one another, and the
 * old cards were not even printed in the same place, so fixed measures leave a
 * sliver of the old art or eat a bit of the frame. It works on plain pixels, with
 * no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardScan = factory();
})(globalThis, function () {
  "use strict";
  // The size at which the lines of a frame are looked for.
  const WIDTH = 672,
    HEIGHT = 936;

  const luminance = (data, i) =>
    0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  // `part` of 0.5 is the median.
  const quantile = (values, part) => {
    const sorted = Float32Array.from(values).sort();
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))];
  };
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  /* ---- The window ---- */

  // How far out of place a window can be, in pixels of that size: the first
  // cards were cut and printed with far less care.
  const REACH = 6.5,
    LOOSE_REACH = 10,
    // How much one line can say, so that a strong one alone does not decide, and
    // from where on a side counts as seen.
    LOUD = 1.4,
    SEEN = 0.4;

  // For each side, how strongly the card changes from one pixel to the next at
  // every distance from where its edge should be: a line of the frame crosses
  // the whole card, a line of the art does not.
  function sideProfile(data, side, expected, part, [x0, y0, x1, y1]) {
    const lum = (x, y) => luminance(data, (y * WIDTH + x) * 4),
      upright = side === "left" || side === "right",
      outward = side === "left" || side === "top" ? -1 : 1,
      strengths = new Map();
    const strength = (at) => {
      if (strengths.has(at)) return strengths.get(at);
      const steps = [];
      if (upright) {
        if (at > 0 && at < WIDTH - 1)
          for (let y = y0; y < y1; y += 4)
            steps.push(Math.abs(lum(at + 1, y) - lum(at - 1, y)));
      } else if (at > 0 && at < HEIGHT - 1)
        for (let x = x0; x < x1; x += 4)
          steps.push(Math.abs(lum(x, at + 1) - lum(x, at - 1)));
      const found = steps.length ? quantile(steps, part) : 0;
      strengths.set(at, found);
      return found;
    };
    const quiet = [];
    for (let d = -LOOSE_REACH - 4; d <= LOOSE_REACH + 14; d++)
      quiet.push(strength(Math.round(expected + d * outward)));
    const floor = quantile(quiet, 0.5) + 2;
    // `distance` goes outward from the expected edge. The step between two
    // pixels is as strong on both, so it is read between them.
    return (distance) => {
      const at = expected + distance * outward - 0.5,
        low = Math.floor(at),
        rest = at - low,
        value = strength(low) * (1 - rest) + strength(low + 1) * rest;
      return clamp(Math.log((value + 2) / floor), 0, LOUD);
    };
  }

  // How well each place fits one side, comparing the lines around it with those
  // the frame has.
  function placesOf(data, side, expected, frame) {
    // Around the old window, where only two lines tell the place, a line of the
    // art must not pass for one: those of the frame have no gaps.
    const [left, top, right, bottom] = frame.art,
      // Well inside the window, for whatever crosses its corners.
      across = frame.inside
        ? [left * WIDTH + 24, top * HEIGHT + 30, right * WIDTH - 24, bottom * HEIGHT - 40].map(Math.round)
        : [120, 140, 552, 460],
      profile = sideProfile(data, side, expected, frame.lines ? 0.3 : 0.15, across),
      reach = frame.lines ? REACH : LOOSE_REACH,
      places = [];
    const lines = frame.lines?.[side],
      total = lines?.reduce((n, [, weight]) => n + weight, 0);
    for (let move = -reach; move <= reach; move += 0.5) {
      let score = 0;
      if (lines) {
        for (const [distance, weight] of lines)
          score += (weight / total) * profile(distance + move);
      } else {
        // The first frame had a bevel that varies, so its outer line is looked
        // for together with the inner one.
        const inner = profile(move),
          [near, far] = frame.bevel;
        for (let bevel = near; bevel <= far; bevel += 0.5)
          score = Math.max(
            score,
            (inner + profile(move + bevel)) / 2 - Math.abs(bevel - 10) * 0.03,
          );
      }
      places.push({ move, score });
    }
    return places;
  }
  // Two opposite sides at once: a scan is moved more than it is stretched. A side
  // that cannot be seen, such as black on black, goes along with the other.
  function seekPair(one, other, still) {
    let best = null;
    for (const a of one)
      for (const b of other) {
        const value =
          a.score +
          b.score -
          Math.abs(a.move + b.move) * 0.035 -
          (Math.abs(a.move) + Math.abs(b.move)) * still;
        if (!best || value > best.value) best = { value, a, b };
      }
    return [best.a, best.b];
  }

  // The window of a card, from its pixels at WIDTH x HEIGHT: `art` as in
  // `frame.art`, but as it is on this scan, and `sure` when the lines around it
  // are those of the frame.
  function findWindow(data, frame) {
    const [left, top, right, bottom] = frame.art,
      places = (side, expected) => placesOf(data, side, expected, frame),
      // Later cards were printed in the same place far more often.
      still = frame.lines ? 0.04 : 0.02,
      [l, r] = seekPair(
        places("left", left * WIDTH),
        places("right", right * WIDTH),
        still,
      ),
      [t, b] = seekPair(
        places("top", top * HEIGHT),
        places("bottom", bottom * HEIGHT),
        still,
      ),
      scores = [l.score, t.score, r.score, b.score],
      // The picture goes over half of the thin line around the window, so that
      // nothing of the old one is left beside it.
      out = 0.6;
    return {
      art: [
        left - (l.move + out) / WIDTH,
        top - (t.move + out) / HEIGHT,
        right + (r.move + out) / WIDTH,
        bottom + (b.move + out) / HEIGHT,
      ],
      scores,
      sure:
        Math.max(l.score, r.score) >= SEEN && Math.max(t.score, b.score) >= SEEN &&
        scores.reduce((n, score) => n + score, 0) >= 1.9,
    };
  }

  /* ---- The printed name ---- */

  // How far a pixel is from grey.
  const colour = (data, i) =>
    Math.max(data[i], data[i + 1], data[i + 2]) -
    Math.min(data[i], data[i + 1], data[i + 2]);

  // What each pixel has that its place on the bar does not explain, in `measure`:
  // how light it is or how much colour it has. The bar changes along the card,
  // and its bevel from one row to the next.
  function readBar(data, W, H, { top, bottom, inside }, measure) {
    const lum = new Float32Array(W * H);
    for (let i = 0; i < lum.length; i++) lum[i] = measure(data, i * 4);
    const step = Math.max(8, Math.round((bottom - top) * 1.2)),
      stops = [];
    for (let x = 0; x < W + step / 2; x += step / 2) {
      const values = [];
      for (let y = top; y < bottom; y++)
        for (let q = Math.max(0, x - step / 2); q < Math.min(W, x + step / 2); q += 2)
          values.push(lum[y * W + Math.floor(q)]);
      stops.push(values.length ? quantile(values, 0.5) : stops.at(-1));
    }
    const off = new Float32Array(W * H);
    for (let x = 0; x < W; x++) {
      const at = x / (step / 2),
        k = Math.min(stops.length - 2, Math.floor(at)),
        base = stops[k] + (stops[k + 1] - stops[k]) * (at - k);
      for (let y = 0; y < H; y++) off[y * W + x] = lum[y * W + x] - base;
    }
    // Letters are to one side of the bar, and cover up to half of a row.
    let dark = 0,
      light = 0;
    for (let y = top; y < bottom; y++)
      for (let x = 0; x < W; x += 2) {
        const value = off[y * W + x];
        if (value < 0) dark = Math.max(dark, -value);
        else light = Math.max(light, value);
      }
    const part = dark > light * 1.25 ? 0.62 : light > dark * 1.25 ? 0.38 : 0.5;
    for (let y = 0; y < H; y++) {
      // Below the bar is the bevel of the window, which only goes along it.
      const [from, to] = y < bottom ? [0, W] : inside,
        row = [];
      for (let x = from; x < to; x += 2) row.push(off[y * W + x]);
      if (!row.length) continue;
      const base = quantile(row, part);
      for (let x = from; x < to; x++) off[y * W + x] -= base;
    }
    return off;
  }

  // From where on a bar counts as one of a strong colour.
  const VIVID = 70;

  // The pieces of ink in `mask`, each with the box around it.
  function pieces(mask, W, H) {
    const seen = new Uint8Array(W * H),
      found = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || seen[i]) continue;
      const piece = { pixels: [i], left: W, right: 0, top: H, bottom: 0 };
      seen[i] = 1;
      for (let n = 0; n < piece.pixels.length; n++) {
        const at = piece.pixels[n],
          x = at % W,
          y = (at - x) / W;
        piece.left = Math.min(piece.left, x);
        piece.right = Math.max(piece.right, x);
        piece.top = Math.min(piece.top, y);
        piece.bottom = Math.max(piece.bottom, y);
        for (let j = Math.max(0, y - 1); j <= Math.min(H - 1, y + 1); j++)
          for (let q = Math.max(0, x - 1); q <= Math.min(W - 1, x + 1); q++) {
            const next = j * W + q;
            if (!mask[next] || seen[next]) continue;
            seen[next] = 1;
            piece.pixels.push(next);
          }
      }
      found.push(piece);
    }
    return found;
  }

  // `mask` with every pixel up to `by` away from it, in a circle.
  function widen(mask, W, H, by) {
    const wide = new Uint8Array(W * H),
      // How far the circle goes to each side on every row of it.
      half = Array.from({ length: 2 * by + 1 }, (_, k) => Math.floor(Math.sqrt(by * by + 1 - (k - by) ** 2)));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!mask[i]) continue;
        // Only the rim of a shape has anything to add to it.
        if (
          (!x || mask[i - 1]) &&
          (x === W - 1 || mask[i + 1]) &&
          (!y || mask[i - W]) &&
          (y === H - 1 || mask[i + W])
        ) {
          wide[i] = 1;
          continue;
        }
        for (let j = Math.max(-by, -y); j <= by && y + j < H; j++) {
          const row = (y + j) * W,
            reach = Math.min(by, half[j + by]);
          wide.fill(1, row + Math.max(0, x - reach), row + Math.min(W, x + reach + 1));
        }
      }
    return wide;
  }
  // The pixels up to three away from a piece, in the order of the strip. Only the part
  // of the strip around it is looked at.
  function ringOf(piece, W, H) {
    const left = Math.max(0, piece.left - 4),
      top = Math.max(0, piece.top - 4),
      w = Math.min(W, piece.right + 5) - left,
      h = Math.min(H, piece.bottom + 5) - top,
      own = new Uint8Array(w * h),
      ring = [];
    for (const i of piece.pixels) own[(Math.floor(i / W) - top) * w + (i % W) - left] = 1;
    widen(own, w, h, 3).forEach((near, k) => {
      if (near && !own[k]) ring.push((Math.floor(k / w) + top) * W + (k % w) + left);
    });
    return ring;
  }
  // The colour `ties` ask for at a place, the closer ones more: `by` gets the three
  // parts of it. Called for every pixel, so it makes nothing new.
  function weigh({ xs, ys, by: values }, x, y, soft, by) {
    let total = 0,
      red = 0,
      green = 0,
      blue = 0;
    for (let k = 0; k < xs.length; k++) {
      const across = xs[k] - x,
        down = ys[k] - y,
        far = across * across + down * down,
        weight = 1 / (far * Math.sqrt(far) + soft);
      total += weight;
      red += weight * values[k * 3];
      green += weight * values[k * 3 + 1];
      blue += weight * values[k * 3 + 2];
    }
    by[0] = red / total;
    by[1] = green / total;
    by[2] = blue / total;
  }
  // Ties as `weigh` takes them, each at a pixel and with the colour `read` gives. What
  // lies outside of the `low` and `high` parts of them is brought back to those.
  function tiesAt(pixels, W, read, low, high, slack = 0) {
    const xs = Float64Array.from(pixels, (i) => i % W),
      ys = Float64Array.from(pixels, (i) => Math.floor(i / W)),
      by = new Float64Array(pixels.length * 3);
    for (let c = 0; c < 3; c++) {
      const all = pixels.map((i) => read(i, c)),
        from = quantile(all, low) - slack,
        to = quantile(all, high) + slack;
      all.forEach((value, k) => (by[k * 3 + c] = clamp(value, from, to)));
    }
    return { xs, ys, by };
  }

  // The line the printed letters stand on: their feet end all at once, which is
  // the largest drop of ink between two rows.
  function baseline(mask, W, H, expected, reach) {
    const row = (y) => {
      let n = 0;
      for (let x = 0; x < W; x++) n += mask[y * W + x];
      return n;
    };
    let best = 0,
      found = null;
    const to = Math.min(H - 2, Math.round(expected + reach));
    for (let y = Math.max(2, Math.round(expected - reach)); y <= to; y++) {
      const drop = row(y - 1) + row(y - 2) - row(y) - row(y + 1);
      if (drop > best) {
        best = drop;
        found = y;
      }
    }
    return best > W * 0.02 ? found - 1 : expected;
  }

  /* The pixels of the name in a strip of the card, everything in pixels of it:
   * `bar` is [top, bottom], `inside` the window under it, `text` where the name
   * should start and `slack` how far before it that can be, `cap` the height of
   * the capitals and `base` the line they stand on. `room` is as far as the
   * name can go, `above` how high its letters are, in capitals, and `length`
   * how long it is when that is known. `tall` is for writing that fills the bar,
   * with no such line, `plain` leaves the colour of the bar out of it, and `light` is for the frames that print it light over its own shadow. */
  function findName(data, W, H, options) {
    const { bar, inside, text, slack, cap, reach, room = W, tall, light, plain, gold } = options,
      { length = Infinity, above = 1.32 } = options,
      [top, bottom] = bar,
      from = Math.max(0, Math.round(text - slack)),
      shades = readBar(data, W, H, { top, bottom, inside }, luminance);
    // Of the pixels where the name can be, how each differs from the bar.
    const sample = (read) => {
      const values = [];
      for (let y = top; y < bottom; y++)
        for (let x = from; x < Math.min(W, room); x += 2) values.push(read(y * W + x));
      return values;
    };
    // Some of these frames print the name in white and others in grey. Only the
    // white is lighter than the bar.
    const tones = sample((i) => shades[i]),
      white = light && quantile(tones, 0.985) > -0.7 * quantile(tones, 0.015),
      // On a bar of a strong colour the grey letters and their shadow are what
      // has none, while the veins of the marble do.
      vividness = quantile(sample((i) => colour(data, i * 4)), 0.5),
      vivid = light && !white && !plain && vividness > VIVID,
      tints = light ? readBar(data, W, H, { top, bottom, inside }, colour) : null,
      // The old gold bars go from light to dark in every direction, but keep the
      // same tone: white, black and the greys between them have none.
      tone = (i) => colour(data, i * 4) / Math.max(24, data[i * 4], data[i * 4 + 1]),
      usual = gold ? quantile(sample(tone), 0.6) : 0,
      off = gold
        ? shades.map((_, i) => -100 * clamp(1 - tone(i) / usual, 0, 1))
        : vivid
          ? tints
          : shades,
      ink = vivid ? (i) => -off[i] : (i) => Math.abs(off[i]),
      values = sample((i) => Math.max(0, ink(i))),
      spread = quantile(values, 0.985),
      // The grain of the bar, of which most of it is.
      grain = quantile(values, 0.4),
      limit = gold
        ? 45
        : vivid
        ? spread * 0.5
        : clamp(grain * 3.2, Math.max(11, spread * 0.13), spread * 0.4),
      mask = new Uint8Array(W * H);
    for (let i = 0; i < off.length; i++) if (ink(i) > limit) mask[i] = 1;
    const base = tall
        ? options.base
        : baseline(mask, W, H, options.base, reach),
      high = tall ? top : base - above * cap,
      low = tall ? bottom : Math.min(H, base + 0.62 * cap),
      start = text - slack * (tall ? 0.25 : 1);
    // A little before the start as well, for the tip of a letter that is there.
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (
          y < high ||
          y > low ||
          x < start - (tall ? 0 : cap * 0.35) ||
          x >= room ||
          (y >= bottom && (x < inside[0] || x >= inside[1])) ||
          (!tall && y > base + cap * 0.2 && x < inside[0])
        )
          mask[y * W + x] = 0;
    // Above and below the letters, what goes on along the bar is its own edge.
    for (let y = 0; y < H; y++) {
      const [from, to] = tall
        ? [top + cap * 0.12, bottom - cap * 0.12]
        : [base - cap * 1.02, base + cap * 0.1];
      if (y > from && y < to) continue;
      for (let x = 0, run = 0; x <= W; x++) {
        if (x < W && mask[y * W + x]) run++;
        else {
          if (run > cap * 1.2) mask.fill(0, y * W + x - run, y * W + x);
          run = 0;
        }
      }
    }
    const all = mask.slice();
    for (let y = 0; y < H; y++) mask.fill(0, y * W, y * W + Math.max(0, Math.ceil(start)));
    // How many pixels the edge of a letter takes: more on a blurry scan.
    const edges = [];
    for (let i = 1; i < off.length; i++)
      if (mask[i]) edges.push(Math.abs(off[i] - off[i - 1]));
    const steepest = edges.length ? quantile(edges, 0.998) : 0,
      soft = steepest ? clamp((spread / steepest) * 0.8, 1, 3) : 1;

    // Ink is what has some part of it far from the colour of the bar and the
    // height of a letter; the rest is the drawing of the frame.
    const strong = Math.max(limit * 1.3, spread * 0.42);
    // The veins of the marble are as dark as the shadow of the letters, but there
    // is nothing light over them: only the dark beside something light stays.
    const inked = white && !gold ? (i) => off[i] > strong : (i) => ink(i) > strong;
    if (white && !gold) {
      const lit = widen(
        mask.map((v, i) => (v && off[i] > strong * 0.7 ? 1 : 0)),
        W,
        H,
        Math.round(cap * 0.3),
      );
      for (let i = 0; i < mask.length; i++) if (!lit[i]) mask[i] = 0;
    }
    const kept = pieces(mask, W, H)
        .filter((piece) => {
          const { pixels, left, right } = piece,
            height = piece.bottom - piece.top + 1,
            width = right - left + 1;
          if (pixels.length < cap * 0.35) return false;
          if (!pixels.some(inked)) return false;
          // The edge of the frame, where the name could have started.
          if (left <= start + 2 && width < cap * 0.3) return false;
          if (width > cap * 0.9 && height < cap * 0.13) return false;
          if (tall) return true;
          // Letters stand on the line; dots and accents are above it, and a
          // comma or an apostrophe crosses one or the other.
          return piece.top < base + cap * 0.12 && piece.bottom > base - 1.35 * cap;
        })
        .sort((a, b) => a.left - b.left);
    // Past the first stretch wider than the space between two words are the
    // costs and the signs of some editions.
    let end = null;
    const name = [],
      // Specks before the first whole letter are not of the name.
      first = kept.findIndex((piece) => piece.bottom - piece.top > cap * 0.5);
    for (const piece of kept.slice(Math.max(0, first))) {
      if (end !== null && piece.left - end > cap * 1.05) break;
      if (name.length && piece.left > name[0].left + length) break;
      name.push(piece);
      end = Math.max(end ?? 0, piece.right);
    }
    // Nor are those after the last one.
    while (
      name.length > 1 &&
      name.at(-1).bottom - name.at(-1).top < cap * 0.35 &&
      name.at(-1).left - Math.max(...name.slice(0, -1).map((p) => p.right)) > cap * 0.3
    )
      name.pop();
    end = name.length ? Math.max(...name.map((piece) => piece.right)) : null;
    const taken = new Uint8Array(W * H),
      last = (name[0]?.left ?? 0) + length + cap * 0.35;
    for (const { pixels, right } of name)
      for (const i of pixels) if (i % W <= last || right <= last + cap) taken[i] = 1;
    // The tips of the letters that a scan leaves on their own.
    const beside = widen(taken, W, H, Math.round(cap * 0.2));
    for (const { pixels, left, right } of pieces(all.map((v, i) => (taken[i] ? 0 : v)), W, H))
      if (right - left < cap * 0.6 && pixels.every((i) => beside[i]))
        for (const i of pixels) taken[i] = 1;
    // The shadow fades out slowly, more so on a blurry scan.
    if (light) {
      const fringe = widen(taken, W, H, Math.round(cap * 0.16)),
        // Between white and its shadow there is a grey as light as the bar.
        grey = vividness > 40 ? -vividness * 0.55 : -Infinity;
      for (let i = 0; i < taken.length; i++)
        if (fringe[i] && (ink(i) > limit * 0.45 || tints[i] < grey)) taken[i] = 1;
    }
    return {
      mask: taken,
      off,
      shades,
      high,
      base,
      left: name[0]?.left ?? null,
      right: end,
      room,
      limit,
      soft,
    };
  }

  // The colour the name was printed in: that of the pixels furthest from the
  // bar, on the side most of them are. `light` for the frames that print it
  // light over its own shadow.
  function inkColor(data, mask, off, light) {
    const inked = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) inked.push(i);
    if (!inked.length) return light ? [240, 240, 236] : [20, 20, 20];
    const side = light
      ? 1
      : Math.sign(inked.reduce((n, i) => n + Math.sign(off[i]), 0)) || -1;
    inked.sort((a, b) => side * (off[b] - off[a]));
    const core = inked.slice(0, Math.max(1, Math.round(inked.length * 0.12)));
    return [0, 1, 2].map((c) =>
      Math.round(core.reduce((n, i) => n + data[i * 4 + c], 0) / core.length),
    );
  }

  // A piece cut in two where it has the fewest pixels, near its middle.
  function halves(piece, W) {
    const width = piece.right - piece.left + 1,
      columns = new Uint32Array(width);
    for (const i of piece.pixels) columns[(i % W) - piece.left]++;
    let cut = Math.floor(width / 2);
    for (let x = Math.ceil(width * 0.3); x < width * 0.7; x++)
      if (columns[x] < columns[cut]) cut = x;
    const at = piece.left + cut,
      part = (pixels, left, right) => ({ ...piece, pixels, left, right });
    return [
      part(piece.pixels.filter((i) => i % W < at), piece.left, at - 1),
      part(piece.pixels.filter((i) => i % W >= at), at, piece.right),
    ];
  }

  // The bar has its own drawing, so a letter is covered with another stretch of
  // it, from the same rows: the one that agrees best with what is around the
  // letter. `wide` are the pixels to cover, `bare` those that
  // show the bar and `clean` those that can be copied.
  // Gives back the pixels for which no stretch was free.
  function patch(data, out, W, H, { wide, bare, clean, room, cap }) {
    const some = (list, n) => {
        const every = Math.max(1, Math.floor(list.length / n));
        return list.filter((_, k) => k % every === 0);
      },
      done = bare.slice(),
      // The same stretch twice shows as a pattern.
      used = new Uint8Array(W * H),
      free = (x, y) => x >= 0 && x < W && y >= 0 && y < H && clean[y * W + x],
      queue = pieces(wide, W, H);
    const left = new Uint8Array(W * H);
    while (queue.length) {
      const piece = queue.pop(),
        width = piece.right - piece.left + 1,
        edge = some(ringOf(piece, W, H).filter((i) => done[i]), 160),
        inner = some(piece.pixels, 240);
      let best = null;
      // A scan can be a little askew, so the rows may be off by one or two.
      for (let up = -2; up <= 2 && edge.length >= 12; up++)
        for (let d = -piece.left; d < room - piece.right - 2; d++) {
          if (Math.abs(d) < width * 0.3) continue;
          if (inner.some((i) => !free((i % W) + d, Math.floor(i / W) + up))) continue;
          const move = up * W + d;
          let cost = 0,
            n = 0,
            tone = 0;
          for (const i of edge) {
            if (!free((i % W) + d, Math.floor(i / W) + up)) continue;
            n++;
            tone += luminance(data, (i + move) * 4);
            for (let c = 0; c < 3; c++)
              cost += Math.abs(out[i * 4 + c] - data[(i + move) * 4 + c]);
          }
          if (n < edge.length * 0.7) continue;
          tone /= n;
          // Of another shade altogether, as along the gold bars.
          if (cost / n > 80) continue;
          // A quiet stretch is better than one with a drawing cut in half.
          let drawing = 0,
            again = 0;
          for (const i of inner) {
            drawing += Math.abs(luminance(data, (i + move) * 4) - tone);
            again += used[i + move];
          }
          cost =
            cost / n + (drawing * 0.8 + again * 16) / inner.length + Math.abs(up);
          if (!best || cost < best.cost) best = { cost, d, up, move };
        }
      if (!best) {
        if (width > cap * 1.2) queue.push(...halves(piece, W));
        else for (const i of piece.pixels) left[i] = 1;
        continue;
      }
      // What the two places differ by on the edge is spread over the inside.
      const { d, up, move } = best,
        // A vein that ends at the letter must not colour all of it.
        ties = tiesAt(
          edge.filter((i) => free((i % W) + d, Math.floor(i / W) + up)),
          W,
          (i, c) => out[i * 4 + c] - data[(i + move) * 4 + c],
          0.12,
          0.88,
          6,
        ),
        by = [0, 0, 0];
      for (const i of piece.pixels) {
        const x = i % W,
          y = Math.floor(i / W);
        if (!free(x + d, y + up)) {
          left[i] = 1;
          continue;
        }
        weigh(ties, x, y, 4, by);
        for (let c = 0; c < 3; c++) out[i * 4 + c] = data[(i + move) * 4 + c] + by[c];
        done[i] = 1;
        used[i + move] = 1;
      }
    }
    return left;
  }

  // Covers the `left` pixels with the colours around them. What each row adds,
  // in `rows`, is kept apart: it is the bevel, which goes across the piece.
  function blend(data, out, W, H, { left, wide, bare, clean, rows }) {
    const spots = [];
    for (let i = 0; i < clean.length; i++) if (clean[i] && i % 7 === 0) spots.push(i);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const piece of pieces(left, W, H)) {
      const ring = ringOf(piece, W, H).filter((i) => bare[i] || (wide[i] && !left[i]));
      if (!ring.length) continue;
      const every = Math.max(1, Math.floor(ring.length / 700)),
        // The rim of a letter that was left there is not the bar.
        ties = tiesAt(
          ring.filter((_, k) => k % every === 0),
          W,
          (i, c) => out[i * 4 + c] - rows[Math.floor(i / W)][c],
          0.08,
          0.92,
        ),
        by = [0, 0, 0];
      for (const i of piece.pixels) {
        const x = i % W,
          y = (i - x) / W;
        weigh(ties, x, y, 60, by);
        // The grain of the print, from anywhere on the bar.
        const spot = spots[Math.floor(random() * spots.length)] ?? 0;
        for (let c = 0; c < 3; c++) {
          const grain = spot
            ? data[spot * 4 + c] - (data[(spot - 2) * 4 + c] + data[(spot + 2) * 4 + c]) / 2
            : 0;
          out[i * 4 + c] = rows[y][c] + by[c] + clamp(grain * 0.7, -10, 10);
        }
      }
    }
  }

  // Takes a name out of the strip, and `grow` pixels more around it for the soft
  // edge of the print. Each one gets the colour of the bare bar around it, with
  // the change of its row and the grain of a bare pixel nearby. No other pixel
  // is touched.
  function erase(data, W, H, { mask, off, limit, room, high, base }, grow, { bottom, inside, cap }) {
    // The face of some letters has the very colour of the bar: what is closed in
    // by ink is a letter as well.
    const close = Math.max(1, Math.round(cap * 0.1)),
      around = widen(mask, W, H, grow + close),
      rest = widen(around.map((v) => 1 - v), W, H, close),
      wide = rest.map((v, i) => (v && !mask[i] ? 0 : 1)),
      // What is left of a letter just outside of it does not tell the colour of
      // the bar either.
      near = widen(wide, W, H, Math.round(cap * 0.25)),
      bare = wide.map((v, i) => (v || (near[i] && Math.abs(off[i]) > limit * 0.6) ? 0 : 1)),
      // Further away nothing of the letters is mixed into the bar.
      clean = near.map((v) => 1 - v),
      // The disc of the first cost can begin a little before.
      costs = Math.min(W, Math.round(room - cap * 0.35));
    for (let y = 0; y < bottom; y++) clean.fill(0, y * W + costs, (y + 1) * W);
    // Beside the window the bevel turns, and no letter gets there.
    const turn = Math.min(bottom, Math.round(base + cap * 0.3));
    for (let y = turn; y < H; y++)
      for (let x = 0; x < W; x++)
        if (x < inside[0] || x >= inside[1]) wide[y * W + x] = 0;
    // Nor to the one along the top.
    wide.fill(0, 0, Math.max(0, Math.round(high - cap * 0.04)) * W);
    // What the row adds: the bevel of the bar and of the window.
    const rows = Array.from({ length: H }, (_, y) => {
      const [from, to] = y < bottom ? [0, W] : inside;
      return [0, 1, 2].map((c) => {
        const values = [];
        for (let x = from; x < to; x++)
          if (clean[y * W + x]) values.push(data[(y * W + x) * 4 + c]);
        return values.length > 5 ? quantile(values, 0.5) : null;
      });
    });
    for (let y = 0; y < H; y++)
      if (rows[y].includes(null)) rows[y] = rows[y - 1] || [0, 0, 0];
    // Behind the letters the bar has no edges, and few bare pixels to tell.
    const drawn = rows.slice(),
      reach = Math.round(cap * 0.3),
      upper = Math.max(reach, Math.round(base - cap) + reach),
      lower = Math.min(H - reach, Math.round(base) - reach);
    for (let y = upper - reach; y < lower + reach; y++) {
      const part = drawn.slice(clamp(y, upper, lower) - reach, clamp(y, upper, lower) + reach + 1);
      rows[y] = [0, 1, 2].map((c) => quantile(part.map((row) => row[c]), 0.5));
    }
    const out = new Uint8ClampedArray(data),
      left = patch(data, out, W, H, { wide, bare, clean, room: costs, cap });
    blend(data, out, W, H, { left, wide, bare, clean, rows });
    data.set(out);
  }

  return { WIDTH, HEIGHT, findWindow, findName, inkColor, pieces, widen, erase };
});
