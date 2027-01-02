const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http");
const { createApp } = require("../server/app.cjs");
const { createArchidekt } = require("../server/archidekt.cjs");
const { createBrowse } = require("../server/browse.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const needsDb = { skip: !sqlite && "node:sqlite is not available" };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-mat-"));
const UUID = "cfdbb673-9f0e-4a9b-9a1f-4c3f0a5a6b7c";

const deck = (id, extra = {}) => ({
  id,
  name: `Deck ${id}`,
  size: 100,
  updatedAt: new Date(Date.UTC(2026, 11, 1) - id * 60000).toISOString(),
  deckFormat: 3,
  edhBracket: null,
  featured: `https://card-images.archidekt.com/art/front/c/f/${UUID}.webp`,
  viewCount: 100000 - id,
  private: false,
  unlisted: false,
  tags: [],
  owner: { id: 1, username: "someone" },
  colors: { W: 3, U: 0, B: 1, R: 0, G: 0 },
  ...extra,
});
// Sixty decks a page, like theirs.
const pages = (decks) => (url) => {
  const page = Number(url.searchParams.get("page") || 1),
    results = decks.slice((page - 1) * 60, page * 60);
  return { count: Math.min(1000, decks.length), next: page * 60 < decks.length ? "x" : null, results };
};
const many = (n, extra) => Array.from({ length: n }, (_, i) => deck(i + 1, extra?.(i + 1)));

async function start(t, answer, options = {}) {
  const asked = [];
  const app = createApp({
    root: temp(),
    dataDir: temp(),
    ...options,
    fetch: async (input, init) => {
      const url = new URL(input);
      asked.push({ url, init });
      const value = await answer(url, asked.length);
      return value instanceof Response ? value : Response.json(value);
    },
    browse: { ...options.browse, line: { gapMs: 0, ...options.browse?.line } },
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  t.after(app.close);
  const get = (target, { ip = "1.1.1.1", headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      http
        .get(
          {
            host: "127.0.0.1",
            port: app.server.address().port,
            path: target,
            headers: { "cf-connecting-ip": ip, ...headers },
          },
          (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) }));
          },
        )
        .on("error", reject);
    });
  return { get, asked, app };
}

test("a page comes whole, without precons, private, unlisted or empty decks", needsDb, async (t) => {
  const decks = many(130, (id) =>
    id <= 20
      ? { owner: { id: 2, username: "Archidekt_Precons" } }
      : id === 21
        ? { private: true }
        : id === 22
          ? { unlisted: true }
          : id === 23
            ? { size: 0 }
            : id === 24
              ? { tags: [{ tag: 315, name: "Unmodified Precon" }] }
              : id > 40 && id < 70
                ? { owner: { id: 3, username: "official precon lists" } }
                : {},
  );
  const { get, asked } = await start(t, pages(decks));
  const first = await get("/api/decks");
  assert.equal(first.status, 200);
  // 16 left in their first page, and the other 8 from the second.
  assert.deepEqual(
    first.body.decks.map((d) => d.id),
    [...many(16).map((d) => d.id + 24), ...many(8).map((d) => d.id + 69)],
  );
  const second = await get(`/api/decks?from=${first.body.from}`);
  assert.equal(second.body.decks[0].id, 78);
  assert.equal(second.body.decks.length, 24);
  const third = await get(`/api/decks?from=${second.body.from}`);
  assert.equal(third.body.decks.at(-1).id, 125);
  const last = await get(`/api/decks?from=${third.body.from}`);
  assert.equal(last.body.decks.at(-1).id, 130);
  assert.equal(last.body.from, null);
  assert.equal(asked.length, 3, "the scrolling comes from what is kept");
});

