/* Fills holes in a picture with the colours around them, smoothly from one side to the
 * other: the picture is halved until the holes are gone and what is missing comes from the
 * smaller ones. For what a line of letters over the art leaves behind. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SoftFill = factory();
})(globalThis, function () {
  "use strict";

  // Half as large, each pixel the mean of the known ones it stands for.
  function halved({ w, h, colour, known }) {
    const W = Math.ceil(w / 2),
      H = Math.ceil(h / 2),
      half = { w: W, h: H, colour: new Float32Array(W * H * 3), known: new Float32Array(W * H) };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const from = y * w + x,
          to = (y >> 1) * W + (x >> 1);
        half.known[to] += known[from];
        for (let c = 0; c < 3; c++) half.colour[to * 3 + c] += colour[from * 3 + c] * known[from];
      }
    half.known.forEach((sum, i) => {
      if (!sum) return;
      for (let c = 0; c < 3; c++) half.colour[i * 3 + c] /= sum;
      half.known[i] = Math.min(1, sum);
    });
    return half;
  }
  function complete(level) {
    const { w, h, colour, known } = level;
    if (known.every((share) => share === 1) || (w === 1 && h === 1)) return;
    const small = halved(level);
    complete(small);
    const read = (x, y, c) =>
      small.colour[(Math.min(small.h - 1, Math.max(0, y)) * small.w + Math.min(small.w - 1, Math.max(0, x))) * 3 + c];
    for (let i = 0; i < known.length; i++) {
      if (known[i] === 1) continue;
      const x = i % w,
        y = (i - x) / w,
        nearX = x >> 1,
        nearY = y >> 1,
        farX = nearX + (x % 2 ? 1 : -1),
        farY = nearY + (y % 2 ? 1 : -1);
      for (let c = 0; c < 3; c++) {
        const guess =
          (read(nearX, nearY, c) * 9 + (read(farX, nearY, c) + read(nearX, farY, c)) * 3 + read(farX, farY, c)) / 16;
        colour[i * 3 + c] = colour[i * 3 + c] * known[i] + guess * (1 - known[i]);
      }
    }
  }

  // Fills the pixels of `data`, as in an ImageData, that `hole` marks.
  function fill(data, w, h, hole) {
    const colour = Float32Array.from({ length: w * h * 3 }, (_, i) => data[Math.floor(i / 3) * 4 + (i % 3)]);
    complete({ w, h, colour, known: Float32Array.from(hole, (value) => (value ? 0 : 1)) });
    for (let i = 0; i < hole.length; i++) if (hole[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = colour[i * 3 + c];
  }

  return { fill };
});
