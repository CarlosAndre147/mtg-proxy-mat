const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { gzipSync } = require("node:zlib");
const { createApp } = require("../server/app.cjs");
const { createAccountSync } = require("../src/account/account-sync.js");
const Storage = require("../src/core/persistence.js");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const options = { skip: !sqlite && "node:sqlite is not available" };
const ORIGIN = "https://site.test";

// A Google that answers any code "name" with that person's identity.
function google(change = (claims) => claims) {
  const calls = [];
  const nonces = new Map();
  return {
    calls,
    nonces,
    fetch: async (url, { body }) => {
      const sent = Object.fromEntries(new URLSearchParams(body));
      calls.push({ url, sent });
      const claims = change({
        iss: "https://accounts.google.com",
        aud: "client",
        exp: Date.now() / 1000 + 3600,
        sub: "g-" + sent.code,
        given_name: sent.code,
        email: `${sent.code.toLowerCase()}@example.com`,
        email_verified: true,
        nonce: nonces.get(sent.code),
      });
      const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
      return Response.json({ id_token: `${part({})}.${part(claims)}.x` });
    },
  };
}

async function start(t, extra = {}, fake = google()) {
  const dataDir =
    extra.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), "proxy-account-"));
  const app = createApp({
    root: dataDir,
    dataDir,
    fetch: fake.fetch,
    account: {
      origin: ORIGIN,
      clientId: "client",
      clientSecret: "secret",
      ...extra.account,
    },
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let closed = false;
  const close = async () => {
    if (!closed) ((closed = true), await app.close());
  };
  t.after(close);
  const jar = () => {
    const cookies = new Map();
    const call = async (target, init = {}) => {
      const response = await fetch(base + target, {
        redirect: "manual",
        ...init,
        headers: {
          cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
          ...init.headers,
        },
      });
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (/Max-Age=0\b/.test(line)) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    };
    const login = async (who, { state } = {}) => {
      const to = new URL(
        (await call("/api/account/sign-in")).headers.get("location"),
      );
      fake.nonces.set(who, to.searchParams.get("nonce"));
      return call(
        `/api/account/callback?code=${who}&state=${state ?? to.searchParams.get("state")}`,
      );
    };
    return { call, cookies, login };
  };
  return { app, base, jar, fake, dataDir, close };
}

const card = (name, qty = 1) => ({
  name,
  qty,
  section: "mainboard",
  lang: "en",
  prints: [{ id: name, set: "tst", collector_number: "1", lang: "en" }],
  printIndex: 0,
});
function record(id, title, qty = 1) {
  const deck = {
    id,
    title,
    libraryId: id,
    selected: true,
    cards: [card("A", qty)],
    deferredEntries: [],
    failedEntries: [],
    originalEntries: [],
  };
  return {
    id,
    title,
    updated: 1,
    sig: Storage.deckSignature(deck),
    base: Storage.deckSignature(deck, true),
    deck,
    settings: {},
  };
}

function memory() {
  const stores = { decks: new Map(), state: new Map() };
  const clone = (v) => (v === undefined ? v : structuredClone(v));
  return {
    ...Storage,
    stores,
    put: async (s, row) => void stores[s].set(row.id, clone(row)),
    get: async (s, id) => clone(stores[s].get(id)),
    list: async (s) =>
      [...stores[s].values()].map(({ id, title, sig, base, hist }) => ({
        id,
        title,
        sig,
        base,
        hist,
      })),
    remove: async (s, id) => void stores[s].delete(id),
    removeIf: async (s, id, ok) =>
      stores[s].has(id) && ok(clone(stores[s].get(id)))
        ? stores[s].delete(id)
        : false,
    update: async (s, id, decide) => {
      const next = decide(clone(stores[s].get(id)));
      if (next) stores[s].set(id, clone(next));
      return next || null;
    },
  };
}
let serial = 0;
async function device(server, who) {
  const browser = server.jar();
  await browser.login(who);
  const ask = async (target, init) => {
    const response = await browser.call("/api/account" + target, init);
    if (!response.ok) {
      const error = Error("HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return response;
  };
  const account = (await (await ask("")).json()).account.id;
  const storage = memory(),
    moves = [],
    splits = [];
  const api = {
    changes: async (since) => (await ask("/decks?since=" + since)).json(),
    read: async (id) => {
      const r = await ask("/decks/" + id);
      return { rev: Number(r.headers.get("x-rev")), record: await r.json() };
    },
    write: async (id, base, value) =>
      (
        await ask(`/decks/${id}?base=${base}`, {
          method: "PUT",
          body: gzipSync(JSON.stringify(value)),
        })
      ).json(),
    remove: async (id, base) =>
      (await ask(`/decks/${id}?base=${base}`, { method: "DELETE" })).json(),
  };
  const engine = createAccountSync({
    storage,
    api,
    newId: () => "new-" + ++serial,
    onMoved: (m) => moves.push(m),
    onSplit: (deck) => splits.push(deck),
  });
  return {
    ...browser,
    ask,
    api,
    account,
    storage,
    engine,
    moves,
    splits,
    sync: () => engine.sync(account),
    save: (row) => storage.put("decks", row),
    drop: (id) => storage.remove("decks", id),
    decks: () =>
      [...storage.stores.decks.values()]
        .map((r) => [r.title, r.deck.cards[0].qty])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  };
}

test("without the Google keys nothing is offered and nothing breaks", options, async (t) => {
  const { jar } = await start(t, { account: { clientSecret: undefined } });
  const { call } = jar();
  assert.deepEqual(await (await call("/api/account")).json(), { login: false });
  assert.equal((await call("/api/account/sign-in")).status, 404);
  assert.equal((await call("/api/account/decks")).status, 401);
});

test("signing in: what goes to Google, what comes back, and the cookie", options, async (t) => {
  const server = await start(t);
  const { call, cookies, login } = server.jar();
  assert.deepEqual(await (await call("/api/account")).json(), {
    login: true,
    account: null,
  });
  const to = new URL((await call("/api/account/sign-in")).headers.get("location"));
  assert.equal(to.origin, "https://accounts.google.com");
  assert.equal(to.searchParams.get("scope"), "openid email profile");
  assert.equal(to.searchParams.get("redirect_uri"), ORIGIN + "/api/account/callback");
  assert.equal(to.searchParams.get("code_challenge_method"), "S256");
  const back = await login("Ana");
  assert.equal(back.headers.get("location"), "/#signed-in");
  const line = back.headers.getSetCookie().find((c) => c.startsWith("__Host-session"));
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
    assert.ok(line.includes(flag), flag);
  assert.ok(server.fake.calls[0].sent.code_verifier.length > 40);
  assert.equal((await (await call("/api/account")).json()).account.name, "Ana");
  // Only a hash of the cookie is stored.
  const raw = fs
    .readdirSync(server.dataDir)
    .map((f) => fs.readFileSync(path.join(server.dataDir, f), "latin1"))
    .join("");
  assert.ok(!raw.includes(cookies.get("__Host-session")));
  assert.equal((await call("/api/account/sign-out", { method: "POST" })).status, 200);
  assert.equal((await (await call("/api/account")).json()).account, null);
  // Back to the page the person left, and never to another site.
  for (const [from, page] of [
    ["/pt", "/pt"],
    ["//mal.test", "/"],
    ["/pt/../x", "/"],
  ]) {
    const start = await call(
      "/api/account/sign-in?return=" + encodeURIComponent(from),
    );
    const { searchParams } = new URL(start.headers.get("location"));
    server.fake.nonces.set("Ana", searchParams.get("nonce"));
    const end = await call(
      "/api/account/callback?code=Ana&state=" + searchParams.get("state"),
    );
    assert.equal(end.headers.get("location"), page + "#signed-in");
  }
});

test("a sign-in that does not match is refused", options, async (t) => {
  const plain = await start(t);
  const other = plain.jar();
  assert.equal(
    (await other.login("Ana", { state: "another" })).headers.get("location"),
    "/#sign-in-failed",
  );
  assert.equal(
    (await plain.jar().call("/api/account/callback?code=Ana&state=")).headers.get("location"),
    "/#sign-in-failed",
  );
  for (const change of [
    (c) => ({ ...c, aud: "another site" }),
    (c) => ({ ...c, iss: "https://mal.test" }),
    (c) => ({ ...c, exp: Date.now() / 1000 - 3600 }),
    (c) => ({ ...c, nonce: "another" }),
    (c) => ({ ...c, sub: undefined }),
  ]) {
    const browser = (await start(t, {}, google(change))).jar();
    assert.equal(
      (await browser.login("Ana")).headers.get("location"),
      "/#sign-in-failed",
    );
    assert.equal(browser.cookies.has("__Host-session"), false);
  }
});

test("another site cannot use the visitor's account", options, async (t) => {
  const server = await start(t);
  const ana = await device(server, "Ana");
  for (const from of ["cross-site", "same-site"])
    for (const [target, method] of [
      ["", "GET"],
      ["", "DELETE"],
      ["/sign-out", "POST"],
      ["/decks", "GET"],
    ])
      assert.equal(
        (
          await ana.call("/api/account" + target, {
            method,
            headers: { "sec-fetch-site": from },
          })
        ).status,
        403,
      );
  assert.equal((await ana.call("/api/account/decks")).status, 200);
});

test("the address is kept only when Google verified it, and stays on the server", options, async (t) => {
  let claims = {};
  const server = await start(t, {}, google((c) => ({ ...c, ...claims })));
  const { call, login } = server.jar();
  const kept = () => server.app.db.prepare("SELECT email FROM accounts").get().email;
  const logged = [];
  t.mock.method(console, "error", (...line) => logged.push(line.join(" ")));
  t.mock.method(console, "log", (...line) => logged.push(line.join(" ")));

  claims = { email_verified: false };
  await login("Ana");
  assert.equal(kept(), null);
  claims = {};
  await login("Ana");
  assert.equal(kept(), "ana@example.com");
  // Every sign-in brings the current one.
  claims = { email: "ana.new@example.com" };
  await login("Ana");
  assert.equal(kept(), "ana.new@example.com");
  // Google may leave it out. What was there is still the last one known.
  claims = { email: undefined, email_verified: undefined };
  await login("Ana");
  assert.equal(kept(), "ana.new@example.com");
  for (const email of ["no at sign", "a@b\nc@example.com", 7, "x".repeat(260) + "@example.com"]) {
    claims = { email };
    await login("Ana");
    assert.equal(kept(), "ana.new@example.com");
  }

  const answers = [];
  for (const target of ["", "/decks", "/stats", "/stats/accounts", "/stats/accounts.csv"]) {
    const response = await call("/api/account" + target);
    answers.push(JSON.stringify([...response.headers]) + (await response.text()));
  }
  assert.deepEqual(Object.keys(JSON.parse(await (await call("/api/account")).text()).account), ["id", "name"]);
  assert.ok(![...answers, ...logged].some((text) => /example\.com/.test(text)));

  assert.equal((await call("/api/account", { method: "DELETE" })).status, 200);
  assert.equal(server.app.db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n, 0);
});

test("a database from before the addresses gains the column and loses nothing", options, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-account-"));
  const { DatabaseSync } = require("node:sqlite");
  const old = new DatabaseSync(path.join(dataDir, "proxy-mat.db"));
  old.exec(`CREATE TABLE accounts (
      id TEXT PRIMARY KEY, google TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    INSERT INTO accounts VALUES ('old', 'g-Ana', 'Ana', 3, 5)`);
  old.close();
  const read = (app) => ({ ...app.db.prepare("SELECT * FROM accounts").get() });
  const first = await start(t, { dataDir });
  assert.deepEqual(read(first.app), { id: "old", google: "g-Ana", name: "Ana", rev: 3, created_at: 5, email: null });
  await first.jar().login("Ana");
  await first.close();
  // Opening it again finds the column already there.
  const second = await start(t, { dataDir });
  assert.deepEqual(read(second.app), { id: "old", google: "g-Ana", name: "Ana", rev: 3, created_at: 5, email: "ana@example.com" });
});

test("a session ends when it expires", options, async (t) => {
  let now = Date.now();
  const { jar } = await start(t, { account: { now: () => now } });
  const { call, login } = jar();
  await login("Ana");
  now += 100 * 86400000;
  // The visit renews it, so it outlives the first 180 days.
  assert.ok((await (await call("/api/account")).json()).account);
  now += 100 * 86400000;
  assert.ok((await (await call("/api/account")).json()).account);
  now += 181 * 86400000;
  assert.equal((await (await call("/api/account")).json()).account, null);
});

test("decks go from one device to the other and follow edits and deletions", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana"),
    stranger = await device(server, "Bia");
  await pc.save(record("d1", "Alfa"));
  await pc.save(record("d2", "Beta"));
  assert.equal((await pc.sync()).sent, 2);
  assert.equal((await phone.sync()).received, 2);
  assert.deepEqual(phone.storage.stores.decks.get("d1"), record("d1", "Alfa"));
  await phone.save(record("d1", "Alfa", 4));
  await phone.drop("d2");
  await phone.sync();
  await pc.sync();
  assert.deepEqual(pc.decks(), [["Alfa", 4]]);
  await stranger.sync();
  assert.deepEqual(stranger.decks(), []);
  await assert.rejects(stranger.api.read("d1"), { status: 404 });
  // With nothing new, nothing moves.
  assert.deepEqual(await pc.sync(), { received: 0, sent: 0, problem: "" });
});

test("a deck changed on both sides becomes two", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  await phone.sync();
  await pc.save(record("d1", "Alfa", 2));
  await phone.save(record("d1", "Alfa", 3));
  await pc.sync();
  await phone.sync();
  await pc.sync();
  const both = [
    ["Alfa", 2],
    ["Alfa (1)", 3],
  ];
  assert.deepEqual(phone.decks(), both);
  assert.deepEqual(pc.decks(), both);
  // Only the device whose deck got another name has something to tell.
  assert.deepEqual(phone.splits, [{ title: "Alfa", copy: "Alfa (1)" }]);
  assert.deepEqual(pc.splits, []);
  assert.equal(phone.moves[0].from, "d1");
  assert.equal(
    phone.storage.stores.decks.get(phone.moves[0].to).sig,
    phone.moves[0].sig,
  );
});