test("nothing of the visitor goes along, and only what is shown comes back", needsDb, async (t) => {
  const { get, asked } = await start(t, () => ({
    count: 1,
    next: null,
    results: [
      deck(1, {
        name: "<img src=x onerror=alert(1)>\u202e evil \u0000",
        owner: { id: 9, username: "maria@example.com" },
        customFeatured: "https://evil.example/x.png",
        featured: "javascript:alert(1)",
        description: "secret",
      }),
    ],
  }));
  const { body, headers } = await get("/api/decks?q=dragons", {
    ip: "9.9.9.9",
    headers: { cookie: "s=1", "user-agent": "Visitor", "x-forwarded-for": "9.9.9.9", referer: "https://x.example/" },
  });
  const [found] = body.decks;
  assert.equal(found.name, "<img src=x onerror=alert(1)> evil");
  assert.equal(found.by, "maria");
  assert.equal(found.author, undefined);
  assert.equal(found.art, "");
  assert.equal(found.colors, "wb");
  assert.doesNotMatch(JSON.stringify(body), /example|secret|javascript/);
  assert.equal(headers["content-type"], "application/json; charset=utf-8");
  const { url, init } = asked[0];
  assert.equal(url.origin, "https://archidekt.com");
  assert.deepEqual(init.headers, { "User-Agent": "proxy-mat/2.0", Accept: "application/json" });
  assert.equal(init.redirect, "manual");
  assert.doesNotMatch(url.href, /9\.9\.9\.9/);
});

test("a deck with a dirty name, or by one, is not in the lists, and the page is still whole", needsDb, async (t) => {
  const decks = many(60, (id) =>
    id === 2 ? { name: "Jace is fucking dead" } : id === 4 ? { owner: { id: 4, username: "caralho" } } : {},
  );
  const { get } = await start(t, pages(decks));
  const { body } = await get("/api/decks");
  assert.equal(body.decks.length, 24);
  assert.deepEqual(
    body.decks.slice(0, 4).map((d) => d.id),
    [1, 3, 5, 6],
  );
});

test("the filters are a closed list, and equal searches are one request", needsDb, async (t) => {
  const { get, asked } = await start(t, pages(many(5)));
  for (const bad of [
    "colors=x",
    "colors=ww",
    "colors=wc1",
    "format=3",
    "format=__proto__",
    "theme=nope",
    "companion=constructor",
    "bracket=6",
    "bracket=2-4",
    "bracket=22",
    "bracket=",
    "size=0",
    "size=abc",
    "size=60-40",
    "sort=points",
    "from=-1",
    "from=1-2",
    "from=99999",
    "page=2",
    "orderBy=x",
    "q=",
    `q=${"a".repeat(81)}`,
    "q=%00a",
    "q=a%E2%80%AE",
    "sort=views&sort=updated",
    "partner=X",
    "commander=X&format=modern",
    "bracket=3&format=modern",
    "author=a%40b.c",
    "deck=1",
  ])
    assert.equal((await get(`/api/decks?${bad}`, { ip: bad })).status, 400, bad);
  assert.equal(asked.length, 0);

  const same = [
    "q=Big%20Dragons&colors=WBR",
    "colors=rbw&q=big++dragons",
    "q=%20BIG%20DRAGONS%20&colors=bWr&sort=updated",
  ];
  const answers = await Promise.all(same.map((query) => get(`/api/decks?${query}`)));
  assert.ok(answers.every((a) => a.status === 200 && a.body.decks.length === 5));
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url.searchParams.get("colors"), "W,B,R");
  assert.equal(asked[0].url.searchParams.get("name"), "big dragons");
});

test("each filter becomes what Archidekt understands", needsDb, async (t) => {
  const { get, asked } = await start(t, pages(many(3)));
  const sent = async (query) => {
    const before = asked.length;
    assert.equal((await get(`/api/decks?${query}`, { ip: query })).status, 200, query);
    return asked.slice(before).map(({ url }) => Object.fromEntries(url.searchParams));
  };
  const base = { orderBy: "-updatedAt", size: "40", sizeLogic: "GTE" };
  assert.deepEqual(await sent("format=pauper&colors=c&sort=views"), [
    { ...base, orderBy: "-viewCount", deckFormat: "6", colors: "" },
  ]);
  assert.deepEqual(await sent("commander=Krenko, Mob Boss&card=Sol Ring".replaceAll(" ", "%20")), [
    { ...base, commanderName: "Krenko, Mob Boss", cardName: "Sol Ring" },
  ]);
  assert.deepEqual(await sent("theme=dragons&author=Someone"), [
    { ...base, deckTagId: "115", ownerUsername: "Someone" },
  ]);
  assert.deepEqual(await sent("companion=lurrus&theme=lifegain&size=60-80"), [
    { ...base, size: "60", deckTagId: "14" },
  ]);
  assert.deepEqual(
    (await sent("bracket=52")).map((q) => q.edhBracket),
    ["2", "5"],
  );
});

