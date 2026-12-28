/* Answers, bodies with a size limit and per-IP limits, shared by the API routes. */
"use strict";
const { gunzipSync } = require("node:zlib");

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function send(res, status, headers, body) {
  res.writeHead(status, {
    ...SECURITY,
    ...headers,
    "Content-Length": body.length,
  });
  res.end(res.req.method === "HEAD" ? undefined : body);
}

function sendJson(res, status, value, headers = {}) {
  send(
    res,
    status,
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
    Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
  );
}

// A JSON body kept gzipped: sent as it is, or unpacked for who does not take gzip.
function sendPacked(req, res, packed, headers = {}) {
  const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  send(
    res,
    200,
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Accept-Encoding",
      ...headers,
      ...(gzip ? { "Content-Encoding": "gzip" } : {}),
    },
    gzip ? packed : gunzipSync(packed),
  );
}

async function readBytes(req, limit) {
  if (Number(req.headers["content-length"]) > limit)
    throw new ApiError(413, "too_large");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ApiError(413, "too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const readBody = async (req, limit) =>
  (await readBytes(req, limit)).toString("utf8");

async function readJson(req, limit) {
  const text = await readBody(req, limit);
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "unsupported");
  }
}

// The body of an answer from another site.
async function readCapped(response, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body || []) {
    size += chunk.length;
    if (size > limit) throw new ApiError(502, "source_unavailable");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// The container publishes no port: requests come through the tunnel, which sets the header.
const clientIp = (req) =>
  String(
    req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "?",
  ).slice(0, 64);

// A fixed window in memory. take() returns how much of the request still fits.
function createLimiter(max, windowMs, now = Date.now) {
  const seen = new Map();
  return {
    take(key, amount = 1) {
      const time = now();
      let entry = seen.get(key);
      if (!entry || entry.until <= time) {
        if (seen.size >= 10000) {
          for (const [k, v] of seen) if (v.until <= time) seen.delete(k);
          if (seen.size >= 10000) seen.delete(seen.keys().next().value);
        }
        seen.set(key, (entry = { used: 0, until: time + windowMs }));
      }
      const granted = Math.max(0, Math.min(amount, max - entry.used));
      entry.used += granted;
      return granted;
    },
  };
}

module.exports = {
  SECURITY,
  ApiError,
  send,
  sendJson,
  sendPacked,
  readBytes,
  readBody,
  readJson,
  readCapped,
  clientIp,
  createLimiter,
};
