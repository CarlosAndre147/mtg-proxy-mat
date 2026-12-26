const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  { gzipSync } = require("node:zlib");
const { createApp } = require("../server/app.cjs");
const { recognize } = require("../server/deck.cjs");

let sqlite = true,
  sharp = null;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
try {
  sharp = require("sharp");
} catch {}
const needsDb = { skip: !sqlite && "node:sqlite is not available" };
const needsAll = { skip: (!sqlite || !sharp) && "sem sqlite ou sharp" };

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-mat-"));

async function start(t, options = {}) {
  const root = options.root || temp(),
    dataDir = options.dataDir || temp();
  const app = createApp({
    root,
    dataDir,
    fetch: async () => {
      throw Error("sem internet no teste");
    },
    ...options,
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const { port } = app.server.address();
  // Raw http, so nothing is decompressed and the path is not normalised.
  const request = (target, { method = "GET", headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: "127.0.0.1", port, path: target, method, headers },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const data = Buffer.concat(chunks);
            resolve({
              status: res.statusCode,
              headers: res.headers,
              data,
              json: () => JSON.parse(data),
            });
          });
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  let closed = false;
  const close = async () => {
    if (!closed) ((closed = true), await app.close());
  };
  t.after(close);
  return { app, root, dataDir, request, close };
}

function site() {
  const root = temp();
  const write = (name, data) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), data);
  };
  write("index.html", "<p>oi</p>");
  write("index.html.gz", gzipSync("<p>oi</p>"));
  write("app1.0123456789.js", "let a=1");
  write("data/x.json", "{}");
  write(".secret", "x");
  return root;
}

test("static files: cache, gzip, ETag, HEAD and security headers", async (t) => {
  const { request } = await start(t, { root: site() });
  const index = await request("/");
  assert.equal(index.status, 200);
  assert.equal(index.data.toString(), "<p>oi</p>");
  assert.equal(
    index.headers["cache-control"],
    "public, max-age=0, must-revalidate",
  );
  assert.equal(index.headers["x-content-type-options"], "nosniff");
  assert.equal(index.headers["referrer-policy"], "no-referrer");
  assert.ok(index.headers.etag);

  const packed = await request("/", { headers: { "accept-encoding": "gzip" } });
  assert.equal(packed.headers["content-encoding"], "gzip");
  assert.match(packed.headers["content-type"], /text\/html/);
  assert.notEqual(packed.headers.etag, index.headers.etag);

  const cached = await request("/", {
    headers: { "if-none-match": index.headers.etag },
  });
  assert.equal(cached.status, 304);
  assert.equal(cached.data.length, 0);

  const hashed = await request("/app1.0123456789.js");
  assert.match(hashed.headers["cache-control"], /immutable/);

  const head = await request("/data/x.json", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers["content-length"], "2");
  assert.equal(head.data.length, 0);
});

test("static files: no listing, no traversal, no hidden files", async (t) => {
  const { request } = await start(t, { root: site() });
  for (const target of [
    "/data",
    "/data/",
    "/nothing",
    "/.secret",
    "/../package.json",
    "/..%2f..%2fpackage.json",
    "/%2e%2e/%2e%2e/windows/win.ini",
    "/data/..%5c..%5cx",
    "/%E0%A4%A",
    "//etc/passwd",
  ]) {
    const res = await request(target);
    assert.equal(res.status, 404, target);
  }
  assert.equal((await request("/", { method: "POST" })).status, 405);
});

test("the static site survives when the database cannot open", async (t) => {
  const root = site();
  const { request } = await start(t, {
    root,
    dataDir: path.join(root, "index.html", "x"),
  });
  assert.equal((await request("/")).status, 200);
  assert.deepEqual((await request("/api/health")).json(), { ok: true });
  assert.equal((await request("/api/links/aaaaaaaaaa")).status, 503);
});

test("only the three known sites are turned into fixed addresses", () => {
  const url = (input) => recognize(input)?.url || null;
  assert.equal(
    url("https://www.archidekt.com/decks/1/the-first?x=1"),
    "https://archidekt.com/api/decks/1/",
  );
  assert.equal(url("archidekt.com/decks/7"), "https://archidekt.com/api/decks/7/");
  assert.equal(
    url("https://mtgtop8.com/event?e=1&d=2&f=MO&x=http://a"),
    "https://mtgtop8.com/event?e=1&d=2&f=MO",
  );
  assert.equal(url("http://mtgtop8.com/mtgo?d=9"), "https://mtgtop8.com/mtgo?d=9");
  assert.equal(
    url("https://cubecobra.com/cube/deck/ab-1?seat=3"),
    "https://cubecobra.com/cube/deck/download/xmage/ab-1/3",
  );
  for (const bad of [
    "",
    null,
    "https://moxfield.com/decks/x",
    "https://evil.com/archidekt.com/decks/1",
    "https://archidekt.com.evil.com/decks/1",
    "https://archidekt.com@evil.com/decks/1",
    "https://a:b@archidekt.com/decks/1",
    "https://archidekt.com:8443/decks/1",
    "http://127.0.0.1/decks/1",
    "file:///etc/passwd",
    "https://archidekt.com/decks/1abc",
    "https://mtgtop8.com/mtgo?d=1%26x",
    "https://cubecobra.com/cube/deck/a%2F..",
  ])
    assert.equal(url(bad), null, String(bad));
});

