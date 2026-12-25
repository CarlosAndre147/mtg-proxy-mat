/* Arquivos do site. Sem listagem de pasta e sem sair da raiz. */
"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path");
const { createHash } = require("node:crypto");
const { SECURITY, send } = require("./http.cjs");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".gz": "application/gzip",
};
// Nome com o hash do conteúdo, posto pelo build: nunca muda.
const HASHED = /\.[0-9a-f]{10}\.[a-z0-9]+$/;

function createStatic({ root, dev = false }) {
  const base = path.resolve(root);
  const etags = new Map();

  function resolve(pathname) {
    let name;
    try {
      name = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (name === "/") name = "/index.html";
    if (/[\0\\:]/.test(name)) return null;
    const parts = name.split("/");
    // Nada de "..", arquivo oculto ou pacote instalado.
    if (parts.some((p) => p.startsWith(".") || p === "node_modules"))
      return null;
    const file = path.join(base, ...parts);
    return file.startsWith(base + path.sep) ? file : null;
  }

  async function read(file) {
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) return null;
      return { data: await fs.readFile(file), stat };
    } catch {
      return null;
    }
  }

  function etag(file, { data, stat }) {
    const key = `${stat.size}-${stat.mtimeMs}`;
    let entry = etags.get(file);
    if (entry?.key !== key)
      etags.set(
        file,
        (entry = {
          key,
          tag: createHash("sha1").update(data).digest("base64url"),
        }),
      );
    return `"${entry.tag}"`;
  }

  return async function handle(req, res, pathname) {
    const file = resolve(pathname);
    const gzip =
      !dev && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    const packed = file && gzip ? await read(`${file}.gz`) : null;
    const found = file && (packed || (await read(file)));
    if (!found)
      return send(
        res,
        404,
        { "Content-Type": "text/plain; charset=utf-8" },
        Buffer.from("Not found"),
      );
    const headers = {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      "Cache-Control": dev
        ? "no-store"
        : HASHED.test(file)
          ? "public, max-age=31536000, immutable"
          : "public, max-age=0, must-revalidate",
      ...(dev ? {} : { Vary: "Accept-Encoding" }),
      ...(packed ? { "Content-Encoding": "gzip" } : {}),
    };
    if (!dev) {
      headers.ETag = etag(packed ? `${file}.gz` : file, found);
      const wanted = String(req.headers["if-none-match"] || "")
        .split(",")
        .map((v) => v.trim().replace(/^W\//, ""));
      if (wanted.includes(headers.ETag) || wanted.includes("*")) {
        res.writeHead(304, { ...SECURITY, ...headers });
        return res.end();
      }
    }
    send(res, 200, headers, found.data);
  };
}

module.exports = { createStatic };
