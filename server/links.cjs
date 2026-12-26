/* /api/links: guarda o JSON portátil de um deck sob um id curto. */
"use strict";
const { createHash } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const {
  ApiError,
  send,
  sendJson,
  readJson,
  clientIp,
  createLimiter,
} = require("./http.cjs");
const ProxyCore = require("../src/core/core.js");

const DAY = 86400000;

function createLinks({
  db,
  maxBody = 2 * 1024 * 1024,
  maxStored = 200 * 1024 * 1024,
  maxLinks = 20000,
  keepDays = 180,
  postsPerHour = 30,
  getsPerMinute = 120,
  now = Date.now,
  live: vivo = () => null,
} = {}) {
  const posts = createLimiter(postsPerHour, 3600000),
    gets = createLimiter(getsPerMinute, 60000);
  const find = db?.prepare("SELECT hash, corpo FROM links WHERE id = ?"),
    touch = db?.prepare("UPDATE links SET aberto = ? WHERE id = ?"),
    insert = db?.prepare(
      "INSERT INTO links (id, hash, corpo, aberto) VALUES (?, ?, ?, ?)",
    ),
    usage = db?.prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(corpo)), 0) AS bytes FROM links",
    ),
    expire = db?.prepare("DELETE FROM links WHERE aberto < ?");

  const purge = () => expire?.run(now() - keepDays * DAY);
  purge();

  async function create(req, res) {
    if (!posts.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const data = await readJson(req, maxBody);
    let json;
    try {
      const clean = ProxyCore.validatePortable(data);
      if (!clean.decks.length) throw new Error("vazio");
      json = JSON.stringify(clean);
    } catch {
      throw new ApiError(400, "unsupported");
    }
    if (!db) throw new ApiError(503, "source_unavailable");
    const hash = createHash("sha256").update(json).digest("base64url");
    for (let start = 0; start + 10 <= hash.length; start += 10) {
      const id = hash.slice(start, start + 10);
      const row = find.get(id);
      if (row && row.hash !== hash) continue;
      if (row) touch.run(now(), id);
      else {
        const packed = gzipSync(json);
        const full = () => {
          const { n, bytes } = usage.get();
          return n >= maxLinks || bytes + packed.length > maxStored;
        };
        if (full()) purge();
        if (full()) throw new ApiError(429, "rate_limited");
        insert.run(id, hash, packed, now());
      }
      return sendJson(res, 201, { id });
    }
    throw new ApiError(429, "rate_limited");
  }

  function open(req, res, id) {
    if (!gets.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    if (!db) throw new ApiError(503, "source_unavailable");
    const row =
      /^[A-Za-z0-9_-]{10}$/.test(id) && (purge(), find.get(id));
    // Link de quem tem conta: o corpo sai do deck como ele está agora.
    const atual = row ? null : /^[\w-]{10}$/.test(id) && vivo(id);
    if (!row && !atual) throw new ApiError(404, "not_found");
    if (row) touch.run(now(), id);
    const packed = row ? Buffer.from(row.corpo) : gzipSync(atual);
    const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    send(
      res,
      200,
      {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        Vary: "Accept-Encoding",
        ...(gzip ? { "Content-Encoding": "gzip" } : {}),
      },
      gzip ? packed : gunzipSync(packed),
    );
  }

  return { create, open, purge };
}

module.exports = { createLinks };
