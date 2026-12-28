// How a mold comes out of many scans of one frame, with nothing but their pixels.
// On the frame two cards of the same colour look the same, and on the art they do not:
// all of it rests on `sharesOf`, how often two such cards agree on each pixel. Text is in
// between, because the paper behind the letters is the same on every card.
// A scan is { rgb } of WIDTH x HEIGHT; everything here is pure and tested as such.
export const WIDTH = 672,
  HEIGHT = 936,
  SIZE = WIDTH * HEIGHT;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/* ---- Small tools over a layer of the size of a card ---- */

// A gaussian blur, one direction after the other.
export function blur(layer, sigma) {
  const reach = Math.ceil(sigma * 3),
    weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma))),
    total = weights.reduce((sum, value) => sum + value, 0);
  let from = Float32Array.from(layer);
  for (const [step, length, lines, next] of [
    [1, WIDTH, HEIGHT, WIDTH],
    [WIDTH, HEIGHT, WIDTH, 1],
  ]) {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++)
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let k = -reach; k <= reach; k++)
          sum += weights[k + reach] * from[line * next + clamp(i + k, 0, length - 1) * step];
        to[line * next + i * step] = sum / total;
      }
    from = to;
  }
  return from;
}

// What is at most `reach` away from a marked pixel.
export function widen(marked, reach) {
  const out = Uint8Array.from(marked),
    spans = [];
  for (let y = -Math.floor(reach); y <= reach; y++) spans.push([y, Math.floor(Math.sqrt(reach * reach - y * y))]);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      // Only the ones on an edge reach anything new.
      if (!marked[i] || (marked[i - 1] && marked[i + 1] && marked[i - WIDTH] && marked[i + WIDTH])) continue;
      for (const [dy, half] of spans) {
        const row = y + dy;
        if (row >= 0 && row < HEIGHT)
          out.fill(1, row * WIDTH + Math.max(0, x - half), row * WIDTH + Math.min(WIDTH - 1, x + half) + 1);
      }
    }
  return out;
}
export const invert = (marked) => marked.map((value) => (value ? 0 : 1));
// Without what is thinner than twice the reach.
export const open = (marked, reach) => widen(invert(widen(invert(marked), reach)), reach);

// The patches of marked pixels, each a list of them, the largest first.
export function patches(marked) {
  const seen = new Uint8Array(marked.length),
    all = [];
  for (let start = 0; start < marked.length; start++) {
    if (!marked[start] || seen[start]) continue;
    const patch = [start];
    seen[start] = 1;
    for (let n = 0; n < patch.length; n++) {
      const i = patch[n],
        x = i % WIDTH;
      for (const next of [x ? i - 1 : -1, x < WIDTH - 1 ? i + 1 : -1, i - WIDTH, i + WIDTH])
        if (next >= 0 && next < marked.length && marked[next] && !seen[next]) {
          seen[next] = 1;
          patch.push(next);
        }
    }
    all.push(patch);
  }
  return all.sort((a, b) => b.length - a.length);
}

/* ---- Which scans have the same frame ---- */

// Two editions of a card in one set often share a picture that Scryfall counts as two.
const samePicture = (a, b) => (!!a.picture && a.picture === b.picture) || (!!a.name && a.name === b.name);

const SMALL = 4,
  SMALL_WIDTH = WIDTH / SMALL,
  SMALL_HEIGHT = HEIGHT / SMALL;

// The long lines of a scan, on a small copy: a frame is made of them and a picture is not.
export function linesOf({ rgb }) {
  const light = new Float32Array(SMALL_WIDTH * SMALL_HEIGHT);
  for (let i = 0; i < SIZE; i++) {
    const p = i * 3,
      row = Math.floor(i / WIDTH / SMALL);
    light[row * SMALL_WIDTH + Math.floor((i % WIDTH) / SMALL)] +=
      (0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]) / SMALL ** 2;
  }
  const count = light.length,
    out = new Float32Array(count * 2),
    steps = [1, SMALL_WIDTH];
  for (let y = 5; y < SMALL_HEIGHT - 5; y++)
    for (let x = 5; x < SMALL_WIDTH - 5; x++) {
      const i = y * SMALL_WIDTH + x;
      for (const way of [0, 1])
        for (let k = -4; k <= 4; k++) {
          const j = i + k * steps[1 - way];
          out[way * count + i] += Math.min(30, Math.abs(light[j + steps[way]] - light[j - steps[way]]));
        }
    }
  const mean = out.reduce((sum, value) => sum + value, 0) / out.length;
  let length = 0;
  for (let i = 0; i < out.length; i++) length += (out[i] -= mean) ** 2;
  length = Math.sqrt(length) || 1;
  return out.map((value) => value / length);
}

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

// How alike the scans are, two by two, and nothing for two scans of one picture: those are
// alike whatever their frames.
const likenessOf = (scans, vectors) => {
  const near = vectors.map(() => new Float32Array(vectors.length).fill(NaN));
  for (let i = 0; i < vectors.length; i++)
    for (let j = 0; j < i; j++)
      if (!samePicture(scans[i], scans[j])) near[i][j] = near[j][i] = dot(vectors[i], vectors[j]);
  return near;
};

// The mean of `near` between two groups, over the pairs that say something.
function averageOf(near, a, b) {
  let sum = 0,
    count = 0;
  for (const i of a)
    for (const j of b)
      if (!Number.isNaN(near[i][j])) {
        sum += near[i][j];
        count++;
      }
  return count ? sum / count : 0;
}

