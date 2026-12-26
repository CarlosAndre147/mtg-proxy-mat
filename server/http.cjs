/* Respostas, corpo com limite e limite por IP, comuns às rotas da API. */
"use strict";

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

class ApiError extends Error {
  constructor(status, erro) {
    super(erro);
    this.status = status;
    this.code = erro;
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

async function readBytes(req, limit) {
  if (Number(req.headers["content-length"]) > limit)
    throw new ApiError(413, "rate_limited");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ApiError(413, "rate_limited");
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

// O contêiner não publica porta: quem chega é o túnel, que preenche o cabeçalho.
const clientIp = (req) =>
  String(
    req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "?",
  ).slice(0, 64);

// Janela fixa em memória. take() devolve quanto do pedido ainda cabe.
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
  readBytes,
  readBody,
  readJson,
  clientIp,
  createLimiter,
};