test("an edit wins over a deletion, on either side", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.save(record("d2", "Beta"));
  await pc.sync();
  await phone.sync();
  await pc.drop("d1");
  await pc.save(record("d2", "Beta", 5));
  await phone.save(record("d1", "Alfa", 7));
  await phone.drop("d2");
  await pc.sync();
  await phone.sync();
  await pc.sync();
  const both = [
    ["Alfa", 7],
    ["Beta", 5],
  ];
  assert.deepEqual(phone.decks(), both);
  assert.deepEqual(pc.decks(), both);
});

test("undoing a deletion brings the deck back everywhere", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  await phone.sync();
  await pc.drop("d1");
  await pc.sync();
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  await phone.sync();
  assert.deepEqual(phone.decks(), [["Alfa", 1]]);
});

test("the same deck imported on both devices before signing in is one deck", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await phone.save(record("x9", "Alfa"));
  await pc.sync();
  await phone.sync();
  await pc.sync();
  assert.deepEqual(phone.decks(), [["Alfa", 1]]);
  assert.deepEqual(pc.decks(), [["Alfa", 1]]);
  assert.deepEqual(
    phone.moves.map((m) => [m.from, m.to]),
    [["x9", "d1"]],
  );
});

test("another person signing in on the same browser does not take the decks", options, async (t) => {
  const server = await start(t);
  const ana = await device(server, "Ana"),
    bia = await device(server, "Bia");
  await ana.save(record("d1", "Alfa"));
  await ana.sync();
  const engine = createAccountSync({
    storage: ana.storage,
    api: bia.api,
    newId: () => "x",
  });
  await ana.save(record("d2", "Da Bia"));
  await engine.sync(bia.account);
  await bia.sync();
  assert.deepEqual(bia.decks(), [["Da Bia", 1]]);
  await ana.save(record("d1", "Alfa", 3));
  await ana.sync();
  assert.equal((await ana.api.read("d1")).record.deck.cards[0].qty, 3);
  await assert.rejects(ana.api.read("d2"), { status: 404 });
});