// Joins the two groups most alike, again and again, while they are more so than `least`.
function joinWhile(groups, likeness, least) {
  for (;;) {
    let best = least,
      pair;
    for (let i = 0; i < groups.length; i++)
      for (let j = 0; j < i; j++) {
        const value = likeness(groups[i], groups[j]);
        if (value > best) [best, pair] = [value, [i, j]];
      }
    if (!pair) return groups;
    groups[pair[1]].push(...groups[pair[0]]);
    groups.splice(pair[0], 1);
  }
}

// Joins the groups that have the `same` mean and moves each scan to the mean it is closest
// to, if that is `close` enough, until it settles. The ones left alone come last.
function settle(groups, scans, vectors, near, { same, close }) {
  let alone = scans.map((_, i) => i);
  for (let turn = 0; turn < 5 && groups.length; turn++) {
    const within = (group) => Math.max(0.05, averageOf(near, group, group));
    // The mean of few scans has more of their pictures in it, and that is discounted.
    groups = joinWhile(
      groups,
      (a, b) => {
        const value = averageOf(near, a, b);
        return value > close / 2 ? value / Math.sqrt(within(a) * within(b)) : 0;
      },
      same,
    );
    const sums = groups.map((group) => {
      const sum = new Float32Array(vectors[0].length);
      for (const i of group) for (let k = 0; k < sum.length; k++) sum[k] += vectors[i][k];
      return sum;
    });
    const next = groups.map(() => []);
    alone = [];
    scans.forEach((scan, i) => {
      let best = close,
        chosen = -1;
      groups.forEach((group, g) => {
        const rest = Float32Array.from(sums[g]);
        for (const j of group)
          if (i === j || samePicture(scan, scans[j])) for (let k = 0; k < rest.length; k++) rest[k] -= vectors[j][k];
        const value = dot(vectors[i], rest) / (Math.sqrt(dot(rest, rest)) || 1);
        if (value > best) [best, chosen] = [value, g];
      });
      if (chosen < 0) alone.push(i);
      else next[chosen].push(i);
    });
    alone.push(...next.filter((group) => group.length === 1).flat());
    groups = next.filter((group) => group.length > 1);
  }
  return { groups, alone };
}

const startWith = (near, alike) =>
  joinWhile(
    near.map((_, i) => [i]),
    (a, b) => averageOf(near, a, b),
    alike,
  ).filter((group) => group.length > 1);

// Where the lines are of the frame and not of the picture, the text or the foot, on nearly
// any card: what is drawn around the window.
const isAround = (i) => {
  const x = (i % SMALL_WIDTH) * SMALL,
    y = Math.floor((i % (SMALL_WIDTH * SMALL_HEIGHT)) / SMALL_WIDTH) * SMALL;
  if (y > 880) return false;
  return x <= 84 || x >= 588 || !((y > 52 && y < 92) || (y > 116 && y < 492) || (y > 532 && y < 572) || y > 588);
};

// Frames of one build may have other drawings around the window. Without the lines they
// all share, the ones with one drawing are alike and the rest are not.
function splitByDrawing(group, scans, lines) {
  if (group.length < 6) return [group];
  const own = group.map((i) => scans[i]),
    around = group.map((i) => lines[i].map((value, k) => (isAround(k) ? value : 0))),
    mean = around[0].map((_, k) => around.reduce((sum, one) => sum + one[k], 0)),
    size = dot(mean, mean) || 1,
    rest = around.map((one) => {
      const part = dot(one, mean) / size,
        left = one.map((value, k) => value - part * mean[k]),
        length = Math.sqrt(dot(left, left)) || 1;
      return left.map((value) => value / length);
    }),
    near = likenessOf(own, rest),
    parts = startWith(near, 0.45);
  // One drawing for all of them, but for a few that happen to be alike.
  if (parts.length < 2 || parts.flat().length < group.length * 0.38) return [group];
  const { groups, alone } = settle(parts, own, rest, near, { same: 0.8, close: 0.3 });
  return [...groups, ...alone.map((i) => [i])].map((part) => part.map((i) => group[i]));
}

// The scans by design, the largest group first, as lists of their places in `scans`. They
// join while their lines are alike, and then each goes to the mean it is closest to.
export function designsOf(scans) {
  const lines = scans.map(linesOf),
    near = likenessOf(scans, lines),
    { groups, alone } = settle(startWith(near, 0.55), scans, lines, near, { same: 0.9, close: 0.42 });
  return [...groups.flatMap((group) => splitByDrawing(group, scans, lines)), ...alone.map((i) => [i])].sort(
    (a, b) => b.length - a.length,
  );
}

/* ---- What two cards of one colour agree on ---- */

// How far apart two pixels may be and still be the same print, at least and at most: some
// sets are printed with more grain than others.
const SAME = [17, 32];

const apart = (a, b, p) =>
  Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]));

// A pair is { i, j }, two places in the list of scans. What is compared is the second one and
// the first as `view` gives it: as it is, or in the colours of the second.
const asItIs = (scans, { i }) => scans[i].rgb;

// How far apart two scans are on most of the pixels of a frame they share.
const grainOf = (scans, pairs, where, view) =>
  median(
    pairs.map((pair) => {
      const a = view(scans, pair),
        b = scans[pair.j].rgb,
        values = where.map((at) => apart(a, b, at * 3));
      return values.sort((a, b) => a - b)[Math.floor(values.length * 0.6)];
    }),
  );

// For each pixel, how much of the pairs agree on it.
export function sharesOf(scans, pairs, same = SAME[0], view = asItIs) {
  const out = new Float32Array(SIZE);
  for (const pair of pairs) {
    const a = view(scans, pair),
      b = scans[pair.j].rgb;
    for (let n = 0, p = 0; n < SIZE; n++, p += 3) if (apart(a, b, p) <= same) out[n]++;
  }
  return out.map((value) => value / pairs.length);
}

