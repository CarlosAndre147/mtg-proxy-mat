/* /api/usage: what people do on the site, as counts. Why each thing is collected
   is in docs/usage-statistics.md.
   Whoever has not answered the notice only adds to `counts`, with no identifier.
   Whoever accepted also leaves the visit in `events`, for 90 days. Cards never go there.
   Nothing here keeps an IP, a User-Agent, typed text, a name or a deck address. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { gzipSync, gunzipSync } = require("node:zlib");
const { ApiError, readJson, clientIp, createLimiter } = require("./http.cjs");

const DAY = 86400000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const startOf = (day) => Date.parse(`${day}T00:00:00Z`);

// A file of its own: if it fills up or breaks, accounts and decks do not notice.
function openUsage(dir, { maxDbPages = 65536, readOnly = false } = {}) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(path.join(dir, "usage.db"), { readOnly, timeout: 5000 });
    if (readOnly) return db;
    db.exec(`
      PRAGMA auto_vacuum = INCREMENTAL;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA max_page_count = ${maxDbPages};
      -- Kept forever: how many times each thing happened on each day (UTC).
      CREATE TABLE IF NOT EXISTS counts (
        day TEXT NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL,
        n INTEGER NOT NULL, total REAL NOT NULL, PRIMARY KEY (name, day, key)
      ) WITHOUT ROWID;
      -- By month, so that a quiet day does not show anybody's list.
      CREATE TABLE IF NOT EXISTS cards (
        month TEXT NOT NULL, card TEXT NOT NULL, set_code TEXT NOT NULL,
        decks INTEGER NOT NULL, copies INTEGER NOT NULL, commander INTEGER NOT NULL,
        PRIMARY KEY (month, card, set_code)
      ) WITHOUT ROWID;
      -- The cards that a game worked on, by month too: in how many games and how many times.
      CREATE TABLE IF NOT EXISTS plays (
        month TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL,
        games INTEGER NOT NULL, times INTEGER NOT NULL, PRIMARY KEY (month, card, what)
      ) WITHOUT ROWID;
      -- Only from whoever accepted, and only for 90 days.
      CREATE TABLE IF NOT EXISTS events (
        at INTEGER NOT NULL, visitor TEXT NOT NULL, visit TEXT NOT NULL,
        name TEXT NOT NULL, data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_at ON events (at);
      CREATE INDEX IF NOT EXISTS events_visitor ON events (visitor, at);
      CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value BLOB, at INTEGER NOT NULL);
    `);
    return db;
  } catch (error) {
    console.error(`usage statistics unavailable (${error.code || error.name})`);
    return null;
  }
}

/* ---- What may arrive ---- */

const oneOf =
  (...values) =>
  (v) =>
    values.includes(v);
const number = (min, max) => (v) => typeof v === "number" && v >= min && v <= max;
const integer = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const flag = oneOf(true, false);
// Site addresses and campaign tags have no list: they are accepted by their shape,
// with a ceiling of different values per day (OPEN_PER_DAY).
const DOMAIN = /^(?=.{4,60}$)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const domain = (v) => typeof v === "string" && DOMAIN.test(v);
const tag = (v) => typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v);
const OPEN = new Set(["arrival.source", "arrival.language", "campaign.source", "campaign.medium", "campaign.name"]);
const OPEN_PER_DAY = 200;

