"use strict";

/* ============================================================
 * Card scans: download, cropping, enhancement and JPEG encoding.
 *
 * The pixel work runs in a small pool of workers built from the very
 * functions below; a browser without workers or OffscreenCanvas runs the
 * same code on the page. Functions sent to the workers cannot use anything
 * outside their own body except each other.
 * ============================================================ */

const abortError = (signal) =>
  signal?.reason ||
  new DOMException("The operation was aborted.", "AbortError");

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const stop = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

// At most `max` of these run at a time; the rest wait their turn, and an
// aborted one leaves the line at once.
function createLimiter(max) {
  let running = 0;
  const waiting = [];
  return async (work, signal = null) => {
    if (signal?.aborted) throw abortError(signal);
    if (running < max) running++;
    else
      // Whoever finishes hands its place over, so the count stays the same.
      await new Promise((resolve, reject) => {
        const start = () => {
          signal?.removeEventListener("abort", leave);
          resolve();
        };
        const leave = () => {
          waiting.splice(waiting.indexOf(start), 1);
          reject(abortError(signal));
        };
        waiting.push(start);
        signal?.addEventListener("abort", leave, { once: true });
      });
    try {
      return await work();
    } finally {
      if (waiting.length) waiting.shift()();
      else running--;
    }
  };
}

// Scans come from Scryfall's image server, which has no request quota like
// the API; six at a time is what a browser keeps open to one host anyway.
const scanDownloads = createLimiter(6);

async function fetchScan(url, { signal = null, tries = 6 } = {}) {
  return scanDownloads(async () => {
    let lastError = null;
    for (let i = 0; i < tries; i++) {
      if (i) await abortableSleep(Math.min(30000, 500 * 2 ** i), signal);
      let resp;
      try {
        resp = await fetch(url, signal ? { signal } : undefined);
        if (resp.ok) return await resp.blob();
      } catch (error) {
        if (signal?.aborted) throw abortError(signal);
        lastError = error;
        continue;
      }
      lastError = new Error(`Image fetch failed (HTTP ${resp.status})`);
      if (resp.status !== 429 && resp.status < 500) break;
    }
    throw Object.assign(lastError, { network: true });
  }, signal);
}

async function loadImage(url) {
  return await createImageBitmap(await fetchScan(url));
}

// Keep the original HTML-image canvas decoding for PDF rotation/corner
// sampling; ImageBitmap can introduce small color differences on re-encode.
function loadDisplayImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

function releaseImage(image) {
  if (image?.close) image.close();
  else if (image?.getContext) image.width = image.height = 0;
  else image?.removeAttribute?.("src");
}

function canvasJpeg(canvas) {
  try {
    return canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    releaseImage(canvas);
  }
}

/* ------------------------------------------------------------
 * Low-resolution scans: Scryfall flags them via image_status
 * ("lowres" / "placeholder" instead of "highres_scan"), and some editions
 * marked highres are just as blurry (see scan-quality.js). They are
 * upscaled and sharpened — the HD badge on the card lets the user switch
 * back to the original scan.
 * ---------------------------------------------------------- */

const wantsEnhancement = (entry) =>
  !!(entry?.lowResScan || entry?.scanSoft) && !entry.useOriginalImage;

// One pass of a separable 3x3 (1-2-1) Gaussian blur into `out` (a new buffer
// unless one is passed; it must not be `src`). Returns `out`.
function blur121(
  src,
  W,
  H,
  out = new Uint8ClampedArray(src.length),
  tmp = new Uint8ClampedArray(src.length),
) {
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4;
      const l = row + Math.max(0, x - 1) * 4;
      const r = row + Math.min(W - 1, x + 1) * 4;
      tmp[i] = (src[l] + 2 * src[i] + src[r]) / 4;
      tmp[i + 1] = (src[l + 1] + 2 * src[i + 1] + src[r + 1]) / 4;
      tmp[i + 2] = (src[l + 2] + 2 * src[i + 2] + src[r + 2]) / 4;
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    const up = Math.max(0, y - 1) * W * 4;
    const dn = Math.min(H - 1, y + 1) * W * 4;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4,
        u = up + x * 4,
        d = dn + x * 4;
      out[i] = (tmp[u] + 2 * tmp[i] + tmp[d]) / 4;
      out[i + 1] = (tmp[u + 1] + 2 * tmp[i + 1] + tmp[d + 1]) / 4;
      out[i + 2] = (tmp[u + 2] + 2 * tmp[i + 2] + tmp[d + 2]) / 4;
    }
  }
  return out;
}

