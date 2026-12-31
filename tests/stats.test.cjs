const { test, after } = require("node:test"),
  assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm");
const { createApp } = require("../server/app.cjs");
const { MODES } = require("../src/core/precon-modes.js");
const { EVENTS, TOOLS, TYPES, GAME, VIEW } = require("../server/usage.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const options = { skip: !sqlite && "node:sqlite unavailable" };
const DAY = 86400000,
  NOW = Date.parse("2026-12-26T12:00:00Z");
const open = new Set();
after(() => Promise.all([...open].map((app) => app.close())));

async function site({ owner = "the-owner" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-stats-"));
  fs.writeFileSync(
    path.join(root, ".precons.json"),
    JSON.stringify({ Aang_TLE: { name: "Aang", slug: "aang", themes: ["allies"], colors: "WU" } }),
  );
  const app = createApp({
    root,
    dataDir: root,
    cards: { update: false },
    account: { origin: "https://site.test", clientId: "c", clientSecret: "s", owner },
    usage: { now: () => NOW },
  });
  open.add(app);
  for (const id of ["the-owner", "a-visitor"]) {
    app.db.prepare("INSERT INTO accounts (id, google, name, created_at, email) VALUES (?, ?, ?, ?, ?)").run(id, id, "Name", NOW, id + "@example.com");
    app.db
      .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
      .run(createHash("sha256").update("token-" + id).digest("base64url"), id, Date.now() + 100 * DAY);
  }
  await new Promise((ok) => app.server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${app.server.address().port}/api/account`;
  const as = (who) => (target, init = {}) =>
    fetch(base + target, { ...init, headers: { ...(who && { cookie: `__Host-session=token-${who}` }), ...init.headers } });
  const add = app.usage.db.prepare("INSERT INTO counts VALUES (?, ?, ?, ?, ?)");
  return { app, as, owner: as("the-owner"), add: (...row) => add.run(...row) };
}

test("the numbers open for the owner and for nobody else", options, async () => {
  const s = await site();
  const routes = ["/stats", "/stats.csv", "/stats/card?name=Aang", "/stats/accounts", "/stats/accounts.csv"];
  for (const route of routes) {
    assert.equal((await s.owner(route)).status, 200, route);
    for (const [who, status] of [["a-visitor", 404], ["", 401], ["made-up", 401]]) {
      const refused = await s.as(who)(route);
      assert.equal(refused.status, status, `${who} ${route}`);
      assert.deepEqual(Object.keys(await refused.json()), ["error"]);
    }
    assert.equal((await s.owner(route, { method: "POST" })).status, 405);
    assert.equal((await s.owner(route, { headers: { "Sec-Fetch-Site": "same-site" } })).status, 403);
    assert.match((await s.owner(route)).headers.get("cache-control"), /no-store/);
  }
  assert.equal((await (await s.owner("")).json()).account.owner, true);
  assert.ok(!("owner" in (await (await s.as("a-visitor")("")).json()).account));
});

test("what the owner does on the site is not counted", options, async () => {
  const s = await site(),
    origin = `http://127.0.0.1:${s.app.server.address().port}`,
    agent = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36" };
  const counted = () => s.app.usage.db.prepare("SELECT name, sum(n) AS n FROM counts GROUP BY name ORDER BY name").all().map((row) => [row.name, row.n]);
  const visit = async (who) => {
    const headers = { ...agent, ...(who && { cookie: `__Host-session=token-${who}` }) };
    s.app.usage.arrival({ method: "GET", headers: { ...headers, host: "x", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }, "/");
    const sent = await fetch(origin + "/api/usage", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ v: 1, events: [["tool", { name: "history" }, 0]] }),
    });
    assert.equal(sent.status, 204);
  };
  await visit("the-owner");
  assert.deepEqual(counted(), []);
  await visit("a-visitor");
  await visit("");
  const totals = Object.fromEntries(counted());
  assert.equal(totals["arrival.page"], 2);
  assert.equal(Object.entries(totals).find(([name]) => name.startsWith("tool"))?.[1], 2);
});