const SOURCES = ["archidekt", "mtgtop8", "cubecobra", "moxfield", "other", "list", "precon", "link", "file"];
const REASONS = ["not_found", "unavailable", "rate_limited", "offline", "empty", "url", "unreadable", "moxfield", "other"];
const TYPES = ["creature", "planeswalker", "battle", "artifact", "enchantment", "instant", "sorcery", "land"];
const TOOLS = [
  "library", "share", "link_copied", "link_sent", "copy_downloaded", "file_downloaded",
  "changed_only", "test_sheet", "download_again", "history", "history_update", "history_restore", "history_undo",
  "sheets", "card_opened", "edition_swap", "sharpness_undone", "translation", "text_edited", "single_card",
  "card_added", "card_removed", "set_change", "undo", "theme", "language", "help", "price",
  "sign_in", "sign_out", "account_delete", "precon_filter", "deck_search", "deck_opened", "a4_or_a3", "panel_closed", "changed_ignored",
  "play", "art", "art_saved", "commander_set", "card_search", "pick", "pick_out", "pick_only", "translate_again",
  "versions", "precon_check",
];
/* ---- A game ---- */
const WAYS = ["alone", "horde", "race"];
const LEVELS = ["easy", "normal", "hard", "original", "other"]; // of the horde
const GHOSTS = ["none", "easy", "normal", "hard"];
const FORMATS = ["commander", "brawl", "oathbreaker", "pauper", "constructed", "limited"];
const REACHED = [1, 2, 3, 5, 7, 10, 15, 20, 30]; // the turns that are told
const ENDS = ["won", "lost", "gave_up"];
// What came of each thing that the cards asked for: done by the table alone, after a choice, after a
// yes, as a spell or ability of the person, refused, left to the person, undone right after.
const WORK = ["alone", "chosen", "yes", "cast", "no", "hand", "undone"];
const PLAYED = ["done", "no", "hand", "undone"]; // the same by card, with the first four together
const GAME_TOOLS = [
  "roll", "token", "copy", "counters", "proliferate", "double", "size", "words", "flip", "face_down", "attach", "mana", "life",
  "commander_damage", "commander_tax", "player_counters", "library_order", "mill", "sideboard", "mulligan", "give_up", "undo", "redo", "log",
];
const VIEW_BY = ["deck", "type", "cost", "color", "rarity"];
const VIEW_SORT = ["deck", "name", "cost", "type", "color", "rarity", "quantity"];
const ERRORS = [
  "Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "AbortError",
  "TimeoutError", "NetworkError", "QuotaExceededError", "NotAllowedError", "InvalidStateError",
  "SecurityError", "DataCloneError", "EncodingError", "other",
];
const COLORS = /^W?U?B?R?G?$/;

// Which range a number falls in: the key is the upper bound, "+" is above all of them.
const bucket = (v, limits) => String(limits.find((l) => v <= l) ?? "+");
const CARD_COUNTS = [20, 40, 60, 75, 100, 200, 400];
const VITALS = {
  lcp: [500, 1000, 1500, 2000, 2500, 3000, 4000, 6000],
  inp: [50, 100, 150, 200, 300, 500, 1000],
  cls: [0.01, 0.05, 0.1, 0.15, 0.25, 0.5],
};
const yesNo = (v) => (v ? "yes" : "no");

/* Each event: the fields it takes ("?" marks the optional ones) and what it adds up.
   `anonymous` never goes into `events`, even after a yes; `consent` only counts with one. */
