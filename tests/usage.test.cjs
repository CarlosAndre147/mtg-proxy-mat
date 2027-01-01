const { test, after } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { createApp } = require("../server/app.cjs");
const { openUsage, TYPES } = require("../server/usage.cjs");
const { createQueries } = require("../server/usage-queries.cjs");
const { openDatabase } = require("../server/db.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const options = { skip: !sqlite && "node:sqlite unavailable" };
const DAY = 86400000;
const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `proxy-${name}-`));
const root = temp("usage-site");
fs.mkdirSync(path.join(root, "data"));
fs.writeFileSync(path.join(root, "index.html"), "<h1>Hi</h1>");
fs.writeFileSync(path.join(root, "guide.html"), "<h1>Guide</h1>");
fs.writeFileSync(
  path.join(root, "data", "precons-index.json"),
  JSON.stringify({ decks: [{ fileName: "Aang_TLE" }, { fileName: "Ahoy_LCC" }] }),
);
fs.writeFileSync(
  path.join(root, ".pages.json"),
  JSON.stringify({
    site: "https://x.example",
    pages: [["https://x.example"], ["https://x.example/guide"], ["https://x.example/pt/guide"]],
  }),
);
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const ID = "A".repeat(22),
  VISIT = "b".repeat(11);
const PDF = {
  preview: false, scope: "all", paper: "a4", size: "card", lines: true, tokens: true, lands: "all",
  dfc: "both", sheets: 12, decks: 1, cards: 100, sharper: 3, took: 9000, since: 200,
};
const DECK = {
  precon: "Aang_TLE", from: "precon", cards: 100, colors: "WUR", cost: 3.1, commander: true,
  types: [30, 1, 0, 8, 9, 10, 5, 37],
};

