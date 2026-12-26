/* POST /api/sharpness: mede em segundo plano os scans que faltam e guarda no
 * banco. Só aceita o id do Scryfall; o endereço da imagem é montado aqui. */
"use strict";
const {
  ApiError,
  sendJson,
  readJson,
  clientIp,
  createLimiter,
} = require("./http.cjs");
const sharpness = require("./sharpness.cjs");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const imageUrl = (id) =>
  `https://cards.scryfall.io/large/front/${id[0]}/${id[1]}/${id}.jpg`;
const DAY = 86400000;

function loadSharp() {
  try {
    const sharp = require("sharp");
    // Pouca memória no contêiner: uma thread por imagem e sem cache do libvips.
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
    // Ausentes e falhas ficam só na memória, para um id inventado não ocupar disco.
    absent = new Map(),
    failures = new Map(),
    idle = [];
  let running = 0,
    stopped = false;
  const select = db?.prepare(
      "SELECT arte, texto, borrada, sinal FROM medidas WHERE id = ? AND versao = ?",
    ),
    insert = db?.prepare(
      "INSERT OR REPLACE INTO medidas (id, versao, arte, texto, borrada, sinal) VALUES (?, ?, ?, ?, ?, ?)",
    );

  const keep = (map, key, value) => {
    if (map.size >= 5000) map.delete(map.keys().next().value);
    map.set(key, value);
  };

  async function measure(id) {
    const response = await fetcher(imageUrl(id), {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { "User-Agent": "proxy-table/1.0", Accept: "image/jpeg" },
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
      if (size > 3 * 1024 * 1024) throw new Error("imagem grande demais");
      chunks.push(chunk);
    }
    const m = await sharpness.measure(sharp, Buffer.concat(chunks));
    if (!stopped)
      insert.run(
        id,
        sharpness.VERSION,
        m.arte,
        m.texto,
        Number(m.borrada),
        m.sinal,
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
      !ids.every((id) => typeof id === "string" && UUID.test(id))
    )
      throw new ApiError(400, "unsupported");
    const itens = {},
      pendentes = [];
    for (const original of ids) {
      const id = original.toLowerCase();
      if (!sharp || !db) {
        itens[original] = null;
        continue;
      }
      const row = select.get(id, sharpness.VERSION);
      if (row) {
        itens[original] = { ...row, borrada: !!row.borrada };
        continue;
      }
      const failed = failures.get(id);
      // Depois de três falhas, responde null por um tempo para o navegador desistir.
      if (
        absent.get(id) > Date.now() ||
        (failed?.count >= 3 && failed.until > Date.now())
      ) {
        itens[original] = null;
        continue;
      }
      pendentes.push(original);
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
    sendJson(res, 200, { itens, pendentes });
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