const EVENTS = {
  page: {
    fields: (c) => ({ p: (v) => typeof v === "string" && c.pages.has(v) }),
    add(d, c, bump) {
      const { p, lang } = c.pages.get(d.p);
      bump("page.view", p);
      bump("page.language", lang);
    },
  },
  table: { fields: () => ({}), add: (d, c, bump) => bump("page.view", "#table") },
  import: {
    fields: (c) => ({
      from: oneOf(...SOURCES),
      "precon?": (v) => c.precons.has(v),
      cards: integer(0, 100000),
    }),
    add(d, c, bump) {
      bump("import.source", d.from);
      bump("import.size", bucket(d.cards, CARD_COUNTS), 1, d.cards);
      if (d.precon) bump("import.precon", d.precon);
    },
  },
  import_failed: {
    fields: () => ({ from: oneOf(...SOURCES), reason: oneOf(...REASONS) }),
    add: (d, c, bump) => bump("import.failure", `${d.from}:${d.reason}`),
  },
  search: {
    fields: () => ({ where: oneOf("home", "precons", "decks") }),
    add: (d, c, bump) => bump("search.empty", d.where),
  },
  pdf: {
    fields: () => ({
      preview: flag,
      scope: oneOf("all", "changed"),
      paper: oneOf("a4", "a3"),
      size: oneOf("card", "sleeve"),
      lines: flag,
      tokens: flag,
      lands: oneOf("all", "no-basic", "none"),
      dfc: oneOf("none", "both", "front"),
      sheets: integer(1, 5000),
      decks: integer(1, 1000),
      cards: integer(1, 100000),
      sharper: integer(0, 100000),
      took: integer(0, 3600000),
      since: integer(0, 86400),
    }),
    add(d, c, bump) {
      bump("pdf.total", d.preview ? "preview" : d.scope === "changed" ? "changed" : "downloaded");
      bump("pdf.took", bucket(d.took / 1000, [2, 5, 10, 20, 40, 80, 160]), 1, d.took);
      if (d.preview) return;
      bump("pdf.paper", d.paper);
      bump("pdf.size", d.size);
      bump("pdf.lines", yesNo(d.lines));
      bump("pdf.tokens", yesNo(d.tokens));
      bump("pdf.lands", d.lands);
      bump("pdf.dfc", d.dfc);
      bump("pdf.sheets", bucket(d.sheets, [1, 3, 6, 12, 25, 50, 100]), 1, d.sheets);
      bump("pdf.decks", bucket(d.decks, [1, 2, 3, 4, 6, 10]), 1, d.decks);
      bump("pdf.cards", bucket(d.cards, CARD_COUNTS), 1, d.cards);
      bump("pdf.sharper", yesNo(d.sharper), 1, d.sharper);
      bump("pdf.since", bucket(d.since / 60, [1, 2, 5, 10, 20, 40, 80]), 1, d.since);
      bump("pdf.country", c.country);
      bump("pdf.device", c.family.device);
      bump("pdf.hour", new Date(c.now).toISOString().slice(11, 13));
    },
  },
  pdf_end: {
    fields: () => ({
      how: oneOf("cancel", "failed", "left"),
      at: oneOf("prepare", "sheets", "save", "network", "pending", "window", "other"),
    }),
    add: (d, c, bump) => bump("pdf.stopped", `${d.how}:${d.at}`),
  },
  // The outline of a printed deck, without its cards and without saying whose it is.
  deck: {
    anonymous: true,
    fields: (c) => ({
      "precon?": (v) => c.precons.has(v),
      from: oneOf(...SOURCES, "single"),
      cards: integer(1, 100000),
      colors: (v) => typeof v === "string" && COLORS.test(v),
      cost: number(0, 20),
      commander: flag,
      types: (v) =>
        Array.isArray(v) && v.length === TYPES.length && v.every(integer(0, 100000)),
    }),
    add(d, c, bump) {
      bump("print.source", d.from);
      bump("print.size", bucket(d.cards, CARD_COUNTS), 1, d.cards);
      bump("print.colors", d.colors || "C");
      bump("print.cost", bucket(d.cost, [1, 1.5, 2, 2.5, 3, 3.5, 4, 5]), 1, d.cost);
      bump("print.commander", yesNo(d.commander));
      d.types.forEach((n, i) => n && bump("print.type", TYPES[i], 1, n));
      if (d.precon) bump("print.precon", d.precon);
    },
  },
  tool: {
    fields: () => ({ name: oneOf(...TOOLS) }),
    add: (d, c, bump) => bump("tool", d.name),
  },
  // How the cards of the table are laid out, when somebody changes it.
  view: {
    fields: () => ({ "by?": oneOf(...VIEW_BY), "sort?": oneOf(...VIEW_SORT) }),
    add(d, c, bump) {
      if (d.by) bump("table.by", d.by);
      if (d.sort) bump("table.sort", d.sort);
    },
  },
  // A game that begins.
  game: {
    fields: (c) => ({
      how: oneOf("new", "again"),
      way: oneOf(...WAYS),
      "level?": oneOf(...LEVELS),
      "foes?": integer(1, 9),
      ghost: oneOf(...GHOSTS),
      format: oneOf(...FORMATS),
      help: oneOf("on", "ask", "off"),
      guest: flag,
      from: oneOf(...SOURCES, "single"),
      "precon?": (v) => c.precons.has(v),
    }),
    add(d, c, bump) {
      bump("game.way", d.way);
      bump("game.start", d.how);
      if (d.level) bump("game.level", d.level);
      if (d.foes) bump("game.foes", String(d.foes));
      bump("game.ghost", d.ghost);
      bump("game.format", d.format);
      bump("game.help", d.help);
      bump("game.deck", d.guest ? "only_played" : "table");
      bump("game.source", d.from);
      if (d.precon) bump("game.precon", d.precon);
      bump("game.country", c.country);
      bump("game.device", c.family.device);
      bump("game.hour", new Date(c.now).toISOString().slice(11, 13));
    },
  },
  game_back: {
    fields: () => ({ way: oneOf(...WAYS) }),
    add: (d, c, bump) => bump("game.back", d.way),
  },
  game_turn: {
    anonymous: true,
    fields: () => ({ way: oneOf(...WAYS), turn: oneOf(...REACHED) }),
    add: (d, c, bump) => bump("game.turn", `${d.way}:${d.turn}`),
  },
  game_end: {
    fields: () => ({
      way: oneOf("horde", "race"),
      "level?": oneOf(...LEVELS),
      how: oneOf(...ENDS),
      turn: integer(0, 999),
    }),
    add(d, c, bump) {
      bump("game.end", `${d.way}:${d.how}`, 1, d.turn);
      if (d.level) bump("game.level_end", `${d.level}:${d.how}`, 1, d.turn);
    },
  },
  // What was added up in a game since the last time it told.
  game_work: {
    anonymous: true,
    fields: () => ({
      way: oneOf(...WAYS),
      seconds: integer(0, 86400),
      turns: integer(0, 999),
      undos: integer(0, 10000),
      work: (v) =>
        !!v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, n]) => WORK.includes(k) && integer(1, 10000)(n)),
    }),
    add(d, c, bump) {
      if (d.seconds) bump("game.minutes", d.way, 1, d.seconds / 60);
      if (d.turns) bump("game.turns", d.way, d.turns);
      if (d.undos) bump("game.undos", d.way, d.undos);
      for (const [what, n] of Object.entries(d.work)) bump("game.work", what, n);
    },
  },
  // Once in each game.
  game_tool: {
    fields: () => ({ name: oneOf(...GAME_TOOLS) }),
    add: (d, c, bump) => bump("game.tool", d.name),
  },
  error: {
    fields: () => ({ type: oneOf(...ERRORS) }),
    add: (d, c, bump) => bump("error", d.type),
  },
  accepted: {
    fields: (c) => ({ p: (v) => typeof v === "string" && c.pages.has(v) }),
    add: (d, c, bump) => bump("notice", "accepted"),
  },
  // From here down, only after a yes.
  environment: {
    consent: true,
    fields: () => ({
      width: oneOf(360, 480, 768, 1024, 1440, 1920, 2560, 9999),
      theme: oneOf("light", "dark"),
      touch: flag,
      days: integer(0, 400),
      "from?": domain,
      "source?": tag,
      "medium?": tag,
      "campaign?": tag,
    }),
    enrich: (d, c) => ({ ...d, country: c.country, ...c.family }),
    add(d, c, bump) {
      bump("visit.width", String(d.width));
      bump("visit.theme", d.theme);
      bump("visit.touch", yesNo(d.touch));
      if (d.source) bump("campaign.source", d.source);
      if (d.medium) bump("campaign.medium", d.medium);
      if (d.campaign) bump("campaign.name", d.campaign);
    },
  },
  vital: {
    consent: true,
    fields: () => ({
      m: oneOf("lcp", "inp", "cls"),
      v: number(0, 120000),
      where: oneOf("app", "page"),
    }),
    add(d, c, bump) {
      const range = bucket(d.v, VITALS[d.m]);
      bump(`vital.${d.m}`, `${d.where}:${c.family.device}:${range}`, 1, d.v);
    },
  },
};