/* ---- Cards of different colours ---- */

// A set may have a single card of each colour in a frame. What changes from one colour to
// another is the paint: the drawing is the same, and in each part of the card one light of
// the first is always one colour of the second. A picture has no such rule.
const LEVELS = 24,
  ACROSS = 5,
  DOWN = 8;
const levelOf = (rgb, p) =>
  Math.min(LEVELS - 1, Math.floor(((0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]) * LEVELS) / 256));

// The first scan of a pair in the colours of the second, learnt on the pixels of `frame`.
export function repaint(a, b, frame) {
  const found = Array.from({ length: ACROSS * DOWN * LEVELS }, () => []);
  for (const i of frame) {
    const x = ((i % WIDTH) / WIDTH) * ACROSS - 0.5,
      y = (Math.floor(i / WIDTH) / HEIGHT) * DOWN - 0.5,
      level = levelOf(a, i * 3);
    // Each pixel tells of the four parts around it.
    for (const row of [Math.floor(y), Math.floor(y) + 1])
      for (const column of [Math.floor(x), Math.floor(x) + 1])
        if (row >= 0 && row < DOWN && column >= 0 && column < ACROSS)
          found[(row * ACROSS + column) * LEVELS + level].push(i * 3);
  }
  const paint = new Float32Array(found.length * 3).fill(-1);
  found.forEach((places, n) => {
    if (places.length < 6) return;
    for (let k = 0; k < 3; k++) {
      const values = Uint8Array.from(places, (p) => b[p + k]).sort();
      paint[n * 3 + k] = values[values.length >> 1];
    }
  });
  // The levels that were not seen go between the ones that were.
  for (let part = 0; part < ACROSS * DOWN; part++) {
    const known = [];
    for (let level = 0; level < LEVELS; level++) if (paint[(part * LEVELS + level) * 3] >= 0) known.push(level);
    for (let level = 0; level < LEVELS; level++) {
      if (known.includes(level)) continue;
      const below = known.findLast((other) => other < level) ?? known[0],
        above = known.find((other) => other > level) ?? below;
      if (above === undefined) continue;
      const share = above === below ? 0 : (level - below) / (above - below);
      for (let k = 0; k < 3; k++)
        paint[(part * LEVELS + level) * 3 + k] =
          paint[(part * LEVELS + below) * 3 + k] * (1 - share) + paint[(part * LEVELS + above) * 3 + k] * share;
    }
  }
  // Between the middles of two parts there is something of both.
  const out = new Uint8ClampedArray(a.length),
    ends = (at, size, count) => {
      const place = clamp((at / size) * count - 0.5, 0, count - 1),
        first = Math.min(count - 2, Math.floor(place));
      return [first, place - first];
    },
    columns = Array.from({ length: WIDTH }, (_, x) => ends(x, WIDTH, ACROSS));
  for (let y = 0, p = 0; y < HEIGHT; y++) {
    const [row, low] = ends(y, HEIGHT, DOWN);
    for (let x = 0; x < WIDTH; x++, p += 3) {
      const [column, right] = columns[x],
        light = Math.max(0, ((0.299 * a[p] + 0.587 * a[p + 1] + 0.114 * a[p + 2]) * LEVELS) / 256 - 0.5),
        level = Math.min(LEVELS - 2, Math.floor(light)),
        share = Math.min(1, light - level);
      let red = 0,
        green = 0,
        blue = 0,
        total = 0;
      for (let k = 0; k < 4; k++) {
        const n = (((row + (k >> 1)) * ACROSS + column + (k & 1)) * LEVELS + level) * 3,
          weight = (k >> 1 ? low : 1 - low) * (k & 1 ? right : 1 - right);
        if (!weight || paint[n] < 0) continue;
        red += weight * (paint[n] * (1 - share) + paint[n + 3] * share);
        green += weight * (paint[n + 1] * (1 - share) + paint[n + 4] * share);
        blue += weight * (paint[n + 2] * (1 - share) + paint[n + 5] * share);
        total += weight;
      }
      if (!total) continue;
      out[p] = red / total;
      out[p + 1] = green / total;
      out[p + 2] = blue / total;
    }
  }
  return out;
}

// How much of the pairs have the same drawing around each pixel, whatever its colours: one goes
// lighter and darker where the other does. Before the paint is known, both being `plain`
// there counts too; after, `view` says whether it is the plain of a frame.
function drawingsOf(scans, pairs, { same, view } = {}) {
  const even = (layer) => {
      let from = layer;
      for (const step of [1, WIDTH]) {
        const to = new Float32Array(SIZE);
        for (let i = 2 * WIDTH; i < SIZE - 2 * WIDTH; i++)
          to[i] = (from[i - 2 * step] + from[i - step] + from[i] + from[i + step] + from[i + 2 * step]) / 5;
        from = to;
      }
      return from;
    },
    looks = scans.map((scan) => {
      const light = lightOf(scan),
        mean = even(light),
        square = even(light.map((value) => value * value));
      return { light, mean, spread: square.map((value, i) => Math.max(0, value - mean[i] * mean[i])) };
    }),
    out = new Float32Array(SIZE);
  for (const pair of pairs) {
    const a = looks[pair.i],
      b = looks[pair.j],
      both = even(a.light.map((value, n) => value * b.light[n])),
      painted = view?.(scans, pair),
      own = scans[pair.j].rgb;
    for (let n = 0; n < SIZE; n++) {
      if (painted && apart(painted, own, n * 3) <= same) {
        out[n]++;
        continue;
      }
      const together = both[n] - a.mean[n] * b.mean[n],
        product = a.spread[n] * b.spread[n],
        alike = product > 0 && together > 0 ? Math.min(1, (together * together) / product) : 0;
      if (
        painted
          ? alike > 0.7 && Math.min(a.spread[n], b.spread[n]) > 12
          : Math.max(a.spread[n], b.spread[n]) * (1 - alike) < 40
      )
        out[n]++;
    }
  }
  return out.map((value) => value / pairs.length);
}

