/* GET /api/deck: recognizes the address, keeps only the identifier and builds
 * the URL. The address received is never fetched. A deck of Archidekt goes through the
 * line every request to them takes (browse.cjs). */
"use strict";
const { ApiError, send, readCapped, clientIp, createLimiter } = require("./http.cjs");

const SITES = {
  archidekt: ["archidekt.com", "www.archidekt.com"],
  mtgtop8: ["mtgtop8.com", "www.mtgtop8.com"],
  cubecobra: ["cubecobra.com", "www.cubecobra.com"],
};

function recognize(input) {
  if (typeof input !== "string" || input.length > 500) return null;
  let url;
  try {
    url = new URL(
      /^https?:\/\//i.test(input) ? input : `https://${input.trim()}`,
    );
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const site = Object.keys(SITES).find((s) => SITES[s].includes(url.hostname));
  const to = (target) => ({ site, url: `https://${SITES[site][0]}${target}` });
  const digits = (name) => /^\d{1,10}$/.test(url.searchParams.get(name) || "");
  const param = (name) => url.searchParams.get(name);
  if (site === "archidekt") {
    const m = url.pathname.match(/^\/(?:api\/)?decks\/(\d{1,10})(?:\/|$)/);
    return m && { ...to(`/api/decks/${m[1]}/`), id: m[1] };
  }
  if (site === "mtgtop8") {
    if (url.pathname === "/mtgo" && digits("d"))
      return to(`/mtgo?d=${param("d")}`);
    // The event page, where the title comes from.
    if (url.pathname === "/event" && digits("e") && digits("d")) {
      const format = /^[A-Za-z0-9]{1,10}$/.test(param("f") || "")
        ? `&f=${param("f")}`
        : "";
      return to(`/event?e=${param("e")}&d=${param("d")}${format}`);
    }
    return null;
  }
  if (site === "cubecobra") {
    const m = url.pathname.match(
      /^\/cube\/deck\/(?:download\/[a-z]{1,12}\/)?([A-Za-z0-9_-]{1,64})(?:\/(\d{1,3}))?\/?$/,
    );
    if (!m) return null;
    const seat = m[2] ?? (param("seat") || "").match(/^\d{1,3}$/)?.[0] ?? "0";
    return to(`/cube/deck/download/xmage/${m[1]}/${seat}`);
  }
  return null;
}

function createDeck({
  fetch: fetcher = fetch,
  archidekt,
  maxBytes = 8 * 1024 * 1024,
  timeoutMs = 20000,
  ttlMs = 60000,
  perMinute = 40,
  maxInFlight = 12,
} = {}) {
  const limiter = createLimiter(perMinute, 60000);
  const cache = new Map(),
    pending = new Map();
  let cachedBytes = 0;

  async function download({ site, url }) {
    const signal = AbortSignal.timeout(timeoutMs);
    let target = url;
    for (let hop = 0; hop < 4; hop++) {
      const response = await fetcher(target, {
        redirect: "manual",
        signal,
        headers: { "User-Agent": "proxy-mat/2.0", Accept: "*/*" },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = new URL(response.headers.get("location") || "", target);
        if (next.protocol !== "https:" || !SITES[site].includes(next.hostname))
          break;
        // CubeCobra redirects to /404 when the deck does not exist.
        if (next.pathname === "/404")
          throw new ApiError(404, "not_found");
        target = next.href;
        continue;
      }
      if ([400, 401, 404, 410].includes(response.status)) {
        await response.body?.cancel();
        throw new ApiError(404, "not_found");
      }
      if (!response.ok) {
        await response.body?.cancel();
        break;
      }
      const body = await readCapped(response, maxBytes);
      // MTGTop8 answers an empty 200 for a deck that does not exist.
      if (!body.length) throw new ApiError(404, "not_found");
      return {
        body,
        type:
          response.headers.get("content-type") || "application/octet-stream",
      };
    }
    throw new ApiError(502, "source_unavailable");
  }

  function remember(key, value) {
    for (const [k, v] of cache) {
      if (
        v.until > Date.now() &&
        cache.size < 50 &&
        cachedBytes + value.body.length <= 20 * 1024 * 1024
      )
        break;
      cache.delete(k);
      cachedBytes -= v.body.length;
    }
    cache.set(key, { ...value, until: Date.now() + ttlMs });
    cachedBytes += value.body.length;
  }

  async function get(target) {
    const hit = cache.get(target.url);
    if (hit?.until > Date.now()) return hit;
    if (!pending.has(target.url)) {
      if (pending.size >= maxInFlight) throw new ApiError(429, "rate_limited");
      pending.set(
        target.url,
        download(target)
          .then((value) => {
            if (!cache.has(target.url)) remember(target.url, value);
            return value;
          })
          .catch((error) => {
            throw error instanceof ApiError
              ? error
              : new ApiError(502, "source_unavailable");
          })
          .finally(() => pending.delete(target.url)),
      );
    }
    return pending.get(target.url);
  }

  return async function handle(req, res, query) {
    const target = recognize(query.get("url"));
    if (!target) throw new ApiError(400, "unsupported");
    if (!limiter.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    if (target.site === "archidekt" && !archidekt) throw new ApiError(503, "source_unavailable");
    const { body, type } =
      target.site === "archidekt"
        ? { body: Buffer.from(JSON.stringify(await archidekt(target.id))), type: "application/json" }
        : await get(target);
    // Third-party content on our address: opened straight in the browser, it must
    // not become a page or run scripts.
    send(
      res,
      200,
      {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Disposition": "attachment",
      },
      body,
    );
  };
}

module.exports = { createDeck, recognize };
