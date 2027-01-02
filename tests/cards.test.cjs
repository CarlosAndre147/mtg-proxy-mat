const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  vm = require("node:vm"),
  zlib = require("node:zlib");
const core = require("../src/core/core.js");
const { createApp } = require("../server/app.cjs");
const { createCards } = require("../server/cards.cjs");
const { loadCards, nameKey } = require("../server/cards-loader.cjs");

let sqlite = !!zlib.zstdCompressSync;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const needsDb = { skip: !sqlite && "node:sqlite or zstd unavailable" };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cards-"));

const uuid = (n) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let nextId = 100;
const card = (oracle, name, extra = {}) => ({
  object: "card",
  id: uuid(nextId++),
  oracle_id: uuid(oracle),
  name,
  lang: "en",
  released_at: "2020-01-01",
  set: "aaa",
  collector_number: "1",
  layout: "normal",
  set_type: "expansion",
  games: ["paper"],
  nonfoil: true,
  foil: false,
  prices: { usd: "1" },
  legalities: { standard: "legal", pioneer: "legal", modern: "legal" },
  image_uris: { small: "s", normal: "n", large: "l", png: "p" },
  ...extra,
});
function fixtures() {
  const en = card(1, "Lightning Bolt", { set: "m10", collector_number: "146" }),
    newest = card(1, "Lightning Bolt", {
      set: "clu",
      collector_number: "141",
      released_at: "2024-02-23",
    }),
    variant = card(1, "Lightning Bolt", {
      set: "clu",
      collector_number: "300",
      released_at: "2024-02-23",
    }),
    foil = card(1, "Lightning Bolt", { set: "foi", nonfoil: false, foil: true }),
    digital = card(1, "Lightning Bolt", { set: "dig", games: ["mtgo"] }),
    pt = card(1, "Lightning Bolt", {
      lang: "pt",
      set: "m10",
      collector_number: "146",
      printed_name: "Raio",
    });
  const delver = card(2, "Delver of Secrets // Insectile Aberration", {
    set: "isd",
    collector_number: "51",
    layout: "transform",
    card_faces: [
      { name: "Delver of Secrets" },
      { name: "Insectile Aberration" },
    ],
  });
  const vault = card(3, "Lim-Dûl's Vault", { set: "all", collector_number: "107" });
  const zombie = card(4, "Zombie", { set: "tm20", layout: "token" }),
    otherZombie = card(5, "Zombie", { set: "tm21", layout: "token" });
  const blood = card(6, "Blood", { set: "tvow", layout: "token" }),
    flesh = card(7, "Flesh // Blood", {
      set: "dgm",
      layout: "split",
      card_faces: [{ name: "Flesh" }, { name: "Blood" }],
    });
  const growth = card(8, "Rampant Growth", { set: "m10", collector_number: "201" }),
    joke = card(9, "Rampant, Growth", { set: "unk", set_type: "funny" });
  const all = [en, newest, variant, foil, digital, pt, delver, vault, zombie, otherZombie, blood, flesh, growth, joke];
  const standards = [newest, delver, vault, zombie, otherZombie, blood, flesh, growth, joke];
  return { all, standards, en, newest, variant, foil, digital, pt, delver, vault, blood, flesh, growth, joke };
}
const jsonl = (list) =>
  zlib.gzipSync(list.map((c) => JSON.stringify(c)).join("\n") + "\n");