const lightOf = ({ rgb }) => {
  const out = new Float32Array(SIZE);
  for (let i = 0, p = 0; i < SIZE; i++, p += 3) out[i] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2];
  return out;
};

// How far the frame of `b` is from the one of `a`, in parts of a pixel: the shift that
// best explains what is left between the two, on the pixels of `where`.
export function shiftBetween(a, b, where) {
  // The nearest whole pixel first.
  let shift = [0, 0],
    least = Infinity;
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      let sum = 0;
      for (let n = 0; n < where.length; n += 4) {
        const i = where[n];
        sum += Math.min(40, Math.abs(a[i] - b[i + dy * WIDTH + dx]));
      }
      if (sum < least) [least, shift] = [sum, [dx, dy]];
    }
  for (let turn = 0; turn < 4; turn++) {
    let xx = 0,
      xy = 0,
      yy = 0,
      xd = 0,
      yd = 0;
    for (const i of where) {
      const x = (i % WIDTH) + shift[0],
        y = Math.floor(i / WIDTH) + shift[1],
        far = sampleAt(b, x, y) - a[i];
      // A letter, or the picture of a card that goes over its frame.
      if (Math.abs(far) > 60) continue;
      const across = (a[i + 1] - a[i - 1]) / 2,
        down = (a[i + WIDTH] - a[i - WIDTH]) / 2;
      xx += across * across;
      xy += across * down;
      yy += down * down;
      xd += across * far;
      yd += down * far;
    }
    const whole = xx * yy - xy * xy;
    if (whole < 1) break;
    shift = [
      clamp(shift[0] - (xd * yy - yd * xy) / whole, -5, 5),
      clamp(shift[1] - (yd * xx - xd * xy) / whole, -5, 5),
    ];
  }
  return shift;
}
function sampleAt(layer, x, y) {
  const column = clamp(x, 0, WIDTH - 1.001),
    row = clamp(y, 0, HEIGHT - 1.001),
    left = Math.floor(column),
    i = Math.floor(row) * WIDTH + left,
    a = column - left,
    b = row - Math.floor(row);
  return (
    (layer[i] * (1 - a) + layer[i + 1] * a) * (1 - b) + (layer[i + WIDTH] * (1 - a) + layer[i + WIDTH + 1] * a) * b
  );
}

// Every scan moved to where the others are: the shifts of the pairs, made to agree.
export function align(scans, pairs, where, view = asItIs) {
  const lights = scans.map(lightOf),
    places = scans.map(() => [0, 0]),
    links = scans.map(() => []);
  for (const pair of pairs) {
    const { i, j } = pair,
      from = view === asItIs ? lights[i] : lightOf({ rgb: view(scans, pair) }),
      shift = shiftBetween(from, lights[j], where);
    links[j].push({ to: i, shift });
    links[i].push({ to: j, shift: shift.map((value) => -value) });
  }
  for (let turn = 0; turn < 60; turn++)
    links.forEach((list, i) => {
      if (list.length)
        places[i] = [0, 1].map(
          (k) => list.reduce((sum, { to, shift }) => sum + places[to][k] + shift[k], 0) / list.length,
        );
    });
  // The place of most of them is the place of the mold.
  for (const k of [0, 1]) {
    const middle = median(places.map((place) => place[k]));
    for (const place of places) place[k] -= middle;
  }
  return scans.map((scan, i) => ({ ...scan, rgb: moved(scan.rgb, places[i]), place: places[i] }));
}
export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
};

// A scan read `dx`, `dy` further on, through a cubic, which keeps thin lines as they are.
export function moved(rgb, [dx, dy]) {
  if (Math.abs(dx) < 0.04 && Math.abs(dy) < 0.04) return rgb;
  const cubic = (t) => [
      ((2 - t) * t - 1) * t * 0.5,
      ((3 * t - 5) * t * t + 2) * 0.5,
      ((4 - 3 * t) * t + 1) * t * 0.5,
      (t - 1) * t * t * 0.5,
    ],
    pass = (from, shift, step, length, lines, next) => {
      const whole = Math.floor(shift),
        weights = cubic(shift - whole),
        to = new Float32Array(from.length);
      for (let line = 0; line < lines; line++)
        for (let n = 0; n < length; n++)
          for (let k = 0; k < 4; k++) {
            const p = (line * next + clamp(n + whole + k - 1, 0, length - 1) * step) * 3,
              q = (line * next + n * step) * 3;
            to[q] += from[p] * weights[k];
            to[q + 1] += from[p + 1] * weights[k];
            to[q + 2] += from[p + 2] * weights[k];
          }
      return to;
    };
  return Uint8ClampedArray.from(pass(pass(rgb, dx, 1, WIDTH, HEIGHT, WIDTH), dy, WIDTH, HEIGHT, WIDTH, 1));
}