const deckRequest = (request, url, ip = "1.1.1.1") =>
  request(`/api/deck?url=${encodeURIComponent(url)}`, {
    headers: { "cf-connecting-ip": ip },
  });

test("deck: passes the body through, caches and neutralizes it", async (t) => {
  const asked = [];
  const { request } = await start(t, {
    fetch: async (url, options) => {
      asked.push([url, options.redirect]);
      return new Response("<script>x</script>", {
        headers: { "content-type": "text/html; charset=ISO-8859-1" },
      });
    },
  });
  const res = await deckRequest(request, "https://mtgtop8.com/event?e=1&d=2");
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "text/html; charset=ISO-8859-1");
  assert.match(res.headers["content-security-policy"], /sandbox/);
  assert.equal(res.headers["content-disposition"], "attachment");
  await deckRequest(request, "https://mtgtop8.com/event?e=1&d=2");
  assert.deepEqual(asked, [["https://mtgtop8.com/event?e=1&d=2", "manual"]]);
});

test("deck: errors, redirects, size and rate limits", async (t) => {
  const answers = {
    1: () => new Response("", { status: 404 }),
    2: () => new Response("", { status: 500 }),
    3: () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/" },
      }),
    4: () =>
      new Response(null, {
        status: 301,
        headers: { location: "https://evil.com/" },
      }),
    5: () => new Response("x".repeat(2000)),
    6: () => new Response(""),
  };
  const asked = [];
  const { request } = await start(t, {
    deck: { maxBytes: 1000, perMinute: 7 },
    fetch: async (url) => {
      asked.push(url);
      return answers[url.match(/decks\/(\d+)/)[1]]();
    },
  });
  const expected = [
    [404, "not_found"],
    [502, "source_unavailable"],
    [502, "source_unavailable"],
    [502, "source_unavailable"],
    [502, "source_unavailable"],
    [404, "not_found"],
  ];
  for (const [i, [status, error]] of expected.entries()) {
    const res = await deckRequest(request, `archidekt.com/decks/${i + 1}`);
    assert.equal(res.status, status, `deck ${i + 1}`);
    assert.deepEqual(res.json(), { error });
  }
  assert.ok(asked.every((u) => u.startsWith("https://archidekt.com/")));
  const bad = await deckRequest(request, "https://example.com/decks/1");
  assert.deepEqual(bad.json(), { error: "unsupported" });
  await deckRequest(request, "archidekt.com/decks/1");
  const limited = await deckRequest(request, "archidekt.com/decks/1");
  assert.equal(limited.status, 429);
  const other = await deckRequest(request, "archidekt.com/decks/1", "2.2.2.2");
  assert.equal(other.status, 404);
});

const deck = (title) => ({
  version: 1,
  settings: { paper: "a4" },
  decks: [
    {
      title,
      cards: [
        {
          name: "Sol Ring",
          qty: 1,
          lang: "en",
          print: { id: "x", set: "lcc", cn: "1", lang: "en" },
        },
      ],
    },
  ],
});
const post = (request, target, value, headers = {}) =>
  request(target, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });

test("links: same content same id, validated, limited and expiring", needsDb, async (t) => {
  let clock = 1e12;
  const dataDir = temp();
  const { request } = await start(t, {
    dataDir,
    links: { now: () => clock, maxBody: 5000, maxLinks: 2, postsPerHour: 8 },
  });
  const first = await post(request, "/api/links", deck("Ção"));
  assert.equal(first.status, 201);
  const { id } = first.json();
  assert.match(id, /^[A-Za-z0-9_-]{10}$/);
  assert.equal((await post(request, "/api/links", deck("Ção"))).json().id, id);

  const read = await request(`/api/links/${id}`);
  assert.equal(read.status, 200);
  assert.equal(read.json().decks[0].title, "Ção");

  assert.equal((await post(request, "/api/links", "{")).status, 400);
  assert.equal(
    (await post(request, "/api/links", { version: 1, decks: [] })).status,
    400,
  );
  assert.equal(
    (await post(request, "/api/links", "x".repeat(6000))).status,
    413,
  );
  assert.equal(
    (
      await post(request, "/api/links", deck("c"), {
        "sec-fetch-site": "cross-site",
      })
    ).status,
    403,
  );
  assert.equal((await post(request, "/api/links", deck("b"))).status, 201);
  // Cheio.
  assert.equal((await post(request, "/api/links", deck("c"))).status, 429);

  clock += 100 * 86400000;
  assert.equal((await request(`/api/links/${id}`)).status, 200);
  clock += 100 * 86400000;
  // The first was opened 100 days ago, the second 200.
  assert.equal((await request(`/api/links/${id}`)).status, 200);
  assert.equal((await post(request, "/api/links", deck("c"))).status, 201);
  clock += 181 * 86400000;
  assert.equal((await request(`/api/links/${id}`)).status, 404);
  assert.equal((await request("/api/links/../../x")).status, 404);
});

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const picture = () =>
  sharp({
    create: { width: 672, height: 936, channels: 3, background: "#abc" },
  })
    .jpeg()
    .toBuffer();