// Unsharp mask, in place: `passes` blur passes widen the mask radius,
// `amount` scales how hard edges are pushed apart.
function unsharp(imgData, W, H, passes, amount) {
  const data = imgData.data;
  // Two result buffers alternate between passes and one scratch buffer is
  // shared: an upscaled card is ~22 MB per buffer, so allocating fresh ones
  // on every pass cost time and memory churn for the same pixels.
  const tmp = new Uint8ClampedArray(data.length),
    buffers = [new Uint8ClampedArray(data.length)];
  if (passes > 1) buffers.push(new Uint8ClampedArray(data.length));
  let blurred = data;
  for (let p = 0; p < passes; p++)
    blurred = blur121(blurred, W, H, buffers[p % buffers.length], tmp);
  for (let i = 0; i < data.length; i += 4) {
    data[i] += amount * (data[i] - blurred[i]);
    data[i + 1] += amount * (data[i + 1] - blurred[i + 1]);
    data[i + 2] += amount * (data[i + 2] - blurred[i + 2]);
  }
}

// Multi-stage enhancement of a low-resolution scan, aimed above all at
// making the small rules text legible:
//  1. At the scan's NATIVE resolution (where the blur actually lives),
//     sharpen twice — a fine 1px-radius pass to crisp glyph edges and a
//     wider pass to lift local contrast between ink and background.
//  2. Upscale 2x with smooth interpolation (1344 px wide at most), giving the
//     text enough pixels to stay sharp at 87 mm.
//  3. A final fine + wide unsharp pair to re-crisp the interpolated edges.
function enhanceBitmap(bitmap, newCanvas) {
  const w0 = bitmap.width,
    h0 = bitmap.height;
  const c0 = newCanvas(w0, h0);
  const ctx0 = c0.getContext("2d", { willReadFrequently: true });
  ctx0.drawImage(bitmap, 0, 0);
  const img0 = ctx0.getImageData(0, 0, w0, h0);
  unsharp(img0, w0, h0, 1, 1.1); // fine: glyph edges
  unsharp(img0, w0, h0, 3, 0.9); // wide: ink/background contrast
  ctx0.putImageData(img0, 0, 0);

  const scale = Math.max(1, Math.min(2, 1344 / w0));
  const W = Math.round(w0 * scale);
  const H = Math.round(h0 * scale);
  const canvas = newCanvas(W, H);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(c0, 0, 0, W, H);
  releaseImage(c0);

  const img = ctx.getImageData(0, 0, W, H);
  unsharp(img, W, H, 2, 0.8); // fine, at the upscaled resolution
  unsharp(img, W, H, 5, 0.5); // wide, to keep strokes solid
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Some scans (notably old French dual lands) show the card inset on a solid
// colored background instead of bleeding to the edge. Detect that thin,
// uniform, *colored* border and crop it away so the card fills the image
// (the overlay geometry and PDF corner sampling both assume a full-bleed
// card). Returns a cropped canvas, or null when there is nothing to crop —
// black/white/grey borders (sat≈0) and varied full-art edges are left alone.
function cropBackground(bitmap, newCanvas) {
  const W = bitmap.width,
    H = bitmap.height;
  if (W < 60 || H < 60) return null;
  const canvas = newCanvas(W, H);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  try {
    ctx.drawImage(bitmap, 0, 0);
    let D;
    try {
      D = ctx.getImageData(0, 0, W, H).data;
    } catch {
      return null;
    }
    const px = (x, y) => {
      const i = (y * W + x) * 4;
      return [D[i], D[i + 1], D[i + 2]];
    };

    // Background color = mean of the outermost ring.
    const ring = [];
    for (let x = 0; x < W; x += 2) {
      ring.push(px(x, 0));
      ring.push(px(x, H - 1));
    }
    for (let y = 0; y < H; y += 2) {
      ring.push(px(0, y));
      ring.push(px(W - 1, y));
    }
    const bg = [0, 1, 2].map(
      (k) => ring.reduce((s, q) => s + q[k], 0) / ring.length,
    );
    if (Math.max(...bg) - Math.min(...bg) < 35) return null; // not a colored border

    const T = 110;
    const close = (q) =>
      Math.abs(q[0] - bg[0]) + Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]) <
      T;
    if (ring.filter(close).length / ring.length < 0.7) return null; // border not one uniform color

    const rowFrac = (y) => {
      let n = 0,
        t = 0;
      for (let x = 0; x < W; x += 2) {
        t++;
        if (close(px(x, y))) n++;
      }
      return n / t;
    };
    const colFrac = (x) => {
      let n = 0,
        t = 0;
      for (let y = 0; y < H; y += 2) {
        t++;
        if (close(px(x, y))) n++;
      }
      return n / t;
    };
    const F = 0.5,
      LIMx = Math.floor(W * 0.1),
      LIMy = Math.floor(H * 0.1);
    let top = 0;
    while (top < LIMy && rowFrac(top) > F) top++;
    let bottom = 0;
    while (bottom < LIMy && rowFrac(H - 1 - bottom) > F) bottom++;
    let left = 0;
    while (left < LIMx && colFrac(left) > F) left++;
    let right = 0;
    while (right < LIMx && colFrac(W - 1 - right) > F) right++;
    // If any side ran to the cap the "border" is really content — bail out.
    if (top >= LIMy || bottom >= LIMy || left >= LIMx || right >= LIMx)
      return null;
    const sides = [top, bottom, left, right].filter((v) => v > 3).length;
    if (sides < 2 || Math.max(top, bottom, left, right) < 4) return null;

    const cw = W - left - right,
      ch = H - top - bottom;
    const out = newCanvas(cw, ch);
    out.getContext("2d").drawImage(bitmap, left, top, cw, ch, 0, 0, cw, ch);
    return out;
  } finally {
    releaseImage(canvas);
  }
}

