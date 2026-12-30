// The graveyard printed on the cloth of the horde mat (img/modes/horde-ink-b.webp and
// horde-ink-b-phone.webp): one ink, in the manner of a wood engraving, drawn from a 3D scene.
//
//   node scripts/horde-ink/ink.mjs                       both pictures, from the scene to the files
//   node scripts/horde-ink/ink.mjs --only=desktop        one of them (desktop | phone)
//   node scripts/horde-ink/ink.mjs --keep=<folder>       keep the passes there and reuse them next time
//   node scripts/horde-ink/ink.mjs --shots=<folder>      also save looks on the cloth, with cards on it
//
// Blender builds the graveyard and renders the passes (scene.py); it is looked for in BLENDER, then
// in the PATH. The ink is then cut here (engine.mjs): outlines where things overlap or turn, lines
// that run along each form and swell with the shade of one low moon, full black where no light gets.
// The file holds the ink in its alpha (255 ink, 0 bare cloth); the page fills it through a mask.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { edges, line, nearest, noise2, sat, seeded, smooth } from "./engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)),
  ROOT = path.resolve(HERE, "../..");
const opt = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, v] = a.slice(2).split("=");
      return [k, v ?? "1"];
    }),
);
const BLENDER =
  process.env.BLENDER ||
  (() => {
    const w = spawnSync(process.platform === "win32" ? "where" : "which", ["blender"], { encoding: "utf8" });
    const p = (w.stdout || "").split(/\r?\n/).find(Boolean);
    return w.status === 0 && p ? p.trim() : "C:/Coding/ferramentas/blender-5.3.0-windows-x64/blender.exe";
  })();

const GROUND = 1,
  STONE = 2,
  WOOD = 3,
  IRON = 4,
  GRASS = 5,
  VOID = 6,
  WALL = 7,
  ROUND = 8;
const CUTS = {
  // q: how fine the lines are, against the desktop picture that is seen at about a third of its size
  desktop: { file: "horde-ink-b.webp", size: [3840, 690], q: 1 },
  phone: { file: "horde-ink-b-phone.webp", size: [1170, 555], q: 0.62 },
};
// the sky is art-directed per picture: moon (height above the horizon and radius, in picture heights) and clouds
const SKY = {
  // clouds: centre across, level of the base (0 top .. 1 bottom), width (of the sheet's width), height (of its height), seed
  desktop: {
    moon: { up: 0.4, r: 0.14 },
    clouds: [
      [0.105, 0.21, 0.1, 0.12, 1],
      [0.265, 0.36, 0.075, 0.075, 2],
      [0.515, 0.17, 0.13, 0.11, 3],
      [0.56, 0.4, 0.07, 0.05, 4],
      [0.715, 0.28, 0.085, 0.085, 5],
      [0.875, 0.16, 0.11, 0.115, 6],
    ],
  },
  phone: {
    moon: { up: 0.42, r: 0.11 },
    clouds: [
      [0.64, 0.33, 0.24, 0.1, 1],
      [0.2, 0.4, 0.17, 0.065, 2],
      [0.52, 0.12, 0.3, 0.1, 3],
    ],
  },
};

function passes(cut, dir) {
  if (fs.existsSync(path.join(dir, "meta.json")) && !opt.fresh) return;
  fs.mkdirSync(dir, { recursive: true });
  const r = spawnSync(BLENDER, ["-b", "-P", path.join(HERE, "scene.py"), "--", dir, cut, "--ss=2"], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0 || !fs.existsSync(path.join(dir, "meta.json"))) {
    console.error((r.stdout || "").slice(-3000), r.stderr);
    throw new Error("Blender did not render the passes of " + cut);
  }
}

const typed = (T, f) => {
  const b = fs.readFileSync(f);
  return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT);
};