test("sharpness: measures in the background, only on Scryfall, at most six at once", needsAll, async (t) => {
  const image = await picture();
  const asked = [];
  let running = 0,
    most = 0;
  const { app, request } = await start(t, {
    fetch: async (url, options) => {
      asked.push([url, options.headers["User-Agent"]]);
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 20));
      running--;
      return url.includes(UUID(1))
        ? new Response("", { status: 404 })
        : new Response(image);
    },
  });
  const ids = Array.from({ length: 10 }, (_, i) => UUID(i + 1));
  const ask = (list) =>
    post(request, "/api/sharpness", { ids: list }).then((r) => r.json());
  assert.deepEqual(await ask(ids), { items: {}, pending: ids });
  await ask(ids);
  await app.sharpness.idle();
  assert.equal(asked.length, 10);
  assert.equal(most, 6);
  assert.deepEqual(asked[0], [
    `https://cards.scryfall.io/large/front/0/0/${UUID(1)}.jpg`,
    "proxy-mat/2.0",
  ]);
  const done = await ask(ids);
  assert.deepEqual(done.pending, []);
  assert.equal(done.items[UUID(1)], null);
  const item = done.items[UUID(2)];
  assert.deepEqual(Object.keys(item), ["art", "text", "soft", "signal"]);
  assert.equal(Buffer.from(item.signal, "base64").length, 24 * 34 + 48 * 16);

  for (const body of [
    { ids: ["../x"] },
    { ids: ["http://evil"] },
    { ids: Array(61).fill(UUID(1)) },
    {},
    null,
  ]) {
    const res = await post(request, "/api/sharpness", body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test("sharpness: a measure of an older version is taken again", needsAll, async (t) => {
  const image = await picture();
  const dataDir = temp();
  let downloads = 0;
  const options = {
    dataDir,
    fetch: async () => (downloads++, new Response(image)),
  };
  const first = await start(t, options);
  await post(first.request, "/api/sharpness", { ids: [UUID(1)] });
  await first.app.sharpness.idle();
  await first.close();

  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(path.join(dataDir, "proxy-mat.db"));
  db.exec("UPDATE measures SET version = 1, signal = 'stale'");
  db.close();

  const second = await start(t, options);
  const ask = () =>
    post(second.request, "/api/sharpness", { ids: [UUID(1)] }).then((r) =>
      r.json(),
    );
  assert.deepEqual(await ask(), { items: {}, pending: [UUID(1)] });
  await second.app.sharpness.idle();
  assert.notEqual((await ask()).items[UUID(1)].signal, "stale");
  assert.equal(downloads, 2);
});

test("sharpness: queue and per-IP budgets hold, and without sharp all is null", needsDb, async (t) => {
  const { request } = await start(t, {
    sharpness: { sharp: {}, maxQueue: 0, perMinute: 2 },
  });
  const ask = () => post(request, "/api/sharpness", { ids: [UUID(1)] });
  assert.deepEqual((await ask()).json().pending, [UUID(1)]);
  await ask();
  assert.equal((await ask()).status, 429);

  const bare = await start(t, { sharp: null });
  const res = await post(bare.request, "/api/sharpness", { ids: [UUID(1)] });
  assert.deepEqual(res.json(), { items: { [UUID(1)]: null }, pending: [] });
});

test("the old address leads to the same page on the new one", async (t) => {
  const { request } = await start(t, {
    moved: { from: ["old.example", "older.example"], to: "https://new.example" },
  });
  const old = { headers: { host: "old.example" } };
  const page = await request("/pt/precons?c=wu", old);
  assert.equal(page.status, 301);
  assert.equal(page.headers.location, "https://new.example/pt/precons?c=wu");
  assert.equal(
    (await request("//outro.example", old)).headers.location,
    "https://new.example//outro.example",
  );
  // The health check and the API answer wherever they are asked.
  assert.equal((await request("/api/health", old)).status, 200);
  assert.equal((await request("/", { headers: { host: "new.example" } })).status, 404);
});
