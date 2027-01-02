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
  sharpness: sharpnessOptions,
  links: linksOptions,
  account: accountOptions,
  cards: cardsOptions,
  usage: usageOptions,
  browse: browseOptions,
  moved, // { from: ["old.example"], to: "https://new.example" }
  offline = true, // false takes the service worker off the browsers that have it
} = {}) {
  const db = openDatabase(dataDir);
  const serveFile = createStatic({
    root,
    dev,
    offline,
    rewrite: { "/sitemap.xml": require("./page-dates.cjs").createPageDates({ root, db }).write },
  });
  // Pages that now live at another address (site/generate.cjs).
  let redirects = {};
  try {
    redirects = JSON.parse(fs.readFileSync(path.join(root, ".moved.json"), "utf8"));
  } catch {}
  // An API module that fails to load must not take the site down with it.
  const optional = (load) => {
    try {
      return load();
    } catch (error) {
      console.error(`API module unavailable (${error.code || error.name})`);
      return null;
    }
  };
  const sharpness = optional(() =>
    require("./sharpness-service.cjs").createSharpness({
      db,
      sharp,
      fetch: fetcher,
      ...sharpnessOptions,
    }),
  );
  const cards = optional(() =>
    require("./cards.cjs").createCards({ dataDir, ...cardsOptions }),
  );
  const archidekt = optional(() =>
    require("./archidekt.cjs").createArchidekt({ fetch: fetcher, ...browseOptions?.line }),
  );
  const browse = optional(() =>
    require("./browse.cjs").createBrowse({
      archidekt,
      dataDir,
      cardNamed: (name) => cards?.cardNamed(name),
      cardWithId: (id) => cards?.cardWithId(id),
      ...browseOptions,
    }),
  );
  const deck = optional(() =>
    require("./deck.cjs").createDeck({ fetch: fetcher, archidekt: browse?.byLink, ...deckOptions }),
  );
  const account = optional(() =>
    require("./accounts.cjs").createAccounts({ db, fetch: fetcher, ...accountOptions }),
  );
  const decks = optional(() =>
    require("./decks.cjs").createDecks({ db, ...accountOptions?.decks }),
  );
  const links = optional(() =>
    require("./links.cjs").createLinks({
      db,
      live: decks?.live,
      ...linksOptions,
    }),
  );
  // Statistics, in a database of their own.
  const usage = optional(() =>
    require("./usage.cjs").createUsage({
      root,
      dataDir,
      fetch: fetcher,
      // The owner's own visits would only blur the numbers.
      ignores: (req) => !!account?.uncounted(req),
      ...usageOptions,
    }),
  );
  const stats = optional(() =>
    usage &&
    require("./stats.cjs").createStats({
      db,
      usage: usage.db,
      root,
      dataDir,
      owner: accountOptions?.owner,
      now: usageOptions?.now,
    }),
  );
  const daily = setInterval(() => {
    optional(() => links?.purge());
    optional(() => account?.purge());
  }, 86400000);
  daily.unref();

  async function accountRoutes(req, res, rest, url, only, ready) {
    const accounts = ready(account);
    if (rest === "/sign-in") {
      only("GET");
      return accounts.signIn(req, res, url.searchParams);
    }
    if (rest === "/callback") {
      only("GET");
      return accounts.callback(req, res, url.searchParams);
    }
    // Not even sibling subdomains may touch an account.
    const from = req.headers["sec-fetch-site"];
    if (from && from !== "same-origin" && from !== "none")
      throw new ApiError(403, "unsupported");
    if (rest === "") {
      only("GET", "DELETE");
      return req.method === "GET" 
        ? accounts.read(req, res)
        : accounts.remove(req, res);
    }
    if (rest === "/sign-out") {
      only("POST");
      return accounts.signOut(req, res);
    }
    const user = accounts.authenticate(req);
    if (/^\/stats(\.csv|\/card|\/accounts(\.csv)?)?$/.test(rest)) {
      only("GET");
      // To anyone else the numbers do not exist.
      if (!accounts.isOwner(user)) throw new ApiError(404, "not_found");
      const { report, card, table, people, peopleTable } = ready(stats);
      const action = {
        "/stats": report,
        "/stats/card": card,
        "/stats.csv": table,
        "/stats/accounts": people,
        "/stats/accounts.csv": peopleTable,
      }[rest];
      return action(req, res, url.searchParams);
    }
    if (rest === "/decks") {
      only("GET");
      return ready(decks).list(req, res, user, url.searchParams);
    }
    if (rest === "/links") {
      only("POST");
      return ready(decks).createLink(req, res, user);
    }
    if (rest.startsWith("/decks/")) {
      only("GET", "PUT", "DELETE");
      const { read, write, remove } = ready(decks);
      const action = { GET: read, PUT: write, DELETE: remove }[req.method];
      return action(
        req,
        res,
        user,
        rest.slice("/decks/".length),
        url.searchParams,
      );
    }
    throw new ApiError(404, "not_found");
  }

  async function api(req, res, url) {
    const path = url.pathname;
    const only = (...methods) => {
      if (!methods.includes(req.method))
        throw new ApiError(405, "unsupported");
    };
    const ready = (handler) => {
      if (!handler) throw new ApiError(503, "source_unavailable");
      return handler;
    };
    // Another site must not use the visitor's browser to write here.
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers["sec-fetch-site"] === "cross-site"
    )
      throw new ApiError(403, "unsupported");
    if (path === "/api/account" || path.startsWith("/api/account/"))
      return accountRoutes(req, res, path.slice("/api/account".length), url, only, ready);
    if (path === "/api/health") {
      only("GET", "HEAD");
      return sendJson(res, 200, { ok: true });
    }
    if (path === "/api/deck") {
      only("GET");
      return ready(deck)(req, res, url.searchParams);
    }
    if (path === "/api/decks") {
      only("GET");
      return ready(browse).list(req, res, url.searchParams);
    }
    if (path.startsWith("/api/decks/")) {
      only("GET");
      const [id, part] = path.slice("/api/decks/".length).split("/", 2);
      if (part === "similar") return ready(browse).similar(req, res, id);
      return ready(browse).open(req, res, path.slice("/api/decks/".length));
    }
    if (path === "/api/sharpness") {
      only("POST");
      return ready(sharpness)(req, res);
    }
    if (path === "/api/cards/collection") {
      only("POST");
      return ready(cards).collection(req, res);
    }
    if (path === "/api/cards/facts") {
      only("POST");
      return ready(cards).facts(req, res);
    }
    if (path === "/api/cards/printings") {
      only("POST");
      return ready(cards).printings(req, res);
    }
    if (path === "/api/cards/named") {
      only("GET");
      return ready(cards).named(req, res, url.searchParams);
    }
    if (path === "/api/cards/search") {
      only("GET");
      return ready(cards).search(req, res, url.searchParams);
    }
    if (path === "/api/usage") {
      only("POST", "DELETE");
      return ready(usage)[req.method === "POST" ? "receive" : "forget"](req, res);
    }
    if (path === "/api/links") {
      only("POST");
      return ready(links).create(req, res);
    }
    if (path.startsWith("/api/links/")) {
      only("GET", "HEAD");
      return ready(links).open(req, res, path.slice("/api/links/".length));
    }
    throw new ApiError(404, "not_found");
  }

  const server = http.createServer(async (req, res) => {
    try {
      // No new URL() on the raw target: it would resolve ".." and read "//x" as a host.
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
      // The site moved: an old address leads to the same page at the new one.
      if (moved?.to && moved.from?.includes(req.headers.host)) {
        res.writeHead(301, {
          Location: moved.to + req.url,
          "Cache-Control": "public, max-age=3600",
        });
        return res.end();
      }
      if (Object.hasOwn(redirects, pathname)) {
        res.writeHead(301, {
          Location: redirects[pathname],
          "Cache-Control": "public, max-age=3600",
        });
        return res.end();
      }
      // The page of numbers is a hidden file. Without the owner's session this address
      // goes on like any other that does not exist.
      if (pathname === "/stats" && account?.ownerAsks(req) && stats)
        return stats.page(req, res);
      await serveFile(req, res, pathname);
      usage?.arrival(req, pathname);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      // Nothing from the request goes to the log: no address, body or IP.
      if (!(error instanceof ApiError))
        console.error(`internal error (${error.code || error.name})`);
      const known = error instanceof ApiError;
      sendJson(
        res,
        known ? error.status : 500,
        { error: known ? error.code : "source_unavailable" },
        // A body refused halfway: close the connection after answering.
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
      sharpness?.stop();
      cards?.stop();
      archidekt?.stop();
      browse?.stop();
      const force = setTimeout(() => server.closeAllConnections(), 5000);
      server.close(() => {
        clearTimeout(force);
        try {
          usage?.close();
        } catch {}
        try {
          db?.close();
        } catch {}
        resolve();
      });
      server.closeIdleConnections();
    });

  return { server, close, sharpness, cards, db, usage, browse };
}

module.exports = { createApp };
