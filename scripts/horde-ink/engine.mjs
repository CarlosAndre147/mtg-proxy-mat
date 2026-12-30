// The ink engine of the horde mat: fields of a 3D scene in, one layer of ink out.
// The edges (step of depth, turn of the normal, seam between two things) and the drawing light
// follow the pen-and-ink engine this was adapted from; the stipple of that engine is replaced
// here by engraved lines, cut along the form and swelling with the tone.

export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a, b, v) => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const seeded = (s) => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Smooth value noise, -1..1, the same for the same place every run. */
export function noise2(x, y, seed = 0) {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    u = x - xi,
    v = y - yi;
  const h = (a, b) => {
    let n = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 144665)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const su = u * u * (3 - 2 * u),
    sv = v * v * (3 - 2 * v);
  return (
    (h(xi, yi) * (1 - su) + h(xi + 1, yi) * su) * (1 - sv) + (h(xi, yi + 1) * (1 - su) + h(xi + 1, yi + 1) * su) * sv
  );
}

/** Separable Gaussian. */
export function blur(src, W, H, sigma) {
  if (sigma <= 0) return Float32Array.from(src);
  const r = Math.ceil(sigma * 2.6),
    k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H),
    out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const o = y * W;
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i;
        s += k[i + r] * src[o + (xx < 0 ? 0 : xx >= W ? W - 1 : xx)];
      }
      tmp[o + x] = s;
    }
  }
  for (let y = 0; y < H; y++)
    for (let i = -r; i <= r; i++) {
      const yy = y + i,
        line = (yy < 0 ? 0 : yy >= H ? H - 1 : yy) * W,
        kk = k[i + r],
        o = y * W;
      for (let x = 0; x < W; x++) out[o + x] += kk * tmp[line + x];
    }
  return out;
}

/**
 * Distance to the nearest marked pixel (3-4 chamfer, in pixels), and which pixel that is.
 * `mark` is anything truthy per pixel.
 */
export function nearest(mark, W, H, limit = 1e6) {
  const N = W * H,
    d = new Float32Array(N),
    from = new Int32Array(N),
    D = Math.SQRT2;
  for (let i = 0; i < N; i++) {
    if (mark[i]) {
      d[i] = 0;
      from[i] = i;
    } else {
      d[i] = limit;
      from[i] = -1;
    }
  }
  const relax = (i, j, c) => {
    const v = d[j] + c;
    if (v < d[i]) {
      d[i] = v;
      from[i] = from[j];
    }
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      if (x > 0) relax(i, i - 1, 1);
      if (y > 0) {
        relax(i, i - W, 1);
        if (x > 0) relax(i, i - W - 1, D);
        if (x < W - 1) relax(i, i - W + 1, D);
      }
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      if (x < W - 1) relax(i, i + 1, 1);
      if (y < H - 1) {
        relax(i, i + W, 1);
        if (x < W - 1) relax(i, i + W + 1, D);
        if (x > 0) relax(i, i + W - 1, D);
      }
    }
  return { d, from };
}

/**
 * Edges of the scene, each marked on the pixel of the nearer thing:
 * 1 where two things meet or one thing steps in depth (silhouette, overlap), 2 where the normal turns (arris).
 * `skip(i)` leaves out what is drawn as a solid and needs no outline.
 */
export function edges({ W, H, id, depth, nrm, crease, skip }) {
  const N = W * H,
    E = new Uint8Array(N),
    cosA = Math.cos((32 * Math.PI) / 180);
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      for (const o of [1, W]) {
        const j = i + o;
        if (id[i] !== id[j]) {
          const n = depth[i] <= depth[j] ? i : j;
          if (!skip(n)) E[n] = 1;
          continue;
        }
        if (!id[i]) continue;
        const a = depth[i],
          b = depth[j],
          dd = Math.abs(a - b);
        if (dd > 0.02 * Math.min(a, b) + 0.015) {
          // a jump well beyond the slope of the surface behind is an edge, not a steep bank
          const nearI = a < b,
            far2 = nearI ? j + o : i - o,
            far1 = nearI ? j : i;
          if (id[far2] === id[far1] && dd < 2.5 * Math.abs(depth[far1] - depth[far2])) continue;
          const n = nearI ? i : j;
          if (!skip(n)) E[n] = 1;
          continue;
        }
        const j2 = i + 2 * o;
        if (crease(i) && id[j2] === id[i] && !E[i]) {
          const d = nrm[i * 3] * nrm[j2 * 3] + nrm[i * 3 + 1] * nrm[j2 * 3 + 1] + nrm[i * 3 + 2] * nrm[j2 * 3 + 2];
          if (d < cosA * 127 * 127 && Math.abs(depth[i] - depth[j2]) < 0.03 * a + 0.02) E[i + o] = E[i + o] || 2;
        }
      }
    }
  return E;
}

/**
 * One family of engraved lines. U is a coordinate that is constant along each line; g is how fast
 * it changes on the sheet (per pixel). The lines keep `period` pixels apart whatever the
 * foreshortening: where they would crowd, every other one tapers out, as a graver lets them.
 * `cover` 0..1 is the share of cloth the ink takes; a line never gets thinner than `thin`.
 */
export function line(U, g, period, cover, thin) {
  if (cover <= 0.015 || !(g > 1e-9)) return 0;
  if (cover >= 0.985) return 1;
  const P = Math.max(period, thin / cover),
    lam = 1 / g;
  const k = Math.floor(Math.log2(lam / P)),
    f = Math.pow(2, k);
  const s = lam / f,
    m = s / P - 1;
  let ph = U * f;
  ph -= Math.floor(ph);
  const w = (cover * s) / (1 + m);
  const db = (ph < 0.5 ? ph : 1 - ph) * s,
    di = Math.abs(ph - 0.5) * s;
  const a = sat(w / 2 - db + 0.5),
    b = sat((w * m) / 2 - di + 0.5) * sat((w * m) / (thin * 0.45));
  return a > b ? a : b;
}