// The pairs to compare: scans whose frames look alike on `where`, as much as the ones of
// cards of one colour do. Every scan has as many partners as there are, up to a few.
export function pairsOf(scans, where, { partners = 6, same = SAME[0] } = {}) {
  const all = [];
  for (let i = 0; i < scans.length; i++)
    for (let j = 0; j < i; j++) {
      if (samePicture(scans[i], scans[j])) continue;
      let other = 0;
      for (const at of where) if (apart(scans[i].rgb, scans[j].rgb, at * 3) > same) other++;
      all.push({ i, j, far: other / where.length });
    }
  all.sort((a, b) => a.far - b.far);
  const own = all.filter(({ i, j }) => scans[i].colour === scans[j].colour),
    // A colour may have a frame for foils too, or one for each kind of land: only the
    // closest pairs of it say how close two cards should be.
    most = own.length ? own[own.length >> 2].far * 1.3 + 0.02 : 0,
    count = scans.map(() => 0);
  return all.filter(({ i, j, far }) => {
    if (far > most || (count[i] >= partners && count[j] >= partners)) return false;
    count[i]++;
    count[j]++;
    return true;
  });
}

// The scans in their places, how much they agree on each pixel, and the pairs that say so.
// The first pairs come from the colours of the cards (`colour`); the frame they show then
// tells better which ones are alike, and how to lay one over the other.
export function agreeOn(scans) {
  const every = [];
  for (let i = 0; i < scans.length; i++)
    for (let j = 0; j < i; j++) if (!samePicture(scans[i], scans[j])) every.push({ i, j });
  const own = every.filter(({ i, j }) => scans[i].colour === scans[j].colour),
    alike = own.length >= 3 ? settlePairs(scans, own, false) : null;
  // With few cards of each colour, all of them are compared, unless the frame turned out to
  // be the same for any colour.
  if (alike?.pairs.length >= 8 || every.length <= own.length * 1.5 || every.length < 3) return alike;
  return settlePairs(scans, every, true) ?? alike;
}
function settlePairs(scans, first, mixed) {
  let pairs = thin(first),
    placed = scans,
    same = SAME[0],
    view = asItIs;
  for (let turn = 0; ; turn++) {
    const shares = mixed ? drawingsOf(placed, pairs, turn && { same, view }) : sharesOf(placed, pairs, same, view);
    if (turn === 3) return { scans: placed, shares, lines: sharedLines(placed), pairs, same, view };
    // The frame, as far as it is known, is where they agree clearly more than in the
    // middle of the picture. Its lines agree less than what is around them until the scans
    // are in place, and they are what tells the place.
    const around = blur(shares, 4),
      art = shareOfArt(shares),
      least =
        art +
        (Math.max(
          0.6,
          around.reduce((a, b) => Math.max(a, b)),
        ) -
          art) *
          0.3,
      frame = [];
    for (let i = WIDTH * 20; i < SIZE - WIDTH * 30; i++) {
      const x = i % WIDTH;
      if (x > 14 && x < WIDTH - 14 && around[i] > least) frame.push(i);
    }
    if (frame.length < 5000) return null;
    const step = Math.ceil(frame.length / 40000),
      known = frame.filter((_, n) => n % step === 0);
    if (mixed) {
      const paint = aroundWindow(around, least);
      view = painter(paint);
      pairs = pairs.map((pair) => easier(placed, pair, paint));
    }
    placed = align(scans, pairs, known, view).map(soft);
    const some = frame.filter((_, n) => n % 17 === 0);
    same = clamp(grainOf(placed, pairs, some, view) * 2.2, ...SAME);
    if (!mixed) {
      const next = pairsOf(placed, some, { same });
      if (next.length >= 3) pairs = thin(next);
    }
  }
}
// Everything but the window in the middle of the card, one pixel in each few. The thin lines
// of a frame are the last to be known as such, and the paint has to be learnt on them too.
function aroundWindow(around, least) {
  const window = new Uint8Array(SIZE);
  for (const patch of patches(
    open(
      around.map((value) => (value <= least ? 1 : 0)),
      6,
    ),
  ))
    if (patch.filter(insideOf).length > 20000) for (const i of patch) window[i] = 1;
  const near = widen(window, 8),
    out = [];
  for (let i = WIDTH * 14; i < SIZE - WIDTH * 14; i += 11) if (!near[i]) out.push(i);
  return out;
}

// A black card has two dark things where a blue one has a dark and a blue: only from the blue
// one can the other be told. This turns a pair to the way that tells more.
function easier(scans, { i, j }, frame) {
  const some = frame.filter((_, n) => n % 3 === 0),
    left = (from, to) => {
      const a = repaint(scans[from].rgb, scans[to].rgb, frame),
        b = scans[to].rgb;
      let sum = 0;
      for (const at of some) sum += Math.min(60, apart(a, b, at * 3));
      return sum;
    };
  return left(i, j) <= left(j, i) ? { i, j } : { i: j, j: i };
}

// The same as a `view`, which keeps what it has painted for as long as the scans stay put.
function painter(frame) {
  let painted = new Map(),
    of;
  return (scans, pair) => {
    if (of !== scans) [of, painted] = [scans, new Map()];
    if (!painted.has(pair)) painted.set(pair, repaint(scans[pair.i].rgb, scans[pair.j].rgb, frame));
    return painted.get(pair);
  };
}
const thin = (pairs) => (pairs.length > 120 ? pairs.filter((_, n) => (n * 120) % pairs.length < 120) : pairs);