test("several brackets are one list in one order, with no deck twice or lost", needsDb, async (t) => {
  const decks = many(200, (id) => ({ edhBracket: (id * 7) % 5 }));
  const { get } = await start(t, (url) =>
    pages(decks.filter((d) => String(d.edhBracket) === url.searchParams.get("edhBracket")))(url),
  );
  const seen = [];
  for (let from = ""; from !== null;) {
    const { body } = await get(`/api/decks?bracket=124${from && `&from=${from}`}`);
    seen.push(...body.decks.map((d) => d.id));
    from = body.from;
  }
  assert.deepEqual(
    seen,
    decks.filter((d) => [1, 2, 4].includes(d.edhBracket)).map((d) => d.id),
  );
});

test("partner and one more card: only the decks that are in both lists", needsDb, async (t) => {
  const decks = many(150);
  const { get, asked } = await start(t, (url) =>
    pages(decks.filter((d) => d.id % (url.searchParams.get("cardName") === "Thrasios, Triton Hero" ? 3 : 2) === 0))(
      url,
    ),
  );
  const { body } = await get(
    "/api/decks?commander=Tymna%20the%20Weaver&partner=Thrasios,%20Triton%20Hero&card=Sol%20Ring",
  );
  assert.deepEqual(body.decks.map((d) => d.id).slice(0, 4), [6, 12, 18, 24]);
  assert.ok(body.decks.every((d) => d.id % 6 === 0));
  assert.ok(asked.every(({ url }) => url.searchParams.get("commanderName") === "Tymna the Weaver"));
});

// Cards that lead, as our copy of them has them.
const LEADERS = [
  [
    "Karlach, Fury of Avernus",
    "Legendary Creature — Tiefling Barbarian",
    "Choose a Background (You can have a Background as a second commander.)",
  ],
  [
    "Lae'zel, Vlaakith's Champion",
    "Legendary Creature — Gith Warrior",
    "Choose a Background (You can have a Background as a second commander.)",
  ],
  ["Guild Artisan", "Legendary Enchantment — Background", ""],
  ["Otharri, Suns' Glory", "Legendary Creature — Phoenix", "Flying, lifelink, haste"],
  ["Kratos, God of War", "Legendary Creature — God Warrior", "Double strike"],
  ["Azra Oddsmaker", "Creature — Azra Warrior", ""],
].map(([name, type_line, oracle_text], i) => ({
  id: `0000000${i}-9f0e-4a9b-9a1f-4c3f0a5a6b7c`,
  name,
  type_line,
  oracle_text,
  color_identity: ["R"],
}));
const leader = (name) => LEADERS.find((card) => card.name.startsWith(name));
const face = (name) => `https://card-images.archidekt.com/art/front/c/f/${leader(name).id}.webp`;
const ourCards = {
  cardNamed: (name) => LEADERS.find((card) => card.name === name) || null,
  cardWithId: (id) => LEADERS.find((card) => card.id === id) || null,
};
const opened = (one, ...leads) => ({
  ...one,
  categories: [{ name: "Commander", isPremier: true, includedInDeck: true }],
  cards: ["Karlach", "Kratos", "Guild Artisan"].map((name) => ({
    quantity: 1,
    categories: [leads.includes(name) ? "Commander" : "Creature"],
    card: { uid: leader(name).id, oracleCard: { name: leader(name).name, types: ["Creature"] } },
  })),
});