test("an answer lost on the way does not double or lose a deck", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  const write = pc.api.write;
  pc.api.write = async (...args) => {
    await write(...args);
    throw Error("offline");
  };
  await assert.rejects(pc.sync());
  pc.api.write = write;
  await pc.sync();
  assert.deepEqual(pc.decks(), [["Alfa", 1]]);
  assert.equal((await pc.api.changes(0)).decks.length, 1);
});

test("an account restored from an older backup gets the decks again", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.save(record("d2", "Beta"));
  await pc.sync();
  await pc.call("/api/account", { method: "DELETE" });
  await pc.login("Ana");
  await pc.sync();
  assert.deepEqual(
    (await pc.api.changes(0)).decks.map((d) => d.id),
    ["d1", "d2"],
  );
});

test("a deck that changes while the account answers is not overwritten", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  await phone.sync();
  await pc.save(record("d1", "Alfa", 2));
  await pc.sync();
  const read = phone.api.read;
  phone.api.read = async (id) => {
    const got = await read(id);
    await phone.save(record("d1", "Alfa", 9));
    phone.api.read = read;
    return got;
  };
  await phone.sync();
  await phone.sync();
  await pc.sync();
  assert.deepEqual(phone.decks(), [
    ["Alfa", 2],
    ["Alfa (1)", 9],
  ]);
  assert.deepEqual(pc.decks(), phone.decks());
});

