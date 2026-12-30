/* The way of a thread from one card to another, or to where the pointer is. Only sums: nothing
 * here touches the page (play/links.js draws it). A place is the middle of a card, its width
 * and how it is turned, as in play/layout.js, and one without a width is a point. A way is
 * { cubics, tip, turn }: the curves it follows, where its point ends and the angle it has. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("./layout.js") : root.PlayLayout);
  if (node) module.exports = api;
  else root.PlayThread = api;
})(globalThis, function (L) {
  "use strict";
  const CLEAR = 5; // px on each side of a thread that goes between two cards

  const mix = (a, b, k) => a + (b - a) * k,
    between = (low, value, high) => Math.max(low, Math.min(value, high)),
    point = (a, b, k) => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) }),
    far = (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    along = (p, d, by) => ({ x: p.x + d.x * by, y: p.y + d.y * by });
  const turned = ({ x, y }, r = 0) => {
    if (!r) return { x, y };
    const a = (r * Math.PI) / 180,
      [cos, sin] = [Math.cos(a), Math.sin(a)];
    return { x: x * cos - y * sin, y: x * sin + y * cos };
  };
  // The box around a card, leaning or lying on its side.
  function around({ x, y, w = 0, h = w * L.TALL, r = 0 }) {
    const a = (r * Math.PI) / 180,
      [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))],
      wide = w * cos + h * sin,
      high = h * cos + w * sin;
    return { x: x - wide / 2, y: y - high / 2, w: wide, h: high };
  }

  /* ---- The edge of a card ---- */

  const SIDES = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
  ];
  // The side that looks most to `way`: its middle, where it looks, and how far its ends are.
  function side({ x, y, w, h = w * L.TALL, r }, way) {
    const look = (own) => turned(own, r),
      dot = (own) => look(own).x * way.x + look(own).y * way.y,
      own = SIDES.reduce((best, each) => (dot(each) > dot(best) + 1e-6 ? each : best)),
      out = look(own),
      upright = !own.x;
    return { ...along({ x, y }, out, (upright ? h : w) / 2), out, half: (upright ? w : h) / 2 };
  }
  // The point of that side nearest to another, away from its corners.
  function near(edge, to, part) {
    const a = { x: -edge.out.y, y: edge.out.x },
      at = (to.x - edge.x) * a.x + (to.y - edge.y) * a.y,
      most = edge.half * part;
    return { ...along(edge, a, between(-most, at, most)), out: edge.out };
  }
  // Where the line from the middle of a card to a point leaves it.
  function exit({ x, y, w, h = w * L.TALL, r }, to) {
    const v = turned({ x: to.x - x, y: to.y - y }, -(r || 0)),
      k = Math.min(w / 2 / Math.abs(v.x || 1e-6), h / 2 / Math.abs(v.y || 1e-6));
    return k >= 1 ? null : { x: mix(x, to.x, k), y: mix(y, to.y, k) };
  }

  /* ---- The ways ---- */

  // From one end to the other, leaving each of them straight.
  function curve(a, b, out, into) {
    const gap = Math.abs((b.x - a.x) * out.x + (b.y - a.y) * out.y),
      by = Math.max(2, gap * 0.55);
    return [a, along(a, out, by), along(b, into, -by), b].map(({ x, y }) => ({ x, y }));
  }
  /* The cards that stand between the two, in rows from the first to the last: for each row the
   * free place that is less out of the way, as where the thread goes in and comes out. */
  function gates(a, b, past) {
    const up = b.y < a.y,
      [low, high] = [Math.min(a.y, b.y), Math.max(a.y, b.y)],
      rows = [];
    for (const box of past.map(around).sort((p, q) => p.y - q.y)) {
      // Cards that share the line of one of the ends are not between them.
      if (box.y < low - 2 || box.y + box.h > high + 2) continue;
      const row = rows.find((each) => box.y < each.y + each.h - 4);
      if (!row) rows.push({ y: box.y, h: box.h, boxes: [box] });
      else {
        row.boxes.push(box);
        row.h = Math.max(row.h, box.y + box.h - row.y);
      }
    }
    if (up) rows.reverse();
    let from = a.x;
    return rows.flatMap(({ y, h, boxes }) => {
      boxes.sort((p, q) => p.x - q.x);
      const free = [];
      let end = -Infinity;
      for (const box of boxes) {
        if (box.x - end >= CLEAR * 2) free.push([end + CLEAR, box.x - CLEAR]);
        end = Math.max(end, box.x + box.w);
      }
      free.push([end + CLEAR, Infinity]);
      const x = free
        .map(([left, right]) => {
          // In the middle of a narrow one, and anywhere in a wide one.
          const room = Math.min((right - left) / 2, 8);
          return between(left + room, mix(from, b.x, 0.5), right - room);
        })
        .reduce((best, x) => (cost(x) < cost(best) ? x : best));
      function cost(x) {
        return Math.abs(x - from) + Math.abs(x - b.x);
      }
      from = x;
      return [{ x, y: up ? y + h : y }, { x, y: up ? y : y + h }];
    });
  }
  /* From a card to the edge of another. `point` is how long the point is, `bite` how much of it
   * lies over the card it goes at, which a place may ask for itself, `past` the cards it goes
   * around when it can and `within` the box it should not leave. */
  function join(from, to, { point: long = 12, bite = 0.6, past = [], across = false, within } = {}) {
    const [p, q] = [around(from), around(to)],
      d = { x: to.x - from.x, y: to.y - from.y },
      apart = { x: Math.abs(d.x) - (p.w + q.w) / 2, y: Math.abs(d.y) - (p.h + q.h) / 2 },
      upright = across ? apart.x <= 4 : apart.y > 4 || apart.y >= apart.x,
      way = upright ? { x: 0, y: Math.sign(d.y) || 1 } : { x: Math.sign(d.x) || 1, y: 0 },
      end = side(to, { x: -way.x, y: -way.y }),
      into = { x: -end.out.x, y: -end.out.y },
      // One that stops before the edge still leaves room for itself between the two.
      over = Math.max(to.bite ?? bite, 1 - (Math.max(apart.x, apart.y) - 2) / long),
      tip = along(end, into, long * Math.min(over, bite)),
      base = along(tip, into, -long),
      start = side(from, way),
      doors = upright ? gates(start, end, past) : [],
      a = near(start, doors[0] || end, 0.6),
      stops = [a, ...doors, base],
      cubics = [];
    for (let i = 1; i < stops.length; i++)
      cubics.push(curve(stops[i - 1], stops[i], i === 1 ? a.out : way, i === stops.length - 1 ? into : way));
    const own = { cubics, tip: { x: tip.x, y: tip.y }, turn: Math.atan2(into.y, into.x) },
      boxes = past.map(around),
      covers = under(own, boxes);
    return covers < FREE ? own : (across ? beside : elsewhere)(from, to, {
          long,
          bite: Math.min(over, bite),
          boxes,
          within,
          best: own,
          least: covers,
        });
  }
  // How much of a way lies over some boxes, in px.
  const FREE = 8;
  function under(way, boxes, outside) {
    let sum = 0;
    if (boxes.length)
      for (const cubic of way.cubics) {
        const step = lengths(cubic)[STEPS] / STEPS;
        for (let i = 0; i < STEPS; i++) {
          const { x, y } = at(cubic, (i + 0.5) / STEPS).mid;
          if (boxes.some((box) => x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) === !outside) sum += step;
        }
      }
    return sum;
  }
  // The plain way lies over other cards: any side of the two is tried, going far around or not,
  // and the one that covers less is taken, or the shorter of those that cover the same.
  function elsewhere(from, to, { long, bite, boxes, within, best, least }) {
    const ends = [around(from), around(to)];
    let price = least * 4 + length(best);
    for (const go of SIDES)
      for (const come of SIDES)
        for (const deep of [0.38, 0.17]) {
          const start = side(from, go),
            end = side(to, come),
            into = { x: -end.out.x, y: -end.out.y },
            tip = along(end, into, long * bite),
            base = along(tip, into, -long),
            a = near(start, base, 0.6),
            by = Math.max(6, far(a, base) * deep),
            way = {
              cubics: [[a, along(a, a.out, by), along(base, into, -by), base].map(({ x, y }) => ({ x, y }))],
              tip: { x: tip.x, y: tip.y },
              turn: Math.atan2(into.y, into.x),
            },
            cost = under(way, boxes) * 4 + under(way, ends) * 6 + under(way, within ? [within] : [], true) * 8 + length(way);
          if (cost < price - 1) ((best = way), (price = cost));
        }
    return best;
  }
  /* To a mat that lies at the side, past the rest of its row: out of the card by its foot or its
   * head, along the row, and in by the side of what it goes at. Each of those has a `lane` of its
   * own, { n, of }, so that two threads that go at different ones do not lie on each other, and
   * between two rows that are close the lanes share the room there is. */
  const LANE = { first: 7, each: 8 };
  function beside(from, to, { long, bite, boxes, best, least }) {
    const own = around(from),
      way = { x: Math.sign(to.x - from.x) || 1, y: 0 },
      end = side(to, { x: -way.x, y: 0 }),
      tip = along(end, way, long * bite),
      base = along(tip, way, -long),
      row = [own, ...boxes.filter((box) => box.y < own.y + own.h - 4 && box.y + box.h > own.y + 4 && (box.x - own.x) * way.x >= 0)],
      last = way.x > 0 ? Math.max(...row.map((box) => box.x + box.w)) : Math.min(...row.map((box) => box.x)),
      [left, right] = [Math.min(own.x, last), Math.max(own.x + own.w, last)],
      { n = 0, of = 1 } = to.lane || {};
    let price = least * 4 + length(best);
    for (const down of [1, -1]) {
      const far = (box) => (down > 0 ? box.y + box.h : -box.y), // the side of a box that is passed last
        edge = Math.max(...row.map(far)),
        room = Math.min(
          ...boxes
            .filter((box) => !row.includes(box) && box.x < right && box.x + box.w > left && far(box) > edge)
            .map((box) => far(box) - box.h - edge),
        ),
        off = Math.min(LANE.first + LANE.each * n, (Math.max(0, room) * (n + 1)) / (of + 1)),
        y = (edge + off) * down,
        a = side(from, { x: 0, y: down }),
        turn = { x: a.x + way.x * Math.abs(y - a.y), y },
        out = { x: last, y };
      if (y < CLEAR || (out.x - turn.x) * way.x < 1 || (base.x - out.x) * way.x < CLEAR) continue;
      const one = {
          cubics: [curve(a, turn, a.out, way), curve(turn, out, way, way), curve(out, base, way, way)],
          tip: { x: tip.x, y: tip.y },
          turn: Math.atan2(0, way.x),
        },
        cost = under(one, boxes) * 4 + length(one);
      if (cost < price - 1) ((best = one), (price = cost));
    }
    return best;
  }
  // From a card to where the pointer is, or nothing while it is over the card itself.
  function reach(from, to, { point: long = 12 } = {}) {
    const a = from.w ? exit(from, to) : from;
    if (!a || far(a, to) < long + 4) return null;
    // It leaves the card straight and leans over to where it goes.
    const q = { x: mix(a.x, to.x, 0.32), y: mix(a.y, to.y, 0.68) },
      n = far(q, to) || 1,
      into = { x: (to.x - q.x) / n, y: (to.y - q.y) / n },
      base = along(to, into, -long);
    return {
      cubics: [[{ x: a.x, y: a.y }, point(a, q, 2 / 3), point(base, q, 2 / 3), base]],
      tip: { x: to.x, y: to.y },
      turn: Math.atan2(into.y, into.x),
    };
  }

  /* ---- Following it ---- */

  const at = ([a, b, c, d], t) => {
    const [ab, bc, cd] = [point(a, b, t), point(b, c, t), point(c, d, t)],
      [abc, bcd] = [point(ab, bc, t), point(bc, cd, t)];
    return { ab, abc, mid: point(abc, bcd, t), bcd, cd };
  };
  const split = (cubic, t) => {
    const { ab, abc, mid, bcd, cd } = at(cubic, t);
    return [
      [cubic[0], ab, abc, mid],
      [mid, bcd, cd, cubic[3]],
    ];
  };
  const STEPS = 16;
  function lengths(cubic) {
    const sums = [0];
    let last = cubic[0];
    for (let i = 1; i <= STEPS; i++) {
      const next = at(cubic, i / STEPS).mid;
      sums.push(sums[i - 1] + far(last, next));
      last = next;
    }
    return sums;
  }
  const length = (way) => way.cubics.reduce((sum, cubic) => sum + lengths(cubic)[STEPS], 0);
  // The same way as far as a part of its length, with its point there.
  function until(way, part, point) {
    if (part >= 1) return way;
    let left = length(way) * part;
    const cubics = [];
    for (const cubic of way.cubics) {
      const sums = lengths(cubic),
        own = sums[STEPS];
      if (own < left) {
        cubics.push(cubic);
        left -= own;
        continue;
      }
      const i = Math.max(1, sums.findIndex((sum) => sum >= left)),
        t = (i - 1 + (left - sums[i - 1]) / (sums[i] - sums[i - 1] || 1)) / STEPS,
        [first] = split(cubic, Math.max(0.001, t));
      cubics.push(first);
      const [, , c, d] = first,
        turn = Math.atan2(d.y - c.y, d.x - c.x);
      return { cubics, turn, tip: along(d, { x: Math.cos(turn), y: Math.sin(turn) }, point) };
    }
    return way;
  }
  // Something between two ways, for one that becomes the other.
  function blend(one, other, k) {
    if (k >= 1) return other;
    const most = Math.max(one.cubics.length, other.cubics.length),
      cut = ({ cubics }) => {
        const list = [...cubics];
        while (list.length < most) list.push(...split(list.pop(), 0.5));
        return list;
      },
      [p, q] = [cut(one), cut(other)];
    let by = other.turn - one.turn;
    by -= Math.round(by / (2 * Math.PI)) * 2 * Math.PI;
    return {
      cubics: p.map((cubic, i) => cubic.map((each, j) => point(each, q[i][j], k))),
      tip: point(one.tip, other.tip, k),
      turn: one.turn + by * k,
    };
  }
  const f = (n) => Math.round(n * 100) / 100,
    write = ({ cubics }) =>
      `M${f(cubics[0][0].x)} ${f(cubics[0][0].y)}` +
      cubics.map(([, b, c, d]) => `C${f(b.x)} ${f(b.y)} ${f(c.x)} ${f(c.y)} ${f(d.x)} ${f(d.y)}`).join("");

  // How many stitches fit from end to end, whole: { dash, gap } near the ones that are asked for.
  function stitches(length, dash, gap) {
    const n = Math.max(1, Math.round((length + gap) / (dash + gap))),
      k = length / (n * (dash + gap) - gap);
    return n === 1 ? { dash: length, gap: length } : { dash: dash * k, gap: gap * k };
  }
  return { join, reach, until, blend, length, write, stitches, around };
});
