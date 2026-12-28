/* The frame of the planeswalkers, whose art goes on behind the abilities and often over the
 * frame: a head, a sword or a cape covers part of the title bar and of the sides. For each
 * colour there is a clean picture of the frame (img/molds), made of dozens of cards, and
 * what the art covers on a scan is taken from it. core/walker-glass.js has what is under
 * the type bar. It works on plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./mold-layer.js"));
  else root.WalkerFrame = factory(root.MoldLayer);
})(globalThis, function (MoldLayer) {
  "use strict";
  const { WIDTH, HEIGHT, clamp, widen, blur } = MoldLayer;

  // All measures are for a card of 672 x 936. The type bar stands higher where the
  // abilities need more room: `bar` is its first row, `box` the first one of the glass and
  // `rows` how far down the picture of the frame goes.
  const KINDS = {
    short: { bar: 525, box: 588, rows: 600 },
    tall: { bar: 462, box: 525, rows: 536 },
  };
  const TITLE = [46, 36, 627, 84],
    GLASS_END = 862;

  const lightAt = (data, i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  function lightOf(data, count) {
    const light = new Float32Array(count);
    for (let i = 0; i < count; i++) light[i] = lightAt(data, i * 4);
    return light;
  }
  const middle = (values) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  // What a text or a cost has between braces.
  const symbolsIn = (text) => (text?.match(/{[^}]+}/g) || []).map((sign) => sign.slice(1, -1));

  /* ---- The clean frame ---- */

  // The pictures a card needs: one of its colour, those of both sides and the gold for one
  // of two colours, gold for more, and the grey one without any.
  function coloursOf(print, side = 0) {
    const face = print.card_faces?.[side] || print,
      own = (face.colors || print.colors || []).join("").toLowerCase();
    return own.length > 2 ? ["m"] : own.length === 2 ? [...own, "m"] : [own || "c"];
  }
  // The order the colours of a card are printed in, from left to right.
  const WHEEL = ["wu", "wb", "ub", "ur", "br", "bg", "rg", "rw", "gw", "gu"];
  const sidesOf = (pair) => WHEEL.find((one) => pair.every((colour) => one.includes(colour)));

  // One picture out of them: `gold` says where the frame of two colours is golden, and
  // between its halves one colour turns into the other.
  // `veins` is what the frame of the compleated ones has over it, 128 where it changes nothing.
  function compose(pictures, colours, gold, veins = null) {
    if (veins) {
      const out = compose(pictures, colours, gold).slice();
      for (let i = 0; i < out.length / 4; i++) {
        // Darker by as much for each colour, lighter by a little white.
        const light = lightAt(out, i * 4),
          to = ((light + 12) * veins[i]) / 128 - 12,
          white = clamp((to - light) / (256 - light), 0, 1);
        for (let k = 0; k < 3; k++) {
          const value = out[i * 4 + k];
          out[i * 4 + k] = to < light ? ((value + 12) * veins[i]) / 128 - 12 : value + (255 - value) * white;
        }
      }
      return out;
    }
    if (colours.length < 3) return pictures[colours[0]];
    const [left, right] = sidesOf(colours.slice(0, 2)),
      out = new Uint8ClampedArray(pictures.m.length);
    for (let i = 0; i < out.length / 4; i++) {
      const turn = clamp(((i % WIDTH) - 290) / 98, 0, 1),
        golden = gold[i] / 255;
      for (let k = 0; k < 3; k++) {
        const p = i * 4 + k;
        out[p] = golden * pictures.m[p] + (1 - golden) * (pictures[left][p] * (1 - turn) + pictures[right][p] * turn);
      }
      out[i * 4 + 3] = 255;
    }
    return out;
  }

  /* ---- Where it is on the scan ---- */

  // Which way it gets lighter at each pixel, as much for a weak line as for a strong one.
  function slopesOf(light, rows) {
    const soft = blur(light, WIDTH, rows, 1),
      across = new Float32Array(WIDTH * rows),
      down = new Float32Array(WIDTH * rows);
    for (let y = 1; y < rows - 1; y++)
      for (let x = 1; x < WIDTH - 1; x++) {
        const i = y * WIDTH + x,
          a = soft[i + 1] - soft[i - 1],
          b = soft[i + WIDTH] - soft[i - WIDTH];
        across[i] = a / (Math.abs(a) + 20);
        down[i] = b / (Math.abs(b) + 20);
      }
    return { across, down };
  }
  // The lines of the frame, away from the words, the art and the shields.
  function linesOf(frame, kind, { mask, glass }) {
    const { bar, rows } = KINDS[kind],
      { across, down } = slopesOf(lightOf(frame, WIDTH * rows), rows),
      points = [];
    const near = widen(
      Uint8Array.from(mask, (value) => (value ? 1 : 0)),
      WIDTH,
      HEIGHT,
      1,
    );
    for (let y = 8; y < bar + 54; y++)
      for (let x = 8; x < WIDTH - 8; x++) {
        const i = y * WIDTH + x;
        if (near[i] || Math.hypot(across[i], down[i]) < 0.3) continue;
        if (x > 56 && x < 616 && ((y > 38 && y < 82) || (y > bar + 8 && y < bar + 48))) continue;
        points.push([x, y, across[i], down[i]]);
      }
    // And the foot of the glass, far from the rest.
    for (let y = 836; y < GLASS_END; y++)
      for (let x = 86; x < 530; x++) {
        const i = y * WIDTH + x,
          step = glass[i + WIDTH] - glass[i - WIDTH];
        if (Math.abs(step) > 90) points.push([x, y, 0, step / 300]);
      }
    return points;
  }
  function fitOf({ across, down }, points, { dx, dy, sx, sy }, step) {
    const read = (values, x, y) => {
      const left = Math.floor(x),
        top = Math.floor(y);
      if (left < 0 || top < 0 || left >= WIDTH - 1 || top >= HEIGHT - 1) return 0;
      const a = x - left,
        b = y - top,
        i = top * WIDTH + left;
      return (
        (values[i] * (1 - a) + values[i + 1] * a) * (1 - b) +
        (values[i + WIDTH] * (1 - a) + values[i + WIDTH + 1] * a) * b
      );
    };
    let sum = 0,
      all = 0;
    for (let n = 0; n < points.length; n += step) {
      const [x, y, a, b] = points[n],
        X = x * sx + dx,
        Y = y * sy + dy;
      // Where the art covers it, the line says nothing.
      sum += Math.max(-0.1, a * read(across, X, Y) + b * read(down, X, Y));
      all += a * a + b * b;
    }
    return sum / all;
  }
  // The place of the frame on a scan of 672 x 936, to a fraction of a pixel, as core/mold-layer.js
  // takes it, and in `score` how much of its lines is there.
  function find(data, frame, kind, layers) {
    const points = linesOf(frame, kind, layers),
      slopes = slopesOf(lightOf(data, WIDTH * HEIGHT), HEIGHT),
      fine = Math.max(1, Math.round(points.length / 11000));
    const shifted = (some, reach) => {
      let best = { score: -1 };
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const place = { dx, dy, sx: 1, sy: 1 },
            score = fitOf(slopes, some, place, Math.max(1, Math.round(some.length / 2000)));
          if (score > best.score) best = { ...place, score };
        }
      return best;
    };
    // Some scans are cut a little larger or smaller: each side is looked for by itself, and
    // how far apart they are says the size.
    const parts = [
        points.filter(([x]) => x < 90),
        points.filter(([x]) => x > WIDTH - 90),
        points.filter(([, y]) => y < 100),
        points.filter(([, y]) => y > KINDS[kind].bar - 20 && y < 800),
      ].map((some) => shifted(some, 10)),
      tilt = (key, from, to, one, two) => {
        const size = 1 + (two[key] - one[key]) / (to - from);
        return [size, one[key] - (size - 1) * from];
      },
      [sx, dx] = tilt("dx", 45, WIDTH - 45, parts[0], parts[1]),
      [sy, dy] = tilt("dy", 60, KINDS[kind].bar + 25, parts[2], parts[3]);
    const starts = [shifted(points, 7), { dx, dy, sx, sy }].map((place) => climb(place));
    return starts[1].score > starts[0].score ? starts[1] : starts[0];

    function climb(best) {
      // A change of size is around the middle of the card.
      const moved = (place, key, by) =>
        key === "sx"
          ? { ...place, sx: place.sx + by, dx: place.dx - (by * WIDTH) / 2 }
          : key === "sy"
            ? { ...place, sy: place.sy + by, dy: place.dy - (by * HEIGHT) / 2 }
            : { ...place, [key]: place[key] + by };
      // A part of the points is enough until the last steps.
      for (const [by, size, step] of [
        [0.5, 0.003, fine * 3],
        [0.25, 0.0015, fine],
        [0.12, 0.0007, fine],
      ]) {
        best = { ...best, score: fitOf(slopes, points, best, step) };
        for (let turn = 0, better = true; better && turn < 12; turn++) {
          better = false;
          for (const [key, length] of [
            ["dx", by],
            ["dy", by],
            ["sx", size],
            ["sy", size],
          ])
            for (const way of [-length, length]) {
              const place = moved(best, key, way);
              place.score = fitOf(slopes, points, place, step);
              if (place.score > best.score + 1e-5) {
                best = place;
                better = true;
              }
            }
        }
      }
      return best;
    }
  }

  /* ---- What the art covers ---- */

  // The frame as it lies on the scan, a card of 672 x 936, with 0 in the last value where
  // there is none.
  function laid(frame, rows, { dx, dy, sx, sy }) {
    const out = new Float32Array(WIDTH * HEIGHT * 4);
    for (let y = 0; y < HEIGHT; y++) {
      const row = (y - dy) / sy;
      if (row > rows - 1.01) break;
      const top = clamp(Math.floor(row), 0, rows - 2),
        b = clamp(row - top, 0, 1);
      for (let x = 0; x < WIDTH; x++) {
        const column = clamp((x - dx) / sx, 0, WIDTH - 1.001),
          left = Math.floor(column),
          a = column - left,
          p = (y * WIDTH + x) * 4,
          q = (top * WIDTH + left) * 4;
        for (let k = 0; k < 3; k++)
          out[p + k] =
            (frame[q + k] * (1 - a) + frame[q + 4 + k] * a) * (1 - b) +
            (frame[q + WIDTH * 4 + k] * (1 - a) + frame[q + WIDTH * 4 + 4 + k] * a) * b;
        out[p + 3] = 1;
      }
    }
    return out;
  }
  // How the colour of a bar of the scan differs from the one on the frame: the back of some
  // cards has dark ones, with the same shape. Most of a bar has no letters on it, so it is
  // the difference most pixels have; `share` says how many do.
  function toneOf(data, clean, [left, top, right, bottom]) {
    const tally = new Float32Array(512),
      at = [];
    let all = 0;
    for (let y = Math.round(top); y < bottom; y++)
      for (let x = Math.round(left); x < right; x++) {
        const i = (y * WIDTH + x) * 4,
          apart = Math.round(lightAt(data, i) - lightAt(clean, i)) + 256;
        for (let n = -6; n <= 6; n++) tally[clamp(apart + n, 0, 511)] += 7 - Math.abs(n);
        at.push([i, apart]);
        all++;
      }
    const usual = tally.indexOf(Math.max(...tally)),
      same = at.filter(([, apart]) => Math.abs(apart - usual) <= 9);
    return {
      share: same.length / all,
      by: [0, 1, 2].map((k) => middle(same.map(([i]) => data[i + k] - clean[i + k]))),
      light: middle(same.map(([i]) => lightAt(clean, i))),
    };
  }

  // The same for each row of a bar, as its shine is not as strong on the dark ones.
  function rowsOn(data, clean, inside, { by }) {
    const rows = [],
      usual = lightAt(by, 0);
    for (let y = 20; y < HEIGHT - 20; y++) {
      const on = [],
        same = [];
      for (let x = 44; x < 628; x++) {
        const i = y * WIDTH + x;
        if (inside[i] < 0.2) continue;
        on.push(i);
        if (inside[i] > 0.9 && Math.abs(lightAt(data, i * 4) - lightAt(clean, i * 4) - usual) < 45) same.push(i * 4);
      }
      if (on.length)
        rows.push([
          y,
          same.length > on.length * 0.35
            ? [0, 1, 2].map((k) => middle(same.map((i) => data[i + k] - clean[i + k])))
            : by,
        ]);
    }
    return rows;
  }

  // The inside of a bar of the clean frame, up to the dark line around it, for each pixel.
  function insideOf(frame, [left, top, right, bottom]) {
    const inside = new Uint8Array(WIDTH * HEIGHT),
      next = [((top + bottom) >> 1) * WIDTH + 336];
    inside[next[0]] = 255;
    while (next.length) {
      const i = next.pop();
      for (const n of [i - 1, i + 1, i - WIDTH, i + WIDTH]) {
        const x = n % WIDTH,
          y = Math.floor(n / WIDTH);
        if (inside[n] || x < left || y < top || x >= right || y >= bottom || lightAt(frame, n * 4) < 130) continue;
        inside[n] = 255;
        next.push(n);
      }
    }
    return inside;
  }

  // How far each pixel of a scan is from any of the ones there on the frame, once both have
  // the same colours: each scan has its own light, here and there more than elsewhere.
  function apartFrom(data, clean, usable, bars) {
    const size = WIDTH * HEIGHT,
      apart = new Float32Array(size),
      shift = [0, 1, 2].map(() => new Float32Array(size));
    const soft = [0, 1, 2].map((k) => {
        const plane = new Float32Array(size);
        for (let i = 0; i < size; i++) plane[i] = data[i * 4 + k];
        return blur(plane, WIDTH, HEIGHT, 1);
      }),
      frame = [0, 1, 2].map((k) => {
        const plane = new Float32Array(size);
        for (let i = 0; i < size; i++) plane[i] = clean[i * 4 + k];
        return blur(plane, WIDTH, HEIGHT, 1);
      });
    const usual = [0, 1, 2].map((k) => {
      const all = [];
      for (let i = 0; i < size; i += 7) if (usable[i]) all.push(soft[k][i] - frame[k][i]);
      return middle(all);
    });
    for (let turn = 0; turn < 2; turn++) {
      const same = new Float32Array(size);
      for (let i = 0; i < size; i++) same[i] = usable[i] && (turn ? apart[i] < 22 : true) ? 1 : 0;
      if (!turn)
        for (let i = 0; i < size; i++)
          if (same[i] && [0, 1, 2].some((k) => Math.abs(soft[k][i] - frame[k][i] - usual[k]) > 40)) same[i] = 0;
      const counts = blur(blur(same, WIDTH, HEIGHT, 22), WIDTH, HEIGHT, 22);
      for (let k = 0; k < 3; k++) {
        const sums = blur(
          blur(
            same.map((value, i) => value * (soft[k][i] - frame[k][i])),
            WIDTH,
            HEIGHT,
            22,
          ),
          WIDTH,
          HEIGHT,
          22,
        );
        // Never far from the rest of the card, or it is some of the art that says so.
        for (let i = 0; i < size; i++)
          shift[k][i] = clamp((sums[i] + usual[k] * 0.03) / (counts[i] + 0.03), usual[k] - 20, usual[k] + 20);
        // On the bars, their own colour, but not on the lines around them.
        for (const { inside, rows } of bars)
          for (const [y, by] of rows)
            for (let i = y * WIDTH; i < (y + 1) * WIDTH; i++)
              if (inside[i]) shift[k][i] += (by[k] - shift[k][i]) * inside[i];
      }
      for (let y = 1; y < HEIGHT - 1; y++)
        for (let x = 1; x < WIDTH - 1; x++) {
          const i = y * WIDTH + x;
          if (!clean[i * 4 + 3]) continue;
          let most = 0;
          for (let k = 0; k < 3; k++) {
            const plane = frame[k];
            let low = 255,
              high = 0;
            for (let b = -WIDTH; b <= WIDTH; b += WIDTH)
              for (let a = -1; a <= 1; a++) {
                const value = plane[i + a + b];
                if (value < low) low = value;
                if (value > high) high = value;
              }
            const value = soft[k][i] - shift[k][i];
            most = Math.max(most, value - high, low - value);
          }
          apart[i] = most;
        }
    }
    return { apart, shift };
  }

  // What the art has over the frame, from 0 to 1, starting always from the window: anything
  // else that differs is a letter, a symbol or the paper. `name` and `type` say where the
  // printed ones are: { end, tails }, the column they end at and the ones of the letters
  // that go below the line, and `tall` when they fill the bar as the ones of Japanese do,
  // `mana` the symbols of the cost, `signs` what signsAt found and
  // `dotted` whether its type line starts with the dot of its colour. In `again`, which of
  // the two lines lost some of its letters: that bar is cleared, to write them again in
  // `ink`, as far as the columns in `rooms`. The symbols the art goes over are drawn again
  // too, those in `cost`, from `drawings`, with one of DRAWN pixels for each code.
  const SIGNS = [66, 605];
  // The round signs of a card with two sides, at one end of the title or the other. Much of
  // one is black, more than of the letters or of the cost that may be there.
  function signsAt(data, { dx, dy, sx, sy }, layout) {
    // Those of a card with two fronts have the colour of the frame, and are always on the left.
    if (layout === "modal_dfc") return { left: true, right: false };
    if (layout !== "transform") return { left: false, right: false };
    const [left, right] = SIGNS.map((middle, n) => {
      const a = Math.round(middle * sx + dx),
        b = Math.round(59 * sy + dy);
      let dark = 0,
        all = 0;
      for (let y = -24; y <= 24; y++)
        for (let x = -24; x <= 24; x++) {
          if (Math.hypot(x, y) > 24) continue;
          all++;
          if (lightAt(data, ((b + y) * WIDTH + a + x) * 4) < 60) dark++;
        }
      return dark > all * (n ? 0.5 : 0.28);
    });
    return { left, right };
  }
  const SURE = 45,
    STRONG = 30,
    WEAK = 15;
  function coverOf(
    data,
    frame,
    kind,
    { mask, glass },
    place,
    { name = null, type = null, mana = [], drawings = {}, signs = {}, dotted = false, shields = [] } = {},
  ) {
    const { bar, rows } = KINDS[kind],
      size = WIDTH * HEIGHT,
      clean = laid(frame, rows, place),
      art = MoldLayer.lay(mask, {}, place, WIDTH, HEIGHT),
      row = (y) => y * place.sy + place.dy,
      column = (x) => x * place.sx + place.dx,
      within = ([left, top, right, bottom]) => {
        const box = [column(left), row(top), column(right), row(bottom)];
        return (x, y) => x >= box[0] && y >= box[1] && x < box[2] && y < box[3];
      },
      inTitle = within(TITLE),
      inType = within([46, bar + 6, 627, bar + 50]),
      end = row(rows - 4),
      pane = MoldLayer.lay(glass, {}, place, WIDTH, HEIGHT),
      onShield = (x, y) => x < column(130) && shields.some((middle) => Math.abs(y - row(middle)) < 30),
      discs = [signs.left && SIGNS[0], signs.right && SIGNS[1]].filter(Boolean).map((x) => [column(x), row(59), 37]),
      onSign = (x, y) => discs.some(([a, b, reach]) => Math.hypot(x - a, y - b) < reach);
    const barAt = ([left, top, right, bottom]) => [column(left), row(top), column(right), row(bottom)],
      insides = [insideOf(frame, [36, 33, 636, 82]), insideOf(frame, [36, bar + 1, 636, bar + 50])].map((inside) =>
        MoldLayer.lay(inside, {}, place, WIDTH, HEIGHT),
      ),
      boxes = [barAt([58, 38, 616, 80]), barAt([58, bar + 8, 616, bar + 48])],
      tones = boxes.map((box) => toneOf(data, clean, box));
    // Where the art takes most of the title bar, the other one says its colour.
    if (tones[0].share < 0.25 && tones[1].share > tones[0].share) tones[0] = { ...tones[0], by: tones[1].by };
    const bars = tones.map((tone, n) => ({ inside: insides[n], rows: rowsOn(data, clean, insides[n], tone) }));
    const usable = new Uint8Array(size),
      open = new Uint8Array(size);
    for (let y = 2; y < Math.min(HEIGHT - 2, end); y++)
      for (let x = 2; x < WIDTH - 2; x++) {
        const i = y * WIDTH + x;
        if (art[i] > 0.02 || pane[i] > 0.02 || onSign(x, y) || onShield(x, y)) continue;
        open[i] = 1;
        if (!inTitle(x, y) && !inType(x, y) && x > 14 && x < WIDTH - 14 && y > 14) usable[i] = 1;
      }
    const { apart, shift } = apartFrom(data, clean, usable, bars),
      // The symbols of the cost are round and in their places, the ones of two colours larger.
      mine = discsOf(mana).map(([x, reach], n) => ({ x: column(x), y: row(57.5), reach, code: mana.at(-1 - n) })),
      onMana = (x, y) => mine.some((disc) => onDisc(disc, x, y, 0.7)),
      // The symbol of the set stands against the edge of its bar, and may be wide.
      symbol = symbolOn(
        apart,
        open,
        insides[1],
        [column(Math.min(562, (type?.end ?? 400) - 14)), column(575), column(622)],
        [row(bar + 12), row(bar + 46)],
      ),
      stays = (x, y) =>
        inTitle(x, y) ? onMana(x, y) : inType(x, y) && (x > column(symbol) || (dotted && x < column(80))),
      covered = new Uint8Array(size),
      next = [];
    // From the edge of the window on.
    for (let y = 2; y < end; y++)
      for (let x = 2; x < WIDTH - 2; x++) {
        const i = y * WIDTH + x;
        if (!open[i] || apart[i] < STRONG) continue;
        let near = false;
        for (let b = -4; b <= 4 && !near; b++)
          for (let a = -4; a <= 4 && !near; a++) near = art[i + b * WIDTH + a] > 0.5;
        if (near) {
          covered[i] = 1;
          next.push(i);
        }
      }
    const onTail = (x, y) => y < row(90) && !!name?.tails?.some(([from, to]) => x > column(from) && x < column(to));
    // On a bar, from the edge beside the window: the letters and the symbols never go there.
    // Art as light as the bar is only told from its texture over a wider place, which no letter
    // fills, so that one is looked for a little farther in.
    // Letters that fill the bar come to its edge too, so there the art has to be seen beside
    // the bar as well.
    const comesFrom = (x, [above, below]) => {
      for (let y = Math.round(row(above)); y < row(below); y++)
        for (let a = -6; a <= 6; a++) if (covered[y * WIDTH + x + a]) return true;
      return false;
    };
    for (const [inside, words, edge, from, to, first, last] of [
      [insides[0], name, [80, 92], 71, 79.5, 77.5, 79.5],
      [insides[1], type, [bar - 12, bar], bar + 4, bar + 13, bar + 4, bar + 9],
    ])
      for (let y = Math.ceil(row(from)); y <= row(to); y++)
        for (let x = Math.round(column(44)); x < column(628); x++) {
          const i = y * WIDTH + x;
          if (covered[i] || !open[i] || inside[i] < 0.95 || apart[i] < SURE || stays(x, y) || onTail(x, y)) continue;
          // A single dark grain is only that, and the texture of a bar has thin stains of other
          // colours that are no darker or lighter.
          const by = [0, 1, 2].map((k) => data[i * 4 + k] - clean[i * 4 + k] - shift[k][i]),
            faint = apart[i] < SURE * 2 && Math.abs(lightAt(by, 0)) < 60;
          if ((!faint || words?.tall) && (y < row(first) || y > row(last))) continue;
          if (words?.tall && !comesFrom(x, edge)) continue;
          let beside = 0;
          const reach = faint ? 3 : 1;
          for (let b = -reach; b <= reach; b++)
            for (let a = -reach; a <= reach; a++) if (apart[i + a + b * WIDTH] > (faint ? STRONG : SURE)) beside++;
          if (beside < (faint ? 40 : 6)) continue;
          covered[i] = 1;
          next.push(i);
        }
    while (next.length) {
      const i = next.pop(),
        strong = apart[i] >= STRONG;
      // The dark lines of the frame go unseen through a dark sleeve, so it may take a step.
      const step = strong ? 3 : 1;
      for (let b = -step; b <= step; b++)
        for (let a = -step; a <= step; a++) {
          const n = i + b * WIDTH + a;
          if (covered[n] || !open[n]) continue;
          const x = n % WIDTH,
            y = Math.floor(n / WIDTH);
          if (stays(x, y)) continue;
          const beside = Math.abs(a) < 2 && Math.abs(b) < 2;
          if (!beside && (inTitle(x, y) || inType(x, y))) continue;
          if (apart[n] >= STRONG || (strong && beside && apart[n] >= WEAK)) {
            covered[n] = 1;
            next.push(n);
          }
        }
    }
    // A symbol goes when the art is beside it and it does not look as it should.
    const cost = [];
    for (const disc of mine.slice()) {
      if (!drawings[disc.code]) continue;
      let beside = 0;
      for (let turn = 0; turn < 64; turn++)
        for (const far of [1, 2.5]) {
          const x = Math.round(disc.x + Math.cos((turn * Math.PI) / 32) * (disc.reach + far)),
            y = Math.round(disc.y + Math.sin((turn * Math.PI) / 32) * (disc.reach + far));
          if (!onMana(x, y)) beside += covered[y * WIDTH + x];
        }
      if (beside < 4 || spoiltOf(data, disc, drawings[disc.code], place) < (/P/.test(disc.code) ? 0.06 : SPOILT))
        continue;
      cost.push({ ...disc, drawing: drawings[disc.code] });
    }
    for (const disc of cost) mine.splice(mine.indexOf(mine.find(({ x }) => x === disc.x)), 1);
    for (const disc of cost) {
      const { x, y, reach } = disc;
      for (let b = Math.floor(y - reach - 2); b <= y + reach + 3; b++)
        for (let a = Math.floor(x - reach - 3); a <= x + reach + 2; a++)
          if (onDisc(disc, a, b, 1.5) && open[b * WIDTH + a] && !onMana(a, b)) covered[b * WIDTH + a] = 1;
    }
    // The clean frame goes a little over the edge of the art.
    const near = widen(covered, WIDTH, HEIGHT, 1),
      lines = [
        { words: name, top: 45, base: 71, inside: inTitle },
        { words: type, top: bar + 20, base: bar + 43, inside: inType },
      ],
      again = lines.map(({ words, top, base }) => {
        if (!words) return false;
        let lost = 0;
        const { end, tails = [] } = words;
        for (let y = Math.round(row(top)); y < row(base + 6); y++)
          for (let x = Math.round(column(44)); x < column(end + 3); x++) {
            if (y > row(base) && !tails.some(([from, to]) => x > column(from) && x < column(to))) continue;
            const i = y * WIDTH + x;
            if (near[i] && !onSign(x, y) && (covered[i] || apart[i] >= STRONG)) lost++;
          }
        return lost > 3;
      });
    lines.forEach(({ inside }, n) => {
      if (!again[n]) return;
      for (let y = 2; y < end; y++)
        for (let x = 2; x < WIDTH - 2; x++)
          if (open[y * WIDTH + x] && inside(x, y) && !stays(x, y)) covered[y * WIDTH + x] = 1;
    });
    // The colour of the printed letters, where they can still be seen.
    const paper = tones[0].light + lightAt(tones[0].by, 0),
      ink = inkOn(data, covered, lines, column, row, paper);
    const wide = Float32Array.from(widen(covered, WIDTH, HEIGHT, 3), (value, i) => {
        if (!value) return 0;
        const x = i % WIDTH,
          y = Math.floor(i / WIDTH);
        // What stays beside a cleared bar is not to be touched, nor a letter beside the art.
        if (!covered[i] && (stays(x, y) || (!near[i] && apart[i] >= STRONG && (inTitle(x, y) || inType(x, y)))))
          return 0;
        return 1;
      }),
      cover = blur(wide, WIDTH, HEIGHT, 1);
    // A cleared type bar goes over into what is left of it, before the symbol.
    if (again[1])
      for (let y = Math.round(row(bar + 2)); y < row(bar + 50); y++) {
        const from = column(Math.max(Math.min(type.end + 2, symbol - 6), symbol - 42)),
          to = column(symbol);
        for (let x = Math.ceil(from); x < to + 3; x++)
          if (apart[y * WIDTH + x] < STRONG) cover[y * WIDTH + x] *= clamp((to - x) / (to - from), 0, 1);
      }
    // Beside the window there is always some of the art.
    for (let i = 0; i < size; i++) if (clean[i * 4 + 3] && art[i] > 0.02) cover[i] = 1;
    const first = discsOf(mana).at(-1),
      rooms = {
        name: first ? column(first[0] - first[1] - 5) : signs.right ? column(SIGNS[1] - 42) : column(616),
        type: column(symbol - 4),
      };
    return { cover, clean, shift, again: { name: again[0], type: again[1] }, ink, rooms, tones, cost };
  }

  // The middle and the reach of each symbol of a cost, from the last one to the first.
  function discsOf(mana) {
    let x = 605.8 + 17.5;
    return mana.toReversed().map((code) => {
      const half = code.includes("/") ? 20.5 : 17.5;
      x -= half * 2;
      return [x + half, half + 0.5];
    });
  }
  /* A symbol of the cost as it is printed: a disc a little up from the middle of its place, with
   * a black one behind it. The colours are lighter on paper than in the drawings, but for the
   * Phyrexian ones, that are darker on every card. */
  const DRAWN = 64,
    DISC = { x: 0.6, y: -1, less: 2.6, shade: [-1, 3.1] },
    COLOURS = {
      W: { drawn: [248, 246, 216], printed: [248, 246, 218] },
      U: { drawn: [193, 215, 233], printed: [178, 222, 247] },
      B: { drawn: [202, 197, 192], printed: [204, 194, 190] },
      R: { drawn: [228, 153, 119], printed: [240, 172, 145] },
      G: { drawn: [163, 192, 149], printed: [165, 208, 180] },
    },
    APART = 40,
    SPOILT = 0.012;
  // On the disc or its shadow, or as close to them as `more`.
  function onDisc({ x, y, reach }, a, b, more) {
    const r = reach - DISC.less + more,
      [right, down] = [a - x - DISC.x, b - y - DISC.y];
    return Math.hypot(right, down) < r || Math.hypot(right - DISC.shade[0], down - DISC.shade[1]) < r;
  }
  function drawnAt({ drawing, code }, u, v) {
    const left = clamp(((u + 1) * DRAWN) / 2 - 0.5, 0, DRAWN - 1.001),
      top = clamp(((v + 1) * DRAWN) / 2 - 0.5, 0, DRAWN - 1.001),
      [x, y] = [Math.floor(left), Math.floor(top)],
      [a, b] = [left - x, top - y],
      p = (y * DRAWN + x) * 4,
      value = [0, 1, 2].map(
        (k) =>
          (drawing[p + k] * (1 - a) + drawing[p + 4 + k] * a) * (1 - b) +
          (drawing[p + DRAWN * 4 + k] * (1 - a) + drawing[p + DRAWN * 4 + 4 + k] * a) * b,
      );
    // Which of its colours it is there, black or not.
    let best = null;
    for (const colour of /P/.test(code) ? [] : code.split("/")) {
      const { drawn, printed } = COLOURS[colour] ?? COLOURS.B,
        light =
          (value[0] * drawn[0] + value[1] * drawn[1] + value[2] * drawn[2]) / drawn.reduce((sum, k) => sum + k * k, 0),
        off = value.reduce((sum, one, k) => sum + (one - light * drawn[k]) ** 2, 0);
      if (!best || off < best.off)
        best = { off, colour: value.map((one, k) => Math.min(255, (one * printed[k]) / drawn[k])) };
    }
    return best ? best.colour : value;
  }
  // How much of a printed symbol is not as in its drawing, whatever the light of the scan.
  function spoiltOf(data, { x, y, reach, code }, drawing, { sx }) {
    const r = (reach - DISC.less) * sx,
      around = [-1.2, 0, 1.2].flatMap((b) => [-1.2, 0, 1.2].map((a) => [a, b])),
      spots = [];
    for (let b = -Math.ceil(r); b <= r; b++)
      for (let a = -Math.ceil(r); a <= r; a++) {
        if (Math.hypot(a, b) > r * 0.95) continue;
        const near = around.map(([c, d]) => drawnAt({ drawing, code }, (a + c) / r, (b + d) / r)),
          at = Math.round(y + DISC.y + b) * WIDTH + Math.round(x + DISC.x + a);
        spots.push({
          at,
          sides: [0, 1, 2].map((k) => {
            const values = near.map((one) => one[k]);
            return { own: data[at * 4 + k], low: Math.min(...values), high: Math.max(...values) };
          }),
        });
      }
    // The light of the scan, by the plain parts of the disc.
    const by = [0, 1, 2].map((k) =>
      middle(
        spots
          .map(({ sides }) => sides[k])
          .filter(({ low, high }) => low > 120 && high - low < 12)
          .map(({ own, low }) => own - low),
      ),
    );
    // A grain or the edge of a letter is thin, and what the art leaves is not.
    const off = new Set(
      spots
        .filter(({ sides }) =>
          sides.some(({ own, low, high }, k) => own - by[k] < low - APART || own - by[k] > high + APART),
        )
        .map(({ at }) => at),
    );
    let whole = 0;
    for (const at of off) {
      let beside = 0;
      for (const row of [-WIDTH, 0, WIDTH]) for (const step of [-1, 0, 1]) if (off.has(at + row + step)) beside++;
      if (beside > 6) whole++;
    }
    return whole / spots.length;
  }
  function paintDisc(data, W, H, { sx }, disc) {
    const scale = W / WIDTH,
      r = (disc.reach - DISC.less) * sx * scale,
      x = (disc.x + DISC.x + 0.5) * scale - 0.5,
      y = (disc.y + DISC.y + 0.5) * scale - 0.5,
      [right, down] = DISC.shade.map((off) => off * scale);
    for (let Y = Math.floor(y - r - 1); Y <= y + r + down + 1; Y++)
      for (let X = Math.floor(x - r + right - 1); X <= x + r + 1; X++) {
        const p = (Y * W + X) * 4,
          far = Math.hypot(X - x, Y - y),
          front = clamp(r - far + 0.5, 0, 1),
          behind = clamp((r - Math.hypot(X - x - right, Y - y - down)) / 1.5 + 0.5, 0, 1),
          colour = front && drawnAt(disc, (X - x) / Math.max(r, far + 0.5), (Y - y) / Math.max(r, far + 0.5));
        for (let k = 0; k < 3; k++) {
          const under = data[p + k] * (1 - behind) + 20 * behind;
          data[p + k] = under * (1 - front) + (front && colour[k]) * front;
        }
      }
  }
  // The column of the mold the symbol of the set begins at: what is not the bar, from the
  // right end of it to the left, as far as the letters, that a long line has closer together.
  function symbolOn(apart, open, inside, [least, from, to], [top, bottom]) {
    const seen = new Set(),
      next = [];
    for (let y = Math.round(top); y < bottom; y++)
      for (let x = Math.round(from); x < to; x++) if (apart[y * WIDTH + x] > 40) next.push(y * WIDTH + x);
    let first = 566;
    while (next.length) {
      const i = next.pop(),
        x = i % WIDTH;
      if (seen.has(i) || x < least || x > to || !open[i] || inside[i] < 0.9) continue;
      seen.add(i);
      first = Math.min(first, x);
      for (const n of [1, -1, 2, -2, WIDTH, -WIDTH, WIDTH * 2, -WIDTH * 2]) if (apart[i + n] > 25) next.push(i + n);
    }
    return Math.max(least, first - 3);
  }

  function inkOn(data, covered, lines, column, row, paper) {
    const white = paper < 150,
      far = [];
    for (const { words, top, base } of lines) {
      if (!words || far.length > 60) continue;
      for (let y = Math.round(row(top)); y < row(base); y++)
        for (let x = Math.round(column(56)); x < column(words.end); x++) {
          const i = (y * WIDTH + x) * 4,
            own = [data[i], data[i + 1], data[i + 2]];
          if (!covered[i / 4] && (white ? Math.min(...own) > 185 : Math.max(...own) < 75))
            far.push([lightAt(data, i), own]);
        }
    }
    // The middle of a letter is farther from the bar than its edge.
    far.sort(([one], [other]) => (white ? other - one : one - other));
    const deep = far.slice(0, far.length >> 1);
    return deep.length > 20
      ? [0, 1, 2].map((k) => middle(deep.map(([, own]) => own[k])))
      : white
        ? [251, 249, 246]
        : [26, 22, 20];
  }

  // Puts the clean frame over what the art covers, on a scan of any size.
  function mend(data, W, H, frame, kind, place, { cover, shift, cost = [] }) {
    const { rows } = KINDS[kind],
      scale = WIDTH / W;
    const read = (values, x, y) => {
      const left = clamp(Math.floor(x), 0, WIDTH - 2),
        top = clamp(Math.floor(y), 0, HEIGHT - 2),
        a = clamp(x - left, 0, 1),
        b = clamp(y - top, 0, 1),
        i = top * WIDTH + left;
      return (
        (values[i] * (1 - a) + values[i + 1] * a) * (1 - b) +
        (values[i + WIDTH] * (1 - a) + values[i + WIDTH + 1] * a) * b
      );
    };
    // A curve through four pixels keeps the lines as sharp as the ones of the scan.
    const weights = (t) => [
      ((-0.5 * t + 1) * t - 0.5) * t,
      (1.5 * t - 2.5) * t * t + 1,
      ((-1.5 * t + 2) * t + 0.5) * t,
      (0.5 * t - 0.5) * t * t,
    ];
    for (let y = 0; y < H; y++) {
      const Y = (y + 0.5) * scale - 0.5,
        row = (Y - place.dy) / place.sy;
      if (row > rows - 1.01) break;
      const top = Math.floor(row),
        down = weights(row - top);
      for (let x = 0; x < W; x++) {
        const X = (x + 0.5) * scale - 0.5,
          amount = clamp(read(cover, X, Y), 0, 1);
        if (amount < 0.004) continue;
        const column = (X - place.dx) / place.sx,
          left = Math.floor(column),
          across = weights(column - left),
          p = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) {
          let value = 0;
          for (let b = 0; b < 4; b++) {
            const line = clamp(top + b - 1, 0, rows - 1) * WIDTH;
            for (let a = 0; a < 4; a++)
              value += down[b] * across[a] * frame[(line + clamp(left + a - 1, 0, WIDTH - 1)) * 4 + k];
          }
          data[p + k] = data[p + k] * (1 - amount) + clamp(value + read(shift[k], X, Y), 0, 255) * amount;
        }
      }
    }
    for (const disc of cost) paintDisc(data, W, H, place, disc);
  }

  return {
    DRAWN,
    KINDS,
    lightAt,
    lightOf,
    middle,
    symbolsIn,
    coloursOf,
    sidesOf,
    compose,
    find,
    signsAt,
    insideOf,
    discsOf,
    onDisc,
    paintDisc,
    coverOf,
    mend,
  };
});