// Also when a test stops halfway.
const open = new Set();
after(() => Promise.all([...open].map((app) => app.close())));
async function site(more = {}) {
  const clock = { now: Date.parse("2026-12-26T12:00:00Z") };
  const asked = [];
  const app = createApp({
    root,
    dataDir: temp("usage-data"),
    usage: {
      now: () => clock.now,
      fetch: async (url) => {
        asked.push(url);
        return Response.json({
          data: url.endsWith("card-names") ? ["Sol Ring", "Aang"] : [{ code: "tle" }, { code: "c21" }],
        });
      },
      ...more,
    },
  });
  open.add(app);
  await new Promise((ok) => app.server.listen(0, "127.0.0.1", ok));
  const { port } = app.server.address(),
    db = app.usage.db;
  const ask = (method, url, headers = {}, body) =>
    new Promise((ok, no) => {
      const req = http.request({ port, host: "127.0.0.1", method, path: url, headers: { "User-Agent": UA, "Content-Length": Buffer.byteLength(body || ""), ...headers } }, (res) => {
        res.resume();
        res.on("end", () => ok(res.statusCode));
      });
      req.on("error", no);
      req.end(body);
    });
  const send = (body, headers = {}, method = "POST") =>
    ask(method, "/api/usage", { "Content-Type": "application/json", ...headers }, JSON.stringify(body));
  return {
    close: () => (open.delete(app), app.close()),
    app, db, clock, asked, ask, send,
    tell: (events, who = {}, headers) => send({ v: 1, ...who, events }, headers),
    count: (name) =>
      Object.fromEntries(
        db.prepare("SELECT key, SUM(n) AS n FROM counts WHERE name = ? GROUP BY key").all(name).map((r) => [r.key, r.n]),
      ),
    size: (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
  };
}

test("without an answer only totals are kept; after a yes the steps are too", options, async () => {
  const s = await site();
  const events = [["page", { p: "/pt/guide" }], ["import", { from: "precon", precon: "Aang_TLE", cards: 100 }], ["pdf", PDF], ["deck", DECK]];
  assert.equal(await s.tell(events), 204);
  assert.deepEqual(s.count("page.view"), { "/guide": 1 });
  assert.deepEqual(s.count("page.language"), { pt: 1 });
  assert.deepEqual(s.count("import.precon"), { Aang_TLE: 1 });
  assert.deepEqual(s.count("print.colors"), { WUR: 1 });
  assert.equal(s.size("events"), 0);
  // What asks for a yes does not enter without it.
  const place = { width: 1440, theme: "dark", touch: false, days: 0, from: "edhrec.com", source: "news" };
  await s.tell([["environment", place], ["vital", { m: "lcp", v: 900, where: "app" }]]);
  assert.deepEqual(s.count("visit.theme"), {});

  await s.tell([["environment", place], ["vital", { m: "lcp", v: 900, where: "app" }], ...events], { id: ID, visit: VISIT }, { "CF-IPCountry": "BR" });
  assert.deepEqual(s.count("visit.theme"), { dark: 1 });
  assert.deepEqual(s.count("vital.lcp"), { "app:computer:1000": 1 });
  const kept = s.db.prepare("SELECT name, data FROM events").all();
  // The outline of a deck never sits beside a number.
  assert.deepEqual(kept.map((e) => e.name), ["environment", "vital", "page", "import", "pdf"]);
  assert.deepEqual(JSON.parse(kept[0].data), {
    ...place, country: "BR", browser: "chrome", os: "windows", device: "computer",
  });
  // Changing one's mind takes the steps away and leaves the totals.
  assert.equal(await s.send({ id: ID }, {}, "DELETE"), 204);
  assert.equal(s.size("events"), 0);
  assert.deepEqual(s.count("print.precon"), { Aang_TLE: 2 });
  await s.close();
});

test("nothing outside the closed lists gets in", options, async () => {
  const s = await site();
  const refused = [
    ["anything", {}],
    ["constructor", {}],
    ["page", { p: "/deck/my-deck" }],
    ["page", {}],
    ["import", { from: "list", cards: 60, title: "My deck" }],
    ["import", { from: "https://archidekt.com/decks/1", cards: 60 }],
    ["import", { from: "precon", precon: "My deck", cards: 60 }],
    ["import_failed", { from: "list", reason: "text somebody typed" }],
    ["pdf", { ...PDF, sheets: 1e9 }],
    ["deck", { ...DECK, colors: "UW" }],
    ["deck", { ...DECK, types: [1] }],
    ["error", { type: "TypeError: x at https://..." }],
    ["tool", { name: "new" }],
    "page", null, 3, ["page", null], ["page", []],
  ];
  assert.equal(await s.tell(refused), 204);
  assert.equal(s.size("counts"), 0);
  // The whole request, when it is not one of ours.
  for (const body of [
    null, [], {}, { v: 2, events: [] }, { v: 1 }, { v: 1, events: {} },
    { v: 1, id: "me@example.com", visit: VISIT, events: [["table"]] },
    { v: 1, id: ID, events: [["table"]] },
    { v: 1, id: ID, visit: VISIT, cards: [["Sol Ring", "c21", 1, 1, 0]] },
  ])
    assert.equal(await s.send(body), 400, JSON.stringify(body));
  assert.equal(await s.send({ v: 1, events: [["table", { x: "a".repeat(70000) }]] }), 413);
  assert.equal(await s.ask("GET", "/api/usage"), 405);
  assert.equal(s.size("counts"), 0);
  await s.close();
});

const GAME = { how: "new", way: "horde", level: "hard", ghost: "none", format: "commander", guest: true, from: "precon", precon: "Aang_TLE" };
test("a game is added up", options, async () => {
  const s = await site();
  const work = { way: "horde", seconds: 90, turns: 4, undos: 1 };
  const events = [["game", GAME], ["game_turn", { way: "horde", turn: 3 }], ["game_end", { way: "horde", level: "hard", how: "won", turn: 9 }], ["game_work", work], ["game_tool", { name: "extra" }], ["game_back", { way: "race" }], ["view", { by: "cost" }]];
  await s.tell(events, { id: ID, visit: VISIT });
  const rows = Object.fromEntries(s.db.prepare("SELECT name, key, n, total FROM counts").all().map((r) => [r.name + " " + r.key, [r.n, r.total]]));
  assert.deepEqual(rows["game.level_end hard:won"], [1, 9]);
  assert.deepEqual(rows["game.turn horde:3"], [1, 0]);
  assert.deepEqual(rows["game.minutes horde"], [1, 1.5]);
  assert.deepEqual(rows["game.undos horde"], [1, 0]);
  assert.deepEqual(rows["game.tool extra"], [1, 0]);
  assert.deepEqual(rows["game.precon Aang_TLE"], [1, 0]);
  assert.deepEqual(rows["table.by cost"], [1, 0]);
  // What is added up in a game is not a step of the visit.
  assert.deepEqual(s.db.prepare("SELECT name FROM events").all().map((e) => e.name), ["game", "game_end", "game_tool", "game_back", "view"]);
  const before = s.size("counts");
  for (const [name, data] of [
    ["game", { ...GAME, way: "ghost" }], ["game", { ...GAME, title: "Mine" }], ["game", { ...GAME, precon: "Mine" }],
    ["game_turn", { way: "horde", turn: 4 }], ["game_end", { way: "alone", how: "won", turn: 2 }], ["game_tool", { name: "typed" }],
    ["game_work", { ...work, typed: 1 }], ["game_work", { ...work, help: "on" }], ["view", { by: "price" }],
  ])
    await s.tell([[name, data]]);
  assert.equal(s.size("counts"), before);
  await s.close();
});

test("a page opened before an update counts without the fields that were retired", options, async () => {
  const s = await site(),
    who = { id: ID, visit: VISIT };
  const work = { way: "horde", seconds: 90, turns: 4, undos: 1 };
  assert.equal(await s.tell([["game", { ...GAME, help: "on" }], ["game_work", { ...work, work: { alone: 6, hand: 2 } }]], who), 204);
  const names = s.db.prepare("SELECT DISTINCT name FROM counts").all().map((r) => r.name);
  for (const name of ["game.way", "game.format", "game.minutes", "game.turns", "game.undos"]) assert.ok(names.includes(name), name);
  for (const name of ["game.help", "game.work"]) assert.ok(!names.includes(name), name);
  assert.deepEqual(s.db.prepare("SELECT data FROM events").all().map((e) => JSON.parse(e.data)), [GAME]);
  // Any other field still drops the event.
  const before = s.size("counts");
  await s.tell([["game", { ...GAME, help: "on", title: "Mine" }]]);
  assert.equal(s.size("counts"), before);
  assert.equal(s.db.prepare("SELECT n FROM counts WHERE name = 'game.way'").get().n, 1);
  // The cards of its games are neither refused nor kept.
  assert.equal(await s.send({ v: 1, plays: [["Sol Ring", "done", 1, 4]] }), 204);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(s.size("plays"), 0);
  await s.close();
});

test("who asks not to be tracked, and robots, leave nothing", options, async () => {
  const s = await site();
  const arrive = { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Sec-Fetch-Site": "none" };
  for (const h of [{ "Sec-GPC": "1" }, { DNT: "1" }, { "User-Agent": "Googlebot/2.1" }]) {
    assert.equal(await s.tell([["table"]], { id: ID, visit: VISIT }, h), 204);
    await s.send({ v: 1, cards: [["Sol Ring", "c21", 1, 1, 0]] }, h);
    assert.equal(await s.ask("GET", "/guide", { ...arrive, ...h }), 200);
  }
  for (const table of ["counts", "events", "cards"]) assert.equal(s.size(table), 0);
  // The right to have it erased does not depend on the signal.
  assert.equal(await s.send({ id: ID }, { "Sec-GPC": "1" }, "DELETE"), 204);
  await s.close();
});

test("an arrival counts once, each thing on its own and nothing of the person", options, async () => {
  const s = await site();
  const arrive = {
    "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Sec-Fetch-Site": "cross-site",
    "CF-IPCountry": "BR", "CF-Connecting-IP": "203.0.113.7", "Accept-Language": "pt-BR,pt;q=0.9",
    Referer: "https://www.reddit.com/r/magicTCG/comments/secret?u=1",
  };
  await s.ask("GET", "/pt/guide", arrive);
  await s.ask("GET", "/guide", { ...arrive, "Sec-Fetch-Site": "same-origin" }); // inside the site
  await s.ask("GET", "/guide", { ...arrive, "Cache-Control": "max-age=0" }); // reload
  await s.ask("GET", "/guide", { ...arrive, "Sec-Purpose": "prefetch" });
  await s.ask("GET", "/nothing", arrive);
  await s.ask("GET", "/guide"); // not a browser opening a page
  assert.deepEqual(
    s.db.prepare("SELECT name, key, n FROM counts ORDER BY name").all().map((r) => [r.name, r.key, r.n]),
    [
      ["arrival.browser", "chrome", 1], ["arrival.country", "BR", 1], ["arrival.device", "computer", 1],
      ["arrival.language", "pt", 1], ["arrival.os", "windows", 1], ["arrival.page", "/guide", 1],
      ["arrival.source", "reddit.com", 1],
    ],
  );
  // A made-up address each time stops making new rows.
  for (let i = 0; i < 230; i++)
    s.app.usage.arrival({ method: "GET", headers: { host: "x", "user-agent": UA, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", referer: `https://a${i}.example/` } }, "/guide");
  const from = s.count("arrival.source");
  assert.equal(Object.keys(from).length, 201);
  assert.equal(from.others, 31);
  await s.close();
});

test("cards count by name and month, only the ones that exist", options, async () => {
  const s = await site();
  const rows = [["Sol Ring", "c21", 1, 1, 0], ["Aang", "tle", 1, 1, 1], ["My secret deck", "tle", 1, 1, 0], ["Aang", "zzz", 1, 1, 0], ["Aang", "tle", -1, 1, 0], ["Aang", "tle", 1, 1, 9], "x"];
  assert.equal(await s.send({ v: 1, cards: rows }), 204);
  assert.equal(await s.send({ v: 1, cards: rows }), 204);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual(s.db.prepare("SELECT * FROM cards").all().map((r) => Object.values(r)), [
    ["2026-12", "Aang", "tle", 2, 2, 2],
    ["2026-12", "Sol Ring", "c21", 2, 2, 0],
  ]);
  assert.equal(s.asked.length, 2, "the catalog is fetched once");
  await s.close();

  const off = await site({ fetch: async () => { throw Error("no network"); } });
  await off.app.usage.addCards(rows);
  assert.equal(off.size("cards"), 0);
  await off.close();
});

test("one address, and all of them together, have a ceiling", options, async () => {
  const s = await site({ requestsPerWindow: 3, eventsPerWindow: 5 });
  const many = Array(4).fill(["table"]);
  assert.equal(await s.tell(many), 204);
  assert.equal(await s.tell(many), 204);
  assert.equal(s.count("page.view")["#table"], 5);
  assert.equal(await s.tell(many), 204);
  assert.equal(await s.tell(many), 429);
  await s.close();

  const whole = await site({ maxPerDay: 6, maxRaw: 2 });
  await whole.tell(Array(10).fill(["table"]), { id: ID, visit: VISIT });
  assert.equal(whole.count("page.view")["#table"], 6);
  assert.equal(whole.size("events"), 2);
  await whole.close();

  // A full disk is not an error of the site.
  const full = await site({ maxDbPages: 20 });
  const log = console.error;
  console.error = () => {};
  for (let i = 0; i < 100; i++)
    assert.equal(await full.tell(Array(100).fill(["page", { p: "/guide" }]), { id: ID, visit: VISIT }), 204);
  console.error = log;
  assert.equal(await full.ask("GET", "/guide"), 200);
  await full.close();
});

test("the day closes by itself: visits become totals and the steps leave after 90 days", options, async () => {
  const s = await site();
  const who = { id: ID, visit: VISIT };
  const place = { width: 390, theme: "light", touch: true, days: 0 };
  await s.tell([["environment", place, 0], ["accepted", { p: "/" }]], who);
  s.clock.now += 5 * 60000;
  await s.tell([["table", {}, 60], ["import", { from: "list", cards: 60 }, 60], ["pdf", PDF]], who);
  s.app.usage.maintain();
  assert.deepEqual(s.count("visitor"), {}, "the day is not over yet");
  s.clock.now += 3 * DAY;
  await s.tell([["environment", { ...place, days: 3 }], ["page", { p: "/guide" }]], { id: ID, visit: "c".repeat(11) });
  s.clock.now += DAY;
  s.app.usage.maintain();
  s.app.usage.maintain();
  assert.deepEqual(s.count("visitor"), { new: 1, returned: 1 });
  assert.deepEqual(s.count("visitor.return"), { 3: 1 });
  assert.deepEqual(s.count("visit.step"), { "arrived>home": 1, "home>table": 1, "table>import": 1, "import>pdf": 1, "arrived>guide": 1 });
  assert.deepEqual(s.count("visit.reached"), { opened: 2, import: 1, pdf: 1 });
  assert.deepEqual(s.count("visit.minutes"), { 1: 1, 5: 1 });
  const before = s.size("counts"),
    pages = s.count("page.view");
  s.clock.now += 91 * DAY;
  s.app.usage.maintain();
  assert.equal(s.size("events"), 0);
  assert.equal(s.size("counts"), before);
  assert.deepEqual(s.count("page.view"), pages);
  // A year later the card a single deck had leaves; the others stay.
  s.db.exec("INSERT INTO cards VALUES ('2026-12', 'Aang', 'tle', 1, 1, 0), ('2026-12', 'Sol Ring', 'c21', 2, 2, 0)");
  s.clock.now += 366 * DAY;
  s.app.usage.maintain();
  assert.deepEqual(s.db.prepare("SELECT card FROM cards").all().map((r) => r.card), ["Sol Ring"]);
  await s.close();
});

test("a file near its ceiling lets go of last month's rare cards by itself", options, async () => {
  const s = await site({ maxDbPages: 90 });
  s.db.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < 6000)
    INSERT INTO cards SELECT '2026-11', 'Some ordinary card ' || n, 'tle', 1, 1, 0 FROM i LIMIT 5500`);
  s.db.exec("INSERT INTO cards VALUES ('2026-11', 'Aang', 'tle', 2, 2, 0), ('2026-12', 'Aang', 'tle', 1, 1, 0)");
  s.app.usage.maintain();
  assert.equal(s.size("cards"), 2);
  await s.close();
});

test("the questions of the future page have answers", options, async () => {
  const s = await site();
  const Q = createQueries(s.db, {
    now: () => s.clock.now,
    precons: { Aang_TLE: { name: "Aang", themes: ["allies"] }, Ahoy_LCC: { name: "Ahoy", themes: ["pirates", "allies"] } },
  });
  const print = (deck) => ["deck", { ...DECK, ...deck }];
  await s.tell([print(), print()]);
  s.clock.now += 40 * DAY;
  await s.tell([
    print({ precon: "Ahoy_LCC" }), print({ precon: "Ahoy_LCC", colors: "" }), print(),
    print({ precon: undefined, from: "list" }), ["pdf", PDF], ["pdf", { ...PDF, paper: "a3", sheets: 6 }],
    ["import", { from: "archidekt", cards: 100 }], ["import_failed", { from: "archidekt", reason: "unavailable" }],
    ["page", { p: "/" }],
  ]);
  for (const v of [900, 900, 900, 5000]) await s.tell([["vital", { m: "lcp", v, where: "app" }]], { id: ID, visit: VISIT });
  assert.deepEqual(Q.topPrintedPrecons({ days: 30 }).map((p) => [p.name, p.n]), [["Ahoy", 2], ["Aang", 1]]);
  assert.deepEqual(Q.topPrintedPrecons({ days: 90 }).map((p) => [p.name, p.n]), [["Aang", 3], ["Ahoy", 2]]);
  assert.deepEqual(Q.themes({ days: 30 }), [{ theme: "allies", n: 3 }, { theme: "pirates", n: 2 }]);
  assert.deepEqual(Q.colors({ days: 30 }), { W: 3, U: 3, B: 0, R: 3, G: 0, C: 1 });
  assert.equal(Q.types({ days: 30 }).length, TYPES.length);
  assert.equal(Q.types({ days: 30 })[0].cards, 120);
  assert.deepEqual(Q.imports({ days: 30 }).archidekt, { ok: 1, failed: 1, reasons: { unavailable: 1 } });
  assert.equal(Q.average("pdf.sheets"), 9);
  assert.equal(Q.sum("pdf.total"), 2);
  assert.deepEqual(Q.series("pdf.paper", { key: "a3" }), [{ day: "2027-02-04", n: 1 }]);
  assert.deepEqual(Q.speed("lcp"), { n: 4, p75: 1000 });
  s.db.exec(`INSERT INTO cards VALUES ('2027-02', 'Aang', 'tle', 2, 2, 2), ('2027-01', 'Aang', 'c21', 2, 9, 1),
    ('2027-02', 'Rare', 'tle', 2, 2, 0), ('2026-11', 'Sol Ring', 'c21', 50, 50, 0)`);
  // What only two decks had is not shown.
  assert.deepEqual(Q.topCards(), [{ card: "Aang", decks: 4, copies: 11 }]);
  assert.deepEqual(Q.topCommanders(), [{ card: "Aang", decks: 3 }]);
  assert.equal(Q.topCards({ days: 100 })[0].card, "Sol Ring");
  await s.close();
});

test("the totals go in the daily copy and come back; the steps stay out", options, async () => {
  const { saveUsage, restore, query } = require("../server/backup.cjs");
  const from = openUsage(temp("usage-copy")),
    dir = temp("usage-restore");
  const to = openUsage(dir),
    accounts = openDatabase(dir);
  from.exec(`INSERT INTO counts VALUES ('2026-12-26', 'pdf.paper', 'a4', 5, 0), ('2026-12-26', 'pdf.sheets', '12', 2, 20.5);
    INSERT INTO cards VALUES ('2026-12', 'Jötun Grunt', '', 3, 4, 0);
    INSERT INTO plays VALUES ('2026-12', 'Jötun Grunt', 'hand', 3, 4);
    INSERT INTO events VALUES (1, '${ID}', '${VISIT}', 'table', '{}')`);
  const sql = [...saveUsage(from)].join("");
  assert.ok(sql.includes("2026-12-26\tpdf.paper\ta4\t5\t0\n"));
  assert.ok(sql.includes("2026-12\tJötun Grunt\t\t3\t4\t0\n"));
  assert.ok(!sql.includes(ID));
  assert.ok(!query.includes("events"));
  const all = (db, t) => db.prepare(`SELECT * FROM ${t}`).all();
  const lines = ["counts", "cards", "plays"].flatMap((t) =>
    all(from, t).map((row) => JSON.stringify(["usage_" + t, ...Object.values(row)])),
  );
  // Twice does not count twice, and a bigger number of the site stays.
  to.exec("INSERT INTO counts VALUES ('2026-12-26', 'pdf.paper', 'a4', 1, 0), ('2026-12-27', 'pdf.paper', 'a4', 8, 0)");
  await restore(accounts, lines, 99, to);
  await restore(accounts, lines, 99, to);
  assert.deepEqual(all(to, "cards"), all(from, "cards"));
  assert.deepEqual(all(to, "plays"), all(from, "plays"));
  assert.deepEqual(all(to, "counts").map((r) => r.n).sort(), [2, 5, 8]);
  // A site without the statistics ignores them.
  assert.deepEqual(await restore(accounts, lines, 99), {});
  for (const db of [from, to, accounts]) db.close();
});