// Color of the card's border right next to each rounded corner, sampled
// ~0.7x the corner radius inward on a 200 px wide copy.
function cornerColors(image, newCanvas) {
  const w = 200,
    h = Math.round((200 * image.height) / image.width);
  const canvas = newCanvas(w, h);
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, w, h);
    const at = (fx, fy) => {
      const d = ctx.getImageData(
        Math.round(fx * w),
        Math.round(fy * h),
        1,
        1,
      ).data;
      return [d[0], d[1], d[2]];
    };
    // 3.2 mm corners. The same pixels come out for both printed card sizes.
    const rx = (0.7 * 3.2) / 63,
      ry = (0.7 * 3.2) / 88;
    return {
      tl: at(rx, ry),
      tr: at(1 - rx, ry),
      bl: at(rx, 1 - ry),
      br: at(1 - rx, 1 - ry),
    };
  } finally {
    releaseImage(canvas);
  }
}

// Everything done to one downloaded scan: the colored background cropped
// away if present, then the enhancement when asked for. `output` is "image"
// (a decoded image, for painting on) or "jpeg" (the file to embed plus its
// corner colors). A scan that can be embedded as it came (`plain`) and needs
// neither step returns only the corner colors.
async function processScan(
  { blob, enhance, output, plain },
  newCanvas,
  encodeJpeg,
) {
  let image = await createImageBitmap(blob);
  const replace = (next) => {
    releaseImage(image);
    image = next;
  };
  try {
    const cropped = cropBackground(image, newCanvas);
    if (cropped) replace(cropped);
    if (enhance) replace(enhanceBitmap(image, newCanvas));
    if (output === "image") {
      const result = image.transferToImageBitmap
        ? image.transferToImageBitmap()
        : image;
      if (result === image) image = null;
      return { image: result };
    }
    const corners = cornerColors(image, newCanvas);
    if (plain && !cropped && !enhance) return { corners, original: true };
    if (!image.getContext) {
      const canvas = newCanvas(image.width, image.height);
      canvas.getContext("2d").drawImage(image, 0, 0);
      replace(canvas);
    }
    return { corners, jpeg: await encodeJpeg(image) };
  } finally {
    if (image) releaseImage(image);
  }
}