test("the owner's browser stays out of the numbers after signing out", options, async () => {
  const s = await site(),
    origin = `http://127.0.0.1:${s.app.server.address().port}`;
  const count = async (cookie) => {
    await fetch(origin + "/api/usage", {
      method: "POST",
      headers: { cookie, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36", "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ v: 1, events: [["tool", { name: "history" }, 0]] }),
    });
    return s.app.usage.db.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM counts").get().n;
  };
  const given = async (who, route = "", init) => (await s.as(who)(route, init)).headers.getSetCookie();
  const marks = (lines) => lines.filter((line) => line.includes("uncounted"));
  for (const who of ["a-visitor", "", "made-up"]) assert.deepEqual(marks(await given(who)), []);
  assert.match(marks(await given("the-owner")).join(), /^__Host-uncounted=1; Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax$/);
  // Signing out closes the session and leaves the mark.
  assert.deepEqual(marks(await given("the-owner", "/sign-out", { method: "POST" })), []);
  assert.equal(await count("__Host-uncounted=1"), 0);
  assert.equal(await count("__Host-uncounted="), 1);
  // It opens nothing.
  assert.equal((await fetch(origin + "/api/account/stats", { headers: { cookie: "__Host-uncounted=1" } })).status, 401);
});

test("the accounts leave the owner's out and are listed as they arrived", options, async () => {
  const s = await site(),
    { db } = s.app;
  const account = db.prepare("INSERT INTO accounts (id, google, name, created_at, email) VALUES (?1, ?1, ?2, ?3, ?4)"),
    deck = db.prepare("INSERT INTO decks (account, id, rev, sig, body) VALUES (?, ?, 1, '', ?)"),
    link = db.prepare("INSERT INTO account_links VALUES (?, ?, ?, '')");
  account.run("early", '=Zé "Jr"', NOW - 3 * DAY, null);
  account.run("late", "Bia", NOW + 1000, "bia@example.com");
  for (const [who, id, body] of [["the-owner", "1", "x"], ["the-owner", "2", "x"], ["late", "1", "x"], ["late", "2", "x"], ["late", "3", null]])
    deck.run(who, id, body);
  link.run("1", "the-owner", "a");
  link.run("2", "late", "a");
  db.prepare("INSERT INTO links VALUES ('l', '', x'00', 0)").run();
  const { accounts } = await (await s.owner("/stats?from=2026-12-26&to=2026-12-26")).json();
  const everyone = [
    { email: null, name: '=Zé "Jr"', at: NOW - 3 * DAY, decks: 0 },
    { email: "a-visitor@example.com", name: "Name", at: NOW, decks: 0 },
    { email: "bia@example.com", name: "Bia", at: NOW + 1000, decks: 2 },
  ];
  assert.deepEqual(accounts, {
    accounts: 3, created: 2, signedIn: 1, decks: 2, withDecks: 1, links: 1, accountLinks: 1, list: everyone,
  });
  assert.deepEqual(await (await s.owner("/stats/accounts")).json(), { list: everyone });

  const file = await s.owner("/stats/accounts.csv");
  assert.match(file.headers.get("content-disposition"), /attachment; filename="proxy-mat-accounts-2026-12-26\.csv"/);
  assert.match(file.headers.get("content-type"), /text\/csv/);
  // The clock of Brazil, and a name that a spreadsheet would run as a formula.
  assert.equal(
    Buffer.from(await file.arrayBuffer()).toString(),
    "\ufeffemail;name;arrived;decks\r\n" +
      ";\"'=Zé \"\"Jr\"\"\";2026-12-23 09:00:00;0\r\n" +
      "a-visitor@example.com;Name;2026-12-26 09:00:00;0\r\n" +
      "bia@example.com;Bia;2026-12-26 09:00:01;2\r\n",
  );

  // The page starts with a few and asks for the others.
  for (let i = 0; i < 40; i++) account.run("more" + i, "N", NOW + 2000 + i, null);
  const long = (await (await s.owner("/stats")).json()).accounts;
  assert.equal(long.accounts, 43);
  assert.equal(long.list.length, 12);
  assert.deepEqual(long.list.slice(0, 3), everyone);
  assert.equal((await (await s.owner("/stats/accounts")).json()).list.length, 43);
});

