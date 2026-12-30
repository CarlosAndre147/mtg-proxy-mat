/* Where the answer of the ghost lies: beside what it points at, over as little of the table as
 * there is a way to. Only sums: nothing here touches the page. A box is { x, y, w, h }, and a
 * place is the middle of a card, its width and how it is turned, as in play/layout.js. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("../play/layout.js") : root.PlayLayout);
  if (node) module.exports = api;
  else root.PlayGhostPlace = api;
})(globalThis, function (L) {
  "use strict";
  const STEP = 12, // px between two places that are tried
    CLEAR = 14; // px left between the answer and its target

  // The box around a card, leaning or lying on its side.
  function around({ x, y, w, r = 0 }) {
    const a = (r * Math.PI) / 180,
      [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))],
      wide = w * cos + w * L.TALL * sin,
      high = w * L.TALL * cos + w * sin;
    return { x: x - wide / 2, y: y - high / 2, w: wide, h: high };
  }
  const shared = (a, b) =>
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const apart = (a, b) =>
    Math.hypot(
      Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w),
      Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h),
    );
  // The one around all of them.
  function whole(boxes) {
    const x = Math.min(...boxes.map((box) => box.x)),
      y = Math.min(...boxes.map((box) => box.y));
    return {
      x,
      y,
      w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
      h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
    };
  }
  const grown = ({ x, y, w, h }, by) => ({ x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 });

  /* The place in `area` for something of w by h: near `near`, over none of `targets` if that can
   * be, and over as little as possible of `others`. */
  function find({ area, w, h, near, targets = [], others = [] }) {
    const across = Math.max(0, area.w - w),
      down = Math.max(0, area.h - h),
      keep = targets.map((box) => grown(box, CLEAR));
    let best = null;
    for (let i = 0; i <= Math.ceil(across / STEP); i++)
      for (let j = 0; j <= Math.ceil(down / STEP); j++) {
        const box = { x: area.x + Math.min(across, i * STEP), y: area.y + Math.min(down, j * STEP), w, h },
          part = (list, each) => list.reduce((sum, one) => sum + shared(box, one) / (one.w * one.h), 0) * each,
          cost = part(keep, 8) + part(others, 0.7) + (apart(box, near) / Math.max(area.w, area.h)) * 4;
        if (!best || cost < best.cost - 1e-6) best = { cost, ...box };
      }
    return { x: best.x, y: best.y };
  }

  /* A place for something small of w by h that is in the way of nothing: `want`, or the
   * nearest one with nothing under it. `others` are not to be covered, and `light` only when
   * there is no other way. */
  function aside({ area, w, h, want, others = [], light = [] }) {
    const STEP = 6,
      across = Math.max(0, area.w - w),
      down = Math.max(0, area.h - h),
      inside = ({ x, y }) => ({
        x: Math.min(area.x + across, Math.max(area.x, x)),
        y: Math.min(area.y + down, Math.max(area.y, y)),
        w,
        h,
      }),
      near = others.map((box) => grown(box, 4)),
      over = (box, list) => list.reduce((sum, one) => sum + shared(box, one), 0) / (w * h),
      far = Math.hypot(area.w, area.h),
      costOf = (box) =>
        over(box, near) * 12 + over(box, light) * 2 + (Math.hypot(box.x - want.x, box.y - want.y) / far) * 3;
    let best = inside(want),
      cost = costOf(best);
    for (let i = 0; i <= Math.ceil(across / STEP); i++)
      for (let j = 0; j <= Math.ceil(down / STEP); j++) {
        const box = inside({ x: area.x + i * STEP, y: area.y + j * STEP }),
          own = (Math.hypot(box.x - want.x, box.y - want.y) / far) * 3;
        // The way alone is already too much.
        if (own >= cost) continue;
        const all = costOf(box);
        if (all < cost - 1e-6) [best, cost] = [box, all];
      }
    return { x: best.x, y: best.y, clear: !over(best, others) };
  }

  // Where the line from the middle of the answer ends: a little inside the edge of the target.
  // Nothing when they are already side by side.
  function trace(from, to) {
    const own = around(from),
      box = around(to),
      dx = to.x - from.x,
      dy = to.y - from.y,
      far = Math.hypot(dx, dy),
      // How much of the way is inside a box, from its middle.
      inside = (one) => Math.min(one.w / 2 / Math.abs(dx || 1e-6), one.h / 2 / Math.abs(dy || 1e-6), 1),
      length = far * (1 - inside(box)) + 9;
    if (length - far * inside(own) < 16) return null;
    return { x: from.x, y: from.y, length, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
  }
  // How far the answer goes to touch its target.
  function reach(from, to) {
    const dx = to.x - from.x,
      dy = to.y - from.y,
      far = Math.hypot(dx, dy) || 1,
      gap = Math.max(10, apart(around(from), around(to)) + 6);
    return { x: (dx / far) * gap, y: (dy / far) * gap };
  }
  return { find, aside, trace, reach, around, shared, whole };
});