// The lines that are in the same place on most of the scans, by how strong they are at
// least on two thirds of them. The edge of a window is one, and nothing in a picture is.
export function sharedLines(scans) {
  const every = Math.ceil(scans.length / 30),
    layers = scans.filter((_, n) => n % every === 0).map(lightOf),
    out = new Float32Array(SIZE),
    values = new Float32Array(layers.length);
  for (let i = WIDTH; i < SIZE - WIDTH; i++) {
    layers.forEach((light, n) => {
      values[n] = Math.max(Math.abs(light[i + 1] - light[i - 1]), Math.abs(light[i + WIDTH] - light[i - WIDTH]));
    });
    out[i] = values.sort()[Math.floor(layers.length / 3)];
  }
  return out;
}

// How much two cards agree by chance in the middle of the picture.
export function shareOfArt(shares) {
  const values = [];
  for (let y = 190; y < 430; y += 3) for (let x = 170; x < 500; x += 3) values.push(shares[y * WIDTH + x]);
  return median(values);
}

// Without the grain of the print.
function soft(scan) {
  const { rgb } = scan,
    out = Uint8ClampedArray.from(rgb),
    row = WIDTH * 3;
  for (let i = row + 3; i < rgb.length - row - 3; i++)
    out[i] =
      (rgb[i] * 4 +
        (rgb[i - 3] + rgb[i + 3] + rgb[i - row] + rgb[i + row]) * 2 +
        rgb[i - row - 3] +
        rgb[i - row + 3] +
        rgb[i + row - 3] +
        rgb[i + row + 3]) /
      16;
  return { ...scan, rgb: out };
}

/* ---- Where the picture is ---- */

// How much of a picture each pixel is, from 0 to 1, whatever two pictures of this set
// have in common there.
export function pictureOf(shares) {
  const art = shareOfArt(shares);
  if (art > 0.5) return null;
  return shares.map((share) => clamp((1 - share) / (1 - art), 0, 1.25));
}

// What changes from card to card without being the picture: the name and the cost, the type
// and the set symbol, the lines at the foot, and the box of power and toughness.
// [left, top, right, bottom]
const SIGNS = [
  [36, 38, 640, 108],
  [36, 500, 650, 640],
  [36, 830, 660, 925],
  // What is past the round corners of the card.
  [0, 0, 44, 44],
  [628, 0, 672, 44],
  [0, 892, 44, 936],
  [628, 892, 672, 936],
];
const isSign = (patch) => {
  let left = WIDTH,
    top = HEIGHT,
    right = 0,
    bottom = 0;
  for (const i of patch) {
    const x = i % WIDTH,
      y = Math.floor(i / WIDTH);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return SIGNS.some(([x, y, x2, y2]) => left >= x && top >= y && right <= x2 && bottom <= y2);
};

// Whether a patch is a piece of the picture. It is as smooth as one, where letters are not,
// and it varies as much. Next to the edge of the card pictures vary less, as many of them
// are dark there; anywhere else that is glass with the picture behind it.
function isPiece(patch, even) {
  const values = patch.map((i) => even[i]).sort((a, b) => a - b),
    middle = values[values.length >> 1],
    least = values[Math.floor(values.length * 0.1)];
  let rough = 0,
    atEdge = false;
  for (const i of patch) {
    const x = i % WIDTH;
    rough += Math.abs(even[i] - (even[i + 1] ?? even[i])) + Math.abs(even[i] - (even[i + WIDTH] ?? even[i]));
    if (x < 3 || x > WIDTH - 4 || i < WIDTH * 3 || i > SIZE - WIDTH * 3) atEdge = true;
  }
  rough /= patch.length;
  return least > 0.66 && ((middle > 0.9 && rough < 0.14) || (atEdge && middle > 0.8 && rough < 0.08));
}

const insideOf = (i) => {
  const x = i % WIDTH,
    y = Math.floor(i / WIDTH);
  return x > 170 && x < 500 && y > 190 && y < 430;
};

// The pixels on a line of the frame: stronger than what the pictures have in common by
// chance, and part of something long.
export function onLines(lines) {
  const chance = Array.from(lines)
      .filter((_, i) => insideOf(i))
      .sort((a, b) => a - b),
    least = clamp(chance[Math.floor(chance.length * 0.995)] * 1.15, 7, 30),
    out = new Uint8Array(SIZE);
  for (const patch of patches(
    widen(
      lines.map((value) => (value >= least ? 1 : 0)),
      1,
    ),
  )) {
    if (patch.length < 40) break;
    const columns = patch.map((i) => i % WIDTH),
      first = patch.reduce((a, b) => Math.min(a, b)),
      last = patch.reduce((a, b) => Math.max(a, b)),
      wide = columns.reduce((a, b) => Math.max(a, b)) - columns.reduce((a, b) => Math.min(a, b));
    if (Math.max(wide, Math.floor(last / WIDTH) - Math.floor(first / WIDTH)) >= 40)
      for (const i of patch) if (lines[i] >= least) out[i] = 1;
  }
  return out;
}

// Dents, holes and corners with no line between them and the window are where many pictures
// happen to be alike. They are filled up to the lines of the frame.
function fillDents(marked, picture, lines, line, faint) {
  const near = widen(line, 1.5),
    filled = faint ? faint.map((value, i) => (value && marked[i] ? 1 : 0)) : new Uint8Array(SIZE);
  for (const patch of patches(marked.map((value, i) => (value || near[i] ? 0 : 1)))) {
    if (patch.length < 4) break;
    if (patch.length > SIZE * 0.12) continue;
    // What nearly all the cards agree on is frame.
    if (median(patch.map((i) => picture[i])) < 0.3) continue;
    let border = 0;
    for (const i of patch) if (marked[i - 1] || marked[i + 1] || marked[i - WIDTH] || marked[i + WIDTH]) border++;
    // What a line keeps apart only touches the window at the ends of it.
    if (border > Math.max(3, Math.sqrt(patch.length) * 0.5)) for (const i of patch) filled[i] = 1;
  }
  // The edge goes on the highest part of the line: each pixel on it goes to the side it can
  // be reached from over the lowest one.
  const around = widen(filled, 5),
    side = new Uint8Array(SIZE),
    steps = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < SIZE; i++) {
    side[i] = marked[i] || filled[i] ? 1 : around[i] ? 0 : 2;
    if (side[i]) steps[0].push(i);
  }
  for (let level = 0; level < 256; level++)
    for (let n = 0; n < steps[level].length; n++) {
      const i = steps[level][n],
        x = i % WIDTH;
      for (const next of [x ? i - 1 : -1, x < WIDTH - 1 ? i + 1 : -1, i - WIDTH, i + WIDTH])
        if (next >= 0 && next < SIZE && !side[next]) {
          side[next] = side[i];
          steps[Math.max(level, Math.min(255, Math.round(lines[next])))].push(next);
        }
    }
  for (let i = 0; i < SIZE; i++) if (side[i] === 1) marked[i] = 1;
  // Specks on a line that crosses the window.
  for (const patch of patches(invert(marked)))
    if (patch.length < 40 || (faint && patch.length < 400 && median(patch.map((i) => picture[i])) > 0.15))
      for (const i of patch) marked[i] = 1;
}