test("to anyone but the owner the page is an address that does not exist", options, async () => {
  const s = await site();
  const root = path.dirname(s.app.usage.db.location());
  fs.writeFileSync(path.join(root, ".stats.html"), "<h1>Numbers</h1>");
  fs.writeFileSync(path.join(root, "404.html"), "<h1>Nothing here</h1>");
  const ask = async (who, address) => {
    const { port } = s.app.server.address();
    const res = await fetch(`http://127.0.0.1:${port}${address}`, {
      redirect: "manual",
      headers: who ? { cookie: `__Host-session=token-${who}` } : {},
    });
    const headers = Object.fromEntries(res.headers);
    delete headers.date;
    return { status: res.status, headers, text: await res.text() };
  };
  const page = await ask("the-owner", "/stats");
  assert.equal(page.status, 200);
  assert.equal(page.text, "<h1>Numbers</h1>");
  assert.equal(page.headers["cache-control"], "no-store");
  const nothing = await ask("", "/no-such-page");
  assert.equal(nothing.status, 404);
  for (const who of ["", "a-visitor", "made-up"])
    for (const address of ["/stats", "/stats/", "/%73tats", "/stats?period=7"])
      assert.deepEqual(await ask(who, address), nothing, `${who} ${address}`);
  for (const address of ["/.stats", "/.stats.html", "/stats.html"])
    assert.equal((await ask("", address)).status, 404, address);
});

test("without an owner in the settings nobody opens them", options, async () => {
  for (const owner of [undefined, ""]) {
    const s = await site({ owner: owner ?? "" });
    assert.equal((await s.owner("/stats")).status, 404);
  }
});

test("a period adds up its own days and compares only with a full one", options, async () => {
  const s = await site();
  s.add("2026-12-26", "arrival.page", "/", 5, 0);
  s.add("2026-12-20", "arrival.page", "/guide", 3, 0);
  s.add("2026-12-19", "arrival.page", "/", 7, 0);
  s.add("2026-12-26", "pdf.sheets", "12", 2, 21);
  s.add("2026-12-26", "print.precon", "Aang_TLE", 2, 0);
  s.add("2026-12-25", "visitor.active", "7", 4, 0);
  s.add("2026-12-24", "visitor.active", "7", 9, 0);
  s.add("2026-12-26", "vital.lcp", "app:phone:+", 4, 40000);
  const read = async (query) => (await s.owner("/stats" + query)).json();

  const week = await read("?from=2026-12-20&to=2026-12-26");
  assert.deepEqual(week.range, { from: "2026-12-20", to: "2026-12-26", days: 7 });
  assert.equal(week.counts["arrival.page"].n, 8);
  assert.deepEqual(week.days["2026-12-26"], { arrivals: 5, pdfs: 2, sheets: 21 });
  // The counting began in the middle of the week before.
  assert.equal(week.previous, null);
  assert.equal(week.daysBefore, null);
  assert.deepEqual(week.precons.printed, [{ precon: "Aang_TLE", n: 2, name: "Aang", slug: "aang", themes: ["allies"], colors: "WU" }]);
  // Measured each day: the last one counts, not the sum.
  assert.deepEqual(week.active, { 7: 4 });
  assert.deepEqual(week.speed["lcp:app:phone"], { n: 4, p75: "+" });

  s.add("2026-12-13", "arrival.page", "/", 1, 0);
  const compared = await read("?from=2026-12-20&to=2026-12-26");
  assert.deepEqual(compared.previous, { from: "2026-12-13", to: "2026-12-19" });
  assert.deepEqual(compared.daysBefore, { "2026-12-13": { arrivals: 1 }, "2026-12-19": { arrivals: 7 } });
  assert.equal((await read("?from=2026-12-19&to=2026-12-19")).counts["arrival.page"].n, 7);
  assert.equal((await read("")).range.days, 30);
  for (const wrong of ["?from=2026-12-27&to=2026-12-26", "?from=2026-02-30&to=2026-12-26", "?from=x", "?to=9999"])
    assert.equal((await s.owner("/stats" + wrong)).status, 400, wrong);
});