test("by commander, a deck that only plays the card is not shown", needsDb, async (t) => {
  const decks = [
    deck(1, { featured: face("Karlach") }),
    deck(2, { featured: face("Otharri") }),
    deck(3, { featured: face("Guild Artisan"), customFeatured: face("Lae'zel") }), // two others
    deck(4, { featured: face("Guild Artisan"), customFeatured: face("Karlach") }),
    deck(5, { featured: face("Guild Artisan"), customFeatured: face("Azra") }),
    deck(6, { featured: face("Guild Artisan") }),
    deck(7, { featured: "" }),
  ];
  const { get } = await start(t, pages(decks), { browse: { ...ourCards, line: { perMinute: 1 } } });
  const { body } = await get("/api/decks?commander=Karlach,%20Fury%20of%20Avernus");
  assert.deepEqual(
    body.decks.map((d) => d.id),
    [1, 4, 5, 6, 7],
  );
  assert.ok(body.decks.every((d) => !("auto" in d)));
  assert.equal(body.total, null, "how many are left is not known");
});

test("by commander, the cards of a deck that was read have the last word", needsDb, async (t) => {
  const pair = deck(1, { featured: face("Kratos") }), // not a pair of the rules, but the author's
    gone = deck(2, { featured: face("Guild Artisan") }); // Karlach is just one more card of it
  const { get } = await start(
    t,
    (url) => {
      if (/decks\/1\/$/.test(url.pathname)) return opened(pair, "Karlach", "Kratos");
      if (/decks\/2\/$/.test(url.pathname)) return opened(gone, "Guild Artisan");
      return pages([pair, gone])(url);
    },
    { browse: { ...ourCards, line: { perMinute: 50 } } },
  );
  const ask = async () =>
    (await get("/api/decks?commander=Karlach,%20Fury%20of%20Avernus")).body.decks.map((d) => d.id);
  assert.deepEqual(await ask(), [2]);
  await get("/api/decks/1");
  await get("/api/decks/2");
  assert.deepEqual(await ask(), [1]);
});

test("eight requests a minute for the whole site, with whoever waits at a screen first", async () => {
  let time = 0;
  const left = [];
  const line = createArchidekt({
    now: () => time,
    gapMs: 0,
    fetch: async (url) => (left.push([time, url.replace("https://archidekt.com/", "")]), Response.json({})),
  });
  line.ask("/s0");
  line.ask("/warm", "warm");
  line.ask("/next", "more");
  for (let i = 1; i < 20; i++) line.ask(`/s${i}`);
  assert.equal(left.length, 8);
  assert.equal(line.wait("/s8"), 60);
  assert.equal(line.wait("/s13"), 60);
  assert.equal(line.wait("/s14"), 120);
  assert.equal(line.wait("/s19"), 120);
  await new Promise((r) => setTimeout(r, 5));
  time = 60001;
  line.ask("/s8"); // any new look at the line moves it
  assert.equal(left.length, 16);
  assert.deepEqual(left[8], [60001, "s6"]);
  line.stop();
});

test("a refusal stops the whole line for as long as they say", async () => {
  let time = 0,
    asked = 0;
  const line = createArchidekt({
    now: () => time,
    gapMs: 0,
    fetch: async () => (asked++, new Response("", { status: 429, headers: { "retry-after": "54" } })),
  });
  await assert.rejects(line.ask("/a").promise, { code: "source_unavailable" });
  line.ask("/b");
  assert.equal(asked, 1);
  assert.equal(line.wait("/b"), 54);
  assert.equal(line.room(), 0);
  time = 54001;
  line.ask("/c");
  assert.equal(asked, 3);
  line.stop();
});

test("a request given up leaves the line without being sent", async () => {
  let time = 0;
  const asked = [];
  const line = createArchidekt({
    now: () => time,
    gapMs: 0,
    perMinute: 1,
    fetch: async (url) => (asked.push(url), Response.json({})),
  });
  line.ask("/a");
  const { leave, promise } = line.ask("/b");
  leave();
  promise.catch(() => {});
  time = 61000;
  line.ask("/c");
  await assert.rejects(promise);
  assert.deepEqual(
    asked.map((u) => u.at(-1)),
    ["a", "c"],
  );
  line.stop();
});