test("limits: size, number of decks and content", options, async (t) => {
  const server = await start(t, { account: { decks: { maxDecks: 1, maxPacked: 5000 } } });
  const pc = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.save(record("d2", "Beta"));
  const result = await pc.sync();
  assert.equal(result.sent, 1);
  assert.equal(result.problem, "full");
  // Changing the deck that is already there still works.
  await pc.save(record("d1", "Alfa", 2));
  assert.equal((await pc.sync()).sent, 1);
  const put = async (body, id = "d1") =>
    (await pc.call(`/api/account/decks/${id}?base=2`, { method: "PUT", body })).status;
  assert.equal(await put("não é gzip"), 400);
  assert.equal(await put(gzipSync("{}")), 400);
  assert.equal(await put(gzipSync(JSON.stringify(record("d2", "B")))), 400);
  assert.equal(await put(Buffer.alloc(6000)), 413);
  assert.equal(await put(gzipSync(JSON.stringify(record("d1", "B"))), "..%2f"), 400);
});

test("a link from an account shows the deck as it is now, and goes with it", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana");
  const visitor = server.jar();
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  const make = async (decks) =>
    pc.call("/api/account/links", {
      method: "POST",
      body: JSON.stringify({ decks, settings: { paper: "a4" } }),
    });
  assert.equal((await make(["nenhum"])).status, 400);
  const { id } = await (await make(["d1"])).json();
  assert.equal((await (await make(["d1"])).json()).id, id);
  const open = async () => visitor.call("/api/links/" + id);
  const first = await (await open()).json();
  assert.equal(first.decks[0].cards[0].qty, 1);
  assert.equal(first.settings.paper, "a4");
  assert.ok(!JSON.stringify(first).includes("libraryId"));
  await pc.save(record("d1", "Alfa", 6));
  await pc.sync();
  assert.equal((await (await open()).json()).decks[0].cards[0].qty, 6);
  assert.equal(await pc.engine.holds(pc.account, [{ id: "d1", sig: record("d1", "Alfa", 6).sig }]), true);
  assert.equal(await pc.engine.holds(pc.account, [{ id: "d1", sig: "velha" }]), false);
  await pc.drop("d1");
  await pc.sync();
  assert.equal((await open()).status, 404);
});