// The windows the picture shows through: the large one in the middle, and any other piece
// that varies as much as it does. Letters and symbols vary less, and are full of holes.
export function windowsOf(picture, line) {
  const even = blur(picture, 1.2),
    varied = even.map((value) => (value > 0.62 ? 1 : 0)),
    // The rims and the glass around the large window vary too, past a line of their own.
    free = varied.map((value, i) => (value && !line[i] ? 1 : 0));
  let kept = new Uint8Array(SIZE);
  for (const patch of patches(open(free, 4)))
    if (patch.filter(insideOf).length > 20000) for (const i of patch) kept[i] = 1;
  // Back into the corners, and up to the line.
  for (let step = 0; step < 4; step++) kept = widen(kept, 1).map((value, i) => (value && free[i] ? 1 : 0));
  kept = widen(kept, 1.5).map((value, i) => (value && varied[i] ? 1 : 0));
  const around = widen(kept, 6);
  const rest = varied.map((value, i) => (value && !around[i] ? 1 : 0));
  for (const patch of patches(open(rest, 3.5))) {
    if (patch.length < 150) break;
    if (isPiece(patch, even) && !isSign(patch)) for (const i of patch) kept[i] = 1;
  }
  return kept;
}

// Straightens the edge where it wavers by a pixel or two: a dark picture against a dark line
// leaves it to chance on which side each pixel is. Corners and drawings, which go further
// from the straight, stay as they are, and so does what the cards are sure of. Marks what it
// changed.
function straighten(marked, picture) {
  const even = blur(marked, 5),
    changed = new Uint8Array(SIZE),
    off = marked.map((value, i) => (value === (even[i] > 0.5 ? 1 : 0) ? 0 : 1)),
    thick = widen(open(off, 1), 1);
  for (const patch of patches(off)) {
    if (patch.some((i) => thick[i])) continue;
    const sure = patch.filter((i) => (marked[i] ? picture[i] > 0.9 : picture[i] < 0.1)).length;
    if (sure > patch.length * 0.5) continue;
    for (const i of patch) {
      marked[i] = 1 - marked[i];
      changed[i] = 1;
    }
  }
  return widen(changed, 1.5);
}

// Rules the sides of the window: an edge that runs level or upright for a while is one
// straight line, and what it wavers by is chance. One that bends, however little, is not.
const RULED = 60;
export function ruled(marked, picture) {
  const changed = new Uint8Array(SIZE);
  for (const [along, across, step, over] of [
    [WIDTH, HEIGHT, 1, WIDTH],
    [HEIGHT, WIDTH, WIDTH, 1],
  ]) {
    const at = (a, b) => a * step + b * over,
      turn = (a, b) => (b >= 0 && b < across - 1 ? marked[at(a, b + 1)] - marked[at(a, b)] : 0),
      seen = new Uint8Array(SIZE),
      sides = [];
    for (let a = 0; a < along; a++)
      for (let b = 0; b < across - 1; b++) {
        const way = turn(a, b);
        if (!way || seen[at(a, b)]) continue;
        const side = [b];
        for (let n = a, last = b; ; side.push(last)) {
          seen[at(n, last)] = 1;
          const next = ++n < along ? [0, 1, -1, 2, -2, 3, -3].find((off) => turn(n, last + off) === way) : undefined;
          if (next === undefined) break;
          last += next;
        }
        if (side.length >= RULED) sides.push({ a, way, side });
      }
    for (const { a, way, side } of sides)
      for (let start = 0; start + RULED <= side.length;) {
        let end = start,
          low = side[start],
          high = low;
        while (end < side.length && Math.max(high, side[end]) - Math.min(low, side[end]) <= 4) {
          low = Math.min(low, side[end]);
          high = Math.max(high, side[end++]);
        }
        const middle = Math.round(median(side.slice(start, end)));
        // The corners at its ends are not part of it.
        let from = start,
          to = end;
        while (from < to && (side[from] !== middle || side[Math.min(to - 1, from + 4)] !== middle)) from++;
        while (from < to && (side[to - 1] !== middle || side[Math.max(from, to - 5)] !== middle)) to--;
        const third = Math.floor((to - from) / 3),
          level = [0, 1, 2].map((n) => mean(side.slice(from + n * third, from + (n + 1) * third)));
        if (to - from < RULED || Math.max(...level) - Math.min(...level) > 0.8) {
          start += 6;
          continue;
        }
        for (let n = from; n < to; n++)
          for (let b = Math.min(side[n], middle) + 1; b <= Math.max(side[n], middle); b++) {
            const i = at(a + n, b),
              value = (b > middle ? way : -way) > 0 ? 1 : 0;
            // A notch that all the cards have is drawn on the frame.
            if (Math.abs(side[n] - middle) > 1 && (value ? picture[i] < 0.1 : picture[i] > 0.9)) continue;
            marked[i] = value;
          }
        for (let n = from; n < to; n++)
          for (let b = middle - 2; b <= middle + 3; b++) if (b >= 0 && b < across) changed[at(a + n, b)] = 1;
        start = to;
      }
  }
  return changed;
}
const mean = (values) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

