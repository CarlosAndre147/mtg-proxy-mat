/* /api/links: keeps the portable JSON of a few decks under a short id. */
"use strict";
const { createHash } = require("node:crypto");
const { gzipSync } = require("node:zlib");
const {
  ApiError,
  sendJson,
  sendPacked,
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
  live = () => null,
} = {}) {
  const posts = createLimiter(postsPerHour, 3600000),
    gets = createLimiter(getsPerMinute, 60000);
  const find = db?.prepare("SELECT hash, body FROM links WHERE id = ?"),
    touch = db?.prepare("UPDATE links SET opened_at = ? WHERE id = ?"),
    insert = db?.prepare(
      "INSERT INTO links (id, hash, body, opened_at) VALUES (?, ?, ?, ?)",
    ),
    usage = db?.prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(body)), 0) AS bytes FROM links",
    ),
    expire = db?.prepare("DELETE FROM links WHERE opened_at < ?");

  const purge = () => expire?.run(now() - keepDays * DAY);
  purge();

  async function create(req, res) {
    if (!posts.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const data = await readJson(req, maxBody);
    let json;
    try {
      const clean = ProxyCore.validatePortable(data);
      if (!clean.decks.length) throw new Error("empty");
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
    // The link of somebody with an account: the decks go out as they are now.
    const current = row ? null : /^[\w-]{10}$/.test(id) && live(id);
    if (!row && !current) throw new ApiError(404, "not_found");
    if (row) touch.run(now(), id);
    const packed = row ? Buffer.from(row.body) : gzipSync(current);
    sendPacked(req, res, packed);
  }

  return { create, open, purge };
}

module.exports = { createLinks };
