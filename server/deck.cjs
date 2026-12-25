/* GET /api/deck: reconhece o endereço, tira só o identificador e monta a URL.
 * O endereço recebido nunca é buscado. */
"use strict";
const { ApiError, send, clientIp, createLimiter } = require("./http.cjs");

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
    return m && to(`/api/decks/${m[1]}/`);
  }
  if (site === "mtgtop8") {
    if (url.pathname === "/mtgo" && digits("d"))
      return to(`/mtgo?d=${param("d")}`);
    // A página do evento, de onde sai o título.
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

async function readCapped(response, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body || []) {
    size += chunk.length;
    if (size > limit) throw new ApiError(502, "origem_indisponivel");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function createDeck({
  fetch: fetcher = fetch,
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
        headers: { "User-Agent": "proxy-table/1.0", Accept: "*/*" },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = new URL(response.headers.get("location") || "", target);
        if (next.protocol !== "https:" || !SITES[site].includes(next.hostname))
          break;
        // O CubeCobra responde 302 para /404 quando o deck não existe.
        if (next.pathname === "/404")
          throw new ApiError(404, "nao_encontrado");
        target = next.href;
        continue;
      }
      if ([400, 401, 404, 410].includes(response.status)) {
        await response.body?.cancel();
        throw new ApiError(404, "nao_encontrado");
      }
      if (!response.ok) {
        await response.body?.cancel();
        break;
      }
      const body = await readCapped(response, maxBytes);
      // O MTGTop8 responde 200 vazio para um deck que não existe.
      if (!body.length) throw new ApiError(404, "nao_encontrado");
      return {
        body,
        type:
          response.headers.get("content-type") || "application/octet-stream",
      };
    }
    throw new ApiError(502, "origem_indisponivel");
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
      if (pending.size >= maxInFlight) throw new ApiError(429, "limite");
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
              : new ApiError(502, "origem_indisponivel");
          })
          .finally(() => pending.delete(target.url)),
      );
    }
    return pending.get(target.url);
  }

  return async function handle(req, res, query) {
    const target = recognize(query.get("url"));
    if (!target) throw new ApiError(400, "nao_suportado");
    if (!limiter.take(clientIp(req))) throw new ApiError(429, "limite");
    const { body, type } = await get(target);
    // É conteúdo de terceiros no nosso endereço: aberto direto no navegador, não
    // pode virar página nem rodar script.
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