function draw(cut, dir) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
  const { W, H, ss, eye } = meta,
    N = W * H,
    e = ss * CUTS[cut].q;
  const pos = typed(Float32Array, path.join(dir, "pos.f32")),
    aux = typed(Float32Array, path.join(dir, "aux.f32"));
  const nrm = typed(Int8Array, path.join(dir, "nrm.i8")),
    lnrm = typed(Int8Array, path.join(dir, "lnrm.i8"));
  const kd = typed(Uint8Array, path.join(dir, "kind.u8")),
    mask = typed(Uint8Array, path.join(dir, "mask.u8"));
  const ao = typed(Uint8Array, path.join(dir, "ao.u8")),
    light = typed(Uint8Array, path.join(dir, "light.u8"));
  const T0 = Date.now(),
    lap = (s) => console.log(`  ${cut}: ${s} ${((Date.now() - T0) / 1000).toFixed(1)} s`);

  // ---- what each pixel is, and how far
  const kind = new Uint8Array(N),
    id = new Uint16Array(N),
    depth = new Float32Array(N),
    isWall = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    let k = kd[i * 2];
    const wall = k === WALL || k === ROUND; // both are cut level: along the courses, round the turned stone
    if (k === WALL) isWall[i] = 1;
    if (wall) k = STONE;
    kind[i] = k;
    if (!k) {
      depth[i] = 1e9;
      continue;
    }
    depth[i] = Math.hypot(pos[i * 3] - eye[0], pos[i * 3 + 1] - eye[1], pos[i * 3 + 2] - eye[2]);
    // face 0 is what is cut level; 1 and 2 are the upright faces, 3 the tops
    const face =
      k === STONE
        ? wall
          ? 0
          : Math.abs(lnrm[i * 3 + 2]) > 90
            ? 3
            : Math.abs(lnrm[i * 3 + 1]) >= Math.abs(lnrm[i * 3])
              ? 1
              : 2
        : 0;
    id[i] = (k << 12) | (face << 8) | (k === GROUND ? 0 : kd[i * 2 + 1]);
  }
  // the same thing whatever its face: for the outlines
  const thing = new Uint16Array(N);
  for (let i = 0; i < N; i++) thing[i] = id[i] & 0xf0ff;

  // ---- solids: twigs, iron, grass and openings are filled, with the soft edge the renderer gave them
  const woodIn = new Uint8Array(N);
  for (let i = 0; i < N; i++) woodIn[i] = kind[i] === WOOD ? 1 : 0;
  const out = nearest(
    woodIn.map((v) => 1 - v),
    W,
    H,
  ).d; // depth inside the wood
  const core = new Uint8Array(N),
    thick = 7 * e;
  for (let i = 0; i < N; i++) core[i] = out[i] > thick ? 1 : 0;
  const toCore = nearest(core, W, H).d;
  const solid = new Float32Array(N),
    thinWood = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const w = mask[i * 3] / 255,
      m = mask[i * 3 + 1] / 255,
      g = mask[i * 3 + 2] / 255;
    const twig = toCore[i] > thick + 2.5;
    if (twig && kind[i] === WOOD) thinWood[i] = 1;
    solid[i] = Math.max(twig ? smooth(0.3, 0.62, w) : 0, smooth(0.3, 0.62, m), smooth(0.34, 0.66, g));
  }
  lap("solids");

  // ---- tone: 0 bare cloth .. 1 black. One key light (rendered, with cast shadows) and a weak drawing
  // light from the side of the eye that only models what the moon leaves dark.
  const tone = new Float32Array(N),
    FILL = [-0.52, -0.6, 0.6];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        k = kind[i];
      if (!k) continue;
      const key = sat(light[i] / 255 / 0.72),
        occ = ao[i] / 255;
      const f = Math.pow(
        sat(0.5 + (0.5 * (nrm[i * 3] * FILL[0] + nrm[i * 3 + 1] * FILL[1] + nrm[i * 3 + 2] * FILL[2])) / 127),
        1.6,
      );
      const d = depth[i],
        air = smooth(22, 110, d),
        fx = x / W,
        fy = y / H;
      let t;
      if (k === GROUND) {
        const p = aux[i * 3];
        t = 1 - (0.25 + 0.75 * Math.pow(key, 0.6)) * (0.6 + 0.4 * occ);
        t = t * (1 - 0.7 * p) + 0.05 * (1 - p);

        t += 0.07 * noise2(pos[i * 3] / 2.3, pos[i * 3 + 1] / 2.3, 3) * (1 - air);
        t = t + (0.2 - t) * 0.8 * air;
      } else if (k === STONE) {
        // in the shade a stone is lighter at the head, where the sky reaches it, and sinks towards its foot
        const far = isWall[i];
        const head = smooth(0.1, 1.5, aux[i * 3 + 2]);
        t = 1 - (key * 0.95 + (1 - key) * (0.1 + 0.3 * f + 0.3 * head)) * (0.6 + 0.4 * occ);
        // weather: patches that belong to the stone, not to the sheet
        t += 0.13 * noise2(aux[i * 3] * 2.6 + kd[i * 2 + 1], aux[i * 3 + 2] * 2.6 + aux[i * 3 + 1] * 2.6, 15);
        t += 0.26 * smooth(15, 8.5, d) * (1 - key); // what stands close is a dark shape against the night
        t = Math.min(t, 0.96 - 0.16 * f);

        t = t + (0.36 - t) * 0.7 * air;
        // the wall at the back is one dark course under the sky, its piers a shade lighter where the moon grazes them
        if (far) t = 0.56 + 0.06 * (1 - key) - 0.25 * key + 0.05 * noise2(pos[i * 3] / 3, pos[i * 3 + 2] * 2, 16);

      } else if (k === WOOD) {
        t = 1 - (key * 0.7 + (1 - key) * 0.42 * f);
        t = Math.max(t, 0.45) + (0.6 - Math.max(t, 0.45)) * 0.4 * air;
      } else t = 1;
      // the ends and the foot of the sheet close in
      t +=
        0.3 * smooth(0.8, 1, Math.abs(fx - 0.5) * 2) * (k === GROUND ? 1 : 0.2) +
        0.22 * smooth(0.86, 1, fy) * (k === GROUND ? 1 : 0);

      tone[i] = sat(t);
    }
  lap("tone");

  // ---- the coordinate each family of lines runs along, per kind of thing
  const U1 = new Float32Array(N),
    U2 = new Float32Array(N);
  const focal = W / 2 / Math.tan((meta.hfov * Math.PI) / 360);
  const P0 = 11 * e;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        k = kind[i];
      if (k === GROUND) {
        // lines of equal distance from the eye: level on flat ground, riding over every mound
        const px = pos[i * 3],
          py = pos[i * 3 + 1],
          rho = Math.hypot(px - eye[0], py - eye[1]);
        U1[i] =
          (focal * eye[2]) / rho / P0 + 0.28 * noise2(px / 3.1, py / 3.1, 7) + 0.1 * noise2(px / 0.7, py / 0.7, 8);
      } else if (k === STONE) {
        const ox = aux[i * 3],
          oy = aux[i * 3 + 1],
          oz = aux[i * 3 + 2],
          face = (id[i] >> 8) & 3;
        const wob = 0.011 * noise2(x / (85 * e), y / (85 * e), 5) + 0.003 * noise2(x / (17 * e), y / (17 * e), 6);
        const lean = (kd[i * 2 + 1] & 1 ? 1 : -1) * (0.25 + 0.3 * (((kd[i * 2 + 1] >> 1) & 7) / 7));
        // upright faces carry upright lines, crossed by level ones in the deep shade; tops are cut across
        U1[i] = (face === 0 ? oz : face === 1 ? ox + oz * lean : face === 2 ? oy : ox + oy * 0.35) * 24 + wob * 24;
        U2[i] =
          (face === 3 ? oy - ox * 0.35 : face === 0 ? ox + oy : oz * 0.75 + (face === 1 ? ox : oy) * 0.66) * 24 +
          wob * 24;
      } else if (k === WOOD) {
        U1[i] = aux[i * 3 + 1] * 30 + 0.5 * noise2(aux[i * 3] * 1.3, aux[i * 3 + 1] * 9, 4); // along the limb, like bark
        U2[i] = aux[i * 3] * 30; // around it
      }
    }
  const grad = (U, i, x, y) => {
    let gx = 0,
      gy = 0,
      n = 0;
    if (x < W - 1 && id[i + 1] === id[i]) {
      gx += U[i + 1] - U[i];
      n++;
    }
    if (x > 0 && id[i - 1] === id[i]) {
      gx += U[i] - U[i - 1];
      n++;
    }
    if (n) gx /= n;
    n = 0;
    if (y < H - 1 && id[i + W] === id[i]) {
      gy += U[i + W] - U[i];
      n++;
    }
    if (y > 0 && id[i - W] === id[i]) {
      gy += U[i] - U[i - W];
      n++;
    }
    if (n) gy /= n;
    return Math.hypot(gx, gy);
  };

  // ---- the sky: fine level lines that clear round the moon, and clouds drawn as shapes
  const sky = SKY[cut],
    hz = meta.horizon * H;
  const mx = meta.moon_x * W,
    my = hz - sky.moon.up * H,
    mr = sky.moon.r * H;
  const PS = P0 * 0.56,
    thinS = 1.25 * e;
  // a cloud is a row of rounded heads on a level base; where it lies, how wide and how high, in parts of the sheet
  const clouds = sky.clouds.map(([cx, cy, cw, ch, seed]) => {
    const r = seeded(seed),
      lobes = [],
      w = cw * W,
      h = ch * H,
      n = Math.max(4, Math.round(w / (h * 0.5)));
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5 + 0.6 * (r() - 0.5)) / n,
        env = Math.pow(Math.sin(Math.PI * u), 0.75) * (0.55 + 0.45 * r());
      const rad = h * (0.2 + 0.36 * env);
      lobes.push([cx * W + (u - 0.5) * w, cy * H - rad * 0.5 - h * 0.3 * env * r(), rad]);
    }
    return { lobes, base: cy * H, h, x0: cx * W - w / 2 - h, x1: cx * W + w / 2 + h, top: cy * H - h * 1.5 };
  });
  /** How deep inside a cloud a point is (negative inside, in pixels), and which cloud. */
  const cloudAt = (x, y) => {
    let best = 1e9,
      which = null;
    for (const c of clouds) {
      if (x < c.x0 || x > c.x1 || y < c.top || y > c.base + 8 * e) continue;
      // the heads run into one another: a soft minimum, so the outline rolls and has no sharp notch
      let acc = 0;
      const soft = c.h * 0.1;
      for (const [lx, ly, lr] of c.lobes) acc += Math.exp(-(Math.hypot(x - lx, y - ly) - lr) / soft);
      const d = acc > 0 ? -soft * Math.log(acc) : 1e9;
      if (d < best) {
        best = d;
        which = c;
      }
    }
    return [best, which];
  };
  /** Tone, line coordinate and outline of the sky at a point. */
  const skyAt = (x, y) => {
    const fx = x / W,
      r = Math.hypot(x - mx, y - my) / mr;
    // one thin cloud passes in front of the disc
    const bar =
      Math.exp(-Math.pow((y - my - 0.42 * mr - 0.1 * (x - mx)) / (0.1 * mr), 2)) *
      smooth(2.4, 1.1, Math.abs(x - mx - 0.4 * mr) / mr);
    let U = y + 2.4 * e * noise2(x / (300 * e), y / (34 * e), 23);
    if (r < 1) {
      const sea = smooth(
        0.1,
        0.55,
        noise2(((x - mx) / mr) * 1.7 + 3, ((y - my) / mr) * 1.7, 31) +
          0.35 * noise2(((x - mx) / mr) * 4, ((y - my) / mr) * 4, 32),
      );
      // the seas are cut along the curve of the globe
      U = y + 0.22 * mr * Math.sqrt(Math.max(0, 1 - r * r)) * Math.sign(y - my);
      return [Math.max(0.3 * sea * smooth(1, 0.8, r), 0.5 * bar), U, sat(0.75 * e - Math.abs(r - 1) * mr + 0.5)];
    }
    const glow = Math.exp(-Math.pow((r - 1) / 2.2, 0.8)) * smooth(1.0, 1.1, r);
    let t = 0.26 + 0.26 * smooth(hz, 0, y) + 0.22 * Math.pow(Math.abs(fx - 0.5) * 2, 2.2);
    t *= 1 - 0.55 * glow;
    t = Math.max(t, 0.5 * bar);
    let rim = sat(0.75 * e - Math.abs(r - 1) * mr + 0.5);
    const [d, c] = cloudAt(x, y);
    if (c) {
      const base = c.base + 3 * e * noise2(x / (40 * e), 0, 41),
        up = (base - y) / c.h; // 0 at the base, about 1 at the heads
      if (d < 0 && up > 0) {
        // lit along the heads, sinking into shade towards the base, where it melts back into the sky
        const body = 0.05 + 0.5 * smooth(0.75, 0.0, up) + 0.12 * smooth(-0.5 * c.h, 0, d) * smooth(0.5, 0.15, up);
        const melt = smooth(0.0, 0.22, up);
        t = t + (body * (1 - 0.4 * glow) - t) * melt;
        U += 0.14 * d * melt; // the lines sag a little into each head, so they follow its roundness
      }
      // the heads are outlined on the side away from the moon, and left open towards it
      const away = sat(0.5 + (0.5 * (x - mx)) / (W * 0.08)) * 0.6 + 0.4;
      if (up > 0.12) rim = Math.max(rim, sat(0.62 * e * away - Math.abs(d) + 0.5) * smooth(0.12, 0.3, up));
    }
    return [sat(t), U, rim];
  };

  // ---- outlines
  const isSolid = (i) => kind[i] === IRON || kind[i] === GRASS || kind[i] === VOID || thinWood[i];
  const E = edges({ W, H, id: thing, depth, nrm, crease: (i) => kind[i] === STONE, skip: isSolid });
  const nE = nearest(E, W, H, 40 * e);
  lap("edges");
  const nS = nearest(
    solid.map((v) => (v > 0.5 ? 1 : 0)),
    W,
    H,
    12 * e,
  );
  lap("halo");

  // ---- cut the ink
  const ink = new Float32Array(N);
  const thin = 2.1 * e;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        k = kind[i];
      let a = 0;
      const hand = 0.86 + 0.28 * noise2(x / (46 * e), y / (46 * e), 9);
      if (!k) {
        const [t, U, rim] = skyAt(x, y);
        // level lines, finer than those of the ground; inside a cloud they sag with its heads
        a = Math.max(line(U / PS, 1 / PS, PS, t * hand, thinS), rim);

      } else if (!isSolid(i)) {
        const t = tone[i],
          air = smooth(25, 110, depth[i]);
        let P = P0 * (1 - 0.3 * air);
        if (k === GROUND) {
          a = line(U1[i], grad(U1, i, x, y), P, Math.min(0.9, t) * hand, thin);
        } else {
          // one family carries the tone as far as it can; the second only crosses the deepest shade
          const one = k === WOOD ? 0.9 : 0.64;
          let c1 = t <= one ? t : one + (t - one) * 0.35;
          const c2 = t <= one ? 0 : 1 - (1 - t) / (1 - c1);
          let fine = thin;
          if (k === STONE && !isWall[i]) {
            // no two stones are cut alike: each has its own spacing, small and distant ones a finer one;
            // every line has its own weight, and in the lighter passages it lifts and sets down again
            const rnd = kd[i * 2 + 1],
              small = smooth(13, 42, depth[i]);
            P = P0 * (0.82 + 0.4 * (((rnd >> 4) & 15) / 15)) * (1 - 0.42 * small);
            fine = thin * (1 - 0.4 * small);
            const u = U1[i];
            c1 *= 1 + 0.3 * noise2(u * 0.83, rnd, 17);
            const lift = noise2(u * 1.9 + rnd, aux[i * 3 + 2] * 7 + aux[i * 3] * 2, 18);
            c1 *= smooth(0.02, 0.3, 0.25 + 1.1 * t - lift);
          }
          a = Math.max(
            line(U1[i], grad(U1, i, x, y), P, c1 * hand, fine),
            line(U2[i], grad(U2, i, x, y), P * 1.2, c2 * hand, fine),
          );
          if (t > 0.975) a = 1;
        }
      }
      // a nearer thing keeps a thread of bare cloth round it, so dark stays apart from dark
      const q = nE.from[i];
      let edge = 0;
      if (q >= 0) {
        const dq = depth[q],
          near = 1 - smooth(12, 90, dq),
          tq = kind[q] ? tone[q] : 0;
        const wE =
          e *
          (1.5 + 3.4 * near) *
          (E[q] === 2 ? 0.5 : 1) *
          (0.5 + 0.75 * tq) *
          (0.8 + 0.4 * noise2(x / (30 * e), y / (30 * e), 12));
        edge = sat(wE / 2 - nE.d[i] + 0.5);
        if (E[q] === 1 && depth[i] > dq * 1.03 + 0.05 && thing[i] !== thing[q])
          a *= smooth(wE / 2 + 0.6 * e, wE / 2 + 2.2 * e, nE.d[i]);
      }
      if (solid[i] < 0.5 && nS.d[i] < 12 * e) a *= smooth(1.0 * e, 2.6 * e, nS.d[i]);
      ink[i] = Math.max(a, edge, solid[i]);
    }
  lap("ink");

  // ---- down to the size of the file
  const s = Math.round(ss),
    w = W / s,
    h = H / s,
    alpha = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) v += ink[(y * s + j) * W + x * s + i];
      v /= s * s;
      alpha[y * w + x] = Math.round(Math.round(sat((v - 0.06) / 0.88) * 10) * 25.5); // eleven steps hold the edge and weigh little
    }
  return { w, h, alpha };
}