// A fake Scryfall with only the daily files.
async function publish(t, data) {
  const state = { version: "v1", data, requests: [], truncate: false };
  const server = http.createServer((req, res) => {
    state.requests.push(req.url);
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === "/bulk-data")
      return res.end(
        JSON.stringify({
          data: ["all_cards", "oracle_cards"].map((type) => ({
            type,
            updated_at: state.version,
            jsonl_download_uri: `${base}/${type}`,
          })),
        }),
      );
    const body = jsonl(
      req.url === "/all_cards" ? state.data.all : state.data.standards,
    );
    res.end(
      state.truncate && req.url === "/all_cards"
        ? body.subarray(0, body.length - 20)
        : body,
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  state.source = `http://127.0.0.1:${server.address().port}`;
  return state;
}
async function serve(t, dataDir, cards) {
  const app = createApp({ root: temp(), dataDir, cards });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}/api/cards/`;
  const post = (route, body, headers = {}) =>
    fetch(base + route, { method: "POST", headers, body: JSON.stringify(body) });
  return {
    app,
    post,
    collection: async (...identifiers) =>
      (await post("collection", { identifiers })).json(),
    printings: async (body) => (await post("printings", body)).json(),
    named: (query) => fetch(base + "named?" + new URLSearchParams(query)),
    search: (query, headers = {}) => fetch(base + "search?" + new URLSearchParams(query), { headers }),
  };
}
// The database already in place, without a child process.
async function ready(t) {
  const data = fixtures(),
    scryfall = await publish(t, data),
    dir = temp();
  await loadCards({ dir, source: scryfall.source, minimum: 1, free: 0 });
  fs.renameSync(path.join(dir, "cards-next.db"), path.join(dir, "cards.db"));
  return { ...data, scryfall, dir, ...(await serve(t, dir)) };
}
const ids = (answer) => answer.data.map((c) => c.id);

test("for the server itself: a card by its name and by the id of a printing", needsDb, async (t) => {
  const s = await ready(t),
    cards = createCards({ dataDir: s.dir });
  t.after(cards.stop);
  const bolt = cards.cardNamed("Lightning Bolt");
  assert.equal(bolt.name, "Lightning Bolt");
  assert.equal(cards.cardWithId(bolt.id).name, "Lightning Bolt");
  assert.equal(cards.cardWithId("00000000-0000-4000-8000-000000000000"), null);
  assert.equal(cards.cardWithId("not an id"), null);
});

test("collection answers by id, name, face and set with number, already slimmed", needsDb, async (t) => {
  const s = await ready(t);
  const r = await s.collection(
    { id: s.foil.id },
    { name: "LIGHTNING bolt" },
    { name: "Delver of Secrets" },
    { name: "Delver of Secrets // Insectile Aberration" },
    { name: "Lim-Dul's Vault" },
    { set: "M10", collector_number: "146" },
    { set: "m10", collector_number: "146", lang: "pt" },
  );
  assert.deepEqual(ids(r), [
    s.foil.id,
    s.newest.id, // the printing from the oracle_cards file
    s.delver.id,
    s.delver.id,
    s.vault.id,
    s.en.id,
    s.pt.id,
  ]);
  assert.deepEqual(r.not_found, []);
  assert.deepEqual(r.data[0], core.slimScryfall(structuredClone(s.foil)));
  assert.equal(r.data[0].prices, undefined);
  assert.equal(r.data[0].image_uris.png, undefined);
});

test("the facts of a deck come in the order asked, with the price of each printing", needsDb, async (t) => {
  const s = await ready(t);
  const ask = async (...cards) => (await s.post("facts", { cards })).json();
  const { cards, date } = await ask({ id: s.en.id }, { name: "Tomorrow's Card" }, { set: "clu", collector_number: "141" }, { name: "Delver of Secrets" });
  assert.equal(date, "v1");
  assert.equal(cards[1], null);
  assert.deepEqual([cards[0].id, cards[0].usd, cards[0].eur], [s.en.id, 100, null]);
  assert.equal(cards[2].id, s.newest.id);
  assert.match(cards[2].legal, /^l+n*$/);
  assert.equal(cards[3].back, true);
  assert.equal((await s.post("facts", { cards: Array(121).fill({ name: "Blood" }) })).status, 400);
  assert.equal((await s.post("facts", { cards: [{ name: "Blood" }] }, { "sec-fetch-site": "cross-site" })).status, 403);
});

test("a database from before the prices answers until the new one is there", needsDb, async (t) => {
  const s = await ready(t);
  await s.app.close();
  const { DatabaseSync } = require("node:sqlite"),
    db = new DatabaseSync(path.join(s.dir, "cards.db"));
  db.exec("ALTER TABLE cards DROP COLUMN usd; ALTER TABLE cards DROP COLUMN eur; DROP TABLE legal; UPDATE meta SET value = '1' WHERE key = 'format'");
  db.close();
  const old = await serve(t, s.dir),
    { cards, date } = await (await old.post("facts", { cards: [{ id: s.en.id }] })).json();
  assert.deepEqual([date, cards[0].name, cards[0].usd, cards[0].legal], ["", "Lightning Bolt", null, ""]);
});

test("unknown cards come back as not found, a language never printed as nonexistent", needsDb, async (t) => {
  const s = await ready(t);
  const strangers = [
    { id: uuid(9999) },
    { name: "Tomorrow's Card" },
    { name: "Zombie" }, // two different tokens with the same name
    { set: "zzz", collector_number: "1", lang: "pt" },
    { name: "Lightning Bolt", set: "m10" },
  ];
  const noRussian = { set: "m10", collector_number: "146", lang: "ru" };
  const r = await s.collection(...strangers, noRussian);
  assert.deepEqual(r.data, []);
  assert.deepEqual(r.not_found, strangers);
  assert.deepEqual(r.nonexistent, [noRussian]);
});

test("a name is found while it is typed, in English and in the languages asked for", needsDb, async (t) => {
  const s = await ready(t);
  const ask = async (query) => {
    const { cards, tokens } = await (await s.search(query)).json();
    return [cards.map(({ card, own }) => [card.id, own && own.id]), ids({ data: tokens })];
  };
  assert.deepEqual(await ask({ q: "raio", lang: "pt" }), [[[s.newest.id, s.pt.id]], []]);
  assert.deepEqual(await ask({ q: "raio", lang: "es" }), [[], []]);
  assert.deepEqual(await ask({ q: "RAMPANT, gr" }), [[[s.growth.id, null], [s.joke.id, null]], []]);
  assert.deepEqual(await ask({ q: "aberration" }), [[[s.delver.id, null]], []]);
  // The word the page has for a token, and the card that has the text further on.
  assert.deepEqual(await ask({ q: "sangue", lang: "pt", kind: "all", also: "Blood" }), [[], [s.blood.id]]);
  assert.deepEqual(await ask({ q: "blood", kind: "all" }), [[[s.flesh.id, null]], [s.blood.id]]);
  assert.equal((await ask({ q: "zombie", kind: "token" }))[1].length, 2);
  assert.equal((await s.search({ q: "a" })).status, 400);
  assert.equal((await s.search({ q: "raio", kind: "other" })).status, 400);
  assert.equal((await s.search({ q: "raio" }, { "sec-fetch-site": "cross-site" })).status, 403);
});

test("the names read a piece at a time answer the same as the ones read at once", needsDb, async (t) => {
  const s = await ready(t),
    { createCardNames } = require("../server/card-names.cjs"),
    { DatabaseSync } = require("node:sqlite"),
    db = new DatabaseSync(path.join(s.dir, "cards.db"), { readOnly: true });
  t.after(() => db.close());
  const atOnce = createCardNames(db),
    warmed = createCardNames(db);
  const reading = warmed.warm();
  // Somebody types in the middle of it.
  assert.deepEqual(warmed.find("raio", ["pt"], { limit: 5 }), atOnce.find("raio", ["pt"], { limit: 5 }));
  await reading;
  for (const [typed, more] of [["raio", {}], ["a", {}], ["blood", { tokens: true }]])
    assert.deepEqual(warmed.find(typed, ["pt"], { limit: 9, ...more }), atOnce.find(typed, ["pt"], { limit: 9, ...more }));
  assert.ok(warmed.find("a", ["pt"], { limit: 9 }).length > 1);
});

test("a real card beats a joke card, and a token beats another card's face", needsDb, async (t) => {
  const s = await ready(t);
  assert.deepEqual(ids(await s.collection({ name: "Rampant Growth" }, { name: "Blood" })), [
    s.growth.id,
    s.blood.id,
  ]);
});

test("printings come newest first, only paper ones in the requested language", needsDb, async (t) => {
  const s = await ready(t);
  const request = { ids: [uuid(1), uuid(777)], lang: "en" };
  const nonfoilOnly = await s.printings({ ...request, nonfoil: true });
  assert.deepEqual(ids(nonfoilOnly), [s.variant.id, s.newest.id, s.en.id]);
  assert.deepEqual(nonfoilOnly.missing, [uuid(777)]);
  assert.ok(ids(await s.printings({ ...request, nonfoil: false })).includes(s.foil.id));
  assert.deepEqual(ids(await s.printings({ ...request, limit: 1 })), [s.variant.id]);
  assert.deepEqual(ids(await s.printings({ ids: [uuid(1)], lang: "pt" })), [s.pt.id]);
  const none = await s.printings({ ids: [uuid(1)], lang: "ja" });
  assert.deepEqual([none.data, none.missing], [[], []]);
});

test("fuzzy names accept accents, punctuation and printed names, exact only English", needsDb, async (t) => {
  const s = await ready(t);
  assert.equal((await (await s.named({ fuzzy: "raio" })).json()).id, s.pt.id);
  assert.equal((await s.named({ exact: "Raio" })).status, 404);
  assert.equal((await (await s.named({ exact: "Blood" })).json()).id, s.blood.id);
  assert.equal((await s.named({ fuzzy: "Lightnng Bolt" })).status, 404);
  assert.equal((await s.named({ fuzzy: "" })).status, 404);
  assert.equal(nameKey("Æther Vial"), nameKey("aether vial"));
});

test("the route only serves this site's pages and refuses malformed requests", needsDb, async (t) => {
  const s = await ready(t);
  const one = { identifiers: [{ name: "Blood" }] };
  for (const site of ["cross-site", "same-site", "none"])
    assert.equal((await s.post("collection", one, { "sec-fetch-site": site })).status, 403);
  assert.equal((await s.post("collection", one, { "sec-fetch-site": "same-origin" })).status, 200);
  assert.equal((await s.post("collection", { identifiers: Array(76).fill({}) })).status, 400);
  assert.equal((await s.post("collection", {})).status, 400);
  assert.equal((await s.post("printings", { ids: ["x"], lang: "en" })).status, 400);
});

test("the first load runs alongside the site", needsDb, async (t) => {
  const data = fixtures(),
    scryfall = await publish(t, data),
    dir = temp();
  const s = await serve(t, dir, {
    update: true,
    source: scryfall.source,
    minimum: 1,
    firstLoadDelay: 50,
  });
  assert.equal((await s.named({ exact: "Blood" })).status, 503);
  for (let i = 0; i < 1200 && !s.app.cards.ready(); i++)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal((await s.named({ exact: "Blood" })).status, 200);
  // Only the card and site databases: the load leaves nothing behind.
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => !/^(proxy-mat|usage\.db|archidekt\.db)/.test(f)),
    ["cards.db"],
  );
});

test("yesterday's database answers until today's is ready, then swaps while the site is up", needsDb, async (t) => {
  const s = await ready(t);
  await s.app.close();
  const yesterday = (Date.now() - 2 * 86400000) / 1000;
  fs.utimesSync(path.join(s.dir, "cards.db"), yesterday, yesterday);
  s.scryfall.version = "v2";
  s.scryfall.data = fixtures();
  const app = await serve(t, s.dir, {
    update: true,
    source: s.scryfall.source,
    minimum: 1,
    firstLoadDelay: 50,
  });
  const seen = new Set();
  // Slower and slower: on a busy computer the new one takes long, and too many questions in a
  // minute would be refused.
  for (let wait = 20, until = Date.now() + 60000; seen.size < 2 && Date.now() < until; wait = Math.min(400, wait * 1.2)) {
    const r = await app.named({ exact: "Blood" });
    assert.equal(r.status, 200);
    seen.add((await r.json()).id);
    await new Promise((r) => setTimeout(r, wait));
  }
  assert.deepEqual([...seen], [s.blood.id, s.scryfall.data.blood.id]);
});

test("a truncated, short or repeated file does not become a new database", needsDb, async (t) => {
  const scryfall = await publish(t, fixtures()),
    dir = temp(),
    options = { dir, source: scryfall.source, minimum: 1, free: 0 };
  scryfall.truncate = true;
  await assert.rejects(loadCards(options));
  scryfall.truncate = false;
  await assert.rejects(loadCards({ ...options, minimum: 1000 }), /only 14 cards/);
  await assert.rejects(loadCards({ ...options, free: Infinity }), /disk full/);
  assert.equal((await loadCards(options)).cards, 14);
  fs.renameSync(path.join(dir, "cards-next.db"), path.join(dir, "cards.db"));
  assert.deepEqual(await loadCards(options), { unchanged: true });
  // A file that suddenly shrank is suspicious.
  scryfall.version = "v2";
  scryfall.data = { ...scryfall.data, all: scryfall.data.all.slice(0, 7) };
  await assert.rejects(loadCards(options), /only 7 cards/);
});

test("a damaged database is removed instead of breaking the route", needsDb, async (t) => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, "cards.db"), "this is not a database");
  const s = await serve(t, dir);
  assert.equal((await s.named({ exact: "Blood" })).status, 503);
  const other = await ready(t);
  const { DatabaseSync } = require("node:sqlite");
  await other.app.close();
  const db = new DatabaseSync(path.join(other.dir, "cards.db"));
  db.exec("UPDATE blocks SET body = x'00'");
  db.close();
  const broken = await serve(t, other.dir);
  assert.equal((await broken.named({ exact: "Blood" })).status, 503);
  assert.equal(fs.existsSync(path.join(other.dir, "cards.db")), false);
});

test("cards stay out of the database that is backed up daily", needsDb, async (t) => {
  const s = await ready(t);
  const tables = s.app.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((l) => l.name);
  for (const table of ["cards", "blocks", "names"])
    assert.ok(!tables.includes(table));
  const { save } = require("../server/backup.cjs");
  assert.doesNotMatch([...save(s.app.db)].join(""), /Lightning Bolt|blocks/);
});

/* ---------- the browser side ---------- */

function browser(fetcher, { now = 0 } = {}) {
  const source = require("./helpers/app-source.cjs");
  const clock = { now, slept: [] };
  const messages = [];
  const context = vm.createContext({
    ProxyCore: core,
    URL,
    navigator: { onLine: true },
    Reconnect: { out: "", doubt() {}, doubtScans() {} },
    AbortSignal: { timeout: () => undefined },
    Date: { now: () => clock.now },
    performance: { now: () => clock.now },
    sleep: async (ms) => {
      clock.slept.push(ms);
      clock.now += ms;
    },
    $: () => ({
      classList: { contains: () => false },
      querySelector: () => null,
    }),
    t: (key, values) => `${key} ${values?.s}`,
    setStatus: (text) => messages.push(text),
    rememberLookup: (cache, key, value) => cache.set(key, value),
    fetch: (url, options) => fetcher(String(url), options, clock),
  });
  vm.runInContext(
    source.slice(
      source.indexOf("// Scryfall's published limits"),
      source.indexOf("// While several decks import, every status line names"),
    ),
    context,
  );
  return { context, clock, messages };
}
const reply = (data, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => data,
});
const API = "https://api.scryfall.com";
const collection = (identifiers) => ({
  method: "POST",
  body: JSON.stringify({ identifiers }),
});

test("cards our server knows never reach Scryfall; only the rest is asked there", async () => {
  const asked = [];
  const { context } = browser(async (url, options) => {
    asked.push(url);
    const { identifiers } = JSON.parse(options.body);
    if (url.startsWith("/api/cards/"))
      return reply({
        data: identifiers.filter((i) => i.name !== "New").map((i) => ({ name: i.name })),
        not_found: identifiers.filter((i) => i.name === "New"),
        nonexistent: [],
      });
    assert.deepEqual(identifiers, [{ name: "New" }]);
    return reply({ data: [{ name: "New" }], not_found: [] });
  });
  const known = await context.fetchRetry(API + "/cards/collection", collection([{ name: "A" }]));
  assert.equal((await known.json()).data.length, 1);
  assert.deepEqual(asked, ["/api/cards/collection"]);
  const mixed = await context.fetchRetry(
    API + "/cards/collection",
    collection([{ name: "A" }, { name: "New" }]),
  );
  assert.deepEqual(
    Array.from((await mixed.json()).data, (c) => c.name),
    ["A", "New"],
  );
});

test("an edition that does not exist in a language is a 404 without asking Scryfall", async () => {
  const { context } = browser(async (url, options) => {
    assert.equal(url, "/api/cards/collection");
    return reply({
      data: [],
      not_found: [],
      nonexistent: JSON.parse(options.body).identifiers,
    });
  });
  const resp = await context.fetchRetry(API + "/cards/m10/146/ru");
  assert.deepEqual([resp.ok, resp.status], [false, 404]);
});

test("with our server out, Scryfall answers and the route rests for a minute", async () => {
  let own = 0;
  const { context, clock } = browser(async (url) => {
    if (url.startsWith("/api/")) {
      own++;
      return reply({ error: "source_unavailable" }, 503);
    }
    return reply({ name: "Sol Ring" });
  });
  for (let i = 0; i < 3; i++) {
    const resp = await context.fetchRetry(API + "/cards/named?exact=Sol+Ring");
    assert.equal((await resp.json()).name, "Sol Ring");
  }
  assert.equal(own, 1);
  clock.now += 61000;
  await context.fetchRetry(API + "/cards/named?exact=Sol+Ring");
  assert.equal(own, 2);
});

test("requests to Scryfall stay under two per second on the routes with that limit", async () => {
  const starts = [];
  const { context } = browser(async (url, options, clock) => {
    starts.push(clock.now);
    return reply({ data: [] });
  });
  for (let i = 0; i < 6; i++)
    await context.fetchDirect(
      API + (i % 2 ? "/cards/named?exact=x" : "/cards/collection"),
      collection([]),
    );
  for (let i = 1; i < starts.length; i++)
    assert.ok(starts[i] - starts[i - 1] >= 500, starts.join());
});

test("a refusal stops every request for the 30 seconds Scryfall asks for", async () => {
  const starts = [];
  let refused = false;
  const { context, messages } = browser(async (url, options, clock) => {
    starts.push(clock.now);
    if (!refused) return ((refused = true), reply({}, 429));
    return reply({ name: "x" });
  });
  await context.fetchDirect(API + "/cards/named?exact=x");
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 30000);
  assert.deepEqual(messages, ["status.scryfallWait 31"]);
});