test("when it takes long the page is told how long, and the answer is there later", needsDb, async (t) => {
  let answer;
  const { get, asked } = await start(
    t,
    () => new Promise((r) => (answer = () => r(pages(many(3))(new URL("http://x"))))),
    {
      browse: { holdMs: 30 },
    },
  );
  const waiting = await get("/api/decks");
  assert.equal(waiting.status, 202);
  assert.deepEqual(waiting.body, { wait: 0 });
  answer();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await get("/api/decks")).body.decks.length, 3);
  assert.equal(asked.length, 1);
});

test("with Archidekt down the kept answer serves; without one the page is told", needsDb, async (t) => {
  let time = Date.UTC(2026, 11, 1),
    down = false;
  const { get, asked } = await start(
    t,
    (url) => {
      if (down) return new Response("<html>", { status: 503 });
      return pages(many(3))(url);
    },
    { browse: { now: () => time } },
  );
  await get("/api/decks");
  down = true;
  time += 13 * 3600000;
  const old = await get("/api/decks");
  assert.equal(old.status, 200);
  assert.equal(old.body.decks.length, 3);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(asked.length, 2, "it tried to renew");
  const other = await get("/api/decks?q=other");
  assert.deepEqual([other.status, other.body], [502, { error: "source_unavailable" }]);
});

test("crooked and giant answers are an unavailable source", needsDb, async (t) => {
  const bodies = {
    html: () => new Response("<html>not json", { headers: { "content-type": "text/html" } }),
    shape: () => ({ results: "many" }),
    empty: () => null,
    redirect: () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }),
    giant: () => new Response("x".repeat(5000)),
    odd: () => ({
      results: [
        null,
        7,
        {},
        { id: "1", name: "x", size: 100 },
        deck(4, { name: { a: 1 }, colors: null, owner: null, tags: "x" }),
      ],
    }),
  };
  const { get } = await start(t, (url) => bodies[url.searchParams.get("name")](), {
    browse: { line: { maxBytes: 4000 } },
  });
  for (const name of ["html", "shape", "empty", "redirect", "giant"]) {
    const { status, body } = await get(`/api/decks?q=${name}`, { ip: name });
    assert.deepEqual([status, body], [502, { error: "source_unavailable" }], name);
  }
  const odd = await get("/api/decks?q=odd");
  assert.equal(odd.status, 200);
  assert.deepEqual(
    odd.body.decks.map((d) => [d.id, d.by, d.colors]),
    [[4, "", ""]],
  );
});

const whole = (extra = {}, more = []) => ({
  id: 7,
  name: "Seven",
  owner: { username: "someone" },
  deckFormat: 3,
  description: "private thoughts",
  categories: [
    { name: "Commander", isPremier: true, includedInDeck: true },
    { name: "Cut", isPremier: false, includedInDeck: false },
  ],
  deckTags: [{ tag: 115, name: "Dragons" }],
  cards: [
    {
      quantity: 1,
      categories: ["Commander"],
      card: {
        uid: UUID,
        collectorNumber: "12",
        edition: { editioncode: "C17" },
        oracleCard: {
          name: "The Ur-Dragon",
          cmc: 9,
          manaCost: "{4}{W}{U}{B}{R}{G}",
          types: ["Creature"],
          colors: ["White"],
          text: "long",
        },
      },
    },
    { quantity: 1, categories: ["Cut"], card: { oracleCard: {} } },
    ...more,
  ],
  ...extra,
});

test("a deck is asked once for the page and for the table", needsDb, async (t) => {
  let time = Date.UTC(2026, 11, 1),
    value = whole();
  const { get, asked } = await start(t, () => value, { browse: { now: () => time } });
  const opened = await get("/api/decks/7");
  assert.equal(opened.status, 200);
  assert.deepEqual(opened.body.tags, [115]);
  assert.equal(opened.body.cards.length, 1);
  assert.doesNotMatch(JSON.stringify(opened.body), /private thoughts|long/);
  const byLink = await get(`/api/deck?url=${encodeURIComponent("https://archidekt.com/decks/7/seven")}`);
  assert.deepEqual(byLink.body, opened.body);
  assert.equal(asked.length, 1);
  // Brought by its link, a deck changed a minute ago comes as it is now.
  time += 61000;
  value = whole({ name: "Seven, changed" });
  assert.equal((await get("/api/deck?url=archidekt.com/decks/7")).body.name, "Seven, changed");
  assert.equal((await get("/api/decks/7")).body.name, "Seven, changed");
  assert.equal(asked.length, 2);
  for (const bad of ["0", "7a", "-1", "12345678901", "..%2f", ""])
    assert.equal((await get(`/api/decks/${bad}`)).status, 400, bad);
});

