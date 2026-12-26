"use strict";
const http = require("node:http");
const { ApiError, sendJson } = require("./http.cjs");
const { createStatic } = require("./static.cjs");
const { openDatabase } = require("./db.cjs");

function createApp({
  root,
  dataDir,
  dev = false,
  fetch: fetcher,
  sharp,
  deck: deckOptions,
  nitidez: nitidezOptions,
  links: linksOptions,
} = {}) {
  const serveFile = createStatic({ root, dev });
  const db = openDatabase(dataDir);
  // Um módulo da API que não carrega não derruba os arquivos do site.
  const optional = (load) => {
    try {
      return load();
    } catch (error) {
      console.error(`API parcial (${error.code || error.name})`);
      return null;
    }
  };
  const deck = optional(() =>
    require("./deck.cjs").createDeck({ fetch: fetcher, ...deckOptions }),
  );
  const nitidez = optional(() =>
    require("./nitidez.cjs").createNitidez({
      db,
      sharp,
      fetch: fetcher,
      ...nitidezOptions,
    }),
  );
  const links = optional(() =>
    require("./links.cjs").createLinks({ db, ...linksOptions }),
  );
  const daily = setInterval(() => optional(() => links?.purge()), 86400000);
  daily.unref();

  async function api(req, res, url) {
    const path = url.pathname;
    const only = (...methods) => {
      if (!methods.includes(req.method))
        throw new ApiError(405, "nao_suportado");
    };
    const ready = (handler) => {
      if (!handler) throw new ApiError(503, "origem_indisponivel");
      return handler;
    };
    // Outro site não usa o navegador do visitante para gravar aqui.
    if (req.method === "POST" && req.headers["sec-fetch-site"] === "cross-site")
      throw new ApiError(403, "nao_suportado");
    if (path === "/api/saude") {
      only("GET", "HEAD");
      return sendJson(res, 200, { ok: true });
    }
    if (path === "/api/deck") {
      only("GET");
      return ready(deck)(req, res, url.searchParams);
    }
    if (path === "/api/nitidez") {
      only("POST");
      return ready(nitidez)(req, res);
    }
    if (path === "/api/links") {
      only("POST");
      return ready(links).create(req, res);
    }
    if (path.startsWith("/api/links/")) {
      only("GET", "HEAD");
      return ready(links).open(req, res, path.slice("/api/links/".length));
    }
    throw new ApiError(404, "nao_encontrado");
  }

  const server = http.createServer(async (req, res) => {
    try {
      // Sem new URL() sobre o alvo cru: ele resolveria "..", e "//x" viraria host.
      const cut = req.url.indexOf("?");
      const pathname = cut === -1 ? req.url : req.url.slice(0, cut);
      if (pathname.startsWith("/api/"))
        return await api(req, res, {
          pathname,
          searchParams: new URLSearchParams(
            cut === -1 ? "" : req.url.slice(cut),
          ),
        });
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" });
        return res.end();
      }
      await serveFile(req, res, pathname);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      // Nada do pedido vai para o log: nem endereço, nem corpo, nem IP.
      if (!(error instanceof ApiError))
        console.error(`erro interno (${error.code || error.name})`);
      const known = error instanceof ApiError;
      sendJson(
        res,
        known ? error.status : 500,
        { erro: known ? error.erro : "origem_indisponivel" },
        // Corpo recusado pela metade: fecha a conexão depois de responder.
        req.complete ? {} : { Connection: "close" },
      );
      req.resume();
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;

  const close = () =>
    new Promise((resolve) => {
      clearInterval(daily);
      nitidez?.stop();
      const force = setTimeout(() => server.closeAllConnections(), 5000);
      server.close(() => {
        clearTimeout(force);
        try {
          db?.close();
        } catch {}
        resolve();
      });
      server.closeIdleConnections();
    });

  return { server, close, nitidez, db };
}

module.exports = { createApp };
