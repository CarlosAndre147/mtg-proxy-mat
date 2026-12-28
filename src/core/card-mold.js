/* Frames whose window is not a plain rectangle: the art runs to the edge of the
 * card, behind a crown or under bars of dark glass. Each has a mold, a picture of
 * the card where white is art and black is frame, made by comparing many cards of
 * the same frame. Here the mold is found on a scan and cut out of it. It works on
 * plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardMold = factory();
})(globalThis, function () {
  "use strict";
  // The size of the molds and of the scans they are looked for on.
  const WIDTH = 672,
    HEIGHT = 936;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

  /* ---- Finding it ---- */

  // The light of each pixel of a scan and how much it differs from the ones around it.
  function edgesOf(data) {
    const lum = new Float32Array(WIDTH * HEIGHT),
      edges = new Float32Array(WIDTH * HEIGHT);
    for (let i = 0; i < lum.length; i++)
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    for (let y = 1; y < HEIGHT - 1; y++)
      for (let x = 1; x < WIDTH - 1; x++) {
        const i = y * WIDTH + x;
        edges[i] = Math.max(
          Math.abs(lum[i + 1] - lum[i - 1]),
          Math.abs(lum[i + WIDTH] - lum[i - WIDTH]),
        );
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

  // How much of an outline has a line under it when moved by `dx`, `dy`.
  function fit(edges, points, dx, dy, step = 1) {
    let sum = 0,
      count = 0;
    const at = (x, y) => {
      const i = Math.round(y) * WIDTH + Math.round(x);
      return edges[i] || 0;
    };
    for (let n = 0; n < points.length; n += step) {
      const { across, down } = points[n],
        x = points[n].x + dx,
        y = points[n].y + dy;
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
  function rowsOf(lum) {
    const rows = new Float32Array(HEIGHT),
      steps = [];
    for (let y = 1; y < HEIGHT - 1; y++) {
      steps.length = 0;
      for (let x = 70; x < WIDTH - 70; x += 4)
        steps.push(Math.abs(lum[(y + 1) * WIDTH + x] - lum[(y - 1) * WIDTH + x]));
      rows[y] = steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.35)];
    }
    return rows;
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

  // Where a mold is on a scan: { dx, dy, drop, score }. `drop` is how much lower the
  // type bar is than on the mold: cards with less text have it further down.
  function find({ lum, edges }, mold) {
    if (mold.border && isDark(lum, mold.border) === !!mold.open) return { score: 0, dx: 0, dy: 0, drop: 0, parts: [0, 0] };
    const points = (mold.outline ||= outlineOf(mold.mask, mold)).filter((point) => !mold.lines || !point.low);
    let first = { score: -1 };
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const score = fit(edges, points, dx, dy, 3) - (Math.abs(dx) + Math.abs(dy)) * 0.004;
        if (score > first.score) first = { score, dx, dy };
      }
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

  // Whether it is that mold: each pair is the least its outline and its type bar may have.
  // The text box is dark glass on these, and the same frame with a light one is another.
  function fits(place, { accept, dark }, { lum }) {
    if (!accept.some((least) => least.every((value, n) => (place.parts[n] ?? 1) >= value))) return false;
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
  function areaOf({ mask, glass, bar: [from, to] = [HEIGHT, HEIGHT] }, { dx, dy, drop }) {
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
      left <= 2 ? 0 : (left + dx) / WIDTH,
      top <= 2 ? 0 : (top + dy) / HEIGHT,
      right >= WIDTH - 2 ? 1 : (right + dx) / WIDTH,
      bottom >= HEIGHT - 2 ? 1 : (bottom + dy + low) / HEIGHT,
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

  /* ---- Cutting it out ---- */

  // A layer of the mold as it lies on a scan of W x H, from 0 to 1.
  function lay(mask, mold, { dx, dy, drop }, W, H) {
    const out = new Float32Array(W * H),
      across = WIDTH / W,
      [from, to] = mold.bar || [HEIGHT, HEIGHT];
    // Where each column falls on the mold: the one on its left, and how far past it.
    const lefts = new Uint16Array(W),
      parts = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const column = clamp((x + 0.5) * across - 0.5 - dx, 0, WIDTH - 1.001);
      lefts[x] = Math.floor(column);
      parts[x] = column - lefts[x];
    }
    for (let y = 0; y < H; y++) {
      let row = ((y + 0.5) * HEIGHT) / H - 0.5 - dy;
      // The art grows with the bar, and the text box gets shorter.
      if (row >= from + Math.min(0, drop) && row < to) row = Math.max(Math.min(from, row), row - drop);
      row = clamp(row, 0, HEIGHT - 1.001);
      const above = Math.floor(row) * WIDTH,
        b = row - Math.floor(row);
      for (let x = 0; x < W; x++) {
        const i = above + lefts[x],
          a = parts[x],
          one = mask[i],
          two = mask[i + 1],
          three = mask[i + WIDTH],
          four = mask[i + WIDTH + 1];
        // Nearly all of a mold is one thing or the other.
        out[y * W + x] =
          one === two && one === three && one === four
            ? one / 255
            : ((one * (1 - a) + two * a) * (1 - b) + (three * (1 - a) + four * a) * b) / 255;
      }
    }
    return out;
  }

  // Turns the pixels of a scan into the frame alone, see-through where the art was.
  // `shapes` names what lies over the text box of this card, "power" and the stamp,
  // and `signs` counts the mana and tap symbols of the "title" and of the "box".
  function cut(data, W, H, mold, place, { shapes = [], signs = {}, glassOf = {} } = {}) {
    const art = lay(mold.mask, mold, place, W, H),
      scale = W / WIDTH,
      tab = shapes.includes("tab") && mold.tab && hasTab(data, W, mold.tab, place) && mold.tab;
    if (mold.fades) paintFades(data, W, H, mold, place);
    for (const name of shapes) if (mold.over?.[name]) carve(art, W, H, mold.over[name], place);
    if (tab) carve(art, W, H, tab.outer, place);
    for (let i = 0; i < art.length; i++) data[i * 4 + 3] = Math.round(255 * (1 - art[i]));
    if (mold.glass) {
      const glass = lay(mold.glass, mold, place, W, H);
      for (const name of shapes) if (mold.shapes?.[name]) carve(glass, W, H, mold.shapes[name], place);
      for (const name of shapes)
        if (mold.onBar?.[name]) carve(glass, W, H, mold.onBar[name], { dx: place.dx, dy: place.dy + place.drop });
      if (tab) carve(glass, W, H, tab.inner, place, 1);
      if (mold.rise) sinkLine(data, W, glass, mold, place);
      // The line at the foot has no glass: it is printed over the art itself.
      if (mold.zones.foot) {
        const [left, top, right, bottom] = mold.zones.foot.map((value) => Math.round(value * scale));
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) glass[y * W + x] = art[y * W + x];
      }
      for (const [name, zone] of Object.entries(mold.zones)) {
        const [left, top, right, bottom] = zone.map((value) => value * scale),
          move = (name === "title" || name === "foot" ? place.dy : place.dy + place.drop) * scale;
        cleanGlass(data, W, H, glass, {
          name,
          signs: signs[name] || 0,
          anew: glassOf[name],
          left: Math.round(left),
          right: Math.round(right),
          top: Math.round(top + move),
          bottom: Math.round(bottom + (name === "box" ? place.dy * scale : move)),
          scale,
          faint:
            tab && name === "box" && shapes.includes("tab-power") &&
            tab.power.map((value, n) => Math.round((value + (n % 2 ? place.dy : place.dx)) * scale)),
        }, art);
      }
    }
  }

  // Whether the frame leaves the text box in a tab: it has one colour all along.
  function hasTab(data, W, { line, like }, { dx, dy }) {
    const scale = W / WIDTH,
      at = ([x, y]) => (Math.round((y + dy) * scale) * W + Math.round((x + dx) * scale)) * 4,
      own = at(like);
    return line.every((point) => {
      const p = at(point);
      return Math.hypot(data[p] - data[own], data[p + 1] - data[own + 1], data[p + 2] - data[own + 2]) < 75;
    });
  }

  // The line around a type bar with nothing but art above it, which shows through more
  // and more on the way up.
  function sinkLine(data, W, glass, { rise: [from, to], zones: { type } }, { dy, drop }) {
    const scale = W / WIDTH,
      [left, top, right] = type.map((value) => value * scale),
      end = (to + dy + drop) * scale,
      start = (from + dy + drop) * scale;
    for (let y = Math.round(top + (dy + drop - 4) * scale); y < end; y++) {
      const part = clamp((y - start) / (end - start), 0, 1) ** 1.5;
      for (let x = Math.round(left - 4 * scale); x < right + 4 * scale; x++) {
        const i = y * W + x;
        data[i * 4 + 3] *= part + (1 - part) * glass[i];
      }
    }
  }

  // Takes a shape, given by its corners, out of a layer, or puts it in.
  function carve(layer, W, H, corners, { dx, dy }, put = 0) {
    const scale = W / WIDTH,
      points = corners.map(([x, y]) => [(x + dx) * scale, (y + dy) * scale]),
      xs = points.map(([x]) => x),
      ys = points.map(([, y]) => y);
    const inside = (x, y) => {
      let odd = false;
      for (let n = 0, m = points.length - 1; n < points.length; m = n++) {
        const [ax, ay] = points[n],
          [bx, by] = points[m];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
      }
      return odd;
    };
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.max(...ys)); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.max(...xs)); x++) {
        const corner = inside(x, y);
        let part = 0;
        // Only along the edge is a pixel partly in.
        if (corner === inside(x + 1, y) && corner === inside(x, y + 1) && corner === inside(x + 1, y + 1)) part = corner ? 1 : 0;
        else for (const b of [0.17, 0.5, 0.83]) for (const a of [0.17, 0.5, 0.83]) part += inside(x + a, y + b) / 9;
        layer[y * W + x] = put ? Math.max(layer[y * W + x], part) : Math.min(layer[y * W + x], 1 - part);
      }
  }

  // Where the art fades into the border, what is left of it takes the colour the
  // border has further on.
  function paintFades(data, W, H, mold, { dy, drop }) {
    const scale = H / HEIGHT,
      side = Math.round(mold.fades.side * (W / WIDTH));
    for (const { rows, like, low } of mold.fades.places) {
      const move = dy + (low ? drop : 0),
        source = Math.round((like + move) * scale);
      for (let y = Math.round((rows[0] + move) * scale); y < (rows[1] + move) * scale; y++)
        for (let x = 0; x < side; x++)
          for (const column of [x, W - 1 - x]) {
            const to = (y * W + column) * 4,
              from = (source * W + column) * 4;
            for (let k = 0; k < 3; k++) data[to + k] = data[from + k];
          }
    }
  }

  /* ---- The dark glass ---- */

  // How much of the art goes through it, when that cannot be told from the scan.
  const THROUGH = 0.42;

  function widen(mask, W, H, by) {
    const wide = Uint8Array.from(mask);
    for (let turn = 0; turn < by; turn++) {
      const from = Uint8Array.from(wide);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (from[i]) continue;
          if (
            (x && from[i - 1]) || (x < W - 1 && from[i + 1]) ||
            (y && from[i - W]) || (y < H - 1 && from[i + W])
          )
            wide[i] = 1;
        }
    }
    return wide;
  }
  function blur(values, W, H, by) {
    let from = values;
    for (const [next, count, stride, lines] of [[1, W, W, H], [W, H, 1, W]]) {
      const to = new Float32Array(W * H);
      for (let line = 0; line < lines; line++) {
        let sum = 0;
        const at = (n) => from[line * stride + clamp(n, 0, count - 1) * next];
        for (let n = -by; n <= by; n++) sum += at(n);
        for (let n = 0; n < count; n++) {
          to[line * stride + n * next] = sum / (by * 2 + 1);
          sum += at(n + by + 1) - at(n - by);
        }
      }
      from = to;
    }
    return from;
  }
  // The colours the discs come out with on the scans.
  const HIDDEN = [[155, 185, 165], [240, 232, 205]],
    DISCS = [[204, 196, 193], [250, 244, 214], [180, 215, 235], [180, 170, 166], [235, 160, 130], [160, 200, 165]];
  // The discs of mana and of tapping: a round edge of one light colour, whatever is
  // drawn inside, with something darker around. A white ring is the letter O.
  // `covered` is how many of the 24 points of its edge the drawing may cover.
  const TURNS = 24;
  const ringOf = (reach, w) =>
    Int32Array.from({ length: TURNS }, (_, n) => {
      const angle = (n * 2 * Math.PI) / TURNS;
      return Math.round(Math.sin(angle) * reach) * w + Math.round(Math.cos(angle) * reach);
    });
  function findDiscs(light, colourAt, w, h, { sizes: [least, most], covered, colours: known = DISCS, close = 26, enough = TURNS - covered }) {
    const found = [];
    const ring = (reach) => ringOf(reach, w),
      lightsOn = (steps, middle) => Array.from(steps, (step) => light[middle + step]).sort((p, q) => p - q),
      middleLight = (steps, middle) => lightsOn(steps, middle)[TURNS >> 1],
      isDark = Uint8Array.from(light, (value) => (value < 130 ? 1 : 0));
    for (let reach = Math.round(least); reach <= most; reach++) {
      const edge = ring(reach * 0.92),
        outside = ring(reach * 1.16),
        room = Math.ceil(reach * 1.16) + 1;
      
      for (let y = room; y < h - room; y += 2)
        for (let x = room; x < w - room; x += 2) {
          const middle = y * w + x;
          let dark = 0;
          for (let n = 0; n < TURNS && dark <= covered; n++) dark += isDark[middle + edge[n]];
          if (dark > covered) continue;
          // Nothing is as light as the lightest point of the edge, and it needs dark around.
          let lightest = 0,
            darker = 0;
          for (let n = 0; n < TURNS; n++) lightest = Math.max(lightest, light[middle + edge[n]]);
          for (let n = 0; n < TURNS; n++) if (light[middle + outside[n]] < lightest - 25) darker++;
          if (darker < 17) continue;
          // The colour of the disc itself, in the middle of the points it shows on.
          const usual = lightsOn(edge, middle)[TURNS - 1 - ((TURNS - dark) >> 1)];
          let same = 0,
            around = 0;
          for (let n = 0; n < TURNS; n++) {
            if (Math.abs(light[middle + edge[n]] - usual) < close) same++;
            if (light[middle + outside[n]] < usual - 25) around++;
          }
          if (same < enough || around < 17) continue;
          // A round letter has the same glass inside as around it.
          const within = middleLight(ring(reach * 0.4), middle),
            beyond = middleLight(outside, middle);
          if (beyond > 25 && Math.abs(within - beyond) < 12) continue;
          const colours = Array.from(edge).filter((step) => Math.abs(light[middle + step] - usual) < close).map((step) => colourAt(middle + step)),
            [r, g, b] = [0, 1, 2].map((k) => colours.map((c) => c[k]).sort((p, q) => p - q)[colours.length >> 1]);
          if (!known.some((c) => Math.hypot(r - c[0], g - c[1], b - c[2]) < 42)) continue;
          const score = around + same + reach * 0.05,
            other = found.findIndex((one) => Math.hypot(one.x - x, one.y - y) < reach);
          if (other < 0) found.push({ x, y, reach, score });
          else if (score > found[other].score) found[other] = { x, y, reach, score };
        }
    }
    return found.sort((one, other) => other.score - one.score);
  }

  // The mana on the title bar is always in the same place: discs of one size, side by
  // side from the right end.
  function manaDiscs(light, w, h, { count, right, scale }) {
    const reach = 15.5 * scale,
      edge = ringOf(reach * 0.93, w),
      outside = ringOf(reach * 1.12, w);
    let best = { score: -Infinity };
    for (let y = Math.round(h / 2 - 5 * scale); y <= h / 2 + 3 * scale; y++)
      for (let x = Math.round(right - 7 * scale); x <= right + 5 * scale; x++)
        for (const pitch of [34.5, 35, 35.5]) {
          const places = Array.from({ length: count }, (_, n) => Math.round(x - n * pitch * scale));
          let score = 0;
          for (const place of places)
            for (let n = 0; n < TURNS; n++) score += light[y * w + place + edge[n]] - light[y * w + place + outside[n]];
          if (score > best.score) best = { score, places, y };
        }
    return best.places.map((x) => ({ x, y: best.y, reach }));
  }

  // Marks the letters: the lightest thing on the glass. What shows of the old art may
  // be light too, and how light is told by how much the glass varies.
  function inkOf(ink, light, inside, grounds, w, h, least, [highest, lowest]) {
    const letters = [], plain = [];
    for (let i = 0; i < ink.length; i += 3) {
      if (inside[i] < 0.95) continue;
      const over = light[i] - grounds[Math.floor(i / w)];
      if (over > 45 && light[i] > 150) letters.push(light[i]);
      else if (over < 45) plain.push(over);
    }
    const white = letters.sort((p, q) => p - q)[Math.floor(letters.length * 0.9)] || 255,
      varies = Math.sqrt(mean(plain.map((over) => over * over)) || 0),
      seen = new Uint8Array(ink.length);
    const isLight = (i) => {
      const ground = grounds[Math.floor(i / w)];
      return inside[i] > 0.5 && light[i] > Math.max(120, ground + (white - ground) * 0.45, ground + varies * 2);
    };
    for (let start = 0; start < ink.length; start++) {
      if (seen[start] || !isLight(start)) continue;
      const piece = [start];
      let top = 0,
        first = h,
        last = 0;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++) {
        const y = Math.floor(piece[n] / w);
        top = Math.max(top, light[piece[n]] - grounds[y]);
        first = Math.min(first, y);
        last = Math.max(last, y);
        for (const next of [piece[n] - 1, piece[n] + 1, piece[n] - w, piece[n] + w])
          if (next >= 0 && next < ink.length && !seen[next] && isLight(next)) {
            seen[next] = 1;
            piece.push(next);
          }
      }
      const ground = grounds[Math.floor(start / w)];
      if (last < highest || first > lowest) continue;
      if (piece.length >= least && top > Math.min(varies * 3.4, (white - ground) * 0.88)) for (const i of piece) ink[i] = 1;
    }
  }

  // The power of the other side is written in grey.
  function inkFaint(ink, light, w, [left, top, right, bottom]) {
    const lights = [];
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) lights.push(light[y * w + x]);
    lights.sort((p, q) => p - q);
    const ground = lights[lights.length >> 1],
      grey = lights[Math.floor(lights.length * 0.97)];
    if (grey - ground < 25) return;
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) if (light[y * w + x] > ground + (grey - ground) * 0.5) ink[y * w + x] = 1;
  }

  // Takes off what is too small or too big to be a letter of the line at the foot.
  function dropBlots(ink, w, h, [least, widest, tallest]) {
    const seen = new Uint8Array(ink.length);
    for (let start = 0; start < ink.length; start++) {
      if (!ink[start] || seen[start]) continue;
      const piece = [start];
      let left = w, right = 0, top = h, bottom = 0;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++) {
        const x = piece[n] % w, y = Math.floor(piece[n] / w);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        for (const next of [piece[n] - 1, piece[n] + 1, piece[n] - w, piece[n] + w])
          if (ink[next] && !seen[next]) {
            seen[next] = 1;
            piece.push(next);
          }
      }
      if (piece.length < least || right - left > widest || bottom - top > tallest) for (const i of piece) ink[i] = 0;
    }
  }

  // One pane: the letters stay as printed, and behind them goes glass that lets the
  // new picture through as it did the old one.
  function cleanGlass(data, W, H, glass, { name, signs, left, top, right, bottom, scale, faint, anew }, art) {
    const w = right - left,
      h = bottom - top,
      size = w * h,
      light = new Float32Array(size),
      inside = new Float32Array(size),
      // Where each pixel of the pane is on the scan.
      places = new Int32Array(size),
      at = (i) => places[i];
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) places[i] = ((top + y) * W + left + x) * 4;
    for (let i = 0; i < size; i++) {
      const p = at(i);
      light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      inside[i] = glass[p / 4];
    }
    // The letters, and around them how far each pixel is from the light of one.
    const ink = new Uint8Array(size),
      grounds = groundsOf(light, inside, w, h);
    if (name === "foot") {
      // Over the art itself, a letter is a thin white thing: lighter than what is around.
      const wide = blur(light, w, h, Math.round(8 * scale));
      const strokes = light.map((value, i) => {
        const p = at(i),
          grey = Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]);
        return grey > 45 ? 0 : value - wide[i];
      });
      for (let i = 0; i < size; i++) if (inside[i] > 0.5 && light[i] > 175 && strokes[i] > 45) ink[i] = 1;
      dropBlots(ink, w, h, [2 * scale * scale, 26 * scale, 16 * scale]);
    } else inkOf(ink, light, inside, grounds, w, h, 2.5 * scale * scale, name === "box" ? [0, h] : [h / 2 - 16 * scale, h / 2 + 14 * scale]);
    // No letter there has a colour: that is what is left of the art.
    if (name === "title")
      for (let i = 0; i < size; i++) {
        const p = at(i);
        if (ink[i] && Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]) > 60) ink[i] = 0;
      }
    if (faint) inkFaint(ink, light, w, [faint[0] - left, faint[1] - top, faint[2] - left, faint[3] - top]);
    // The shiny edge along the top of a bar is above every letter and symbol.
    const shiny = name === "title" || name === "type" ? Math.round(h / 2 - 17.5 * scale) : 0;
    ink.fill(0, 0, Math.max(0, shiny) * w);
    const colourAt = (i) => {
      const p = at(i);
      return [data[p], data[p + 1], data[p + 2]];
    };
    const discs = { sizes: [7 * scale, 14.5 * scale], covered: 9 };
    // All of them have one size on a card; a round letter is smaller.
    const alike = (list, [first] = list) =>
        list.filter((one) => Math.abs(one.reach - first.reach) <= Math.max(2, first.reach * 0.12)),
      found =
        name === "title" && signs
          ? manaDiscs(light, w, h, { count: signs, right: 608 * scale - left, scale })
          : name === "box" && signs
            ? alike(findDiscs(light, colourAt, w, h, discs)).slice(0, signs)
            : [];
    // The tree of the green one and the sun of the white one hide more of the edge.
    if (name === "box" && found.length < signs)
      for (const one of findDiscs(light, colourAt, w, h, { ...discs, covered: 11, colours: HIDDEN, close: 45, enough: 13 })) {
        const apart = found.every(({ x, y }) => Math.hypot(one.x - x, one.y - y) > one.reach * 1.5),
          like = !found.length || Math.abs(one.reach - found[0].reach) <= Math.max(2, found[0].reach * 0.12);
        if (apart && like && found.length < signs) found.push(one);
      }
    // With the art over the letters they are written again, and only the mana is kept.
    if (anew) ink.fill(0);
    for (const { x, y, reach } of found)
      for (let i = 0; i < size; i++)
        if (Math.hypot((i % w) - x, Math.floor(i / w) - y) <= reach) ink[i] = 1;
    const near = widen(ink, w, h, Math.round(3.2 * scale));
    // The symbol of the set has colours of its own.
    const mark = name === "type" ? [0.81 * W - left, 0.92 * W - left] : null;
    if (mark) for (let i = 0; i < size; i++) if (i % w > mark[1]) ink[i] = 0;
    // The glass is shaded along its ends, which are round: a column counts from there.
    const from = new Int32Array(h).fill(-1),
      to = new Int32Array(h).fill(-1);
    for (let i = 0; i < size; i++)
      if (inside[i] > 0.5) {
        const y = Math.floor(i / w);
        if (from[y] < 0) from[y] = i % w;
        to[y] = i % w;
      }
    const columnOf = (x, y) =>
      from[y] < 0 || name === "box" ? x : clamp(x < w / 2 ? x - from[y] : w - 1 - (to[y] - x), 0, w - 1);

    // The light along its upper edge.
    const gleam = from.findIndex((x) => x >= 0) + 2.5 * scale;
    // What the glass looks like without letters: a colour for each row and column.
    const plain = [];
    for (let i = 0; i < size; i++)
      if (inside[i] > 0.95 && !near[i] && !(mark && i % w > mark[0])) plain.push(i);
    if (plain.length < size * 0.05) return;
    const rows = [0, 1, 2].map(() => new Float32Array(h)), columns = [0, 1, 2].map(() => new Float32Array(w)),
      inRow = new Float32Array(h), inColumn = new Float32Array(w), all = [0, 0, 0];
    for (const i of plain) {
      const p = at(i), y = Math.floor(i / w), x = columnOf(i % w, y);
      inRow[y]++; inColumn[x]++;
      for (let k = 0; k < 3; k++) {
        rows[k][y] += data[p + k]; columns[k][x] += data[p + k]; all[k] += data[p + k];
      }
    }
    for (let k = 0; k < 3; k++) all[k] /= plain.length;
    const smooth = (sums, counts, by, middle) => {
      const values = Float32Array.from(sums), out = new Float32Array(sums.length);
      for (let n = 0; n < out.length; n++) {
        // Narrow at the ends, where the edge of the glass is, and wide in the middle.
        const reach = Math.min(by, Math.max(0, Math.min(n, out.length - 1 - n) - Math.round(scale)));
        let sum = 0, count = 0;
        for (let j = n - reach; j <= n + reach; j++) {
          sum += values[j]; count += counts[j];
        }
        out[n] = count > reach ? sum / count - middle : 0;
      }
      return out;
    };
    const boxed = name === "box",
      byRow = rows.map((sums, k) => smooth(sums, inRow, boxed ? Math.round(30 * scale) : 1, all[k])),
      byColumn = columns.map((sums, k) => smooth(sums, inColumn, Math.round(60 * scale), all[k]));

    // Under the symbol the glass goes on as before it, and ends as it does on the left.
    if (mark) {
      const last = Math.floor(mark[0]) - 1,
        end = Math.round(24 * scale);
      for (const values of byColumn)
        for (let x = last; x < w; x++)
          values[x] = values[last] + (w - 1 - x < end ? values[w - 1 - x] - values[end] : 0);
    }

    // How much the old art shows, by how uneven the glass is next to the window.
    let uneven = 0;
    for (const i of plain) {
      const p = at(i), y = Math.floor(i / w), x = columnOf(i % w, y);
      for (let k = 0; k < 3; k++) uneven += (data[p + k] - all[k] - byRow[k][y] - byColumn[k][x]) ** 2;
    }
    uneven = Math.sqrt(uneven / plain.length / 3);
    const spread = artSpread(data, W, H, art, scale),
      through = name === "foot" ? 1 : anew ? THROUGH : uneven < 3.2 ? 0 : clamp(Math.max(uneven / spread.uneven, 0.3), 0, THROUGH);
    if (!through) return;

    const symbol = mark && symbolOf((i) => {
      const p = at(i), y = Math.floor(i / w);
      if (y < shiny) return 0;
      const off = Math.max(...[0, 1, 2].map((k) => Math.abs(data[p + k] - all[k] - byRow[k][y])));
      return light[i] > grounds[y] + 12 || off > 75 ? off : 0;
    }, inside, w, h, mark, Math.round(8 * scale));
    const strong = new Float32Array(size);
    for (let i = 0; i < size; i++) strong[i] = ink[i];
    // The letters throw a small shadow down and to the right.
    const shade = blur(strong, w, h, Math.max(1, Math.round(1.6 * scale))),
      shift = Math.round(1.1 * scale) + Math.round(1.4 * scale) * w;
    const kept = new Uint8ClampedArray(size * 3);
    for (let i = 0; i < size; i++) for (let k = 0; k < 3; k++) kept[i * 3 + k] = data[at(i) + k];
    const reach = Math.round(1.6 * scale),
      base = [0, 0, 0];
    for (let i = 0; i < size; i++) {
      if (inside[i] < 0.02) continue;
      const p = at(i), y = Math.floor(i / w), x = i % w, column = columnOf(x, y);
      for (let k = 0; k < 3; k++) {
        if (through === 1) base[k] = 0;
        else if (anew) base[k] = clamp(anew[k] + (y < gleam ? 60 : 0), 0, 255);
        else base[k] = clamp((all[k] + byRow[k][y] + byColumn[k][column] - through * spread.middle[k]) / (1 - through), 0, 255);
      }
      let letter = ink[i], colour = i;
      if (mark && x > mark[0] && x < mark[1]) {
        letter = Math.max(letter, symbol[i]);
      } else if (!letter && near[i]) {
        // On the edge of a letter: part letter, part glass.
        let best = 0;
        for (let j = -reach; j <= reach; j++)
          for (let q = -reach; q <= reach; q++) {
            const n = i + j * w + q;
            if (x + q < 0 || x + q >= w || n < 0 || n >= size || !ink[n]) continue;
            if (light[n] > best) { best = light[n]; colour = n; }
          }
        const behind = all[1] + byRow[1][y] + byColumn[1][column];
        letter = best && !anew ? clamp((light[i] - behind - 14) / (best - behind - 14), 0, 1) : 0;
      }
      const shadow = clamp((shade[i - shift] || 0) * 1.5, 0, 0.8),
        behind = shadow + (1 - shadow) * (1 - through),
        solid = letter + (1 - letter) * behind,
        amount = inside[i];
      for (let k = 0; k < 3; k++) {
        const mixed = !solid ? 0 : (letter * kept[colour * 3 + k] + (1 - letter) * (1 - shadow) * (1 - through) * base[k]) / solid;
        data[p + k] = data[p + k] * (1 - amount) + mixed * amount;
      }
      data[p + 3] = Math.round(data[p + 3] * (1 - amount) + 255 * solid * amount);
    }
  }
  // The light of the glass on each row. Letters never cover most of one, and its
  // shiny edge covers all of it.
  function groundsOf(light, inside, w, h) {
    return Float32Array.from({ length: h }, (_, y) => {
      const values = [];
      for (let x = 0; x < w; x += 5) if (inside[y * w + x] > 0.5) values.push(light[y * w + x]);
      return values.sort((a, b) => a - b)[Math.floor(values.length * 0.4)] || 0;
    });
  }
  // The symbol of the set: what is far from the colour of the glass and touches
  // something that is very far from it. What shows of the old art never is.
  function symbolOf(offAt, inside, w, h, [first, last], reach) {
    const off = new Float32Array(w * h),
      kept = new Float32Array(w * h),
      queue = [];
    for (let y = 0; y < h; y++)
      for (let x = Math.ceil(first); x < Math.min(w, last); x++) {
        const i = y * w + x;
        if (inside[i] < 0.95) continue;
        off[i] = offAt(i);
        if (off[i] > 95) queue.push(i);
      }
    const seen = new Uint8Array(w * h);
    for (const i of queue) seen[i] = reach + 1;
    for (let n = 0; n < queue.length; n++) {
      const i = queue[n];
      kept[i] = clamp((off[i] - 34) / 30, 0, 1);
      for (const next of seen[i] > 1 ? [i - 1, i + 1, i - w, i + w] : [])
        if (off[next] > 34 && !seen[next]) {
          seen[next] = seen[i] - 1;
          queue.push(next);
        }
    }
    return kept;
  }
  // The middle colour of the art on the scan and how uneven it is.
  function artSpread(data, W, H, art, scale) {
    const step = Math.max(3, Math.round(4 * scale)), found = [[], [], []];
    for (let y = Math.round(H * 0.3); y < H * 0.62; y += step)
      for (let x = 0; x < W; x += step) {
        const i = y * W + x;
        if (art[i] > 0.99) for (let k = 0; k < 3; k++) found[k].push(data[i * 4 + k]);
      }
    if (!found[0].length) return { middle: [90, 90, 90], uneven: 50 };
    const middle = found.map(mean),
      uneven = Math.sqrt(mean(found.map((values, k) => mean(values.map((value) => (value - middle[k]) ** 2)))));
    return { middle, uneven: Math.max(20, uneven) };
  }

  return { WIDTH, HEIGHT, edgesOf, outlineOf, find, fits, areaOf, isTitleCovered, blur, lay, cut };
});