// What is still picture next to a window, but varies less than it does: some pictures are
// painted on one same paper, or end in one same mist. It goes up to the lines of the frame.
function faintOf(core, picture, line) {
  const even = blur(picture, 1.2),
    // Specks of that paper look like lines, but there is no frame on either side of them.
    frame = widen(
      even.map((value) => (value < 0.3 ? 1 : 0)),
      4,
    ),
    free = open(
      even.map((value, i) => (value > 0.45 && !(line[i] && frame[i]) ? 1 : 0)),
      2,
    ),
    out = new Uint8Array(SIZE);
  for (const patch of patches(free.map((value, i) => (value || core[i] ? 1 : 0))))
    if (patch.filter(insideOf).length > 20000) for (const i of patch) if (!core[i]) out[i] = 1;
  return out;
}

// The bits of picture that an ornament closes off, or leaves at the end of a passage too
// narrow for the rest: next to a window and away from the words, where only it varies.
const NEAR = 40,
  ROUND = 31,
  // [left, top, right, bottom]
  WORDS = [
    [60, 50, 604, 104],
    [60, 526, 604, 580],
    [604, 533, 628, 580],
    [50, 590, 622, 936],
    [36, 830, 660, 936],
  ],
  isWord = (x, y) => WORDS.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom),
  // Some scans have something else past the round corners of the card.
  isPastCorner = (x, y) =>
    Math.hypot(Math.max(0, ROUND - x, x - WIDTH + ROUND), Math.max(0, ROUND - y, y - HEIGHT + ROUND)) >= ROUND;
function nooksOf(marked, picture) {
  const near = widen(marked, NEAR),
    even = blur(picture, 0.7),
    free = even.map((value, i) => (value > 0.5 && !marked[i] ? 1 : 0)),
    found = new Uint8Array(SIZE);
  for (const patch of patches(open(free, 1))) {
    if (patch.length < 12) break;
    if (patch.length > 6000 || !patch.some((i) => near[i])) continue;
    if (patch.some((i) => isWord(i % WIDTH, Math.floor(i / WIDTH)) || isPastCorner(i % WIDTH, Math.floor(i / WIDTH))))
      continue;
    if (median(patch.map((i) => picture[i])) > 0.66) for (const i of patch) found[i] = 1;
  }
  // Their points and corners are thinner than what was looked for.
  let grown = found;
  for (let step = 0; step < 3; step++)
    grown = widen(grown, 1).map((value, i) => (found[i] || (value && free[i] && picture[i] > 0.6) ? 1 : 0));
  return grown;
}

// The mask of a mold, from 0 to 1. Its edge is where the picture is half of what it is
// further in, which puts what is half picture and half frame on the side of the picture.
// With `faint`, what is only half as much picture goes in too.
export function maskOf(picture, lines, { faint: withFaint = false } = {}) {
  const line = onLines(lines),
    core = windowsOf(picture, line);
  if (!core.some(Boolean)) return null;
  const faint = withFaint ? faintOf(core, picture, line) : null;
  // How much the picture varies near each part of the edge.
  const deep = invert(widen(invert(core), 2)),
    weight = blur(deep, 7),
    sum = blur(
      picture.map((value, i) => (deep[i] ? Math.min(1, value) : 0)),
      7,
    ),
    level = (i) => (weight[i] > 0.004 ? sum[i] / weight[i] : 0.9),
    near = widen(core, 2).map((value, i) => (value || faint?.[i] ? 1 : 0)),
    half = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) half[i] = near[i] && picture[i] > level(i) * 0.5 ? 1 : 0;
  // Only what is joined to a window by more than a thread.
  const thick = open(half, 1),
    whole = new Uint8Array(SIZE);
  for (const patch of patches(thick.map((value, i) => (value || core[i] ? 1 : 0))))
    if (patch.some((i) => core[i])) for (const i of patch) whole[i] = 1;
  const grown = widen(whole, 1).map((value, i) => (value && (half[i] || core[i]) ? 1 : 0));
  fillDents(grown, picture, lines, line, faint);
  const wavers = straighten(grown, picture),
    sides = ruled(grown, picture),
    straight = wavers.map((value, i) => value || sides[i]);
  // One may be next to another, and not to the window.
  for (let turn = 0; turn < 2; turn++)
    nooksOf(grown, picture).forEach((value, i) => {
      if (value) grown[i] = 1;
    });
  const inner = invert(widen(invert(grown), 1.5)),
    outer = widen(grown, 1);
  return blur(
    picture.map((value, i) => (inner[i] ? 1 : straight[i] ? grown[i] : outer[i] ? clamp(value / level(i), 0, 1) : 0)),
    0.8,
  ).map((value) => clamp((value - 0.5) * 2.2 + 0.5, 0, 1));
}
