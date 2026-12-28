/* Looks for the mold of a frame on a scan (core/card-mold.js), by its lines. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./mold-layer.js"));
  else root.MoldFind = factory(root.MoldLayer);
})(globalThis, function (MoldLayer) {
  "use strict";
  const { WIDTH, HEIGHT, clamp, mean } = MoldLayer;

  // The light of each pixel of a scan and how much it differs from the ones around it.
  function edgesOf(data) {
    const lum = new Float32Array(WIDTH * HEIGHT),
      edges = new Float32Array(WIDTH * HEIGHT);
    for (let i = 0; i < lum.length; i++)
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    for (let y = 1; y < HEIGHT - 1; y++)
      for (let x = 1; x < WIDTH - 1; x++) {
        const i = y * WIDTH + x;
        edges[i] = Math.max(Math.abs(lum[i + 1] - lum[i - 1]), Math.abs(lum[i + WIDTH] - lum[i - WIDTH]));
      }
    return { lum, edges };
  }

  // The outline of a mold: where it goes from art to frame at once. Each point has
  // the direction across the line, and `low` ones move with the type bar.
  function outlineOf(mask, { bar } = {}) {
    const points = [];
    for (let y = 6; y < HEIGHT - 6; y++)
      for (let x = 6; x < WIDTH - 6; x++) {
        const i = y * WIDTH + x;
        if (mask[i] < 128 || (x + y) % 2) continue;
        const across = mask[i + 1] - mask[i - 1],
          down = mask[i + WIDTH] - mask[i - WIDTH],
          size = Math.hypot(across, down);
        if (size < 90) continue;
        if (Math.min(mask[i - 1], mask[i + 1], mask[i - WIDTH], mask[i + WIDTH]) >= 128) continue;
        points.push({ x, y, across: across / size, down: down / size, low: !!bar && y >= bar[0] });
      }
    return points;
  }

  // How much of an outline has a line under it when moved by `dx`, `dy`, and stretched.
  function fit(edges, points, { dx, dy, sx = 1, sy = 1 }, step = 1) {
    let sum = 0,
      count = 0;
    const at = (x, y) => {
      const i = Math.round(y) * WIDTH + Math.round(x);
      return edges[i] || 0;
    };
    for (let n = 0; n < points.length; n += step) {
      const { across, down } = points[n],
        x = points[n].x * sx + dx,
        y = points[n].y * sy + dy;
      if (x < 8 || y < 8 || x > WIDTH - 9 || y > HEIGHT - 9) continue;
      let line = 0;
      for (let k = -2; k <= 0; k++) line = Math.max(line, at(x + across * k, y + down * k));
      // The art has lines too, but they are not only here.
      const beside = (at(x + across * 4, y + down * 4) + at(x + across * 6, y + down * 6)) / 2;
      sum += clamp((line - beside * 0.5) / 22, 0, 1);
      count++;
    }
    return count ? sum / count : 0;
  }

  // How strongly each row changes from the one above along the whole card: the letters
  // on a bar are gaps in it, not lines.
  function rowsOf(lum, [from, to] = [70, WIDTH - 70]) {
    const rows = new Float32Array(HEIGHT),
      steps = [];
    for (let y = 1; y < HEIGHT - 1; y++) {
      steps.length = 0;
      for (let x = from; x < to; x += 4) steps.push(Math.abs(lum[(y + 1) * WIDTH + x] - lum[(y - 1) * WIDTH + x]));
      rows[y] = steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.35)];
    }
    return rows;
  }
  // The same down the card: a frame has straight sides, and the art seldom does.
  function columnsOf(lum, [from, to]) {
    const columns = new Float32Array(WIDTH),
      steps = [];
    for (let x = 1; x < WIDTH - 1; x++) {
      steps.length = 0;
      for (let y = from; y < to; y += 4) steps.push(Math.abs(lum[y * WIDTH + x + 1] - lum[y * WIDTH + x - 1]));
      columns[x] = steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.35)];
    }
    return columns;
  }

  // Where the type bar is, by the `lines` it has: [row, weight] on the mold.
  function findBar(rows, { lines, drops: [least, most] }) {
    const total = lines.reduce((sum, [, weight]) => sum + weight, 0),
      all = [];
    for (let drop = least; drop <= most; drop++) {
      let score = 0;
      for (const [y, weight] of lines) {
        const line = rows[y + drop] || 0,
          beside = Math.min(rows[y + drop - 3] ?? 0, rows[y + drop + 3] ?? 0);
        score += (weight / total) * clamp((line - beside * 0.6) / 14, 0, 1);
      }
      all.push({ drop, score: score - Math.abs(drop) * 0.0006 });
    }
    return all.reduce((best, one) => (one.score > best.score ? one : best));
  }

  // Whether the border is there, in the places it would be: on some cards the art
  // goes on under it, down to the edge.
  function isDark(lum, places) {
    return places.every(([left, top, width, height]) => {
      let dark = 0,
        count = 0;
      for (let y = top; y < top + height; y += 3)
        for (let x = left; x < left + width; x += 3) {
          count++;
          if (lum[y * WIDTH + x] < 45) dark++;
        }
      return dark > count * 0.55;
    });
  }

  // How far some stretches of such profiles, each [profile, { from, values }], are from
  // where the mold has them, to a fraction of a pixel: the good places, best first.
  function slide(pieces, around, reach = 6) {
    const known = pieces.map(([profile, { from, values }]) => {
      const middle = mean(values);
      return {
        profile,
        from,
        count: values.length,
        lines: values.map((value) => value - middle),
        own: Math.sqrt(values.reduce((sum, value) => sum + (value - middle) ** 2, 0)),
      };
    });
    const at = (offset) =>
      mean(
        known.map(({ profile, from, count, lines, own }) => {
          const start = Math.floor(from + offset),
            part = from + offset - start;
          let sum = 0,
            squares = 0,
            both = 0;
          for (let n = 0; n < count; n++) {
            const value =
              Math.min(40, profile[start + n] || 0) * (1 - part) + Math.min(40, profile[start + n + 1] || 0) * part;
            sum += value;
            squares += value * value;
            both += value * lines[n];
          }
          return both / (own * Math.sqrt(Math.max(40, squares - (sum * sum) / count)));
        }),
      );
    const tries = [];
    for (let offset = around - reach; offset <= around + reach; offset += 0.5)
      tries.push({ offset, score: at(offset) });
    // Lines that run side by side can be taken for each other: every good place counts.
    return tries
      .filter(
        ({ score }, n) => score > 0.4 && score >= (tries[n - 1]?.score ?? -1) && score > (tries[n + 1]?.score ?? -1),
      )
      .map((best) => {
        for (const step of [0.25, 0.1, 0.1])
          for (const offset of [best.offset - step, best.offset + step]) {
            const score = at(offset);
            if (score > best.score) best = { offset, score };
          }
        return best;
      })
      .sort((a, b) => b.score - a.score);
  }

  const profiles = new WeakMap();
  function stretch(lum, { guides }, { dx, dy }) {
    if (!profiles.has(lum)) profiles.set(lum, new Map());
    const read = profiles.get(lum),
      // Each stretch says between which rows, or columns, its lines are looked for.
      pieces = (side) =>
        guides[side].map((guide) => {
          const key = [guide.rows, guide.columns].join();
          if (!read.has(key)) read.set(key, guide.rows ? columnsOf(lum, guide.rows) : rowsOf(lum, guide.columns));
          return [read.get(key), guide];
        }),
      middle = (side) => guides[side][0].from + guides[side][0].values.length / 2,
      line = (first, last, around) => {
        const from = middle(first),
          size = middle(last) - from,
          starts = slide(pieces(first), around),
          ends = slide(pieces(last), around);
        let best = { score: 0, move: around, scale: 1 };
        for (const a of [...starts, null])
          for (const b of [...ends, null]) {
            if (!a && !b) continue;
            const scale = a && b ? 1 + (b.offset - a.offset) / size : 1,
              score = (a?.score ?? 0) + (b?.score ?? 0) - Math.abs(scale - 1) * 25;
            if (score > best.score) best = { score, move: a ? a.offset + from - from * scale : b.offset, scale };
          }
        return [best.move, best.scale, best.score / 2];
      };
    const [x, sx, across] = line("left", "right", dx),
      [y, sy, down] = line("top", "bottom", dy);
    return { dx: x, dy: y, sx, sy, rails: [across, down] };
  }

  // The outline fits two pixels to each side of its line; this finds the middle of it.
  function snugAt(edges, points, place) {
    const at = (x, y) => Math.min(edges[Math.round(y) * WIDTH + Math.round(x)] || 0, 110);
    let best = { sum: -1 };
    for (let dy = place.dy - 2; dy <= place.dy + 2; dy++)
      for (let dx = place.dx - 2; dx <= place.dx + 2; dx++) {
        let sum = 0;
        for (const { x, y, across, down } of points) sum += at(x + dx, y + dy) + at(x + dx - across, y + dy - down);
        sum *= 1 - (Math.abs(dx - place.dx) + Math.abs(dy - place.dy)) * 0.01;
        if (sum > best.sum) best = { sum, dx, dy };
      }
    return { ...place, dx: best.dx, dy: best.dy };
  }

  // Where a mold is on a scan: { dx, dy, drop, score }. `drop` is how much lower the
  // type bar is than on the mold: cards with less text have it further down.
  // `print` is the edition of the card, as some sets print a frame larger than others.
  function find(look, mold, { set, collector_number: number } = {}) {
    const place = findPlace(look, mold, mold.sizes?.[`${set} ${number}`] || mold.sizes?.[set]);
    // Every side of the window has to be there, not only most of it.
    for (const [left, top, right, bottom] of mold.sides || []) {
      const side = mold.outline.filter(({ x, y }) => x >= left && x < right && y >= top && y < bottom);
      place.score = Math.min(place.score, fit(look.edges, side, place));
    }
    return place;
  }
  function findPlace({ lum, edges }, mold, size) {
    if (mold.border && isDark(lum, mold.border) === !!mold.open)
      return { score: 0, dx: 0, dy: 0, drop: 0, parts: [0, 0] };
    const points = (mold.outline ||= outlineOf(mold.mask, mold)).filter((point) => !mold.lines || !point.low);
    if (mold.guides) return findStretched(lum, edges, points, mold);
    // The scans of one set lie alike: `hold` is how much a pixel away from the usual
    // place has to be worth, and `within` how far any of them is.
    const { hold = 0.004, within = 4 } = mold,
      aside = Math.min(3, within),
      [sx, sy, left, top] = size || [1, 1, 0, 0],
      // The ones that are known to be larger are also known to be there.
      away = size ? 1 : within;
    let first = { score: -Infinity };
    for (let y = -away; y <= away; y++)
      for (let x = -aside; x <= aside; x++) {
        const far = Math.abs(x) + Math.abs(y),
          dx = left + x,
          dy = top + y,
          score = fit(edges, points, { dx, dy, sx, sy }, 3) - far * hold;
        if (score > first.score) first = { score, dx, dy, sx, sy, far };
      }
    first.score += first.far * (hold - 0.004);
    first.known = !!size;
    if (mold.snug) first = snugAt(edges, points, first);
    if (!mold.lines) return { ...first, drop: 0, parts: [first.score] };
    const bar = findBar(rowsOf(lum), mold);
    return {
      dx: first.dx,
      dy: first.dy,
      drop: bar.drop - first.dy,
      score: Math.min(first.score, bar.score),
      parts: [first.score, bar.score],
    };
  }

  // The same for a mold with `guides`: the outline and the sides count, each of them.
  function findStretched(lum, edges, points, mold) {
    const place = stretch(lum, mold, { dx: 0, dy: 0 }),
      {
        rails: [across, down],
        dx,
      } = place,
      drawn = fit(edges, points, place),
      least = Math.min(across, down);
    let score = drawn * 0.4 + (across + down) * 0.3;
    if (least < 0.5) score *= least + 0.5;
    // A card without the bars, such as an emblem, still has the sides.
    if (down < 0.55) score *= 0.6;
    // Far from its place and with vague sides: the art is wider than the mold's.
    if (Math.abs(dx) > 3.7 && across < 0.65) score *= 0.6;
    return { ...place, drop: 0, score, parts: [drawn, across, down] };
  }

  // Whether it is that mold: `accept` is the least score, or pairs of what its outline and
  // its type bar may have at least. A card with a size of its own was looked at by someone,
  // and only has to be there.
  // The text box is dark glass on these, and the same frame with a light one is another.
  function fits(place, { accept, dark }, { lum }) {
    if (
      typeof accept === "number"
        ? place.score < accept * (place.known ? 0.8 : 1)
        : !accept.some((least) => least.every((value, n) => (place.parts[n] ?? 1) >= value))
    )
      return false;
    if (!dark) return true;
    const [left, top, right, bottom] = dark;
    let light = 0,
      count = 0;
    for (let y = top + Math.max(0, place.drop); y < bottom; y += 3)
      for (let x = left; x < right; x += 3) {
        count++;
        if (lum[y * WIDTH + x] > 150) light++;
      }
    return light < count * 0.5;
  }

  // What the picture has to cover on that scan, in fractions of the card.
  function areaOf({ mask, glass, bar: [from, to] = [HEIGHT, HEIGHT] }, { dx, dy, drop, sx = 1, sy = 1 }) {
    const rows = new Uint16Array(HEIGHT),
      columns = new Uint16Array(WIDTH);
    for (let i = 0; i < mask.length; i++)
      if (mask[i] > 24 || glass?.[i] > 24) {
        rows[Math.floor(i / WIDTH)]++;
        columns[i % WIDTH]++;
      }
    const ends = (counts) => {
      const has = (count) => count > 5;
      return [counts.findIndex(has), counts.findLastIndex(has) + 1];
    };
    const [top, bottom] = ends(rows),
      [left, right] = ends(columns),
      low = bottom > from && bottom <= to ? drop : 0;
    return [
      left <= 2 ? 0 : (left * sx + dx) / WIDTH,
      top <= 2 ? 0 : (top * sy + dy) / HEIGHT,
      right >= WIDTH - 2 ? 1 : (right * sx + dx) / WIDTH,
      bottom >= HEIGHT - 2 ? 1 : (bottom * sy + dy + low) / HEIGHT,
    ].map((value) => clamp(value, 0, 1));
  }

  // Whether something of the art goes over the title bar: the line under it has one colour,
  // or slowly turns into another, and anything on top of it is a sudden change.
  function isTitleCovered(data, { dx, dy }) {
    let sudden = 0,
      count = 0;
    for (let x = 60 + dx; x < 612 + dx; x++) {
      const change = [101, 102].map((row) => {
        const at = (column) => ((row + dy) * WIDTH + column) * 4;
        return Math.max(
          ...[0, 1, 2].map((k) =>
            Math.abs((data[at(x + 2) + k] + data[at(x + 3) + k] - data[at(x - 2) + k] - data[at(x - 3) + k]) / 2),
          ),
        );
      });
      if (Math.min(...change) > 40) sudden++;
      count++;
    }
    return sudden > count * 0.015;
  }

  return { edgesOf, outlineOf, find, fits, areaOf, isTitleCovered };
});