const pageCanvas = (w, h) => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
};
const pageJpeg = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("JPEG encoding failed"))),
      "image/jpeg",
      0.92,
    ),
  );

/* ------------------------------------------------------------
 * Worker pool
 * ---------------------------------------------------------- */

// Hands each task to a free worker, at most `size` of them, created as
// needed. Aborting a waiting task drops it; aborting a running one ends its
// worker, since the computation cannot be interrupted otherwise. Workers
// left without work for `idleMs` are ended too, returning their memory.
function createWorkerPool({ size, spawn, idleMs = 20000 }) {
  const queue = [],
    slots = new Set();
  let serial = 0;
  function retire(slot) {
    clearTimeout(slot.timer);
    slots.delete(slot);
    slot.worker.terminate();
  }
  function finish(slot, settle) {
    const job = slot.job;
    slot.job = null;
    job.signal?.removeEventListener("abort", job.stop);
    settle(job);
  }
  function open() {
    const slot = { worker: spawn(), job: null, timer: null };
    slot.worker.onmessage = ({ data }) => {
      if (!slot.job || data.id !== slot.job.id) return;
      finish(slot, (job) =>
        data.error ? job.reject(Error(data.error)) : job.resolve(data.result),
      );
      drain();
      if (!slot.job)
        slot.timer = setTimeout(() => {
          if (!slot.job) retire(slot);
        }, idleMs);
    };
    slot.worker.onerror = (event) => {
      event?.preventDefault?.();
      retire(slot);
      if (slot.job) finish(slot, (job) => job.reject(Error("Worker failed")));
      drain();
    };
    slots.add(slot);
    return slot;
  }
  function drain() {
    while (queue.length) {
      let slot = [...slots].find((s) => !s.job);
      if (!slot && slots.size >= size) return;
      const job = queue.shift();
      // Aborted together with others whose turn to leave has not come yet.
      if (job.signal?.aborted) continue;
      try {
        slot ||= open();
        clearTimeout(slot.timer);
        slot.job = job;
        slot.worker.postMessage({ id: job.id, task: job.task });
      } catch (error) {
        if (slot) slot.job = null;
        job.signal?.removeEventListener("abort", job.stop);
        job.reject(error);
      }
    }
  }
  return {
    size,
    get workers() {
      return slots.size;
    },
    run(task, { signal = null } = {}) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(abortError(signal));
        const job = { id: ++serial, task, signal, resolve, reject };
        job.stop = () => {
          const waiting = queue.indexOf(job);
          if (waiting >= 0) queue.splice(waiting, 1);
          else {
            const slot = [...slots].find((s) => s.job === job);
            if (slot) retire(slot);
          }
          reject(abortError(signal));
          drain();
        };
        signal?.addEventListener("abort", job.stop, { once: true });
        queue.push(job);
        drain();
      });
    },
  };
}

function scanWorkerSource() {
  return [
    releaseImage,
    blur121,
    unsharp,
    enhanceBitmap,
    cropBackground,
    cornerColors,
    processScan,
  ]
    .map(String)
    .concat(
      `const newCanvas = (w, h) => new OffscreenCanvas(w, h);
const encodeJpeg = (canvas) => canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
self.onmessage = async ({ data: { id, task } }) => {
  try {
    const result = await processScan(task, newCanvas, encodeJpeg);
    self.postMessage({ id, result }, result.image ? [result.image] : []);
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error) });
  }
};`,
    )
    .join("\n");
}

let scanPool = null;
function scanWorkers() {
  if (scanPool !== null) return scanPool;
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function")
    return (scanPool = false);
  const url = URL.createObjectURL(
    new Blob([scanWorkerSource()], { type: "text/javascript" }),
  );
  const cores = globalThis.navigator?.hardwareConcurrency || 2;
  return (scanPool = createWorkerPool({
    size: Math.max(1, Math.min(4, cores - 1)),
    spawn: () => new Worker(url),
  }));
}