function check(name, data, context) {
  if (!Object.hasOwn(EVENTS, name)) return null;
  const event = EVENTS[name],
    fields = event.fields(context);
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const clean = {};
  for (const [field, accepts] of Object.entries(fields)) {
    const key = field.replace("?", "");
    if (data[key] === undefined && field.endsWith("?")) continue;
    if (!accepts(data[key])) return null;
    clean[key] = data[key];
  }
  // A field nobody asked for drops the whole event.
  if (Object.keys(data).some((k) => !(k in clean))) return null;
  return { event, clean };
}

/* ---- Who it comes from ---- */

const ROBOT = /bot|crawl|spider|slurp|headless|preview|lighthouse|python|curl|wget|monitor|scrap|fetch\/|axios|http-client/i;
// The first pattern that matches gives the name.
const firstMatch = (text, patterns) => patterns.find(([, re]) => re.test(text))?.[0] || "other";
const BROWSERS = [
  ["edge", /Edg/],
  ["opera", /OPR|Opera/],
  ["samsung", /SamsungBrowser/],
  ["firefox", /Firefox|FxiOS/],
  ["chrome", /Chrome|CriOS/],
  ["safari", /Safari/],
];
const SYSTEMS = [
  ["android", /Android/],
  ["ios", /iPhone|iPad|iPod/],
  ["windows", /Windows/],
  ["chromeos", /CrOS/],
  ["mac", /Mac OS X/],
  ["linux", /Linux/],
];
// Only the family, never the version or the whole string.
function familyOf(ua = "") {
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
    ? "tablet"
    : /Mobi|iPhone/.test(ua)
      ? "phone"
      : "computer";
  return { browser: firstMatch(ua, BROWSERS), os: firstMatch(ua, SYSTEMS), device };
}
const countryOf = (req) => {
  const code = String(req.headers["cf-ipcountry"] || "");
  return /^[A-Z][A-Z0-9]$/.test(code) ? code : "XX";
};
// Whoever asks not to be tracked is not even counted.
const optedOut = (req) => req.headers["sec-gpc"] === "1" || req.headers.dnt === "1";
const isRobot = (req) => {
  const ua = String(req.headers["user-agent"] || "");
  return !ua || ROBOT.test(ua);
};

