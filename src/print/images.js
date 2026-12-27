"use strict";

/* ============================================================
 * Card scans: download, cropping and JPEG encoding.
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
// away if present. `output` is "image" (a decoded image, for painting on) or
// "jpeg" (the file to embed plus its corner colors). A scan that can be
// embedded as it came (`plain`) and needs no crop returns only the corner
// colors.
async function processScan(
  { blob, output, plain },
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
    if (output === "image") {
      const result = image.transferToImageBitmap
        ? image.transferToImageBitmap()
        : image;
      if (result === image) image = null;
      return { image: result };
    }
    const corners = cornerColors(image, newCanvas);
    if (plain && !cropped) return { corners, original: true };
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
  const cpus = globalThis.navigator?.hardwareConcurrency || 2;
  return (scanPool = createWorkerPool({
    size: Math.max(1, Math.min(4, cpus - 1)),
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
async function prepareScan(url, { signal = null } = {}) {
  const blob = await fetchScan(url, { signal });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const result = await runScan(
    { blob, output: "jpeg", plain: isPlainJpeg(bytes) },
    signal,
  );
  if (result.original) return { corners: result.corners, data: bytes };
  return {
    corners: result.corners,
    data: new Uint8Array(await result.jpeg.arrayBuffer()),
  };
}

// A decoded face, cropped if needed, for the translation overlay and for split
// and custom cards.
async function loadFaceImage(url) {
  const blob = await fetchScan(url);
  const { image } = await runScan({ blob, output: "image" });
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

// Scans used to be sharpened, and up to 160 MB of them stayed in the browser.
globalThis.caches?.delete("proxy-mat-scans-2x").catch(() => {});