async function save({ w, h, alpha }, file) {
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = alpha[i];
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(file);
  return fs.statSync(file).size;
}

const WINE = [0x47, 0x24, 0x2d],
  INK = [0x0c, 0x05, 0x06];
function onCloth({ w, h, alpha }) {
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i] / 255;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(WINE[c] + (INK[c] - WINE[c]) * a);
  }
  return sharp(rgb, { raw: { width: w, height: h, channels: 3 } });
}
async function shots(cut, pic, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const { w, h } = pic;
  const card = (x, y, cw, ch) =>
    `<rect x='${x}' y='${y}' width='${cw}' height='${ch}' rx='${cw * 0.045}' fill='#15161a' stroke='#3b3d46' stroke-width='${Math.max(1, cw * 0.012)}'/>`;
  if (cut === "desktop") {
    await onCloth(pic).png().toFile(path.join(dir, "ink-b-whole.png"));
    await onCloth(pic)
      .extract({ left: 0, top: 0, width: 1500, height: h })
      .png()
      .toFile(path.join(dir, "ink-b-detail.png"));
    await onCloth(pic)
      .extract({ left: w - 1500, top: 0, width: 1500, height: h })
      .png()
      .toFile(path.join(dir, "ink-b-detail-right.png"));
    await onCloth(pic)
      .extract({ left: 1250, top: 0, width: 1500, height: h })
      .png()
      .toFile(path.join(dir, "ink-b-detail-mid.png"));
    // as a 1440 screen shows it: 1400 x 230, the picture covering the band from the top
    const band = await onCloth(pic)
      .resize({ width: 1400 })
      .extract({ left: 0, top: 0, width: 1400, height: 230 })
      .png()
      .toBuffer();
    // the table as it is played: cards 115 wide resting near the top edge, two piles over the last fifth
    const table = (n) => {
      let s = "";
      const cw = 115,
        ch = 161,
        gap = 9,
        x0 = 1105 - n * (cw + gap);
      for (let i = 0; i < n; i++) s += card(x0 + i * (cw + gap), 9, cw, ch);
      s += card(1140, 9, cw, ch) + card(1268, 9, cw, ch);
      return `<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='230'>${s}</svg>`;
    };
    const lay = async (n) =>
      sharp(band)
        .composite([{ input: Buffer.from(table(n)) }])
        .png()
        .toBuffer();
    // and the left end as a 2560 screen at two device pixels a point shows it, the file enlarged 1.35 times
    const big = await onCloth(pic)
      .extract({ left: 0, top: 0, width: 1037, height: 340 })
      .resize({ width: 1400 })
      .png()
      .toBuffer();
    await sharp({ create: { width: 1400, height: 230 * 3 + 20 + 469, channels: 3, background: "#111" } })
      .composite([
        { input: band, left: 0, top: 0 },
        { input: await lay(7), left: 0, top: 240 },
        { input: await lay(3), left: 0, top: 480 },
        { input: big, left: 0, top: 720 },
      ])
      .png()
      .toFile(path.join(dir, "ink-b-with-cards.png"));
  } else {
    // 1170 x 555 is the phone at three device pixels a point; cards half the band high
    const ch = Math.round(h * 0.5),
      cw = Math.round((ch * 5) / 7),
      gap = 14,
      n = 5,
      x0 = (w - n * cw - (n - 1) * gap) / 2;
    let s = "";
    for (let i = 0; i < n; i++) s += card(x0 + i * (cw + gap), (h - ch) / 2, cw, ch);
    const bare = await onCloth(pic).png().toBuffer();
    const with_ = await sharp(bare)
      .composite([
        { input: Buffer.from(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${s}</svg>`) },
      ])
      .png()
      .toBuffer();
    await sharp({ create: { width: w, height: h * 2 + 10, channels: 3, background: "#111" } })
      .composite([
        { input: bare, left: 0, top: 0 },
        { input: with_, left: 0, top: h + 10 },
      ])
      .png()
      .toFile(path.join(dir, "ink-b-phone.png"));
  }
}

const keep = opt.keep ? path.resolve(opt.keep) : fs.mkdtempSync(path.join(os.tmpdir(), "horde-ink-"));
for (const cut of Object.keys(CUTS)) {
  if (opt.only && opt.only !== cut) continue;
  const dir = path.join(keep, "passes-" + cut);
  passes(cut, dir);
  const pic = draw(cut, dir);
  const file = path.join(ROOT, "img/modes", CUTS[cut].file);
  const bytes = await save(pic, file);
  console.log(`${CUTS[cut].file}: ${pic.w} x ${pic.h}, ${bytes} bytes`);
  if (opt.shots) await shots(cut, pic, path.resolve(opt.shots));
}
if (!opt.keep) fs.rmSync(keep, { recursive: true, force: true });