test("what the game reads of a deck comes along: its format and its companion", needsDb, async (t) => {
  const cat = {
      quantity: 1,
      categories: [],
      companion: true,
      card: { oracleCard: { name: "Kaheera, the Orphanguard" } },
    },
    { get } = await start(t, () => whole({ deckFormat: 14 }, [cat]));
  const { body } = await get("/api/decks/7");
  assert.equal(body.deckFormat, 14);
  assert.deepEqual(
    body.cards.map((card) => !!card.companion),
    [false, true],
  );
  assert.equal(require("../src/core/archidekt-deck.js").read(body)[1].joins, true);
});

test("a kept deck is asked for again when a search shows that it changed, not before", needsDb, async (t) => {
  let time = Date.UTC(2026, 11, 1, 12);
  const day = 86400000,
    first = Date.UTC(2026, 10, 1),
    dataDir = temp();
  let changed = first;
  const answer = (url) =>
    url.pathname.includes("/v3/")
      ? pages([deck(7, { updatedAt: new Date(changed).toISOString() })])(url)
      : whole({ name: `Changed at ${changed}`, updatedAt: new Date(changed).toISOString() });
  const options = { dataDir, browse: { now: () => time } };
  const one = await start(t, answer, options);
  const decksAsked = (site) => site.asked.filter(({ url }) => !url.pathname.includes("/v3/")).length;
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const search = async (site) => {
    await site.get("/api/decks");
    await settle(); // an old list is shown while the new one comes
  };
  await search(one);
  await one.get("/api/decks/7");
  for (let i = 0; i < 20; i++) {
    time += day;
    await search(one);
    await one.get("/api/decks/7");
  }
  assert.equal(decksAsked(one), 1, "twenty days, and the searches say it is the same");
  changed = time;
  time += day;
  await search(one);
  await one.app.close();

  // What the searches said is still known after the site starts again.
  const two = await start(t, answer, options);
  assert.equal((await two.get("/api/decks/7")).body.name, `Changed at ${first}`, "the copy while it asks");
  await settle();
  assert.equal((await two.get("/api/decks/7")).body.name, `Changed at ${changed}`);
  assert.equal(decksAsked(two), 1);
  // Its author goes on changing it: once every ten minutes is enough.
  changed = time + 60000;
  time += day / 2 + 60000;
  await search(two);
  await two.get("/api/decks/7");
  await settle();
  assert.equal(decksAsked(two), 2);
  await two.get("/api/decks/7");
  assert.equal(decksAsked(two), 2);
  time += 8 * day;
  await two.get("/api/decks/7");
  await settle();
  assert.equal(decksAsked(two), 3, "no search showed it for a week");
});

test("a deck that was closed or taken down is not shown from the copy", needsDb, async (t) => {
  let time = Date.UTC(2026, 11, 1),
    value = whole({ unlisted: true });
  const { get } = await start(t, () => value, { browse: { now: () => time } });
  assert.equal((await get("/api/decks/7")).status, 404);
  assert.equal((await get("/api/deck?url=archidekt.com/decks/7")).status, 200, "who has the link still brings it");
  value = whole();
  time += 61000;
  await get("/api/deck?url=archidekt.com/decks/7");
  assert.equal((await get("/api/decks/7")).status, 200);
  value = new Response("", { status: 404 });
  time += 8 * 86400000; // no search has shown it for a week
  await get("/api/decks/7"); // the old copy, while it asks
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await get("/api/decks/7")).status, 404);
});