test("a card that few decks have does not show, not even by name", options, async () => {
  const s = await site();
  s.app.usage.db.exec(`INSERT INTO cards VALUES ('2026-12', 'Aang', 'tle', 4, 5, 3), ('2026-12', 'Aang', 'c21', 1, 1, 0),
    ('2026-12', 'Rare', 'tle', 2, 2, 0), ('2026-10', 'Old', 'tle', 9, 9, 0)`);
  const { cards, commanders } = await (await s.owner("/stats?from=2026-12-01&to=2026-12-26")).json();
  assert.deepEqual(cards, [{ card: "Aang", decks: 5, copies: 6 }]);
  assert.deepEqual(commanders, [{ card: "Aang", decks: 3 }]);
  const prints = async (name) =>
    (await (await s.owner(`/stats/card?name=${name}&from=2026-12-01&to=2026-12-26`)).json()).prints;
  assert.deepEqual(await prints("Aang"), [{ set_code: "tle", copies: 5, decks: 4 }]);
  assert.deepEqual(await prints("Rare"), []);
  assert.equal((await s.owner("/stats/card")).status, 400);
});

test("the spreadsheet has the counts of the period and nothing of the visits", options, async () => {
  const s = await site();
  s.add("2026-12-26", "print.cost", "2.5", 2, 5.5);
  s.add("2026-11-01", "tool", "undo", 1, 0);
  const res = await s.owner("/stats.csv?from=2026-12-01&to=2026-12-26");
  assert.match(res.headers.get("content-disposition"), /proxy-mat-2026-12-01-2026-12-26\.csv/);
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(), "\ufeffday;name;key;n;total\r\n2026-12-26;print.cost;2.5;2;5,5\r\n");
});

test("the page has a name for everything the site counts", () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "site", "stats.js"), "utf8");
  const labels = vm.runInNewContext(`(${code.match(/const LABELS = (\{[\s\S]*?\n {2}\});/)[1]})`);
  const missing = (kind, keys) => keys.filter((k) => !(k in labels[kind]));
  assert.deepEqual(missing("tool", TOOLS), []);
  assert.deepEqual(missing("type", TYPES), []);
  for (const [kind, keys] of Object.entries({
    way: GAME.WAYS, level: GAME.LEVELS, ghost: GAME.GHOSTS, format: GAME.FORMATS, end: GAME.ENDS, gameTool: GAME.TOOLS,
    work: GAME.WORK.filter((k) => k !== "undone"), by: VIEW.by, sort: VIEW.sort,
  })) {
    assert.deepEqual(missing(kind, keys), [], kind);
    assert.equal(Object.keys(labels[kind]).length, keys.length, kind);
  }
  assert.deepEqual(vm.runInNewContext(code.match(/const REACHED = (\[.*?\]);/)[1]).join(), GAME.REACHED.join());
  // The lists of precons are pages of their own, and not decks.
  assert.deepEqual(missing("page", MODES.map((mode) => mode.path)), []);
  // Every value the closed lists accept, found by asking them.
  const context = { pages: new Map(), precons: new Set() };
  const accepted = (event, field, kind) => {
    const accepts = EVENTS[event].fields(context)[field];
    for (const key of Object.keys(labels[kind])) if (key !== "single") assert.ok(accepts(key), `${kind} ${key}`);
  };
  accepted("import_failed", "from", "source");
  accepted("import_failed", "reason", "reason");
  accepted("pdf_end", "how", "how");
  accepted("pdf_end", "at", "at");
});

test("the page is drawn before its numbers, and keeps none of them", () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, "..", "site", name), "utf8"),
    code = read("stats.js"),
    kept = code.match(/function keepShape\(drawn\) \{[\s\S]*?\n {2}\}/)[0];
  // Titles, notes and heights only: the lists and the figures are never read.
  assert.doesNotMatch(kept, /data|st-list|st-facts|st-tile/);
  assert.match(code, /if \(!state\.data\) \{\s*drawPlaces\(\);/);
  // The script comes with the page and not after it.
  assert.match(read("generate.cjs"), /<script src="\/\$\{stats\.js\}"><\/script>/);
});