test("deleting the account erases everything it kept", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  assert.equal((await pc.call("/api/account", { method: "DELETE" })).status, 200);
  await assert.rejects(phone.api.changes(0), { status: 401 });
  await server.close();
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(path.join(server.dataDir, "proxy-mat.db"));
  for (const table of ["accounts", "sessions", "decks", "account_links"])
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
  db.close();
});

test("decks cleared from the browser while signed out come back on signing in", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.sync();
  await phone.sync();
  await pc.drop("d1");
  await pc.engine.arrive(pc.account);
  await pc.sync();
  await phone.sync();
  assert.deepEqual(pc.decks(), [["Alfa", 1]]);
  assert.deepEqual(phone.decks(), [["Alfa", 1]]);
});

test("an account made again is noticed by a device that stayed behind", options, async (t) => {
  let now = 1000;
  const server = await start(t, { account: { now: () => now } });
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await phone.save(record("d1", "Alfa"));
  await phone.sync();
  await pc.call("/api/account", { method: "DELETE" });
  now += 1000;
  await pc.login("Ana");
  await phone.login("Ana");
  for (const n of [1, 2, 3, 4]) {
    await pc.save(record("d9", "Nova", n));
    await pc.sync();
  }
  await phone.sync();
  await pc.sync();
  assert.deepEqual(pc.decks(), [
    ["Alfa", 1],
    ["Nova", 4],
  ]);
  assert.deepEqual(phone.decks(), pc.decks());
});