function readPages(root) {
  const pages = new Map();
  try {
    const { site, pages: list } = JSON.parse(
      fs.readFileSync(path.join(root, ".pages.json"), "utf8"),
    );
    for (const [url] of list) {
      const p = url.slice(site.length) || "/",
        lang = /^\/([a-z]{2})(?=\/|$)/.exec(p)?.[1];
      pages.set(p, { p: (lang ? p.slice(3) : p) || "/", lang: lang || "en" });
    }
  } catch {
    // Development: there is only the home screen.
    pages.set("/", { p: "/", lang: "en" });
  }
  return pages;
}
function readPrecons(root) {
  try {
    const { decks } = JSON.parse(
      fs.readFileSync(path.join(root, "data", "precons-index.json"), "utf8"),
    );
    return new Set(decks.map((d) => d.fileName));
  } catch {
    return new Set();
  }
}

function createUsage({
  dataDir,
  root,
  fetch: fetcher = fetch,
  now = Date.now,
  rawDays = 90,
  maxRaw = 300000,
  maxPerDay = 300000,
  requestsPerWindow = 240,
  eventsPerWindow = 1200,
  cardsPerWindow = 12000,
  maxDbPages,
  ignores = () => false, // requests that are not counted
} = {}) {
  const db = openUsage(dataDir, { maxDbPages });
  if (!db) return null;
  const pages = readPages(root),
    precons = readPrecons(root);
  const WINDOW = 600000,
    requestQuota = createLimiter(requestsPerWindow, WINDOW, now),
    eventQuota = createLimiter(eventsPerWindow, WINDOW, now),
    cardQuota = createLimiter(cardsPerWindow, WINDOW, now),
    // The whole site, so that many addresses together cannot fill the disk either.
    siteQuota = createLimiter(maxPerDay, DAY, now);
  const q = {
    bump: db.prepare(`INSERT INTO counts (day, name, key, n, total) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET n = n + excluded.n, total = total + excluded.total`),
    has: db.prepare("SELECT 1 FROM counts WHERE name = ? AND day = ? AND key = ?"),
    keys: db.prepare("SELECT COUNT(*) AS n FROM counts WHERE name = ? AND day = ?"),
    event: db.prepare("INSERT INTO events (at, visitor, visit, name, data) VALUES (?, ?, ?, ?, ?)"),
    events: db.prepare("SELECT COUNT(*) AS n FROM events"),
    forget: db.prepare("DELETE FROM events WHERE visitor = ?"),
    card: db.prepare(`INSERT INTO cards (month, card, set_code, decks, copies, commander)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET decks = decks + excluded.decks,
        copies = copies + excluded.copies, commander = commander + excluded.commander`),
    play: db.prepare(`INSERT INTO plays (month, card, what, games, times) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET games = games + excluded.games, times = times + excluded.times`),
    read: db.prepare("SELECT value, at FROM kept WHERE key = ?"),
    keep: db.prepare("INSERT OR REPLACE INTO kept (key, value, at) VALUES (?, ?, ?)"),
  };
  let raw = q.events.get().n;

  const bumpOn = (day) => (name, key, n = 1, total = 0) => {
    if (
      OPEN.has(name) &&
      !q.has.get(name, day, key) &&
      q.keys.get(name, day).n >= OPEN_PER_DAY
    )
      key = "others";
    q.bump.run(day, name, key, n, total);
  };
  function transaction(work) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      db.exec("COMMIT");
      return value;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // A statistic that fails does not become an error of the site.
  function swallow(work) {
    try {
      return work();
    } catch (error) {
      console.error(`usage statistic lost (${error.code || error.name})`);
      return null;
    }
  }

  /* ---- The arrival, counted when the page is served ---- */

  // All of this already comes with the page request, which would happen anyway.
  // Each thing adds up on its own: country cannot be crossed with browser.
  function arrival(req, pathname) {
    const h = req.headers;
    if (
      req.method !== "GET" ||
      !pages.has(pathname) ||
      h["sec-fetch-mode"] !== "navigate" ||
      h["sec-fetch-dest"] !== "document" ||
      h["sec-fetch-site"] === "same-origin" ||
      h["sec-purpose"] ||
      // Reloading is not arriving.
      /max-age=0|no-cache/.test(h["cache-control"] || "") ||
      optedOut(req) ||
      isRobot(req) ||
      ignores(req)
    )
      return;
    swallow(() =>
      transaction(() => {
        const bump = bumpOn(dayOf(now())),
          family = familyOf(h["user-agent"]);
        bump("arrival.page", pages.get(pathname).p);
        bump("arrival.country", countryOf(req));
        bump("arrival.browser", family.browser);
        bump("arrival.os", family.os);
        bump("arrival.device", family.device);
        bump("arrival.source", referrerOf(h.referer, h.host));
        // The browser's language tells which translation is missing.
        const language = /^[a-z]{2,3}(?=[-,;]|$)/i.exec(h["accept-language"] || "")?.[0];
        bump("arrival.language", language?.toLowerCase() || "other");
      }),
    );
  }
  function referrerOf(referer, host) {
    if (!referer) return "direct";
    try {
      const from = new URL(referer).hostname.toLowerCase().replace(/^www\./, "");
      if (host && from === host.replace(/:\d+$/, "").replace(/^www\./, "")) return "direct";
      return DOMAIN.test(from) ? from : "others";
    } catch {
      return "others";
    }
  }

  /* ---- What the browser sends ---- */

  async function receive(req, res) {
    const ip = clientIp(req);
    if (!requestQuota.take(ip)) throw new ApiError(429, "rate_limited");
    const body = await readJson(req, 65536);
    const reply = () => {
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
    };
    if (!body || typeof body !== "object" || body.v !== 1)
      throw new ApiError(400, "unsupported");
    if (optedOut(req) || isRobot(req) || ignores(req)) return reply();
    const isPlayed = Array.isArray(body.plays),
      named = isPlayed ? body.plays : body.cards;
    if (Array.isArray(named)) {
      // No identifier, by construction: a body with both is refused.
      if (body.id || body.visit || body.events || (isPlayed && body.cards)) throw new ApiError(400, "unsupported");
      const rows = named.slice(0, cardQuota.take(ip, Math.min(named.length, 3000)));
      reply();
      return (isPlayed ? addPlays : addCards)(rows.slice(0, siteQuota.take("site", rows.length)));
    }
    if (!Array.isArray(body.events)) throw new ApiError(400, "unsupported");
    const consented =
      /^[\w-]{22}$/.test(body.id) && /^[\w-]{11}$/.test(body.visit);
    // A malformed identifier must not turn into an anonymous count by mistake.
    if (!consented && (body.id || body.visit)) throw new ApiError(400, "unsupported");
    const list = body.events.slice(0, eventQuota.take(ip, Math.min(body.events.length, 100)));
    swallow(() => addEvents(req, body, list.slice(0, siteQuota.take("site", list.length)), consented));
    reply();
  }
  function addEvents(req, body, list, consented) {
    if (!list.length) return;
    const time = now(),
      context = {
        pages,
        precons,
        now: time,
        country: countryOf(req),
        family: familyOf(req.headers["user-agent"]),
      };
    transaction(() => {
      const bump = bumpOn(dayOf(time));
      for (const item of list) {
        const [name, data = {}, age = 0] = Array.isArray(item) ? item : [];
        const checked = check(name, data, context);
        if (!checked || (checked.event.consent && !consented)) continue;
        checked.event.add(checked.clean, context, bump);
        if (!consented || checked.event.anonymous || raw >= maxRaw) continue;
        const delay = Number.isFinite(age) ? Math.min(Math.max(age, 0), 3600) : 0;
        const stored = checked.event.enrich?.(checked.clean, context) || checked.clean;
        q.event.run(Math.round(time - delay * 1000), body.id, body.visit, name, JSON.stringify(stored));
        raw++;
      }
    });
  }

  // Changing one's mind erases what was kept under that identifier.
  async function forget(req, res) {
    if (!requestQuota.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const { id } = (await readJson(req, 1024)) || {};
    if (!/^[\w-]{22}$/.test(id)) throw new ApiError(400, "unsupported");
    raw -= Number(q.forget.run(id).changes);
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
  }

  /* ---- Cards ---- */

  // The names that exist, according to Scryfall. It is the closed list for cards;
  // without it no card is counted.
  let catalog = null,
    fetching = null,
    triedAt = 0;
  function readCatalog() {
    const row = q.read.get("catalog");
    if (!row) return null;
    const { names, sets } = JSON.parse(gunzipSync(row.value));
    return { names: new Set(names), sets: new Set(sets), at: row.at };
  }
  async function fetchCatalog() {
    triedAt = now();
    const get = async (endpoint) => {
      const r = await fetcher(`https://api.scryfall.com/${endpoint}`, {
        headers: { "User-Agent": "proxy-mat/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      return (await r.json()).data;
    };
    const names = await get("catalog/card-names"),
      sets = (await get("sets")).map((s) => s.code);
    if (!names.length || !sets.length) throw Error("empty catalog");
    q.keep.run("catalog", gzipSync(JSON.stringify({ names, sets })), now());
    catalog = { names: new Set(names), sets: new Set(sets), at: now() };
  }
  async function currentCatalog() {
    catalog ||= swallow(readCatalog);
    const stale = !catalog || now() - catalog.at > 7 * DAY;
    if (stale && !fetching && now() - triedAt > 600000)
      fetching = fetchCatalog()
        .catch((error) => console.error(`card catalog not fetched (${error.message})`))
        .finally(() => (fetching = null));
    // Last week's one will do until the new one arrives.
    if (!catalog) await fetching;
    return catalog;
  }
  // `add` has each row, the catalog and the month.
  async function addNamed(rows, add) {
    if (!rows.length) return;
    const known = await currentCatalog();
    if (!known) return;
    const month = dayOf(now()).slice(0, 7);
    swallow(() => transaction(() => rows.filter(Array.isArray).forEach((row) => add(row, known, month))));
  }
  const isCount = integer(1, 10000);
  const addPlays = (rows) =>
    addNamed(rows, ([card, what, games, times], known, month) => {
      if (known.names.has(card) && PLAYED.includes(what) && integer(0, 1)(games) && isCount(times))
        q.play.run(month, card, what, games, times);
    });
  const addCards = (rows) =>
    addNamed(rows, ([card, set, copies, decks, commander], known, month) => {
      if (
        known.names.has(card) &&
        (set === "" || known.sets.has(set)) &&
        isCount(copies) &&
        isCount(decks) &&
        integer(0, decks)(commander)
      )
        q.card.run(month, card, set, decks, copies, commander);
    });

  /* ---- The end of the day ---- */

  const pageKind = (p) =>
    p === "/"
      ? "home"
      : p === "/precons" || p.startsWith("/precons/theme/")
        ? "precons"
        : p.startsWith("/precons/")
          ? "precon"
          : p.slice(1);
  // What can only be known by linking the steps of whoever accepted is turned into
  // counts before the steps are erased.
  function closeDay(day) {
    const from = startOf(day),
      to = from + DAY,
      bump = bumpOn(day);
    const visits = new Map(),
      visitors = new Map();
    for (const e of db
      .prepare("SELECT * FROM events WHERE at >= ? AND at < ? ORDER BY at")
      .iterate(from, to)) {
      const data = JSON.parse(e.data);
      if (!visits.has(e.visit))
        visits.set(e.visit, { start: e.at, end: e.at, pages: 0, did: new Set(), last: "" });
      const v = visits.get(e.visit);
      v.end = e.at;
      visitors.set(e.visitor, visitors.get(e.visitor) || data.days > 0);
      // The visit starts at the page where the person accepted.
      const isPage = e.name === "page" || e.name === "accepted";
      if (isPage) v.pages++;
      if (["import", "pdf", "game"].includes(e.name)) v.did.add(e.name);
      const step =
        isPage
          ? pageKind(pages.get(data.p)?.p || data.p)
          : ["table", "import", "import_failed", "pdf", "pdf_end", "game", "game_end"].includes(e.name)
            ? e.name
            : e.name === "tool"
              ? data.name
              : "";
      if (!step || step === v.last) continue;
      bump("visit.step", `${v.last || "arrived"}>${step}`);
      v.last = step;
    }
    if (!visits.size) return;
    const earlier = db.prepare("SELECT MAX(at) AS at FROM events WHERE visitor = ? AND at < ?");
    for (const [visitor, hadNumber] of visitors) {
      const { at: previous } = earlier.get(visitor, from);
      bump("visitor", previous || hadNumber ? "returned" : "new");
      if (previous) bump("visitor.return", bucket(Math.ceil((from - previous) / DAY), [1, 3, 7, 14, 30, 60]));
    }
    for (const days of [7, 30])
      bump(
        "visitor.active",
        String(days),
        db
          .prepare("SELECT COUNT(DISTINCT visitor) AS n FROM events WHERE at >= ? AND at < ?")
          .get(to - days * DAY, to).n,
      );
    for (const v of visits.values()) {
      bump("visit.pages", bucket(v.pages, [1, 2, 3, 5, 10, 20]), 1, v.pages);
      bump("visit.minutes", bucket((v.end - v.start) / 60000, [1, 3, 5, 10, 20, 40, 80]), 1, (v.end - v.start) / 60000);
      bump("visit.reached", "opened");
      for (const step of v.did) bump("visit.reached", step);
    }
  }
  function maintain() {
    // An hour of slack for what still arrives from the night before.
    const today = dayOf(now() - 3600000);
    const closed = q.read.get("closed");
    let day = closed
      ? dayOf(startOf(Buffer.from(closed.value).toString()) + DAY)
      : dayOf(db.prepare("SELECT MIN(at) AS at FROM events").get().at ?? now());
    for (; day < today; day = dayOf(startOf(day) + DAY))
      transaction(() => {
        closeDay(day);
        q.keep.run("closed", Buffer.from(day), now());
      });
    let removed = Number(
      db.prepare("DELETE FROM events WHERE at < ?").run(now() - rawDays * DAY).changes,
    );
    raw -= removed;
    // Near the ceiling of the file, the long tail does not wait for the year: with
    // no space left, nothing would be counted any more.
    const used = () => {
      const { page_count: total } = db.prepare("PRAGMA page_count").get(),
        { freelist_count: free } = db.prepare("PRAGMA freelist_count").get(),
        { max_page_count: ceiling } = db.prepare("PRAGMA max_page_count").get();
      return (total - free) / ceiling;
    };
    const before = used() > 0.7 ? today.slice(0, 7) : tailMonth(now());
    removed += Number(db.prepare("DELETE FROM cards WHERE month < ? AND decks = 1").run(before).changes);
    removed += Number(db.prepare("DELETE FROM plays WHERE month < ? AND games <= 1").run(before).changes);
    if (removed) db.exec("PRAGMA incremental_vacuum");
  }
  const routine = () => swallow(maintain);
  routine();
  const timer = setInterval(routine, 3600000);
  timer.unref();

  return {
    db,
    arrival,
    receive,
    forget,
    maintain,
    addCards,
    addPlays,
    close() {
      clearInterval(timer);
      db.close();
    },
  };
}
// After a year, a card that a single deck printed in that month leaves. The backup
// uses the same rule.
const tailMonth = (now) => dayOf(now - 365 * DAY).slice(0, 7);

const GAME = { WAYS, LEVELS, GHOSTS, FORMATS, REACHED, ENDS, WORK, TOOLS: GAME_TOOLS };
const VIEW = { by: VIEW_BY, sort: VIEW_SORT };

module.exports = { createUsage, openUsage, familyOf, EVENTS, TOOLS, TYPES, VITALS, GAME, VIEW, tailMonth };
