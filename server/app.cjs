"use strict";
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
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
  conta: contaOptions,
  cartas: cartasOptions,
  uso: usoOptions,
  mudou, // { de: "endereco.antigo", para: "https://endereco.novo" }
} = {}) {
  const serveFile = createStatic({ root, dev });
  const db = openDatabase(dataDir);
  // Páginas que passaram a morar em outra (site/generate.cjs).
  let mudaram = {};
  try {
    mudaram = JSON.parse(fs.readFileSync(path.join(root, ".mudaram.json"), "utf8"));
  } catch {}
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
    require("./sharpness-service.cjs").createNitidez({
      db,
      sharp,
      fetch: fetcher,
      ...nitidezOptions,
    }),
  );
  const cartas = optional(() =>
    require("./cards.cjs").createCartas({ dataDir, ...cartasOptions }),
  );
  const conta = optional(() =>
    require("./accounts.cjs").createConta({ db, fetch: fetcher, ...contaOptions }),
  );
  const decks = optional(() =>
    require("./decks.cjs").createDecks({ db, ...contaOptions?.decks }),
  );
  const links = optional(() =>
    require("./links.cjs").createLinks({
      db,
      vivo: decks?.vivo,
      ...linksOptions,
    }),
  );
  // As estatísticas, num banco só delas.
  const uso = optional(() =>
    require("./usage.cjs").createUso({ root, dataDir, fetch: fetcher, ...usoOptions }),
  );
  const daily = setInterval(() => {
    optional(() => links?.purge());
    optional(() => conta?.purge());
  }, 86400000);
  daily.unref();

  async function daConta(req, res, rest, url, only, ready) {
    const eu = ready(conta);
    if (rest === "/entrar") {
      only("GET");
      return eu.entrar(req, res, url.searchParams);
    }
    if (rest === "/volta") {
      only("GET");
      return eu.volta(req, res, url.searchParams);
    }
    // Nem os endereços irmãos (outro subdomínio) mexem na conta.
    const from = req.headers["sec-fetch-site"];
    if (from && from !== "same-origin" && from !== "none")
      throw new ApiError(403, "nao_suportado");
    if (rest === "") {
      only("GET", "DELETE");
      return req.method === "GET" ? eu.ver(req, res) : eu.apagar(req, res);
    }
    if (rest === "/sair") {
      only("POST");
      return eu.sair(req, res);
    }
    const quem = eu.exigir(req);
    if (rest === "/decks") {
      only("GET");
      return ready(decks).listar(req, res, quem, url.searchParams);
    }
    if (rest === "/links") {
      only("POST");
      return ready(decks).criarLink(req, res, quem);
    }
    if (rest.startsWith("/decks/")) {
      only("GET", "PUT", "DELETE");
      const { ler, guardar, apagar } = ready(decks);
      const acao = { GET: ler, PUT: guardar, DELETE: apagar }[req.method];
      return acao(
        req,
        res,
        quem,
        rest.slice("/decks/".length),
        url.searchParams,
      );
    }
    throw new ApiError(404, "nao_encontrado");
  }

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
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers["sec-fetch-site"] === "cross-site"
    )
      throw new ApiError(403, "nao_suportado");
    if (path === "/api/conta" || path.startsWith("/api/conta/"))
      return daConta(req, res, path.slice("/api/conta".length), url, only, ready);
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
    if (path === "/api/cartas/colecao") {
      only("POST");
      return ready(cartas).colecao(req, res);
    }
    if (path === "/api/cartas/edicoes") {
      only("POST");
      return ready(cartas).edicoes(req, res);
    }
    if (path === "/api/cartas/nome") {
      only("GET");
      return ready(cartas).nome(req, res, url.searchParams);
    }
    if (path === "/api/usage") {
      only("POST", "DELETE");
      return ready(uso)[req.method === "POST" ? "receber" : "esquecer"](req, res);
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
      // O site mudou de endereço: o antigo leva à mesma página no novo.
      if (mudou?.de && mudou.para && req.headers.host === mudou.de) {
        res.writeHead(301, {
          Location: mudou.para + req.url,
          "Cache-Control": "public, max-age=3600",
        });
        return res.end();
      }
      if (Object.hasOwn(mudaram, pathname)) {
        res.writeHead(301, {
          Location: mudaram[pathname],
          "Cache-Control": "public, max-age=3600",
        });
        return res.end();
      }
      await serveFile(req, res, pathname);
      uso?.chegada(req, pathname);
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
      cartas?.stop();
      const force = setTimeout(() => server.closeAllConnections(), 5000);
      server.close(() => {
        clearTimeout(force);
        try {
          uso?.close();
        } catch {}
        try {
          db?.close();
        } catch {}
        resolve();
      });
      server.closeIdleConnections();
    });

  return { server, close, nitidez, cartas, db, uso };
}

module.exports = { createApp };
