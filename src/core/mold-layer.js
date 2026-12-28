/* The layers the molds of the frames are made of (core/card-mold.js): plain arrays of
 * numbers, one for each pixel. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MoldLayer = factory();
})(globalThis, function () {
  "use strict";
  // The size of the molds and of the scans they are looked for on.
  const WIDTH = 672,
    HEIGHT = 936;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

  // A layer of the mold as it lies on a scan of W x H, from 0 to 1.
  function lay(mask, mold, { dx, dy, drop = 0, sx = 1, sy = 1 }, W, H) {
    const out = new Float32Array(W * H),
      across = WIDTH / W,
      [from, to] = mold.bar || [HEIGHT, HEIGHT];
    // Where each column falls on the mold: the one on its left, and how far past it.
    const lefts = new Uint16Array(W),
      parts = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const column = clamp(((x + 0.5) * across - 0.5 - dx) / sx, 0, WIDTH - 1.001);
      lefts[x] = Math.floor(column);
      parts[x] = column - lefts[x];
    }
    for (let y = 0; y < H; y++) {
      let row = (((y + 0.5) * HEIGHT) / H - 0.5 - dy) / sy;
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

  // Takes a shape, given by its corners, out of a layer, or puts it in.
  function carve(layer, W, H, corners, { dx, dy, sx = 1, sy = 1 }, put = 0) {
    const scale = W / WIDTH,
      points = corners.map(([x, y]) => [(x * sx + dx) * scale, (y * sy + dy) * scale]),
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
        if (corner === inside(x + 1, y) && corner === inside(x, y + 1) && corner === inside(x + 1, y + 1))
          part = corner ? 1 : 0;
        else for (const b of [0.17, 0.5, 0.83]) for (const a of [0.17, 0.5, 0.83]) part += inside(x + a, y + b) / 9;
        layer[y * W + x] = put ? Math.max(layer[y * W + x], part) : Math.min(layer[y * W + x], 1 - part);
      }
  }

  // A window opened on every side: each pixel takes the lightest of the ones beside it.
  function open(mask, by) {
    let wide = mask;
    for (let turn = 0; turn < by; turn++) {
      const from = wide;
      wide = from.map((value, i) =>
        Math.max(value, from[i - 1] || 0, from[i + 1] || 0, from[i - WIDTH] || 0, from[i + WIDTH] || 0),
      );
    }
    return wide;
  }

  function widen(mask, W, H, by) {
    const wide = Uint8Array.from(mask);
    for (let turn = 0; turn < by; turn++) {
      const from = Uint8Array.from(wide);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (from[i]) continue;
          if ((x && from[i - 1]) || (x < W - 1 && from[i + 1]) || (y && from[i - W]) || (y < H - 1 && from[i + W]))
            wide[i] = 1;
        }
    }
    return wide;
  }

  function blur(values, W, H, by) {
    let from = values;
    for (const [next, count, stride, lines] of [
      [1, W, W, H],
      [W, H, 1, W],
    ]) {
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

  return { WIDTH, HEIGHT, clamp, mean, lay, carve, open, widen, blur };
});
