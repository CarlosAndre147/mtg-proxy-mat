/* The files of the site. No directory listing, and nothing outside the root. */
"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path");
const { createHash } = require("node:crypto"),
  { gzipSync } = require("node:zlib");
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
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".gz": "application/gzip",
  ".xml": "application/xml; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};
// The build puts the hash of the content in the name, so these never change.
const HASHED = /\.[0-9a-f]{10}\.[a-z0-9]+$|[\\/]covers[\\/][0-9a-f-]{36}\.webp$/;

// The service worker (src/offline). Nobody but its browser may keep it: the day it has to
// go, the next page anyone opens brings what takes it away.
const WORKER = "/sw.js",
  REMOVAL = "/sw-off.js";

// `rewrite` has, by address, what is done to a file of text before it is sent.
function createStatic({ root, dev = false, offline = true, rewrite = {} }) {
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
    // No "..", hidden file or installed package.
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

  // Each page has a single address, such as /guide. Asked for Markdown, the same
  // address answers in Markdown when there is a version in it.
  async function page(pathname, accept) {
    const name = pathname === "/" ? "/index" : pathname;
    const names = /\btext\/markdown\b/.test(accept || "") ? [".md", ".html"] : [".html"];
    for (const ext of names) {
      const file = resolve(name + ext);
      if (file && (await fs.stat(file).catch(() => null))?.isFile()) return file;
    }
    return null;
  }

  return async function handle(req, res, pathname) {
    const isWorker = pathname === WORKER;
    if (isWorker && !offline) pathname = REMOVAL;
    const clean = pathname
      .replace(/\/(?:index)?\.html$|\/index$/, "/")
      .replace(/\.html$/, "")
      .replace(/(?!^)\/+$/, "");
    if (!dev && clean !== pathname && (await page(clean))) {
      res.writeHead(301, { ...SECURITY, Location: clean });
      return res.end();
    }
    const isPage = !path.posix.extname(pathname);
    const file =
      (isPage && (await page(pathname, req.headers.accept))) || resolve(pathname);
    const gzip =
      !dev && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    const change = Object.hasOwn(rewrite, pathname) && rewrite[pathname];
    let packed = file && gzip && !change ? await read(`${file}.gz`) : null;
    const found = file && (packed || (await read(file)));
    if (found && change) {
      found.data = Buffer.from(change(found.data.toString("utf8")));
      if (gzip) (packed = found).data = gzipSync(found.data);
    }
    if (!found) {
      const lang = /^\/([a-z]{2})\//.exec(pathname)?.[1];
      const missing =
        isPage &&
        ((lang && (await read(path.join(base, lang, "404.html")))) ||
          (await read(path.join(base, "404.html"))));
      return send(
        res,
        404,
        {
          "Content-Type": missing ? TYPES[".html"] : "text/plain; charset=utf-8",
        },
        missing ? missing.data : Buffer.from("Not found"),
      );
    }
    const headers = {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      "Cache-Control": dev || isWorker
        ? "no-store"
        : HASHED.test(file)
          ? "public, max-age=31536000, immutable"
          : "public, max-age=0, must-revalidate",
      ...(dev ? {} : { Vary: isPage ? "Accept-Encoding, Accept" : "Accept-Encoding" }),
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