// One scan at a time when the page itself has to do the work.
const pageScans = createLimiter(1);
async function runScan(task, signal = null) {
  const pool = scanWorkers();
  if (pool) {
    try {
      return await pool.run(task, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      console.warn("Processing the scan on the page instead:", error);
    }
  }
  return pageScans(() => processScan(task, pageCanvas, pageJpeg), signal);
}

/* ------------------------------------------------------------
 * Enhanced scans kept for the next PDF
 * ---------------------------------------------------------- */

// The size travels in the address, so the total is known without opening
// every file. Anything here can be rebuilt: failures are ignored.
const SCAN_CACHE = "proxy-table-scans-2x",
  SCAN_CACHE_LIMIT = 160e6;
const scanCacheKey = (url, size = null) =>
  `${location.origin}/__scan/${encodeURIComponent(url)}${size == null ? "" : `?size=${size}`}`;

async function cachedScan(url) {
  try {
    const cache = await caches.open(SCAN_CACHE);
    const hit = await cache.match(scanCacheKey(url), { ignoreSearch: true });
    if (!hit) return null;
    const corners = JSON.parse(hit.headers.get("X-Corners"));
    return { corners, data: new Uint8Array(await hit.arrayBuffer()) };
  } catch {
    return null;
  }
}

async function keepScan(url, jpeg, corners) {
  try {
    const cache = await caches.open(SCAN_CACHE);
    await cache.put(
      scanCacheKey(url, jpeg.size),
      new Response(jpeg, {
        headers: {
          "Content-Type": "image/jpeg",
          "X-Corners": JSON.stringify(corners),
        },
      }),
    );
  } catch {
    /* No room or no Cache API: the next PDF enhances it again. */
  }
}

// Entries come back in the order they were stored, so the oldest go first.
async function trimScanCache(limit = SCAN_CACHE_LIMIT) {
  try {
    const cache = await caches.open(SCAN_CACHE);
    const rows = (await cache.keys()).map((request) => ({
      request,
      size: Number(new URL(request.url).searchParams.get("size")) || 0,
    }));
    let total = rows.reduce((n, row) => n + row.size, 0);
    for (const row of rows) {
      if (total <= limit) break;
      await cache.delete(row.request);
      total -= row.size;
    }
  } catch {
    /* Nothing to trim. */
  }
}

/* ------------------------------------------------------------
 * A card's scan, ready to paint on or to embed
 * ---------------------------------------------------------- */

// Whether a file can go into the PDF byte for byte: a baseline or
// progressive JPEG, 8-bit, three components and nothing but the plain JFIF
// header. A color profile, an Adobe marker (CMYK, RGB) or Exif rotation
// would print differently, so those are decoded and encoded again.
function isPlainJpeg(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let plain = false;
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) return false;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xda) return plain;
    if (marker > 0xe0 && marker <= 0xef) return false;
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      plain = marker <= 0xc2 && bytes[i + 4] === 8 && bytes[i + 9] === 3;
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
  return false;
}

// The JPEG to embed for a scan and its corner colors.
async function prepareScan(url, { enhance = false, signal = null } = {}) {
  if (enhance) {
    const kept = await cachedScan(url);
    if (kept) return kept;
  }
  const blob = await fetchScan(url, { signal });
  const bytes = enhance ? null : new Uint8Array(await blob.arrayBuffer());
  const result = await runScan(
    { blob, enhance, output: "jpeg", plain: !!bytes && isPlainJpeg(bytes) },
    signal,
  );
  if (result.original) return { corners: result.corners, data: bytes };
  if (enhance) await keepScan(url, result.jpeg, result.corners);
  return {
    corners: result.corners,
    data: new Uint8Array(await result.jpeg.arrayBuffer()),
  };
}

// A decoded face of the selected print, cropped and enhanced as needed, for
// the translation overlay, split cards and the enlarged preview.
async function loadFaceImage(entry, url) {
  const blob = await fetchScan(url);
  const { image } = await runScan({
    blob,
    enhance: wantsEnhancement(entry),
    output: "image",
  });
  return image;
}

function bitmapToDataUrl(bitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    return canvasJpeg(canvas);
  } finally {
    releaseImage(canvas);
  }
}
