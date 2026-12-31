/* /api/account/stats: the numbers of the site, for its owner only. app.cjs checks the
   account before anything here runs. The answers come from usage-queries.cjs, which
   holds back what could point at somebody's list. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { Readable } = require("node:stream");
const { ApiError, SECURITY, send, sendJson } = require("./http.cjs");
const { createQueries } = require("./usage-queries.cjs");

const DAY = 86400000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day, n) => dayOf(Date.parse(day) + n * DAY);
const isDay = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && dayOf(Date.parse(v)) === v;

// The headline numbers: which count each comes from, and which of its two columns.
const METRICS = {
  arrivals: ["arrival.page", "n"],
  views: ["page.view", "n"],
  imports: ["import.source", "n"],
  failures: ["import.failure", "n"],
  pdfs: ["pdf.sheets", "n"],
  sheets: ["pdf.sheets", "total"],
  cards: ["pdf.cards", "total"],
  errors: ["error", "n"],
  games: ["game.way", "n"],
  turns: ["game.turns", "n"],
  minutes: ["game.minutes", "total"],
  tools: ["tool", "n"],
};

// How many accounts come with the report; the page asks for the others.
const FIRST_ACCOUNTS = 12;

function createStats({ db, usage, root, dataDir, owner = "", now = Date.now }) {
  let precons = {};
  try {
    precons = JSON.parse(fs.readFileSync(path.join(root, ".precons.json"), "utf8"));
  } catch {
    // Development: the precons go by their file name.
  }
  const Q = createQueries(usage, { precons, now });

  function period(params) {
    const today = dayOf(now()),
      to = params.get("to") || today,
      from = params.get("from") || addDays(to, -29);
    if (!isDay(from) || !isDay(to) || from > to) throw new ApiError(400, "unsupported");
    return { from, to, days: Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1 };
  }

  function days(range) {
    const out = {};
    for (const [metric, [name, column]] of Object.entries(METRICS))
      for (const row of Q.daily(name, range))
        (out[row.day] ||= {})[metric] = Math.round(row[column]);
    return out;
  }
  function speeds(range) {
    const out = {};
    for (const metric of ["lcp", "inp", "cls"])
      for (const where of ["app", "page"])
        for (const device of ["computer", "phone", "tablet"]) {
          const { n, p75 } = Q.speed(metric, { ...range, where, device });
          // JSON has no Infinity: "+" is above the last range.
          if (n) out[`${metric}:${where}:${device}`] = { n, p75: p75 === Infinity ? "+" : p75 };
        }
    return out;
  }
  // Everybody but the owner, whose own account would only blur the numbers.
  const arrived = db?.prepare(
    `SELECT email, name, created_at AS at,
       (SELECT COUNT(*) FROM decks WHERE account = accounts.id AND body IS NOT NULL) AS decks
     FROM accounts WHERE id <> ? ORDER BY created_at, rowid LIMIT ?`,
  );
  function accounts({ from, to }) {
    if (!db) return null;
    const one = (sql, ...values) => db.prepare(sql).get(...values).n;
    const start = Date.parse(from),
      end = Date.parse(to) + DAY;
    return {
      accounts: one("SELECT COUNT(*) AS n FROM accounts WHERE id <> ?", owner),
      created: one("SELECT COUNT(*) AS n FROM accounts WHERE id <> ? AND created_at >= ? AND created_at < ?", owner, start, end),
      signedIn: one("SELECT COUNT(DISTINCT account) AS n FROM sessions WHERE account <> ? AND expires_at > ?", owner, now()),
      decks: one("SELECT COUNT(*) AS n FROM decks WHERE account <> ? AND body IS NOT NULL", owner),
      withDecks: one("SELECT COUNT(DISTINCT account) AS n FROM decks WHERE account <> ? AND body IS NOT NULL", owner),
      links: one("SELECT COUNT(*) AS n FROM links"),
      accountLinks: one("SELECT COUNT(*) AS n FROM account_links WHERE account <> ?", owner),
      list: arrived.all(owner, FIRST_ACCOUNTS),
    };
  }
  function storage() {
    const pragma = (name) => Object.values(usage.prepare(`PRAGMA ${name}`).get())[0],
      size = pragma("page_size"),
      count = (table) => usage.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const out = {
      used: (pragma("page_count") - pragma("freelist_count")) * size,
      ceiling: pragma("max_page_count") * size,
      counts: count("counts"),
      cards: count("cards") + count("plays"),
      steps: count("events"),
    };
    try {
      const { bavail, blocks, bsize } = fs.statfsSync(dataDir);
      out.disk = { free: bavail * bsize, size: blocks * bsize };
    } catch {}
    try {
      out.cardData = fs.statSync(path.join(dataDir, "cards.db")).mtimeMs;
    } catch {}
    return out;
  }

  function report(req, res, params) {
    const range = period(params),
      first = Q.firstDay();
    const previous = { from: addDays(range.from, -range.days), to: addDays(range.from, -1) };
    // Half a period from before the counting began would make any growth look bigger.
    const compared = !!first && first <= previous.from;
    const counts = Q.everything(range),
      long = { ...range, limit: 60 };
    sendJson(res, 200, {
      now: now(),
      today: dayOf(now()),
      first,
      range,
      previous: compared ? previous : null,
      days: days(range),
      daysBefore: compared ? days(previous) : null,
      counts,
      precons: {
        printed: Q.topPrintedPrecons(long),
        imported: Q.topImportedPrecons(long),
        viewed: Q.topViewedPrecons(long),
        played: Q.topPlayedPrecons(long),
        themes: Q.themes(long),
        names: Object.fromEntries(Object.values(precons).map((p) => [p.slug, p.name])),
      },
      cards: Q.topCards({ ...range, limit: 100 }),
      commanders: Q.topCommanders({ ...range, limit: 100 }),
      sets: Q.topSets({ ...range, limit: 60 }),
      plays: Object.fromEntries(["done", "no", "hand", "undone"].map((what) => [what, Q.topPlays(what, long)])),
      colors: Q.colors(range),
      types: Q.types(range),
      imports: Q.imports(range),
      active: Q.latest("visitor.active", range),
      speed: speeds(range),
      accounts: accounts(range),
      storage: storage(),
    });
  }

  // In which editions one card was printed.
  function card(req, res, params) {
    const name = params.get("name") || "";
    if (!name || name.length > 200) throw new ApiError(400, "unsupported");
    const { from, to } = period(params);
    sendJson(res, 200, { prints: Q.cardPrints(name, { from, to }) });
  }

  const cell = (v) => (/[";\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  const sendTable = (res, name, lines) => {
    res.writeHead(200, {
      ...SECURITY,
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
    });
    return pipeline(Readable.from(lines), res);
  };

  const everyone = () => {
    if (!db) throw new ApiError(503, "source_unavailable");
    return arrived.all(owner, -1);
  };
  const people = (req, res) => sendJson(res, 200, { list: everyone() });
  // The same list for a spreadsheet, on the clock of Brazil. People choose their own names,
  // and a spreadsheet runs whatever begins like a formula.
  function peopleTable(req, res) {
    const text = (v) => cell(/^[=+\-@\t\r]/.test(v || "") ? "'" + v : v || ""),
      time = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const rows = everyone().map((a) => [text(a.email), text(a.name), time(a.at), a.decks].join(";") + "\r\n");
    return sendTable(res, `proxy-mat-accounts-${dayOf(now())}`, ["\ufeffemail;name;arrived;decks\r\n", ...rows]);
  }

  // Every count of the period, for a spreadsheet: one line per day, name and key. The
  // separators are the ones Excel expects in Brazil, where the owner opens it.
  async function table(req, res, params) {
    const { from, to } = period(params);
    const names = usage.prepare("SELECT DISTINCT name FROM counts ORDER BY name").all();
    const rows = usage.prepare(
      "SELECT day, key, n, total FROM counts WHERE name = ? AND day BETWEEN ? AND ? ORDER BY day, key",
    );
    // One name at a time, so no read stays open between two pieces of the file.
    function* lines() {
      yield "\ufeffday;name;key;n;total\r\n";
      for (const { name } of names)
        yield rows
          .all(name, from, to)
          .map((r) => [r.day, name, cell(r.key), r.n, String(r.total).replace(".", ",")].join(";") + "\r\n")
          .join("");
    }
    await sendTable(res, `proxy-mat-${from}-${to}`, lines());
  }

  function page(req, res) {
    const html = fs.readFileSync(path.join(root, ".stats.html"));
    send(res, 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }, html);
  }

  return { page, report, card, table, people, peopleTable };
}

module.exports = { createStats };
