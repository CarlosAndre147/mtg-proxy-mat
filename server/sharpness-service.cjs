/* POST /api/sharpness: measures missing scans in the background and stores them.
 * Only takes Scryfall ids, with ":back" after one for the other face of the card;
 * the image address is built here. */
"use strict";
const {
  ApiError,
  sendJson,
  readJson,
  clientIp,
  createLimiter,
} = require("./http.cjs");
const sharpness = require("./sharpness.cjs");

const SCAN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:back)?$/i;
const imageUrl = (scan) => {
  const [id, side = "front"] = scan.split(":");
  return `https://cards.scryfall.io/large/${side}/${id[0]}/${id[1]}/${id}.jpg`;
};
const DAY = 86400000;

function loadSharp() {
  try {
    const sharp = require("sharp");
    // The container has little memory: one thread per image and no libvips cache.
    sharp.concurrency(1);
    sharp.cache(false);
    return sharp;
  } catch {
    return null;
  }
}

function createSharpness({
  db,
  sharp = loadSharp(),
  fetch: fetcher = fetch,
  concurrency = 6,
  maxQueue = 1000,
  newPerWindow = 2000,
  perMinute = 240,
} = {}) {
  const requests = createLimiter(perMinute, 60000),
    measures = createLimiter(newPerWindow, 600000);
  const queue = [],
    waiting = new Set(),
    // Missing images and failures stay in memory, so a made-up id takes no disk.
    absent = new Map(),
    failures = new Map(),
    idle = [];
  let running = 0,
    stopped = false;
  const select = db?.prepare(
      "SELECT art, text, soft, signal FROM measures WHERE id = ? AND version = ?",
    ),
    insert = db?.prepare(
      "INSERT OR REPLACE INTO measures (id, version, art, text, soft, signal) VALUES (?, ?, ?, ?, ?, ?)",
    );

  const keep = (map, key, value) => {
    if (map.size >= 5000) map.delete(map.keys().next().value);
    map.set(key, value);
  };

  async function measure(id) {
    const response = await fetcher(imageUrl(id), {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { "User-Agent": "proxy-mat/2.0", Accept: "image/jpeg" },
    });
    if (response.status === 404) {
      await response.body?.cancel();
      keep(absent, id, Date.now() + DAY);
      return;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 3 * 1024 * 1024) throw new Error("image too large");
      chunks.push(chunk);
    }
    const m = await sharpness.measure(sharp, Buffer.concat(chunks));
    if (!stopped)
      insert.run(
        id,
        sharpness.VERSION,
        m.art,
        m.text,
        Number(m.soft),
        m.signal,
      );
    failures.delete(id);
  }

  function pump() {
    while (!stopped && running < concurrency && queue.length) {
      const id = queue.shift();
      running++;
      measure(id)
        .catch(() => {
          const count = (failures.get(id)?.count || 0) + 1;
          keep(failures, id, { count, until: Date.now() + 30000 * count });
        })
        .finally(() => {
          running--;
          waiting.delete(id);
          pump();
          if (!running && !queue.length)
            idle.splice(0).forEach((done) => done());
        });
    }
  }

  async function handle(req, res) {
    const ip = clientIp(req);
    if (!requests.take(ip)) throw new ApiError(429, "rate_limited");
    const body = await readJson(req, 8192);
    const ids = body?.ids;
    if (
      !Array.isArray(ids) ||
      ids.length > 60 ||
      !ids.every((id) => typeof id === "string" && SCAN.test(id))
    )
      throw new ApiError(400, "unsupported");
    const items = {},
      pending = [];
    for (const original of ids) {
      const id = original.toLowerCase();
      if (!sharp || !db) {
        items[original] = null;
        continue;
      }
      const row = select.get(id, sharpness.VERSION);
      if (row) {
        items[original] = { ...row, soft: !!row.soft };
        continue;
      }
      const failed = failures.get(id);
      // After three failures, answer null for a while so the browser gives up.
      if (
        absent.get(id) > Date.now() ||
        (failed?.count >= 3 && failed.until > Date.now())
      ) {
        items[original] = null;
        continue;
      }
      pending.push(original);
      if (
        !waiting.has(id) &&
        !(failed?.until > Date.now()) &&
        queue.length < maxQueue &&
        measures.take(ip)
      ) {
        waiting.add(id);
        queue.push(id);
      }
    }
    pump();
    sendJson(res, 200, { items, pending });
  }

  handle.idle = () =>
    running || queue.length
      ? new Promise((resolve) => idle.push(resolve))
      : Promise.resolve();
  handle.stop = () => {
    stopped = true;
    queue.length = 0;
  };
  return handle;
}

module.exports = { createSharpness, imageUrl };