test("a deck made to expand is refused, and so are uploads left open", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana");
  const junk = { ...record("d1", "Alfa"), lixo: "x".repeat(5e6) };
  const body = gzipSync(JSON.stringify(junk));
  assert.ok(body.length < 20000);
  assert.equal(
    (await pc.call("/api/account/decks/d1", { method: "PUT", body })).status,
    400,
  );
  const cookie = [...pc.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  const open = [1, 2].map(() => {
    const req = require("node:http").request(server.base + "/api/account/decks/d1", {
      method: "PUT",
      headers: { cookie, "content-length": 1000 },
    });
    req.on("error", () => {});
    req.write("a");
    return req;
  });
  await new Promise((r) => setTimeout(r, 100));
  const good = gzipSync(JSON.stringify(record("d1", "Alfa")));
  const put = async () =>
    (await pc.call("/api/account/decks/d1", { method: "PUT", body: good })).status;
  assert.equal(await put(), 429);
  for (const req of open) req.destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(await put(), 200);
});

test("links of an account have a limit", options, async (t) => {
  const server = await start(t, { account: { decks: { maxLinks: 1 } } });
  const pc = await device(server, "Ana");
  await pc.save(record("d1", "Alfa"));
  await pc.save(record("d2", "Beta"));
  await pc.sync();
  const make = async (...decks) =>
    (
      await pc.call("/api/account/links", {
        method: "POST",
        body: JSON.stringify({ decks }),
      })
    ).status;
  assert.equal(await make("d1"), 201);
  assert.equal(await make("d1"), 201);
  assert.equal(await make("d2"), 507);
});

const H = require("../src/core/deck-history.js");
// The deck as the page keeps it, with a face so that it can be printed.
function told(row, change) {
  const deck = structuredClone(row.deck);
  deck.cards[0].faces = ["face"];
  change(deck);
  const sig = Storage.deckSignature(deck);
  return { ...row, deck, sig, base: Storage.deckSignature(deck, true), hist: H.mark(deck.history) };
}
const types = (device, id) =>
  H.view(device.storage.stores.decks.get(id).deck.history).map((e) => e.type);

test("a PDF made on one device is known on the other, and never doubles a deck", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(told(record("d1", "Alfa"), (d) => H.record(d, { at: 0 })));
  await pc.sync();
  await phone.sync();
  // Printed here, edited there, before either one heard of the other.
  const here = pc.storage.stores.decks.get("d1");
  await pc.save(told(here, (d) => H.printed(d, H.missing([d], {}), { at: 1, sheets: 1 })));
  const there = phone.storage.stores.decks.get("d1");
  await phone.save(
    told(there, (d) => {
      d.cards[0].qty = 3;
      H.record(d, { at: 2 });
    }),
  );
  await phone.sync();
  await pc.sync();
  await phone.sync();
  for (const device of [pc, phone]) {
    assert.deepEqual(device.decks(), [["Alfa", 3]]);
    assert.deepEqual(types(device, "d1"), ["edit", "pdf", "import"]);
    assert.equal(
      H.missing([device.storage.stores.decks.get("d1").deck], {}).cards,
      2,
    );
  }
  // Settled: one more pass on each side moves nothing.
  for (const device of [pc, phone, pc])
    assert.deepEqual(await device.sync(), { received: 0, sent: 0, problem: "" });
});

test("two PDFs of the same deck, one on each device, both stay", options, async (t) => {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(told(record("d1", "Alfa"), (d) => H.record(d, { at: 0 })));
  await pc.sync();
  await phone.sync();
  for (const [device, at] of [[pc, 1], [phone, 2]])
    await device.save(
      told(device.storage.stores.decks.get("d1"), (d) =>
        H.printed(d, H.missing([d], {}), { at, sheets: 1 }),
      ),
    );
  await pc.sync();
  await phone.sync();
  await pc.sync();
  for (const device of [pc, phone]) {
    assert.deepEqual(types(device, "d1"), ["pdf", "pdf", "import"]);
    assert.deepEqual(device.decks(), [["Alfa", 1]]);
  }
});

test("an older page that knows no history does not erase it", options, async (t) => {
  const server = await start(t);
  const ana = await device(server, "Ana");
  const row = told(record("d1", "Alfa"), (d) => H.record(d, { at: 0 }));
  await ana.save(row);
  await ana.sync();
  const { rev } = await ana.api.write("d1", 1, { ...row, hist: undefined, deck: { ...row.deck, history: undefined } });
  assert.equal(rev, 1);
  assert.ok((await ana.api.read("d1")).record.deck.history);
});