test("one visitor cannot take the whole line, and another site cannot use it", needsDb, async (t) => {
  const { get } = await start(t, () => new Promise(() => {}), {
    // Long enough for the third to find both still waiting on a busy computer.
    browse: { holdMs: 400, waitingPerIp: 2, perMinute: 6 },
  });
  const both = [get("/api/decks?q=a"), get("/api/decks?q=b")];
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await get("/api/decks?q=c")).status, 429);
  assert.equal((await get("/api/decks?q=c", { ip: "2.2.2.2" })).status, 202);
  await Promise.all(both);
  assert.equal((await get("/api/decks", { ip: "3.3.3.3", headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  for (let i = 0; i < 3; i++) await get("/api/decks?q=a");
  assert.equal((await get("/api/decks?q=a")).status, 429);
});

test("answers live through a restart, and what is on disk does not say what was searched", needsDb, async (t) => {
  const dataDir = temp();
  let asked = 0;
  const make = () => {
    const archidekt = createArchidekt({
      gapMs: 0,
      fetch: async () => (asked++, Response.json(pages(many(3))(new URL("http://x")))),
    });
    return { archidekt, browse: createBrowse({ archidekt, dataDir }) };
  };
  const res = () => {
    let done;
    const body = new Promise((r) => (done = r));
    return { body, res: { req: {}, once() {}, off() {}, writeHead() {}, end: (b) => done(JSON.parse(b)) } };
  };
  const req = { headers: {}, socket: {} };
  for (let i = 0; i < 2; i++) {
    const { archidekt, browse } = make(),
      r = res();
    await browse.list(req, r.res, new URLSearchParams("q=surprise for maria"));
    assert.equal((await r.body).decks.length, 3);
    browse.stop();
    archidekt.stop();
  }
  assert.equal(asked, 1);
  assert.ok(!fs.readFileSync(path.join(dataDir, "archidekt.db")).includes("surprise"));
});

test("warming asks one thing at a time, only with room, and the rest at calm hours", needsDb, async (t) => {
  let time = Date.UTC(2026, 11, 1, 15);
  const asked = [];
  const archidekt = createArchidekt({
    gapMs: 0,
    now: () => time,
    fetch: async (address) => {
      const url = new URL(address);
      asked.push(url);
      if (url.pathname.includes("/v3/"))
        return Response.json(pages(many(url.searchParams.has("deckFormat") ? 3 : 5, (id) => changes[id]))(url));
      const id = Number(url.pathname.split("/")[3]);
      if (id === 5) return new Response("", { status: 404 });
      return Response.json(whole({ ...deck(id, changes[id]), cards: [] }));
    },
  });
  const changes = {};
  const decksIn = (urls) =>
    urls.filter((url) => !url.pathname.includes("/v3/")).map((url) => url.pathname.split("/")[3]);
  const browse = createBrowse({ archidekt, dataDir: temp(), now: () => time });
  t.after(() => (browse.stop(), archidekt.stop()));
  const tick = async (n) => {
    for (let i = 0; i < n; i++) {
      browse.warmOne();
      await new Promise((r) => setTimeout(r, 2));
      time += 30000;
    }
  };
  await tick(10);
  assert.equal(asked.length, 9, "in the afternoon only what the first screen needs");
  assert.deepEqual(decksIn(asked), ["1", "2", "3", "4", "5"], "and then the most viewed decks on it");
  asked.length = 0;
  time += 60 * 60000;
  await tick(10);
  assert.deepEqual(
    asked.map((url) => url.searchParams.get("orderBy")),
    ["-updatedAt", "-updatedAt"],
    "an hour later only the latest ones are old",
  );
  asked.length = 0;
  time = Date.UTC(2026, 11, 2, 5);
  await tick(20);
  assert.equal(asked.length, 20, "the usual searches at the calm hours");
  await tick(200);
  assert.deepEqual(decksIn(asked), [], "each deck once, and what is gone is not asked again");
  // The next day the lists come again, and of the decks only the one that changed.
  changes[2] = { updatedAt: new Date(time).toISOString() };
  time = Date.UTC(2026, 11, 3, 5);
  asked.length = 0;
  await tick(300);
  assert.deepEqual(decksIn(asked), ["2"]);
  for (let i = 0; i < 4; i++) archidekt.ask(`/busy${i}`);
  const before = asked.length;
  browse.warmOne();
  assert.equal(asked.length, before, "visitors have taken most of the minute");
});

test("decks like one: by its commander and by the cards that say most about it", needsDb, async (t) => {
  const role = (name, oTags, rank, categories = []) => ({
    quantity: 1,
    categories,
    card: { oracleCard: { name, types: ["Creature"], edhrecRank: rank, oTags, colorIdentity: ["Black"] } },
  });
  const opened = (id) => ({
    ...deck(id),
    categories: [{ name: "Commander", isPremier: true, includedInDeck: true }],
    deckTags: [{ tag: 33 }],
    cards: [
      role("Leader", [], 900, ["Commander"]),
      ...Array.from({ length: 5 }, (_, i) => role(`Outlet ${i}`, ["sacrifice outlet-land"], 2000 + i)),
      ...Array.from({ length: 20 }, (_, i) => role(`Staple ${i}`, [], 10 + i)),
    ],
  });
  const { get, asked } = await start(t, (url) => {
    const id = /decks\/(\d+)\/$/.exec(url.pathname)?.[1];
    if (id) return opened(Number(id));
    const name = url.searchParams.get("cardName"),
      by = (n) => ({ owner: { id: n, username: `person ${n}` }, featured: "" });
    if (!name) return pages([deck(500, by(1)), deck(501, by(2))])(url);
    return pages([deck(600, by(3)), deck(700 + Number(name.at(-1)), by(4 + Number(name.at(-1))))])(url);
  });
  const { status, body } = await get("/api/decks/9/similar");
  assert.equal(status, 200);
  // The one with three of the cards comes first; the page never sees how it was found.
  assert.equal(body.decks[0].id, 600);
  assert.equal(body.decks[0].why.cards.length, 3);
  assert.ok(body.decks.some((d) => d.id === 500 && d.why.commander));
  const searches = asked.slice(1, 5).map(({ url }) => url.searchParams);
  assert.equal(searches.filter((q) => q.get("commanderName") === "Leader").length, 1);
  for (const q of searches.filter((q) => q.get("cardName"))) {
    assert.match(q.get("cardName"), /^Outlet/);
    assert.equal(q.get("colors"), "B");
  }
  assert.ok(!("kin" in (await get("/api/decks/9")).body));
  const before = asked.length;
  await get("/api/decks/9/similar");
  assert.ok(asked.length - before <= 3, "only the first ones are read ahead");
});

test("a deck with no picture shows the one its author chose, or the card it is about", needsDb, async (t) => {
  const chosen = "11111111-2222-4333-8444-555555555555",
    fish = "99999999-2222-4333-8444-555555555555";
  const card = (name, uid, quantity, oTags = []) => ({
    quantity,
    categories: [],
    card: { uid, oracleCard: { name, types: ["Creature"], edhrecRank: 5000, oTags } },
  });
  const plain = { featured: "", viewCount: 5 };
  const { get } = await start(t, (url) =>
    /decks\/2\/$/.test(url.pathname)
      ? { ...deck(2, plain), cards: [card("Island", UUID, 18), card("Other", UUID, 2), card("Dandân", fish, 10)] }
      : pages([
          deck(1, {
            ...plain,
            customFeatured: `https://storage.googleapis.com/archidekt-card-images/ons/${chosen}_art_crop.jpg`,
          }),
          deck(2, plain),
          deck(3, { ...plain, customFeatured: `https://storage.googleapis.com/topdekt_storage_bucket/${chosen}.jpg` }),
        ])(url),
  );
  const arts = async () => (await get("/api/decks")).body.decks.map((d) => d.art);
  assert.deepEqual(await arts(), [chosen, "", ""]);
  assert.equal((await get("/api/decks/2")).body.art, fish);
  assert.deepEqual(await arts(), [chosen, fish, ""]);
});
