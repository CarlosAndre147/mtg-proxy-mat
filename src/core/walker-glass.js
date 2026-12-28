/* The abilities of a planeswalker. They are on two kinds of white glass with a torn edge
 * between them, the same one on every card, so the glass is made again without the art and
 * only the letters, the symbols and the shields stay from the scan. core/walker-frame.js says
 * where the frame is. It works on plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./mold-layer.js"), require("./walker-scan.js"), require("./walker-frame.js"));
  else root.WalkerGlass = factory(root.MoldLayer, root.WalkerScan, root.WalkerFrame);
})(globalThis, function (MoldLayer, WalkerScan, WalkerFrame) {
  "use strict";
  const { WIDTH, HEIGHT, clamp, widen, blur } = MoldLayer,
    { KINDS, lightAt, lightOf, middle, symbolsIn } = WalkerFrame;

  // The pieces in the picture of the parts: the two torn edges, from light to dark glass and
  // back, over the whole width, and for each shield its outline, its shadow and its light.
  const TEAR = 26,
    SHIELDS = { up: 108, down: 196, level: 284 },
    SHIELD = { left: 24, width: 110, half: 44, shade: 120, light: 240 };
  // The foot of the glass, from row 800 on: on most cards it leaves room for the holographic
  // stamp, and it may go straight on, be round as on the back of a card with two sides, or
  // round with no loyalty beside it. `flag` is what says the other side of some of them.
  const FOOT = 800,
    FEET = { flat: 372, round: 442, bare: 512 },
    FLAG = 582,
    FEET_ROWS = 70;
  // How much of the art each glass hides: white at 70 and at 60 percent.
  const HIDES = { light: 0.7, dark: 0.6 },
    WHITE = [253, 253, 254],
    // Until 2014 it hid less, and the light one not the same on every card.
    HID = { light: 0.57, dark: 0.41, least: 0.54, most: 0.7 };
  // Where the colons end, in parts of the width of the card.
  const COLON = 0.1735;
  // Where the glass begins in its pictures.
  const EDGES = {
    left: { short: 80.72, tall: 80.72, old: 87.9 },
    right: { short: 620.6, tall: 619.67, old: 613.36 },
    top: { short: 587.57, tall: 524.25, old: 599.1 },
    bottom: { short: 855.75, tall: 855.75, old: 850.7 },
  };
  // The rows the shield of the loyalty takes, the first where the frame is beside it, the column
  // where it begins and the last one before the frame. From `under` its corner on it begins later.
  const LOYAL = {
    short: { rows: [800, 823], columns: [545, 613], under: [864, 545] },
    tall: { rows: [800, 823], columns: [545, 613], under: [864, 545] },
    old: { rows: [815, 829], columns: [538, 606], under: [847, 548] },
  };
  // How much of the soft edge of the line around the glass belongs to it.
  const SOFT = { short: 0.8, tall: 0.8, old: 0.55 };
  // How close to that line the letters come.
  const MARGIN = { short: 2, tall: 2, old: 1.2 };
  const shapeOf = (cost) => (/^[+＋]/.test(cost) ? "up" : /^[0-9０-９XxＸ]/.test(cost) ? "level" : "down");

  // The glass of the card, with the foot that has its line on the scan. `flagged` for a card
  // that says its other side in a corner, and `sided` for one that turns. The frame of 2003 has
  // each of its feet in a picture of the glass, that is `alone`.
  function glassOn(light, { glass, parts }, { dx, dy, sx, sy }, { flagged, sided, alone }) {
    const read = (x, y) => light[clamp(Math.round(y * sy + dy), 0, HEIGHT - 1) * WIDTH + Math.round(x * sx + dx)],
      strip = (own, first, put) => {
        for (let i = 0; i < FEET_ROWS * WIDTH; i++)
          own[FOOT * WIDTH + i] = put(parts[first * WIDTH + i], own[FOOT * WIDTH + i]);
        return own;
      };
    // The shield of the loyalty is black inside.
    let black = 0;
    for (let y = 836; y < 850; y += 2) for (let x = 562; x < 574; x += 2) black += read(x, y) < 70 ? 1 : 0;
    const loyal = black > 28 || !sided;
    let best = null;
    for (const name of alone ? ["stamp"] : loyal ? ["stamp", "flat", ...(sided ? ["round"] : [])] : ["bare"]) {
      const own = name === "stamp" ? glass.slice() : strip(glass.slice(), FEET[name], (value) => value);
      const edges = [];
      for (let x = flagged ? 330 : 100; x < 530; x += 2) {
        let edge = 868;
        while (own[edge * WIDTH + x] < 128) edge--;
        edges.push([x, edge]);
      }
      // The frame may be some rows off, and the foot has to be told from the others anyway.
      for (let off = -5; off <= 5; off++) {
        let sum = 0;
        for (const [x, edge] of edges) {
          const at = edge + off,
            line = Math.min(read(x, at + 1), read(x, at + 2), read(x, at + 3));
          sum += clamp((read(x, at - 3) - line) / 90, 0, 1);
        }
        const score = sum / edges.length - Math.abs(off) * 0.005;
        if (!best || score > best.score) best = { name, score, off, glass: own };
      }
    }
    if (flagged) strip(best.glass, FLAG, (flag, value) => Math.min(value, 255 - flag));
    return best;
  }

  // How far each side of the glass is, on this scan, from where the frame says, in pixels:
  // it starts where the dark line around it ends. Null where that line is not seen.
  function edgesOn(light, kind, foot, { dx, dy, sx, sy }, shields) {
    const read = (x, y) => {
        const X = clamp(x * sx + dx, 0, WIDTH - 1.001),
          Y = clamp(y * sy + dy, 0, HEIGHT - 1.001),
          left = Math.floor(X),
          top = Math.floor(Y),
          a = X - left,
          b = Y - top,
          i = top * WIDTH + left;
        return (
          (light[i] * (1 - a) + light[i + 1] * a) * (1 - b) +
          (light[i + WIDTH] * (1 - a) + light[i + WIDTH + 1] * a) * b
        );
      },
      { box } = KINDS[kind],
      range = (from, to, step) => Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step),
      rows = range(box + 20, 800, 2);
    const sideOf = (all, at, inward, lightOn) => {
      if (all.length < 12) return null;
      const steps = 48,
        profile = range(0, steps, 1).map((n) => middle(all.map((one) => lightOn(one, at + inward * (n / 4 - 7))))),
        open = middle(profile.slice(-10)),
        // The line is just outside, and is as wide as two pixels.
        line = profile.indexOf(Math.min(...profile.slice(4, 32)), 4),
        // Its soft edge belongs to it, or it would come out thinner than printed.
        clear = profile[line] + (open - profile[line]) * SOFT[kind];
      if (open - profile[line] < 60) return null;
      for (let n = line; n < steps - 1; n++)
        if (profile[n] < clear && profile[n + 1] >= clear) {
          const off = inward * ((n + (clear - profile[n]) / (profile[n + 1] - profile[n])) / 4 - 7);
          return Math.abs(off) < 4.5 ? off : null;
        }
      return null;
    };
    const across = (y, x) => read(x, y),
      down = (x, y) => read(x, y);
    // Its foot is not always straight, nor where the frame says.
    const below = sideOf(
      range(110, 268, 2).map((x) => {
        let edge = 868;
        while (foot.glass[edge * WIDTH + x] < 128) edge--;
        const [one, two] = [foot.glass[edge * WIDTH + x], foot.glass[(edge + 1) * WIDTH + x]];
        return [x, edge + foot.off + (one - 127.5) / Math.max(1, one - two)];
      }),
      0,
      -1,
      ([x, edge], off) => read(x, edge + off),
    );
    return {
      left: sideOf(
        rows.filter((y) => shields.every((middle) => Math.abs(y - middle) > 32)),
        EDGES.left[kind],
        1,
        across,
      ),
      right: sideOf(rows, EDGES.right[kind], -1, across),
      top: sideOf(range(110, 590, 4), EDGES.top[kind], 1, down),
      bottom: below === null ? null : below + foot.off,
    };
  }

  // The place of the glass by its own sides, as a frame a pixel off leaves the line around it
  // under the new picture.
  function settled({ dx, dy, sx, sy }, kind, { left, right, top, bottom }) {
    const along = (size, start, [from, to], [one, two]) => {
      const more = (two - one) / (to - from);
      return [size * (1 + more), start + size * (one - from * more)];
    };
    const [width, x] = along(sx, dx, [EDGES.left[kind], EDGES.right[kind]], [left ?? 0, right ?? 0]),
      [height, y] = along(sy, dy, [EDGES.top[kind], EDGES.bottom[kind]], [top ?? 0, bottom ?? 0]);
    return { dx: x, dy: y, sx: width, sy: height };
  }

  const SURE_SHIELDS = 0.67;
  // The middle row of each shield on the mold, or null when they are not all there.
  function shieldsOn(light, costs, parts, kind, { dx, dy, sx, sy }) {
    const read = (x, y) =>
        light[clamp(Math.round(y * sy + dy), 0, HEIGHT - 1) * WIDTH + clamp(Math.round(x * sx + dx), 0, WIDTH - 1)],
      from = KINDS[kind].box + 14,
      to = 848;
    const rowsOf = costs.map((cost) => {
      const first = SHIELDS[shapeOf(cost)],
        spots = [];
      for (let j = 4; j < SHIELD.half * 2 - 4; j += 2)
        for (let x = 4; x < 88; x += 2) {
          const i = (first + j) * WIDTH + x;
          // Its number may be any.
          if (parts[i] < 250 || (x > 24 && x < 64 && Math.abs(j - SHIELD.half) < 13)) continue;
          spots.push([x + SHIELD.left, j - SHIELD.half, parts[i + SHIELD.light]]);
        }
      const mean = spots.reduce((sum, [, , value]) => sum + value, 0) / spots.length,
        power = Math.sqrt(spots.reduce((sum, [, , value]) => sum + (value - mean) ** 2, 0));
      const scores = new Float32Array(HEIGHT).fill(-1);
      for (let y = from; y < to; y++) {
        let sum = 0,
          squares = 0,
          both = 0;
        for (const [x, j, value] of spots) {
          const own = read(x, y + j);
          sum += own;
          squares += own * own;
          both += own * (value - mean);
        }
        scores[y] = both / (power * Math.sqrt(Math.max(1, squares - (sum * sum) / spots.length)));
      }
      return scores;
    });
    // The best places in order, each apart from the one before.
    let before = null;
    const steps = rowsOf.map((scores) => {
      const best = new Float32Array(HEIGHT).fill(-Infinity),
        back = new Int16Array(HEIGHT);
      let top = -1;
      for (let y = from; y < to; y++) {
        const above = y - 52;
        if (before && above >= from && (top < 0 || before[above] > before[top])) top = above;
        if (!before) best[y] = scores[y];
        else if (top >= 0) best[y] = before[top] + scores[y];
        back[y] = Math.max(0, top);
      }
      before = best;
      return { scores, back };
    });
    if (!before) return [];
    let y = before.indexOf(Math.max(...before));
    const found = [];
    let sure = 0;
    for (const { scores, back } of steps.reverse()) {
      if (scores[y] < 0.6) return null;
      sure += scores[y] / steps.length;
      found.unshift(y);
      y = back[y];
    }
    return sure > SURE_SHIELDS ? found : null;
  }

  // Where the glass changes between one ability and the next: the torn edge has one shape.
  function tearsOn(light, groups, shields, parts, kind, { dx, dy, sx, sy }) {
    const top = KINDS[kind].box,
      rows = WalkerScan.rowsOf(groups, shields, top, 846),
      read = (x, y) => light[clamp(Math.round(y * sy + dy), 0, HEIGHT - 1) * WIDTH + Math.round(x * sx + dx)];
    let above = top + 8;
    return rows.slice(1).map(([start], n) => {
      const first = n % 2 ? 54 : 0,
        usual = Math.round((rows[n][1] + start) / 2),
        reach = 30;
      let best = { score: 0, at: usual };
      for (let at = Math.max(above, usual - reach); at <= Math.min(842, usual + reach); at++) {
        let sum = 0,
          power = 1;
        for (let j = -9; j <= 9; j++)
          for (let x = 112; x < 612; x += 3) {
            const over = read(x, at + j - 2),
              under = read(x, at + j + 2);
            // The letters are darker than any glass.
            if (over < 135 || under < 135) continue;
            const step = (parts[(first + TEAR + j - 2) * WIDTH + x] - parts[(first + TEAR + j + 2) * WIDTH + x]) / 127;
            if (!step) continue;
            sum += clamp(over - under, -25, 25) * step;
            power += step * step;
          }
        const score = sum / Math.sqrt(power) - Math.abs(at - usual) * 1.5;
        if (score > best.score) best = { score, at };
      }
      above = best.at + 22;
      return { ...best, first };
    });
  }

  /* The symbols in the text are discs with a drawing, solid over the glass. Each is looked
   * for as it is drawn: `symbols` has the light of the ones there are, by their names, on a
   * square of SIDE pixels. */
  const SIDE = 32,
    SURE_SIGN = 0.64;
  function signsOn(light, groups, rows, symbols, { dx, dy, sx, sy }) {
    const found = [];
    const read = (x, y) => {
      const left = Math.floor(x),
        top = Math.floor(y),
        a = x - left,
        b = y - top,
        i = top * WIDTH + left;
      return (
        (light[i] * (1 - a) + light[i + 1] * a) * (1 - b) + (light[i + WIDTH] * (1 - a) + light[i + WIDTH + 1] * a) * b
      );
    };
    groups.forEach(({ text, cost }, n) => {
      const wanted = symbolsIn(text);
      for (const code of new Set(wanted)) {
        const drawing = symbols[code];
        if (!drawing) continue;
        const spotsOf = (step) => {
          const spots = [];
          for (let b = step / 2; b < SIDE; b += step)
            for (let a = step / 2; a < SIDE; a += step) {
              const x = (a * 2) / SIDE - 1,
                y = (b * 2) / SIDE - 1;
              if (Math.hypot(x, y) < 0.92) spots.push([x, y, drawing[Math.floor(b) * SIDE + Math.floor(a)]]);
            }
          const mean = spots.reduce((sum, [, , value]) => sum + value, 0) / spots.length;
          for (const spot of spots) spot[2] -= mean;
          return { spots, power: Math.sqrt(spots.reduce((sum, [, , value]) => sum + value * value, 0)) };
        };
        const likeness = ({ spots, power }, x, y, reach) => {
          let sum = 0,
            squares = 0,
            both = 0;
          for (const [a, b, value] of spots) {
            const own = read(x + a * reach, y + b * reach);
            sum += own;
            squares += own * own;
            both += own * value;
          }
          // As good as flat is no drawing at all.
          return both / (power * Math.sqrt(Math.max(400 * spots.length, squares - (sum * sum) / spots.length)));
        };
        const rough = spotsOf(4),
          fine = spotsOf(2),
          tries = [];
        for (let y = Math.round(rows[n][0] * sy + dy) + 2; y < rows[n][1] * sy + dy; y++)
          for (let x = Math.round((cost ? 118 : 90) * sx + dx); x < 614 * sx + dx; x++)
            for (let reach = 6.5; reach < 13; reach++) {
              const score = likeness(rough, x, y, reach);
              if (score > 0.55) tries.push({ x, y, reach, score });
            }
        tries.sort((a, b) => b.score - a.score);
        const spots = [];
        for (const start of tries.slice(0, 400)) {
          if (spots.some(({ x, y, reach }) => Math.hypot(x - start.x, y - start.y) < reach)) continue;
          let best = { ...start, score: likeness(fine, start.x, start.y, start.reach) };
          for (const step of [0.5, 0.25])
            for (let better = true; better;) {
              better = false;
              for (const key of ["x", "y", "reach"])
                for (const way of [-step, step]) {
                  const next = { ...best, [key]: best[key] + way };
                  next.score = likeness(fine, next.x, next.y, next.reach);
                  if (next.score > best.score + 1e-4) {
                    best = next;
                    better = true;
                  }
                }
            }
          if (best.score > SURE_SIGN) spots.push(best);
        }
        spots.sort((a, b) => b.score - a.score);
        found.push(...spots.slice(0, wanted.filter((each) => each === code).length).map((spot) => ({ ...spot, code })));
      }
    });
    return found;
  }

  // How much of the light glass there is on each pixel of the mold, for these edges.
  function lightGlass(tears, parts) {
    const out = new Float32Array(WIDTH * HEIGHT).fill(1);
    tears.forEach(({ at, first }, n) => {
      const after = n % 2 ? 1 : 0;
      for (let y = at - TEAR; y < HEIGHT; y++)
        for (let x = 0; x < WIDTH; x++)
          out[y * WIDTH + x] = y <= at + TEAR ? parts[(first + y - at + TEAR) * WIDTH + x] / 255 : after;
    });
    return out;
  }

  // How much the light glass hides on an old card, from how the same art looks through both,
  // beside the edges between them.
  function hidesOn(light, tears, bright, { dx, dy, sx, sy }) {
    const shares = [],
      half = (values) => values.sort((a, b) => a - b)[values.length >> 1],
      // Neither letters nor the outlines of the art.
      even = (values) => values[Math.floor(values.length * 0.95)] - values[Math.floor(values.length * 0.05)] < 30;
    for (const { at } of tears)
      for (let x = 130; x < 604; x += 4) {
        const sides = [[], []];
        for (let y = at - 15; y <= at + 15; y++)
          for (let a = -3; a <= 3; a++) {
            const share = bright[y * WIDTH + x + a],
              own = light[Math.round(y * sy + dy) * WIDTH + Math.round((x + a) * sx + dx)];
            if (share > 0.99) sides[0].push(own);
            else if (share < 0.01) sides[1].push(own);
          }
        if (sides.some((side) => side.length < 30)) continue;
        const [over, under] = sides.map(half);
        if (sides.every(even) && over > 110 && under > 95 && under < 225) shares.push((253 - over) / (253 - under));
      }
    return shares.length < 30 ? HID : { ...HID, light: clamp(1 - (1 - HID.dark) * half(shares), HID.least, HID.most) };
  }

  // Whether the glass of this scan lets more of the art through than the one made here, so that
  // dark art would be taken for letters.
  function tooDark(light, pane, shade, bright, hides, { dx, dy, sx, sy }) {
    const letters = widen(
      Uint8Array.from(light, (value) => (value < 95 ? 1 : 0)),
      WIDTH,
      HEIGHT,
      3,
    );
    let all = 0,
      dark = 0;
    for (let y = 520; y < 860; y++)
      for (let x = 110; x < 610; x++) {
        const i = y * WIDTH + x,
          at = Math.round(y * sy + dy) * WIDTH + Math.round(x * sx + dx);
        if (pane[i] < 253 || shade[i] || letters[at]) continue;
        all++;
        if (light[at] < (hides.dark + (hides.light - hides.dark) * bright[i]) * 253 - 20) dark++;
      }
    return dark > all * 0.04;
  }

  // Everything there is on a scan of 672 x 936 under the bar, for the abilities in `text`.
  // Null when the shields are not where the costs say.
  function readBox(
    data,
    text,
    kind,
    { glass, parts },
    frame,
    { flagged = false, sided = false, bare = false, faded = false, symbols = {} } = {},
  ) {
    const light = lightOf(data, WIDTH * HEIGHT),
      groups = WalkerScan.groupsOf(text),
      costs = groups.map((group) => group.cost).filter(Boolean),
      near = shieldsOn(light, costs, parts, kind, frame);
    if (!near?.length) return null;
    const foot = glassOn(light, { glass, parts }, frame, { flagged, sided, alone: kind === "old" }),
      place = settled(frame, kind, edgesOn(light, kind, foot, frame, near)),
      shields = shieldsOn(light, costs, parts, kind, place);
    if (!shields) return null;
    const tears = tearsOn(light, groups, shields, parts, kind, place),
      pane = foot.glass,
      shade = new Uint8Array(WIDTH * HEIGHT),
      solid = new Uint8Array(WIDTH * HEIGHT),
      rims = new Uint8Array(WIDTH * HEIGHT);
    // The rim of the loyalty shield, that hides a corner of the glass.
    const {
      rows: [first, beside],
      columns: [from, to],
      under,
    } = LOYAL[kind];
    if (kind !== "old" || !bare)
      for (let y = first; y < 864; y++)
        rims.fill(255, y * WIDTH + (y < under[0] ? from : under[1]), y * WIDTH + (y < beside ? to : 640));
    shields.forEach((y, n) => {
      const first = SHIELDS[shapeOf(costs[n])];
      for (let j = 0; j < SHIELD.half * 2; j++)
        for (let x = 0; x < SHIELD.width; x++) {
          const to = (y + j - SHIELD.half) * WIDTH + x + SHIELD.left,
            i = (first + j) * WIDTH + x;
          pane[to] = Math.min(pane[to], 255 - parts[i]);
          shade[to] = Math.max(shade[to], parts[i + SHIELD.shade]);
          solid[to] = Math.max(solid[to], parts[i]);
          if (parts[i]) rims[to] = 255;
        }
    });
    const rows = WalkerScan.rowsOf(groups, shields, KINDS[kind].box, 850),
      bright = lightGlass(tears, parts),
      hides = kind === "old" ? hidesOn(light, tears, bright, place) : HIDES;
    if (tooDark(light, pane, shade, bright, hides, place)) return null;
    return {
      groups,
      faded,
      hides,
      margin: MARGIN[kind],
      shields,
      tears,
      foot: foot.name,
      place,
      signs: signsOn(light, groups, rows, symbols, place),
      pane,
      shade,
      solid,
      rims: widen(rims, WIDTH, HEIGHT, 2).map((value) => (value ? 255 : 0)),
      light: bright.map((value) => value * 255),
    };
  }

  // Takes the art out of a scan of any size whose frame is already whole: the window is left
  // open and the glass lets the new picture through as much as the old one. `bare` when the
  // printed abilities are gone from it.
  function cut(data, W, H, { mask }, place, box, bare = false) {
    const lay = (layer) => MoldLayer.lay(layer, {}, box.place, W, H),
      art = MoldLayer.lay(mask, {}, place, W, H),
      pane = lay(box.pane),
      shade = lay(box.shade),
      bright = lay(box.light),
      scale = W / WIDTH,
      { light: most, dark: least } = box.hides ?? HIDES;
    const ink = inkOf(data, W, H, pane, shade, bright, scale, box),
      shields = lay(box.rims);
    seal(data, W, H, pane, scale, shields);
    const rims = rimsOf(data, W, H, pane, Math.ceil(2 * scale), shields);
    // Without the abilities only the colons after their costs are left.
    if (bare)
      for (let y = 0; y < H; y++) {
        const row = ((y + 0.5) * (HEIGHT / H) - 0.5 - box.place.dy) / box.place.sy,
          end = box.shields.some((middle) => Math.abs(row - middle) < 20) ? Math.round(COLON * W) : 0;
        ink.amount.fill(0, y * W + end, (y + 1) * W);
      }
    // The discs of the symbols stay whole.
    const solid = new Float32Array(bare ? 0 : art.length);
    if (!bare)
      for (const { x, y, reach } of box.signs) {
        const [a, b, r] = [(x + 0.5) * scale - 0.5, (y + 0.5) * scale - 0.5, reach * scale];
        for (let Y = Math.floor(b - r); Y <= b + r + 1; Y++)
          for (let X = Math.floor(a - r); X <= a + r + 1; X++)
            solid[Y * W + X] = Math.max(solid[Y * W + X], clamp(r - Math.hypot(X - a, Y - b), 0, 1));
      }
    for (let i = 0; i < art.length; i++) {
      const p = i * 4;
      if (art[i] > 0) data[p + 3] = Math.round(255 * (1 - art[i]));
      if (pane[i] < 0.004) continue;
      const hides = least + (most - least) * bright[i],
        sign = solid[i] || 0,
        // The middle of a stroke stays as it is, as no ink is as dark all over.
        core = clamp((ink.amount[i] - 0.8) / 0.1, 0, 1),
        own = Math.max(sign, core),
        letter = Math.max(sign, (ink.amount[i] + (1 - ink.amount[i]) * core) * (1 - sign)),
        // From the front: the letters, the shadow of the shields, the glass.
        shadow = shade[i],
        white = (1 - letter) * (1 - shadow) * hides,
        filled = letter + (1 - letter) * shadow + white,
        // Beside the glass is a line of the frame or the rim of a shield.
        edge = 1 - pane[i],
        whole = edge + pane[i] * filled;
      for (let k = 0; k < 3; k++) {
        const over = letter * (own * data[p + k] + (1 - own) * ink.colour[k]) + white * WHITE[k],
          around = pane[i] > 0.996 ? 0 : (rims.get(i)?.[k] ?? data[p + k]);
        data[p + k] = (around * edge + pane[i] * over) / whole;
      }
      data[p + 3] = Math.round(255 * whole);
    }
  }

  // Where the dark line around the glass is a little farther out than it should be, a thread
  // of the old art is left between them: the line is made to come up to the glass.
  function seal(data, W, H, pane, scale, shields) {
    const near = Math.ceil(1.2 * scale),
      reach = near + Math.ceil(1.5 * scale),
      sealed = [];
    for (let y = reach; y < H - reach; y++)
      for (let x = reach; x < W - reach; x++) {
        const i = y * W + x;
        if (pane[i] >= 0.04 || shields[i] > 0.5) continue;
        // The way out of the glass, from all of it that is near.
        let out = 0,
          down = 0;
        for (let b = -near; b <= near; b++)
          for (let a = -near; a <= near; a++) {
            const part = pane[i + b * W + a];
            out -= a * part;
            down -= b * part;
          }
        const long = Math.hypot(out, down);
        if (long < 0.5) continue;
        let dark = i;
        for (let step = 1; step <= reach - near + 1; step++) {
          const n = i + Math.round((down / long) * step) * W + Math.round((out / long) * step);
          if (lightAt(data, n * 4) < lightAt(data, dark * 4)) dark = n;
        }
        if (lightAt(data, dark * 4) < lightAt(data, i * 4) - 12) sealed.push([i, data.slice(dark * 4, dark * 4 + 3)]);
      }
    for (const [i, colour] of sealed) data.set(colour, i * 4);
  }

  // The colour of what the glass ends at, for each pixel that is partly on it: the light rim
  // of a shield, or else the dark line that goes all around.
  function rimsOf(data, W, H, pane, reach, shields) {
    const rims = new Map();
    for (let y = reach; y < H - reach; y++)
      for (let x = reach; x < W - reach; x++) {
        const i = y * W + x;
        if (pane[i] < 0.004 || pane[i] > 0.996) continue;
        const sum = [0, 0, 0],
          shield = shields[i] > 0.5;
        let all = 0,
          darkest = null;
        for (let b = -reach; b <= reach; b++)
          for (let a = -reach; a <= reach; a++) {
            const n = i + b * W + a;
            if (!shield && pane[n] < 0.7 && (darkest === null || lightAt(data, n * 4) < lightAt(data, darkest * 4)))
              darkest = n;
            if (pane[n] >= 0.004) continue;
            const weight = 1 / (a * a + b * b) ** 2;
            all += weight;
            for (let k = 0; k < 3; k++) sum[k] += data[n * 4 + k] * weight;
          }
        if (darkest !== null) {
          // Its own edge on the other side stays soft.
          const share = clamp((pane[i] - 0.04) / 0.3, 0, 1);
          rims.set(
            i,
            [0, 1, 2].map((k) => data[darkest * 4 + k] * share + (all ? sum[k] / all : data[i * 4 + k]) * (1 - share)),
          );
        } else if (all)
          rims.set(
            i,
            sum.map((value) => value / all),
          );
      }
    return rims;
  }

  // On a scan that was small the thin parts of the letters are as light as the art behind the
  // glass. There what is thin, darker than all around it and beside a letter is one of its parts.
  const PALE = 35;
  function addPale(core, light, W, H, scale, inside) {
    const reach = Math.round(3 * scale),
      most = (values, sign) => {
        const across = new Float32Array(values.length),
          out = new Float32Array(values.length);
        for (const [from, to, step] of [
          [values, across, 1],
          [across, out, W],
        ])
          for (let i = 0; i < from.length; i++) {
            let best = from[i];
            for (let n = -reach; n <= reach; n++) {
              const other = from[i + n * step];
              // Out of the glass there is no light to speak of.
              if (other && (other - best) * sign > 0) best = other;
            }
            to[i] = best;
          }
        return out;
      },
      around = most(most(light, 1), -1),
      beside = widen(core, W, H, Math.round(8 * scale));
    for (let i = 0; i < core.length; i++) if (beside[i] && inside(i) && around[i] - light[i] > 14) core[i] = 1;
  }

  // Nor is any stroke as wide as a dark place of the art.
  function dropBlots(core, light, W, H, least, scale) {
    const by = Math.round(2.5 * scale),
      open = (values) => values.map((value) => (value ? 0 : 1)),
      blots = widen(open(widen(open(core), W, H, by)), W, H, by + Math.round(2 * scale));
    for (let i = 0; i < core.length; i++) if (blots[i] && light[i] > least) core[i] = 0;
  }
  function dropGrains(core, light, W, least, scale) {
    const seen = new Uint8Array(core.length);
    for (let start = 0; start < core.length; start++) {
      if (!core[start] || seen[start]) continue;
      const piece = [start];
      let darkest = light[start],
        left = start % W,
        right = left;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++)
        for (const step of [-1, 1, -W - 1, -W, -W + 1, W - 1, W, W + 1]) {
          const i = piece[n] + step;
          if (!core[i] || seen[i]) continue;
          seen[i] = 1;
          darkest = Math.min(darkest, light[i]);
          left = Math.min(left, i % W);
          right = Math.max(right, i % W);
          piece.push(i);
        }
      // Neither is a thin stroke, but it is long.
      const high = Math.floor(piece.reduce((far, i) => Math.max(far, i), 0) / W) - Math.floor(start / W);
      const long = Math.max(right - left, high) + 1;
      if (darkest > least && (long < 7 * scale || (long < 16 * scale && piece.length > long * 2 * scale)))
        for (const i of piece) core[i] = 0;
    }
  }

  // How much of each pixel of the glass is a letter. Behind the glass even black is a light
  // grey, so what is darker is ink, and its soft edge goes from the glass around it.
  function inkOf(data, W, H, pane, shade, bright, scale, { faded, hides, margin = 2 }) {
    const size = W * H,
      { light: most, dark: least } = hides ?? HIDES,
      light = new Float32Array(size),
      amount = new Float32Array(size),
      core = new Uint8Array(size),
      // The lines around the glass are not letters, and no letter comes near them.
      border = widen(
        Uint8Array.from(pane, (value) => (value > 0.97 ? 0 : 1)),
        W,
        H,
        Math.round(margin * scale),
      ),
      dark = [];
    for (let i = 0; i < size; i++) {
      if (pane[i] < 0.5) continue;
      light[i] = lightAt(data, i * 4) / Math.max(0.3, 1 - shade[i]);
      const black = (least + (most - least) * bright[i]) * 253;
      // The shadow of a shield is never just as wide as the usual one.
      if (light[i] < black - 22 - 90 * Math.min(1, shade[i] * 8) && shade[i] < 0.3 && !border[i]) {
        core[i] = 1;
        if (light[i] < 90) dark.push(i);
      }
    }
    dark.sort((a, b) => light[a] - light[b]);
    // The darkest third of them is the ink itself.
    const deep = dark.slice(0, Math.max(1, Math.floor(dark.length / 3))),
      colour = [0, 1, 2].map((k) => (dark.length ? middle(deep.map((i) => data[i * 4 + k])) : 25)),
      black = 0.299 * colour[0] + 0.587 * colour[1] + 0.114 * colour[2];
    // A grain of dark art is not as dark as the ink in any of its pixels.
    const weak = black + (least * 253 - black) * 0.6;
    dropBlots(core, light, W, H, weak, scale);
    dropGrains(core, light, W, weak, scale);
    if (faded && black > PALE)
      addPale(core, light, W, H, scale, (i) => pane[i] >= 0.5 && shade[i] < 0.05 && !border[i]);
    const near = widen(core, W, H, Math.max(1, Math.round(2.2 * scale))),
      reach = Math.round(6 * scale),
      open = new Float32Array(size);
    for (let i = 0; i < size; i++) open[i] = pane[i] > 0.97 && !near[i] ? 1 : 0;
    // How light the glass is around each pixel. Between crowded letters there is little of it
    // to be seen, and what is farther away says it.
    const lit = open.map((value, i) => value * light[i]);
    let around = new Float32Array(size).fill(215);
    for (const [by, trust] of [
      [reach * 5, 0.01],
      [reach, 0.06],
    ]) {
      const counts = blur(open, W, H, by),
        sums = blur(lit, W, H, by);
      around = around.map((value, i) => (sums[i] + value * trust) / (counts[i] + trust));
    }
    for (let i = 0; i < size; i++) {
      if (!near[i] || pane[i] < 0.5) continue;
      if (border[i]) continue;
      // The art behind makes the glass a little uneven, and that is no letter.
      const apart = around[i] - light[i],
        sure = clamp((apart - 6) / 14, 0, 1);
      amount[i] = clamp((apart * sure) / (around[i] - black), 0, 1);
    }
    return { amount, colour };
  }

  return { SIDE, HIDES, readBox, cut, signsOn };
});
