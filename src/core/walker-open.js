/* The planeswalkers without a border: the same frame as core/walker-frame.js has, but on the
 * art itself, which goes on to the edges of the card and shows a little through all of it.
 * So everything of the frame is made again over the new picture, from the clean one of its
 * colour, and only what is printed on it stays from the scan: the letters, the symbols, the
 * shields, the stamp and the credits. It works on plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./mold-layer.js"), require("./walker-frame.js"), require("./walker-glass.js"));
  else root.WalkerOpen = factory(root.MoldLayer, root.WalkerFrame, root.WalkerGlass);
})(globalThis, function (MoldLayer, WalkerFrame, WalkerGlass) {
  "use strict";
  const { WIDTH, HEIGHT, clamp, blur, widen } = MoldLayer,
    { KINDS, lightAt, middle } = WalkerFrame;

  // The pictures of the shapes say how far each pixel is from an edge: 128 is on it, and each
  // STEP a pixel more, to the outside. In the one of the feet, ROWS for each from row FIRST on.
  const STEP = 14,
    FIRST = 795,
    ROWS = 100,
    FEET = ["stamp", "flat", "round", "bare"],
    PANES = 4,
    STAMP = 8,
    LOYALTY = 9;
  // More of a line than this is not as its letters are: the art goes over it.
  const LOST = { name: { missing: 0.5, covered: 0.365 }, type: { missing: 0.55, covered: 0.5 } };
  const PANE = { left: 80.72, right: { short: 620.6, tall: 619.67 } };
  // How much of the art the frame hides, and the bars, the ones of each colour.
  const FRAME = 0.87,
    BARS = { w: 0.72, u: 0.66, b: 0.66, r: 0.68, g: 0.68, c: 0.7, m: 0.72 },
    // The colour of a usual art behind them.
    USUAL = 105;
  // What is measured across an edge, from the middle of it: how much of the frame there is,
  // how dark its foot gets, the line around the glass, and the light of the art at the foot.
  const along = (points) => (at) => {
    let n = 0;
    while (n < points.length && points[n][0] < at) n++;
    if (!n) return points[0][1];
    if (n === points.length) return points[n - 1][1];
    const [[a, one], [b, two]] = [points[n - 1], points[n]];
    return one + ((two - one) * (at - a)) / (b - a);
  };
  const edgeOf = along([
      [-0.5, 1],
      [0, 0.87],
      [0.5, 0.68],
      [1, 0.5],
      [1.5, 0.27],
      [2, 0.14],
      [2.5, 0.04],
      [3, 0],
    ]),
    footOf = along([
      [-3, 1],
      [-2, 0.93],
      [-1.5, 0.84],
      [-1, 0.74],
      [-0.5, 0.64],
      [0, 0.59],
      [0.5, 0.57],
    ]),
    lineOf = along([
      [2.1, 1],
      [3.7, 0],
    ]),
    lightOfFoot = along([
      [770, 1],
      [780, 0.96],
      [800, 0.87],
      [820, 0.71],
      [840, 0.6],
      [850, 0.53],
      [860, 0.46],
      [870, 0.4],
      [880, 0.345],
      [890, 0.295],
      [900, 0.255],
      [910, 0.225],
      [920, 0.195],
      [936, 0.15],
    ]),
    OUT = 3,
    LINE = [24, 21, 19];

  // The shapes of a card with this foot, each on a card of its own.
  function shapesOf(kind, { shape, feet }, foot) {
    const n = FEET.indexOf(foot),
      put = (own, from) => {
        own.set(feet.subarray(from * ROWS * WIDTH, (from + 1) * ROWS * WIDTH), FIRST * WIDTH);
        return own;
      },
      nothing = () => new Uint8Array(WIDTH * HEIGHT).fill(255),
      body = put(Uint8Array.from(shape), n),
      pane = nothing();
    body.fill(255, (FIRST + ROWS) * WIDTH);
    for (let y = KINDS[kind].box; y < FIRST; y++)
      for (let x = 0; x < WIDTH; x++)
        pane[y * WIDTH + x] = clamp(128 + Math.max(PANE.left - x, x - PANE.right[kind]) * STEP, 0, 255);
    return {
      body,
      pane: put(pane, PANES + n),
      loyalty: foot === "bare" ? nothing() : put(nothing(), LOYALTY),
      // The picture of it is of its inside, and it has a thin rim.
      stamp: foot === "stamp" ? put(nothing(), STAMP).map((value) => Math.max(0, value - 1.6 * STEP)) : nothing(),
    };
  }
  const farOn = (layer) => {
    for (let i = 0; i < layer.length; i++) layer[i] = (layer[i] * 255 - 128) / STEP;
    return layer;
  };
  // For finding it: the frame is not there where the art is.
  const maskOf = ({ shape }) => Uint8Array.from(shape, (value) => (value > 128 - 2 * STEP ? 255 : 0));

  // Everything there is to know of the frame on a scan of 672 x 936, with its words as
  // coverOf in core/walker-frame.js takes them. Null when the art goes over the abilities.
  function read(
    data,
    frame,
    kind,
    layers,
    place,
    box,
    colours,
    { name, type, starts, mana, drawings, signs, dotted, hidden = {} },
  ) {
    const { bar, rows } = KINDS[kind],
      shapes = shapesOf(kind, layers, box.foot),
      body = shapes.body,
      far = (x, y) => (body[y * WIDTH + x] - 128) / STEP,
      at = (x, y) =>
        (clamp(Math.round(y * place.sy + place.dy), 0, HEIGHT - 1) * WIDTH +
          clamp(Math.round(x * place.sx + place.dx), 0, WIDTH - 1)) *
        4;
    // The colour of the frame on this scan, by the parts of it that most have as they should.
    const apart = [[], [], []],
      ring = [];
    for (let y = 20; y < rows - 4; y++)
      for (let x = 24; x < 648; x++) {
        const off = far(x, y);
        if (off < -5 || off > -1.5 || (y > 100 && y < bar - 12)) continue;
        // Only the coloured stroke, not the line between it and the bar.
        const i = (y * WIDTH + x) * 4;
        ring.push([x, y, i]);
        for (let k = 0; k < 3; k++) apart[k].push(data[at(x, y) + k] - frame[i + k]);
      }
    const shift = apart.map((values) => clamp(middle(values), -70, 70));
    // The columns where the art goes over the stroke above or below a bar: there it is not of
    // the colour it has around them, once the one of the clean frame is taken from it.
    const coveredOn = (first, last) => {
      const columns = new Uint8Array(WIDTH),
        apart = Array.from({ length: WIDTH }, (_, x) =>
          [0, 1, 2].map((k) => {
            let sum = 0;
            for (let y = first; y <= last; y++) sum += data[at(x, y) + k] - frame[(y * WIDTH + x) * 4 + k];
            return sum / (last - first + 1);
          }),
        ),
        usual = (from, to) => [0, 1, 2].map((k) => middle(apart.slice(from, to).map((value) => value[k]))),
        parts = [usual(64, 230), usual(180, 400), usual(330, 500), usual(440, 606)],
        far = (x, own) => Math.max(...[0, 1, 2].map((k) => Math.abs(apart[x][k] - own[k])));
      // Its ends are round.
      for (let x = 64; x < 606; x++) columns[x] = Math.min(...parts.map((own) => far(x, own))) > 45 ? 1 : 0;
      // A grain is no art.
      return columns.map((value, x) =>
        value && columns[x - 2] && columns[x - 1] && columns[x + 1] && columns[x + 2] ? 1 : 0,
      );
    };
    const above = coveredOn(28, 30),
      below = coveredOn(87, 89),
      over = coveredOn(bar - 4, bar - 2),
      countIn = (columns, from, to) =>
        columns.subarray(Math.max(0, Math.round(from)), Math.max(0, Math.round(to))).reduce((sum, one) => sum + one, 0);
    // Art over the abilities is on the glass too, and it cannot be cleaned of it.
    if (artOnGlass(data, box) > 3 || crossed(data, kind, shapes.pane, box.place) > 10) return null;
    // The symbol of the set is the last thing on its bar, with a gap before it.
    const seenAt = symbolFrom((x, y) => at(x, bar + y), data);
    if (countIn(over, seenAt, 606) > 40) return null;
    // Each bar: its glass without the art, whatever shows through it on this scan.
    const insides = [
        [36, 33, 636, 82],
        [36, bar + 1, 636, bar + 50],
      ].map((part) => WalkerFrame.insideOf(frame, part)),
      glassOf = (n) => {
        const {
            rows: seen,
            art,
            words,
          } = n
            ? {
                rows: [bar + 9, bar + 16],
                art: [[bar - 18, bar - 9]],
                words: [starts.type, Math.min(type.end, seenAt - 2), bar + 20, bar + 40],
              }
            : {
                rows: [39, 44],
                art: [
                  [12, 22],
                  [95, 106],
                ],
                words: [starts.name, name.end, 46, 70],
              },
          open = [[], [], []],
          plain = [[], [], []],
          behind = [0, 0, 0],
          [first, last] = n ? [over, over] : [above, below];
        let count = 0;
        for (let x = 60; x < 540; x++) {
          for (const [from, to] of art)
            for (let y = from; y < to; y++, count++) for (let k = 0; k < 3; k++) behind[k] += data[at(x, y) + k];
          if (countIn(first, x - 8, x + 8) || countIn(last, x - 8, x + 8)) continue;
          for (let y = seen[0]; y < seen[1]; y++)
            for (let k = 0; k < 3; k++) {
              open[k].push(data[at(x, y) + k]);
              plain[k].push(frame[(y * WIDTH + x) * 4 + k]);
            }
        }
        const enough = open[0].length > 200,
          colour = open.map(middle),
          usual = plain.map(middle),
          art_ = behind.map((sum) => sum / count);
        // The letters are darker than it, or lighter on the dark ones.
        const light = 0.299 * colour[0] + 0.587 * colour[1] + 0.114 * colour[2],
          inks = [[], []];
        for (let y = words[2]; y < words[3]; y++)
          for (let x = Math.round(words[0]); x < words[1]; x++) {
            const from = at(x, y),
              own = lightAt(data, from);
            if (Math.abs(own - light) > 70) inks[own > light ? 1 : 0].push([own, from]);
          }
        // The two bars have letters of one colour, and the art is seldom over the ones of the type.
        const white = n || !typed.ink ? inks[1].length > inks[0].length : typed.white,
          deep = inks[white ? 1 : 0].sort(([a], [b]) => (white ? b - a : a - b)).slice(0, 400);
        return {
          enough,
          usual,
          colour,
          art: art_,
          white,
          ink: deep.length > 40 ? [0, 1, 2].map((k) => middle(deep.map(([, from]) => data[from + k]))) : null,
        };
      },
      hides = BARS[colours.length === 1 ? colours[0] : "m"],
      typed = glassOf(1),
      bars = [glassOf(0), typed].map((one, n, all) => {
        const from = one.enough ? one : all[1 - n],
          other = all[1 - n];
        return {
          inside: insides[n],
          usual: one.usual[0] ? one.usual : other.usual,
          // As it would be over a usual art.
          base: from.colour.map((value, k) => clamp(value + (1 - hides) * (USUAL - from.art[k]), 0, 255)),
          white: (one.ink ? one : other).white,
          ink: one.ink || other.ink || [26, 22, 20],
        };
      });
    // What the art goes over is written again.
    const readLine = (part, words, top, { ink: own }) => {
        const found = readLetters(
          at,
          (i) => lightAt(data, i),
          (x, y) => lightAt(frame, (y * WIDTH + x) * 4),
          words.drawn,
          top,
          [starts[part], words.end],
          lightAt(own, 0),
        );
        return {
          ...found,
          lost: hidden[part] ?? (found.missing > LOST[part].missing || found.covered > LOST[part].covered),
        };
      },
      lines = { name: readLine("name", name, 36, bars[0]), type: readLine("type", type, bar + 3, bars[1]) },
      // Its first point may be too pale to be seen.
      symbolAt = lines.type.lost ? seenAt : Math.min(seenAt, lines.type.end + 8);
    // The symbols of the cost: the ones the art goes over are drawn again.
    const discs = WalkerFrame.discsOf(mana).map(([x, reach], n) => ({
        x: x * place.sx + place.dx,
        y: 57.5 * place.sy + place.dy,
        reach,
        code: mana.at(-1 - n),
      })),
      cost = discs
        .filter(
          ({ x, reach, code }) =>
            drawings[code] &&
            countIn(above, x - reach - 6, x + reach + 6) + countIn(below, x - reach - 6, x + reach + 6) > 2,
        )
        .map((disc) => ({ ...disc, drawing: drawings[disc.code] })),
      last = discs.at(-1);
    const strip = (from, to) =>
      [0, 1, 2].map((k) => {
        const values = [];
        for (let y = KINDS[kind].box + 4; y < rows - 3; y++)
          for (let x = from; x < to; x++) values.push(frame[(y * WIDTH + x) * 4 + k]);
        return clamp(middle(values) + shift[k], 0, 255);
      });
    return {
      kind,
      frame,
      place,
      moves: { loyalty: moved(data, shapes.loyalty, box.place), stamp: moved(data, shapes.stamp, box.place, true) },
      box,
      shapes,
      shift,
      strips: [strip(48, 72), strip(625, 629)],
      hides,
      bars,
      discs,
      cost,
      signs,
      dotted,
      symbolAt,

      letters: [lines.name.kept, lines.type.kept],
      again: {
        name: lines.name.lost,
        type: lines.type.lost,
      },
      spans: {
        name: [starts.name - 5, lines.name.end + 4],
        type: [starts.type - 5, Math.min(lines.type.end + 4, symbolAt - 4)],
      },
      ink: bars[0].ink.map(Math.round),
      rooms: {
        name: last
          ? last.x - last.reach - 5
          : signs.right
            ? (605 - 42) * place.sx + place.dx
            : 616 * place.sx + place.dx,
        type: Math.min(575, seenAt - 6) * place.sx + place.dx,
      },
    };
  }

  // The letters of a line of the scan, next to the same line `drawn` on a strip whose first row
  // is `top`. `dark` says how much of a letter there is on a pixel. `missing` is the worst place
  // of the line for the letters that are not there, and `covered` the worst one something comes
  // over, for those and for what is there besides them: both in parts of the letters of a place.
  function readLetters(at, light, clean, drawn, top, [from, to], ink) {
    const high = 50,
      size = WIDTH * high,
      sign = Uint8Array.from(drawn, (value) => (value > 60 ? 1 : 0)),
      around = widen(sign, WIDTH, high, 4),
      own = new Float32Array(size),
      open = new Float32Array(size);
    for (let y = 0; y < high; y++)
      for (let x = 0; x < WIDTH; x++) {
        const i = y * WIDTH + x;
        own[i] = light(at(x, y + top));
        open[i] = y >= 6 && y < 42 && !around[i] ? 1 : 0;
      }
    const sums = blur(
        own.map((value, i) => value * open[i]),
        WIDTH,
        high,
        12,
      ),
      counts = blur(open, WIDTH, high, 12),
      dark = own.map((value, i) => {
        const plain = sums[i] / Math.max(0.01, counts[i]);
        return (value - plain) / (Math.abs(ink - plain) < 40 ? 40 * Math.sign(ink - plain) : ink - plain);
      });
    // Where something comes in from above or from below, between the letters and the edges.
    const crossed = new Uint8Array(WIDTH);
    for (const rows of [
      [-1, 6],
      [37, 44],
    ]) {
      const beside = Array.from({ length: rows[1] - rows[0] }, (_, n) => {
          const y = rows[0] + n,
            line = Float32Array.from({ length: WIDTH }, (_, x) => light(at(x, y + top)) - clean(x, y + top)),
            usual = middle([...line.subarray(70, 480)]);
          return line.map((value, x) => (y >= 0 && around[y * WIDTH + x] ? 0 : Math.abs(value - usual)));
        }),
        found = Uint8Array.from({ length: WIDTH }, (_, x) =>
          beside.filter((line) => line[x] > 38).length > 2 ? 1 : 0,
        );
      found.forEach((value, x) => {
        if (value && found[x - 1] && found[x + 1]) crossed[x] = 1;
      });
    }
    // How well each part of the line goes with the scan, by how far aside it is.
    const parts = [];
    for (let x = Math.floor(from); x < to - 12; x += 8) {
      // Printed a little wider or narrower than this font.
      const reach = Math.round(5 + (x - from) * 0.075),
        fits = [];
      for (let a = -reach; a <= reach; a++) {
        let best = null;
        for (let b = -2; b <= 2; b++) {
          let letters = 0,
            absent = 0,
            besides = 0;
          for (let y = 8; y < 41; y++)
            for (let c = x; c < Math.min(x + 32, to); c++) {
              const i = y * WIDTH + c,
                there = dark[(y + b) * WIDTH + c + a];
              if (drawn[i] > 200) {
                letters++;
                absent += clamp(0.75 - there, 0, 0.75) / 0.75;
              } else if (!around[i] && y > 12 && y < 36) besides += Math.abs(there) > 0.45 ? 1 : 0;
            }
          if (letters && !((absent + besides) / letters >= best?.all))
            best = { a, b, all: (absent + besides) / letters, gone: absent / letters };
        }
        if (best) fits.push(best);
      }
      if (fits.length) parts.push({ x, fits });
    }
    // The whole line is as much wider or narrower: two letters alike are not taken for each other.
    const bestNear = (fits, aside, by) =>
      fits.reduce((best, fit) => {
        const cost = fit.all + Math.abs(fit.a - aside) * 0.012;
        return Math.abs(fit.a - aside) <= by && !(cost >= best?.cost) ? { ...fit, cost } : best;
      }, null);
    let line = { cost: Infinity };
    for (let wide = -0.075; wide < 0.0751; wide += 0.005)
      for (let first = -4; first <= 4; first++) {
        const asideAt = (x) => first + (x - from) * wide,
          cost = parts.reduce((sum, { x, fits }) => sum + Math.min(1, bestNear(fits, asideAt(x), 4)?.cost ?? 1), 0);
        if (cost < line.cost) line = { cost, asideAt };
      }
    // Where the letters are on the scan: nothing else on the bar is one.
    const kept = new Uint8Array(size),
      letters = new Uint8Array(size);
    let missing = 0,
      covered = 0,
      end = to;
    parts.forEach(({ x, fits }, n) => {
      const { a, b, all, gone } = bestNear(fits, line.asideAt(x), 7) || { a: 0, b: 0, all: 1, gone: 1 },
        last = n === parts.length - 1 ? WIDTH : x + 34;
      missing = Math.max(missing, gone);
      if (crossed.subarray(Math.max(0, x - 10), x + 42).reduce((sum, one) => sum + one, 0) > 2)
        covered = Math.max(covered, all);
      end = to + a;
      for (let y = 2; y < high - 2; y++)
        for (let c = x - 2; c < Math.min(last, to + 6); c++) {
          const i = y * WIDTH + c,
            on = (y + b) * WIDTH + c + a;
          if (around[i]) kept[on] = 1;
          if (sign[i]) letters[on] = 1;
        }
    });
    dropPieces(kept, letters, dark);
    return { missing, covered, end, kept };
  }

  // Leaves out of the places `kept` for the letters what is as dark as one and has little of it
  // on a letter: a piece of the art that ends beside them.
  function dropPieces(kept, letters, dark) {
    const seen = new Uint8Array(kept.length);
    for (let start = 0; start < kept.length; start++) {
      if (!kept[start] || seen[start] || dark[start] < 0.3) continue;
      const piece = [start];
      let on = 0;
      seen[start] = 1;
      for (const i of piece) {
        on += letters[i];
        for (const next of [i - 1, i + 1, i - WIDTH, i + WIDTH])
          if (kept[next] && !seen[next] && dark[next] >= 0.3) {
            seen[next] = 1;
            piece.push(next);
          }
      }
      if (on > piece.length * 0.35) continue;
      for (const i of piece) for (const near of [i, i - 1, i + 1, i - WIDTH, i + WIDTH]) kept[near] = 0;
    }
  }

  // The column the symbol of the set starts at. Where letters touch it there is no telling.
  function symbolFrom(at, data) {
    const busy = (x) => {
      for (let y = 9; y < 47; y++)
        for (let k = 0; k < 3; k++) {
          const own = data[at(x, y) + k];
          if (Math.abs(own - data[at(x + 1, y) + k]) > 30 || Math.abs(own - data[at(x, y + 1) + k]) > 30) return true;
        }
      return false;
    };
    let x = 618;
    while (x > 500 && !busy(x)) x--;
    for (let gap = 0; x > 500 && gap < 7; x--) gap = busy(x) ? 0 : gap + 1;
    return x > 500 ? x + 6 : 575;
  }

  // Whether there is art over the glass and not behind it, or the glass is not a white one: what
  // is as dark or as strong in colour as nothing is behind it, and wider than a letter.
  function artOnGlass(data, { place, pane, shade, solid, signs }) {
    const strong = new Uint8Array(WIDTH * HEIGHT);
    for (let y = 515; y < 852; y++)
      for (let x = 84; x < 616; x++) {
        const i = y * WIDTH + x,
          at = (Math.round(y * place.sy + place.dy) * WIDTH + Math.round(x * place.sx + place.dx)) * 4;
        if (pane[i] < 253 || shade[i] || solid[i]) continue;
        const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
        if (lightAt(data, at) < 122 || Math.max(r, g, b) - Math.min(r, g, b) > 118) strong[i] = 1;
      }
    for (const { x, y, reach } of signs)
      for (let b = -reach - 2; b <= reach + 2; b++)
        for (let a = -reach - 2; a <= reach + 2; a++) {
          const column = Math.round((x + a - place.dx) / place.sx),
            row = Math.round((y + b - place.dy) / place.sy);
          strong[row * WIDTH + column] = 0;
        }
    const open = widen(
      strong.map((value) => 1 - value),
      WIDTH,
      HEIGHT,
      4,
    );
    let count = 0;
    for (let i = WIDTH * 500; i < WIDTH * 860; i++) if (!open[i]) count++;
    return count;
  }

  // How much of the dark line above the glass and at its right the art goes over: what is over
  // the abilities comes in by there.
  function crossed(data, kind, pane, place) {
    const line = [],
      light = (x, y) =>
        lightAt(data, (Math.round(y * place.sy + place.dy) * WIDTH + Math.round(x * place.sx + place.dx)) * 4),
      { box } = KINDS[kind];
    // From the inside, at the middle of the glass.
    for (let x = 100; x < 600; x++) {
      let y = box + 30;
      while (y > box - 12 && pane[y * WIDTH + x] < 128) y--;
      line.push(Math.min(...[-3, -2, -1, 0, 1, 2].map((far) => light(x, y + far))));
    }
    for (let y = box + 22; y < 780; y++) {
      let x = 590;
      while (x < 640 && pane[y * WIDTH + x] < 128) x++;
      line.push(Math.min(...[-2, -1, 0, 1, 2, 3].map((far) => light(x + far, y))));
    }
    const usual = middle(line);
    let run = 0,
      count = 0;
    for (const value of line) {
      run = value > usual + 45 ? run + 1 : 0;
      if (run >= 3) count++;
    }
    return count;
  }

  // The shield of the loyalty and the stamp are not printed at one place on every card: how
  // far from it this one is, by where the light changes all along its edge.
  function moved(data, shape, place, dark = false) {
    const edge = [];
    for (let y = FIRST; y < FIRST + ROWS; y++)
      for (let x = 4; x < WIDTH - 4; x++) {
        const i = y * WIDTH + x;
        if (Math.abs(shape[i] - 128) > STEP * 0.6) continue;
        const right = shape[i + 1] - shape[i - 1],
          down = shape[i + WIDTH] - shape[i - WIDTH],
          long = Math.hypot(right, down) || 1,
          off = (shape[i] - 128) / STEP;
        edge.push([x - (off * right) / long, y - (off * down) / long, right / long, down / long]);
      }
    if (!edge.length) return { x: 0, y: 0 };
    const light = (x, y) => {
      const left = Math.floor(x),
        top = Math.floor(y),
        i = (top * WIDTH + left) * 4,
        a = x - left,
        b = y - top;
      return (
        (lightAt(data, i) * (1 - a) + lightAt(data, i + 4) * a) * (1 - b) +
        (lightAt(data, i + WIDTH * 4) * (1 - a) + lightAt(data, i + WIDTH * 4 + 4) * a) * b
      );
    };
    let best = null;
    for (let y = -6; y <= 6; y += 0.5)
      for (let x = -4; x <= 4; x += 0.5) {
        let sum = 0;
        for (const [a, b, right, down] of edge) {
          const column = a * place.sx + place.dx + x,
            row = b * place.sy + place.dy + y;
          const inside = light(column - right * 1.2, row - down * 1.2),
            beside = light(column + right * 1.2, row + down * 1.2);
          // Under the stamp and around it there is only dark art.
          sum += dark
            ? clamp(inside - Math.max(beside, light(column + right * 3, row + down * 3)), -90, 90)
            : // Its rim is light, with black inside.
              Math.min(90, inside - light(column - right * 6.5, row - down * 6.5)) +
              Math.min(90, Math.abs(beside - inside)) * 0.5;
        }
        const score = sum / edge.length - 0.5 * Math.hypot(x, y);
        if (!best || score > best.score) best = { x, y, score };
      }
    return best;
  }

  const seamOf = (W) => Math.round((8 * W) / WIDTH);
  // The layers of the frame on a scan of any size. Both steps go by them, one after the other,
  // and they take long to make: the first one leaves them for the second.
  const made = new WeakMap();
  function layersOn(W, H, model, last = false) {
    const ready = made.get(model.shapes),
      layers = ready?.W === W && ready.H === H ? ready.layers : layersFor(W, H, model);
    if (last) made.delete(model.shapes);
    else made.set(model.shapes, { W, H, layers });
    return layers;
  }
  function layersFor(W, H, model) {
    const { kind, place, box, shapes, bars, moves } = model,
      aside = (layer, { x, y }) =>
        farOn(MoldLayer.lay(layer, {}, { ...box.place, dx: box.place.dx + x, dy: box.place.dy + y }, W, H)),
      split = Math.round((((KINDS[kind].box + 8) * place.sy + place.dy) * H) / HEIGHT) * W,
      // Under the bars the glass says the place, and there is no step where one gives way to the other.
      seam = seamOf(W),
      lay = (layer) => {
        const out = MoldLayer.lay(layer, {}, place, W, H),
          under = MoldLayer.lay(layer, {}, box.place, W, H);
        for (let i = split - seam * W; i < out.length; i++) {
          const part = Math.min(1, 1 - (split / W - Math.floor(i / W)) / (seam + 1));
          out[i] += (under[i] - out[i]) * part;
        }
        return out;
      };
    return {
      split,
      body: farOn(lay(shapes.body)),
      line: farOn(lay(shapes.pane)),
      loyalty: aside(shapes.loyalty, moves.loyalty),
      stamp: aside(shapes.stamp, moves.stamp),
      shields: MoldLayer.lay(box.solid, {}, box.place, W, H),
      shade: MoldLayer.lay(box.shade, {}, box.place, W, H),
      pane: MoldLayer.lay(box.pane, {}, box.place, W, H),
      insides: bars.map(({ inside }) => MoldLayer.lay(inside, {}, place, W, H)),
    };
  }
  // What of the scan stays as it is, from 0 to 1: the shields and the stamp.
  const solidAt = ({ loyalty, stamp, shields }, i) =>
    Math.max(shields[i], clamp(0.5 - loyalty[i], 0, 1), clamp(0.3 - stamp[i], 0, 1));

  // The colours of the clean frame, over a usual art.
  function painterOf(W, H, model, { split, body, line }) {
    const { frame, kind, place, box, shift, strips, bars } = model,
      { rows } = KINDS[kind],
      scale = WIDTH / W,
      out = [0, 0, 0];
    // A curve through four pixels keeps the lines as sharp as the ones of the scan.
    const weights = (t) => [
      ((-0.5 * t + 1) * t - 0.5) * t,
      (1.5 * t - 2.5) * t * t + 1,
      ((-1.5 * t + 2) * t + 0.5) * t,
      (0.5 * t - 0.5) * t * t,
    ];
    const pictureAt = (column, row, put) => {
      const left = Math.floor(column),
        top = Math.floor(row),
        across = weights(column - left),
        down = weights(row - top);
      for (let k = 0; k < 3; k++) {
        let value = 0;
        for (let b = 0; b < 4; b++) {
          const from = clamp(top + b - 1, 0, rows - 1) * WIDTH;
          for (let a = 0; a < 4; a++)
            value += down[b] * across[a] * frame[(from + clamp(left + a - 1, 0, WIDTH - 1)) * 4 + k];
        }
        put[k] = clamp(value, 0, 255);
      }
    };
    // A colour in another light: what is as much darker or lighter than one as it was than the
    // other, so that a black line stays black.
    const inLight = (value, usual, own) =>
      value < usual ? (own * value) / usual : 255 - ((255 - own) * (255 - value)) / Math.max(1, 255 - usual);
    return {
      // The frame itself, with the lines around its bars.
      frameAt(i) {
        const x = i % W,
          y = Math.floor(i / W),
          X = (x + 0.5) * scale - 0.5,
          Y = (y + 0.5) * scale - 0.5,
          turning = Math.max(0, 1 - (split / W - y) / (seamOf(W) + 1));
        if (i < split) {
          let column = (X - place.dx) / place.sx,
            row = (Y - place.dy) / place.sy;
          // Its picture has something else beside the stroke, which softens its edge.
          const beyond = body[i] + 1.8;
          if (beyond > 0) {
            const right = body[i + 1] - body[i - 1],
              down = body[i + W] - body[i - W],
              long = Math.hypot(right, down) || 1;
            column -= (right / long) * beyond;
            row -= (down / long) * beyond;
          }
          pictureAt(column, row, out);
          const turn = clamp((column - 290) / 98, 0, 1);
          for (let k = 0; k < 3; k++) {
            const own = strips[0][k] * (1 - turn) + strips[1][k] * turn;
            out[k] = clamp(inLight(out[k], own - shift[k], own), 0, 255);
          }
          if (!turning) return out;
        }
        const column = (X - box.place.dx) / box.place.sx,
          row = (Y - box.place.dy) / box.place.sy,
          turn = clamp((column - 290) / 98, 0, 1),
          dark = lineOf(line[i]),
          foot = 1 - (1 - footOf(body[i])) * clamp((row - 838) / 12, 0, 1);
        for (let k = 0; k < 3; k++) {
          const under = (strips[0][k] * (1 - turn) + strips[1][k] * turn) * foot * (1 - dark) + LINE[k] * dark;
          out[k] = turning < 1 ? out[k] + (under - out[k]) * turning : under;
        }
        return out;
      },
      // The inside of a bar.
      barAt(n, i) {
        const x = i % W,
          y = Math.floor(i / W),
          { base, usual } = bars[n];
        pictureAt(
          ((x + 0.5) * scale - 0.5 - place.dx) / place.sx,
          ((y + 0.5) * scale - 0.5 - place.dy) / place.sy,
          out,
        );
        // As much darker or lighter than the middle of the bar as on the picture.
        for (let k = 0; k < 3; k++) out[k] = inLight(out[k], usual[k], base[k]);
        return out;
      },
    };
  }

  // Where the words and the symbols of each bar are, in pixels of the scan.
  function partsOf(W, H, { place, kind, spans, discs, signs, dotted, rooms, symbolAt, letters }) {
    const scale = W / WIDTH,
      { bar } = KINDS[kind],
      column = (x) => (x * place.sx + place.dx + 0.5) * scale - 0.5,
      row = (y) => (y * place.sy + place.dy + 0.5) * scale - 0.5,
      // Whether a letter of the line is on a pixel of the scan.
      lineOn = (kept, top) => (x, y) =>
        kept[
          Math.round(((y + 0.5) / scale - 0.5 - place.dy) / place.sy - top) * WIDTH +
            Math.round(((x + 0.5) / scale - 0.5 - place.dx) / place.sx)
        ],
      rounds = discs.map(({ x, y, reach }) => ({ disc: { x, y, reach } }));
    return [
      {
        letters: [column(spans.name[0]), row(36), Math.min(column(spans.name[1]), (rooms.name + 4) * scale), row(84)],
        isLetter: lineOn(letters[0], 36),
        discs: rounds,
        signs: [signs.left && 66, signs.right && 605].filter(Boolean).map((x) => [column(x), row(59), 26 * scale]),
        symbol: null,
      },
      {
        letters: [column(spans.type[0]), row(bar + 5), column(spans.type[1]), row(bar + 50)],
        isLetter: lineOn(letters[1], bar + 3),
        discs: [],
        signs: dotted ? [[column(65.5), row(bar + 28), 11.5 * scale]] : [],
        symbol: [column(symbolAt - 4), row(bar + 4), column(624), row(bar + 50)].map(Math.round),
      },
    ];
  }
  const within = ([left, top, right, bottom], x, y) => x >= left && x < right && y >= top && y < bottom;

  // How much of each pixel of a bar is ink, and which are of the symbol of the set.
  function inkOn(data, W, inside, rows, white, ink, { letters, isLetter, symbol }, plainAt) {
    const [top, bottom] = rows,
      h = bottom - top,
      size = W * h,
      scale = W / WIDTH,
      sign = white ? -1 : 1,
      light = new Float32Array(size),
      open = new Float32Array(size),
      amount = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      light[i] = lightAt(data, (i + top * W) * 4);
      open[i] = inside[i + top * W] > 0.9 ? 1 : 0;
    }
    // The bar as it is where nothing covers it, from the nearest places there are.
    const smooth = (values, kept, reaches) => {
      const seen = values.map((value, i) => value * kept[i]);
      let out = null;
      for (const by of reaches.toReversed()) {
        const reach = Math.round(by * scale),
          counts = blur(kept, W, h, reach),
          sums = blur(seen, W, h, reach),
          before = out;
        out = sums.map((sum, i) =>
          before ? (sum + before[i] * 0.04) / (counts[i] + 0.04) : sum / Math.max(1e-4, counts[i]),
        );
      }
      return out;
    };
    const besides = (far) => {
      const near = widen(far, W, h, Math.round(1.5 * scale));
      return open.map((value, i) => (near[i] ? 0 : value));
    };
    // Without the letters: the first time where they are is a guess.
    let behind = smooth(light, open, [4, 14]);
    for (const least of [8, 14, 14])
      behind = smooth(
        light,
        besides(Uint8Array.from(light, (value, i) => (open[i] && (behind[i] - value) * sign > least ? 1 : 0))),
        [4, 14],
      );
    const deep = lightAt(ink, 0);
    for (let i = 0; i < size; i++) {
      const x = i % W,
        y = Math.floor(i / W) + top;
      if (within(letters, x, y) && isLetter(x, y))
        amount[i] = clamp(((behind[i] - light[i]) * sign - 9) / Math.max(40, (behind[i] - deep) * sign - 9), 0, 1);
    }
    if (symbol) {
      // What shows through the bar is soft, and the symbol has sharp edges all around: what is
      // not reached from the bar without going over one is the symbol.
      const plain = [0, 1, 2].map(() => new Float32Array(size)),
        inBox = (i) => within(symbol, i % W, Math.floor(i / W) + top);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < W; x++) {
          const own = plainAt((y + top) * W + x);
          for (let k = 0; k < 3; k++) plain[k][y * W + x] = own[k];
        }
      // What is only the relief of the bar is not looked at.
      const planes = plain.map((plane, k) => plane.map((value, i) => data[(i + top * W) * 4 + k] - value)),
        shape = shapeIn(
          planes,
          W,
          h,
          symbol.map((value, n) => (n % 2 ? value - top : value)),
          scale,
        ),
        kept = besides(shape),
        around = planes.map((plane) => smooth(plane, kept, [5, 14, 60])),
        by = Math.round(1.5 * scale),
        near = widen(shape, W, h, by),
        rim = widen(
          shape.map((value) => 1 - value),
          W,
          h,
          by,
        );
      const grain = [];
      for (let i = 0; i < size; i += 3)
        if (kept[i] && inBox(i)) grain.push(Math.max(...planes.map((plane, k) => Math.abs(plane[i] - around[k][i]))));
      const least = clamp((grain.sort((a, b) => a - b)[Math.floor(grain.length * 0.985)] || 0) + 2, 10, 45);
      for (let i = 0; i < size; i++) {
        if (!near[i] || !inBox(i)) continue;
        // On its edge there is some of the bar.
        const apart = planes.map((plane, k) => plane[i] - around[k][i]),
          part = shape[i] && !rim[i] ? 1 : clamp((Math.max(...apart.map(Math.abs)) - least) / 50, 0, 1);
        if (!part) continue;
        amount[i] = part;
        for (let k = 0; k < 3; k++)
          data[(i + top * W) * 4 + k] = clamp(plain[k][i] + around[k][i] + apart[k] / part, 0, 255);
      }
    }
    return amount;
  }
  function shapeIn(planes, W, h, [left, top, right, bottom], scale) {
    const box = [Math.floor(left), Math.max(2, Math.floor(top)), Math.ceil(right), Math.min(h - 2, Math.ceil(bottom))],
      soft = planes.map((plane) => blur(plane, W, h, 1)),
      by = Math.max(1, Math.round(scale)),
      steep = (i) =>
        Math.max(
          ...soft.map((plane) =>
            Math.max(Math.abs(plane[i + by] - plane[i - by]), Math.abs(plane[i + by * W] - plane[i - by * W])),
          ),
        ),
      usual = [];
    for (let y = box[1]; y < box[3]; y += 3)
      for (let x = Math.round(60 * scale); x < box[2]; x += 5) usual.push(steep(y * W + x));
    // On some scans the paper itself has a grain.
    const least = clamp(5.5 * usual.sort((a, b) => a - b)[Math.floor(usual.length * 0.3)], 26, 70),
      // The bar beside it: what is of quite another colour is not the bar with art behind it.
      beside = soft.map((plane) => {
        const values = [];
        for (let y = box[1] + 4; y < box[3] - 4; y += 2)
          for (let x = Math.round(box[0] - 3 * scale); x < box[0] + 2 * scale; x++) values.push(plane[y * W + x]);
        return middle(values);
      }),
      apart = (i) => Math.max(...soft.map((plane, k) => Math.abs(plane[i] - beside[k])));
    // Its edges have holes where there is a grain, so there its colour says it too, unless the
    // art behind the bar is as far from it.
    let best = null;
    for (const other of least > 40 ? [60, 80, Infinity] : [Infinity]) {
      const one = shapeBy(
        (i) => steep(i) > least || apart(i) > other,
        (i) => Math.max(steep(i), steep(i - by), steep(i + by), steep(i - by * W), steep(i + by * W)) > least * 0.8,
        W,
        h,
        box,
        scale,
      );
      if (!best || one.sharp > best.sharp) best = one;
      if (best.sharp > 0.55) break;
    }
    return best.shape;
  }
  function shapeBy(isEdge, isSharp, W, h, box, scale) {
    const reached = new Uint8Array(W * h),
      next = [];
    const visit = (x, y, first) => {
      if (x < box[0] || y < box[1] || x >= box[2] || y >= box[3]) return;
      const i = y * W + x;
      if (reached[i] || (!first && isEdge(i))) return;
      reached[i] = 1;
      next.push(i);
    };
    for (let x = box[0]; x < box[2]; x++) for (const y of [box[1], box[3] - 1]) visit(x, y, true);
    for (let y = box[1]; y < box[3]; y++) for (const x of [box[0], box[2] - 1]) visit(x, y, true);
    while (next.length) {
      const i = next.pop(),
        x = i % W,
        y = Math.floor(i / W);
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    }
    const shape = new Uint8Array(W * h);
    for (let y = box[1]; y < box[3]; y++)
      for (let x = box[0]; x < box[2]; x++) if (!reached[y * W + x]) shape[y * W + x] = 1;
    // A grain of the paper is no symbol, nor what has no sharp edge, nor what comes from outside.
    let whole = { size: 0, sharp: 0 };
    const seen = new Uint8Array(W * h);
    for (let start = 0; start < shape.length; start++) {
      if (!shape[start] || seen[start]) continue;
      const piece = [start];
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++)
        for (const i of [piece[n] - 1, piece[n] + 1, piece[n] - W, piece[n] + W])
          if (shape[i] && !seen[i]) {
            seen[i] = 1;
            piece.push(i);
          }
      let around = 0,
        sharp = 0,
        outside = 0;
      for (const i of piece) {
        if (shape[i - 1] && shape[i + 1] && shape[i - W] && shape[i + W]) continue;
        const x = i % W,
          y = Math.floor(i / W);
        around++;
        if (x <= box[0] + 1 || x >= box[2] - 2 || y <= box[1] + 1 || y >= box[3] - 2) outside++;
        else if (isSharp(i)) sharp++;
      }
      if (piece.length > whole.size) whole = { size: piece.length, sharp: sharp / around };
      if (piece.length < 30 * scale * scale || (outside && piece.length < 400 * scale * scale) || sharp < around * 0.3)
        for (const i of piece) shape[i] = 0;
    }
    return { shape, sharp: whole.sharp };
  }
  // The round ones: how much of a pixel is of a symbol of the cost or of a sign.
  function roundAt({ discs, signs }, x, y, scale) {
    let most = 0;
    for (const { disc } of discs) {
      const a = (x + 0.5) / scale - 0.5,
        b = (y + 0.5) / scale - 0.5;
      if (WalkerFrame.onDisc(disc, a, b, 1.2))
        most = Math.max(
          most,
          WalkerFrame.onDisc(disc, a, b, 0.2) ? 1 : WalkerFrame.onDisc(disc, a, b, 0.7) ? 0.6 : 0.25,
        );
    }
    for (const [a, b, reach] of signs) most = Math.max(most, clamp(reach - Math.hypot(x - a, y - b) + 0.5, 0, 1));
    return most;
  }

  // Makes the frame of the scan clean, as if it were over a usual art, with its words on it.
  function mend(data, W, H, model) {
    const layers = layersOn(W, H, model),
      { body, pane, insides, shade } = layers,
      painter = painterOf(W, H, model, layers),
      parts = partsOf(W, H, model),
      scale = W / WIDTH,
      corner = cornerOf(W, H, model, layers),
      bars = model.bars.map((bar, n) => {
        const rows = rowsIn(insides[n], W, H);
        return {
          rows,
          ink: inkOn(
            data,
            W,
            insides[n],
            rows,
            bar.white,
            bar.ink,
            {
              ...parts[n],
              ...(model.again[n ? "type" : "name"] && { letters: [0, 0, 0, 0] }),
            },
            (i) => painter.barAt(n, i),
          ),
        };
      });
    for (let i = W; i < W * (H - 1); i++) {
      const off = body[i];
      if (off >= OUT || pane[i] > 0.5 || corner(i)) continue;
      const p = i * 4,
        part = edgeOf(off),
        solid = solidAt(layers, i),
        n = insides[0][i] > 0 ? 0 : insides[1][i] > 0 ? 1 : -1;
      if (solid >= 1) continue;
      const own = [data[p], data[p + 1], data[p + 2]],
        colour = painter.frameAt(i).slice();
      if (n >= 0) {
        const x = i % W,
          y = Math.floor(i / W),
          inside = insides[n][i],
          round = roundAt(parts[n], x, y, scale),
          { rows, ink } = bars[n],
          amount = ink[i - rows[0] * W] || 0,
          marked = parts[n].symbol && within(parts[n].symbol, x, y),
          clean = painter.barAt(n, i),
          deep = model.bars[n].ink;
        for (let k = 0; k < 3; k++) {
          const written = clean[k] + ((marked ? own[k] : deep[k]) - clean[k]) * amount;
          colour[k] += (written - colour[k]) * inside;
          colour[k] += (own[k] - colour[k]) * round;
        }
      }
      for (let k = 0; k < 3; k++) {
        const shaded = colour[k] * (1 - shade[i]);
        data[p + k] = own[k] * (1 - part) + shaded * part;
        data[p + k] += (own[k] - data[p + k]) * solid;
      }
    }
    for (const disc of model.cost) WalkerFrame.paintDisc(data, W, H, model.place, disc);
  }
  function rowsIn(inside, W, H) {
    let first = H,
      last = 0;
    for (let i = 0; i < inside.length; i += 3)
      if (inside[i] > 0) {
        const y = Math.floor(i / W);
        if (y < first) first = y;
        if (y > last) last = y;
      }
    return [Math.max(0, first - 2), Math.min(H, last + 3)];
  }

  // The line around the glass may be a little higher on the scan where it makes room for the
  // stamp. What is left of it there is not joined to any letter.
  function clearFoot(data, W, H, pane, { box: { place } }) {
    const scale = W / WIDTH,
      column = (x) => Math.round((x * place.sx + place.dx) * scale),
      row = (y) => Math.round((y * place.sy + place.dy) * scale),
      [left, right, top, bottom] = [column(235), column(438), row(822), row(858)],
      reach = Math.round(7 * scale),
      // How dark it is beside the glass above.
      brightest = (x, y) => {
        let best = y * W + x;
        for (let b = -4; b <= 4; b += 2)
          for (let a = -4; a <= 4; a += 2) {
            const i = Math.round(y + b * scale) * W + Math.round(x + a * scale);
            if (pane[i] >= 0.99 && lightAt(data, i * 4) > lightAt(data, best * 4)) best = i;
          }
        return best;
      },
      dark = (x, y) => lightAt(data, brightest(x, y) * 4) - lightAt(data, (y * W + x) * 4) > 26,
      seen = new Set(),
      // The last row of the glass in each column.
      edges = Array.from({ length: right - left }, (_, x) => {
        let edge = bottom;
        while (edge > top && pane[edge * W + x + left] < 0.5) edge--;
        return edge;
      });
    for (let x = left; x < right; x++) {
      const edge = edges[x - left];
      for (let y = edge; y > Math.max(top, edge - reach); y--) {
        if (seen.has(y * W + x) || !dark(x, y)) continue;
        const piece = [[x, y]];
        let letter = false;
        seen.add(y * W + x);
        for (let n = 0; n < piece.length; n++)
          for (const [a, b] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const [c, d] = [piece[n][0] + a, piece[n][1] + b],
              i = d * W + c;
            if (c < left || c >= right || d > edges[c - left] || seen.has(i) || !dark(c, d)) continue;
            if (d < edges[c - left] - reach) letter = true;
            seen.add(i);
            piece.push([c, d]);
          }
        if (letter) continue;
        const clean = piece.map(([c, d]) => brightest(c, d) * 4).map((from) => data.slice(from, from + 3));
        piece.forEach(([c, d], n) => data.set(clean[n], (d * W + c) * 4));
      }
    }
  }

  // Whether a pixel is where the shield of the loyalty would be on the glass, and is not on it.
  function cornerOf(W, H, { box, kind }, { loyalty, pane }, within = 0) {
    const right = PANE.right[kind] - 0.4 - within,
      bottom = 855.4 - within;
    return (i) => {
      if (box.foot === "bare" || (!within && (loyalty[i] < -1 || pane[i] >= 0.997))) return false;
      const x = ((((i % W) + 0.5) * WIDTH) / W - 0.5 - box.place.dx) / box.place.sx,
        y = (((Math.floor(i / W) + 0.5) * HEIGHT) / H - 0.5 - box.place.dy) / box.place.sy;
      return x > 528 && x < right && y > 806 && y < bottom;
    };
  }

  // Takes the art out of a scan whose frame is already clean. `bare` when its abilities are not
  // there any more.
  function cut(data, W, H, model, bare = false) {
    const layers = layersOn(W, H, model, true),
      { body, pane, insides, shade, loyalty, stamp, shields } = layers,
      { box, place, hides } = model,
      painter = painterOf(W, H, model, layers),
      parts = partsOf(W, H, model),
      scale = W / WIDTH,
      words = creditsOn(data, W, H, layers, model);
    clearFoot(data, W, H, pane, model);
    WalkerGlass.cut(data, W, H, { mask: new Uint8Array(WIDTH * HEIGHT) }, place, box, bare);
    // The shields and the stamp are whole: on their edge there was some of the old art.
    const solids = new Float32Array(W * H),
      rims = new Map();
    for (let i = 0; i < solids.length; i++) solids[i] = solidAt(layers, i);
    const reach = Math.ceil(1.6 * scale);
    for (let i = 0; i < solids.length; i++) {
      if (!solids[i] || solids[i] >= 0.995) continue;
      let best = null;
      for (let b = -reach; b <= reach; b++)
        for (let a = -reach; a <= reach; a++) {
          const far = a * a + b * b,
            n = i + b * W + a;
          if (solids[n] >= 0.995 && (!best || far < best.far)) best = { far, n };
        }
      if (best) rims.set(i, data.slice(best.n * 4, best.n * 4 + 3));
    }
    const over = [0, 0, 0],
      bright = MoldLayer.lay(box.light, {}, box.place, W, H),
      { dark, light } = WalkerGlass.HIDES,
      glassHides = (i) => dark + (light - dark) * bright[i],
      corner = cornerOf(W, H, model, layers);
    for (let i = 0; i < W * H; i++) {
      const p = i * 4;
      if (corner(i)) {
        // The glass goes on under the shield of the loyalty.
        const hidden = glassHides(i),
          solid = solids[i],
          own = rims.get(i) || data.subarray(p, p + 3),
          all = solid + (1 - solid) * hidden;
        for (let k = 0; k < 3; k++) data[p + k] = (own[k] * solid + 253 * hidden * (1 - solid)) / all;
        data[p + 3] = Math.round(255 * all);
        continue;
      }
      if (pane[i] >= 0.004 && !(shields[i] > 0 && pane[i] < 0.5)) continue;
      const x = i % W,
        y = Math.floor(i / W),
        off = body[i],
        row = (((y + 0.5) * HEIGHT) / H - 0.5 - box.place.dy) / box.place.sy;
      // From the back: the shade at the foot, the frame, the shadow of the shields, the solid parts.
      let hidden = 1 - lightOfFoot(row);
      over.fill(0);
      const letter = words[i];
      if (letter) {
        for (let k = 0; k < 3; k++) over[k] = words.colour[k] * letter;
        hidden = letter + (1 - letter) * hidden;
      }
      if (off < OUT) {
        const part = edgeOf(off),
          clean = painter.frameAt(i).slice();
        let own = FRAME,
          colour = clean.map((value) => clamp((value - (1 - own) * USUAL) / own, 0, 255));
        const n = insides[0][i] > 0 ? 0 : insides[1][i] > 0 ? 1 : -1;
        if (n >= 0) {
          const inside = insides[n][i],
            plain = painter.barAt(n, i),
            glass = [0, 1, 2].map((k) => clamp((plain[k] - (1 - hides) * USUAL) / hides, 0, 255)),
            round = roundAt(parts[n], x, y, scale),
            marked = parts[n].symbol && within(parts[n].symbol, x, y),
            deep = model.bars[n].ink,
            apart = Math.max(...[0, 1, 2].map((k) => Math.abs(data[p + k] - plain[k]))),
            whole = marked ? 45 : Math.max(60, ...[0, 1, 2].map((k) => Math.abs(deep[k] - plain[k]))),
            amount = inside < 0.5 ? 0 : Math.max(round, clamp((apart - 5) / (whole - 10), 0, 1)),
            // What it takes over the clean bar to look as it does.
            ink = [0, 1, 2].map((k) => (amount ? clamp((data[p + k] - (1 - amount) * plain[k]) / amount, 0, 255) : 0)),
            all = amount + (1 - amount) * hides;
          colour = colour.map((value, k) => {
            const mixed = (amount * ink[k] + (1 - amount) * hides * glass[k]) / all;
            return value + (mixed - value) * inside;
          });
          own += (all - own) * inside;
        }
        const frame = part * own;
        for (let k = 0; k < 3; k++) over[k] = over[k] * (1 - frame) + colour[k] * frame;
        hidden = frame + (1 - frame) * hidden;
      }
      if (shade[i] > 0) {
        for (let k = 0; k < 3; k++) over[k] *= 1 - shade[i];
        hidden = 1 - (1 - hidden) * (1 - shade[i]);
      }
      const solid = solids[i];
      if (solid > 0) {
        const own = rims.get(i) || data.subarray(p, p + 3);
        for (let k = 0; k < 3; k++) over[k] = over[k] * (1 - solid) + own[k] * solid;
        hidden = solid + (1 - solid) * hidden;
      }
      for (let k = 0; k < 3; k++) data[p + k] = hidden ? over[k] / hidden : 0;
      data[p + 3] = Math.round(255 * hidden);
    }
    lineAround(data, W, H, layers, scale, cornerOf(W, H, model, layers, 3), glassHides);
  }

  // The line around the glass is drawn anew, so the glass goes on to where it begins.
  function lineAround(data, W, H, { pane, shade, shields }, scale, byLoyalty, hidden) {
    const reach = Math.ceil(2.2 * scale),
      edge = [];
    for (let y = reach; y < H - reach; y++)
      for (let x = reach; x < W - reach; x++) {
        const i = y * W + x;
        if (pane[i] < 0.004 || shade[i] > 0 || shields[i] > 0 || byLoyalty(i)) continue;
        if (
          pane[i - reach] > 0.996 &&
          pane[i + reach] > 0.996 &&
          pane[i - reach * W] > 0.996 &&
          pane[i + reach * W] > 0.996
        )
          continue;
        let line = null;
        for (let b = -reach - 1; b <= reach + 1; b++)
          for (let a = -reach - 1; a <= reach + 1; a++) {
            const n = i + b * W + a,
              far = a * a + b * b;
            if (pane[n] < 0.004 && (!line || far < line.far)) line = { n, far };
          }
        if (!line) continue;
        const a = (i % W) - (line.n % W),
          b = Math.floor(i / W) - Math.floor(line.n / W),
          long = Math.hypot(a, b);
        // The line is where it is darkest, on the way out.
        const out = [0, 0.5, 1, 1.5].map(
          (far) => line.n - Math.round((a / long) * far * scale) - Math.round((b / long) * far * scale) * W,
        );
        edge.push({ i, out });
      }
    const lines = new Map();
    for (const { out } of edge)
      if (!lines.has(out[0])) {
        const dark = out.reduce((best, n) => (lightAt(data, n * 4) < lightAt(data, best * 4) ? n : best));
        // Beside a shield there is its rim.
        if (lightAt(data, dark * 4) < 120) lines.set(out[0], data.slice(dark * 4, dark * 4 + 4));
      }
    for (const { i, out } of edge) {
      const line = lines.get(out[0]);
      if (!line) continue;
      const [one, two] = [(1 - pane[i]) * line[3], pane[i] * 255 * hidden(i)];
      for (let k = 0; k < 3; k++) data[i * 4 + k] = (one * line[k] + two * 253) / (one + two);
      data[i * 4 + 3] = one + two;
    }
    for (const [n, line] of lines) data.set(line, n * 4);
  }

  // The first line of the credits has a few letters, which all stand on the same row: what is
  // not on it with them, among its `pieces`, is of the art.
  function keepLine(pieces, cores, amount, w, scale) {
    const found = pieces.map((piece) => {
        const across = piece.map((i) => i % w);
        return {
          piece,
          left: Math.min(...across),
          right: Math.max(...across),
          top: Math.floor(piece[0] / w),
          foot: piece.reduce((most, i) => Math.max(most, Math.floor(i / w)), 0),
          deep: piece.reduce((most, i) => Math.max(most, amount[i]), 0),
        };
      }),
      highOf = ({ top, foot }) => (foot - top + 1) / scale,
      tall = found.filter((one) => highOf(one) > 8.5 && highOf(one) < 13.5 && one.deep > 0.7);
    // The row most of them stand on, the ones of the number first.
    let base = 0,
      most = 0;
    for (const { foot } of tall) {
      const together = tall.reduce(
        (sum, one) => sum + (Math.abs(one.foot - foot) <= scale * 0.75 ? (one.left < 66 * scale ? 2 : 1) : 0),
        0,
      );
      if (together > most) [base, most] = [foot, together];
    }
    const letters = found.filter(
        (one) =>
          highOf(one) > 6 &&
          highOf(one) < 14.5 &&
          one.deep > 0.6 &&
          one.foot > base - 1.3 * scale &&
          one.foot < base + 3.2 * scale,
      ),
      // The points of the letters and between them.
      isBeside = (one) =>
        one.foot <= base + scale &&
        one.top > base - 13 * scale &&
        letters.some(({ left, right }) => one.left > left - 3 * scale && one.right < right + 3 * scale);
    for (const one of found) {
      if (letters.includes(one) || isBeside(one)) continue;
      // Some of the art may touch a letter from above.
      const onLine = (i) => i >= Math.round(base - 11.5 * scale) * w && i < (base + 1) * w,
        rest = one.foot >= base - scale ? one.piece.filter(onLine) : [],
        across = rest.map((i) => i % w),
        isOne =
          rest.length > 12 * scale * scale &&
          (Math.max(...across) - Math.min(...across) < 15 * scale || one.left < 40 * scale);
      for (const i of one.piece) if (!isOne || !onLine(i)) cores[i] = 0;
    }
  }

  // The credits at the foot, thin white letters over the art itself: how much of each pixel is
  // one, and their colour.
  function creditsOn(data, W, H, { body, stamp, loyalty, shields }, { place }) {
    const scale = W / WIDTH,
      row = (y) => Math.round((y * place.sy + place.dy) * scale),
      column = (x) => Math.round((x * place.sx + place.dx) * scale),
      [top, bottom, left, right] = [row(868), row(918), column(34), column(640)],
      w = right - left,
      h = bottom - top,
      light = new Float32Array(w * h),
      free = new Float32Array(w * h),
      out = new Float32Array(W * H);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y + top) * W + x + left;
        light[y * w + x] = lightAt(data, i * 4);
        free[y * w + x] = body[i] > OUT && stamp[i] > 3 && loyalty[i] > 3 && !shields[i] ? 1 : 0;
      }
    let kept = free,
      behind = null;
    for (let turn = 0; turn < 3; turn++) {
      const by = Math.round((turn ? 3 : 5) * scale),
        counts = blur(kept, w, h, by),
        sums = blur(
          light.map((value, i) => value * kept[i]),
          w,
          h,
          by,
        );
      behind = sums.map((sum, i) => (sum + 30 * 0.02) / (counts[i] + 0.02));
      const letters = widen(
        Uint8Array.from(light, (value, i) => (value - behind[i] > (turn ? 18 : 10) ? 1 : 0)),
        w,
        h,
        Math.round(scale),
      );
      kept = free.map((value, i) => (letters[i] ? 0 : value));
    }
    const over = [];
    for (let i = 0; i < light.length; i++) if (free[i] && light[i] - behind[i] > 70) over.push([light[i], i]);
    over.sort(([a], [b]) => b - a);
    const white = over.slice(0, Math.max(1, over.length >> 2)),
      most = white.length > 30 ? white[white.length >> 1][0] : 235;
    out.colour = [0, 1, 2].map((k) =>
      white.length > 30
        ? middle(white.map(([, i]) => data[((Math.floor(i / w) + top) * W + (i % w) + left) * 4 + k]))
        : 240,
    );
    const amount = light.map((value, i) =>
        free[i] ? clamp((value - behind[i] - 12) / Math.max(50, most - behind[i] - 12), 0, 1) : 0,
      ),
      seen = new Uint8Array(w * h),
      // How far the art itself goes, where no letter is: under the last line of them.
      grain = [];
    for (let y = row(909) - top; y < h; y++)
      for (let x = 0; x < w; x++) if (free[y * w + x]) grain.push(amount[y * w + x]);
    grain.sort((a, b) => a - b);
    const least = clamp(0.1 + 1.6 * (grain[Math.floor(grain.length * 0.99)] || 0), 0.25, 0.62),
      // The number is on the first line, at the left, and all the others on the second.
      inLine = (x, y) => y >= row(874) - top && y < row(909) - top && (y >= row(890) - top || x < column(290) - left),
      cores = Uint8Array.from(amount, (value, i) => (value > least && inLine(i % w, Math.floor(i / w)) ? 1 : 0));
    // A grain of the art is as small as a point.
    const upper = [];
    for (let start = 0; start < cores.length; start++) {
      if (!cores[start] || seen[start]) continue;
      const piece = [start];
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++)
        for (const next of [-1, 1, -w - 1, -w, -w + 1, w - 1, w, w + 1].map((step) => piece[n] + step))
          if (cores[next] && !seen[next]) {
            seen[next] = 1;
            piece.push(next);
          }
      if (piece.length < scale * scale * (least > 0.3 ? 2 : 1)) for (const i of piece) cores[i] = 0;
      else if (Math.floor(start / w) < row(888) - top) upper.push(piece);
    }
    keepLine(upper, cores, amount, w, scale);
    // Beside a letter a paler one is no grain either.
    const beside = widen(cores, w, h, Math.round(6 * scale)),
      near = widen(
        cores.map((value, i) =>
          value || (beside[i] && amount[i] > least * 0.6 && inLine(i % w, Math.floor(i / w))) ? 1 : 0,
        ),
        w,
        h,
        Math.round(1.2 * scale),
      );
    for (let i = 0; i < amount.length; i++)
      if (near[i] && amount[i] > 0.03) out[(Math.floor(i / w) + top) * W + (i % w) + left] = amount[i];
    return out;
  }

  // The bars, for the picture that shows softly through them: their sides and how round they are,
  // in parts of the card.
  const softOf = ({ place, kind }) =>
    [30, KINDS[kind].bar - 2].map((top) => [
      (37 * place.sx + place.dx) / WIDTH,
      (top * place.sy + place.dy) / HEIGHT,
      (635 * place.sx + place.dx) / WIDTH,
      ((top + 58) * place.sy + place.dy) / HEIGHT,
    ]);

  return { FEET, maskOf, read, mend, cut, softOf };
});
