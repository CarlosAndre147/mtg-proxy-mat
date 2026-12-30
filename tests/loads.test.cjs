// The decks and PDFs on their way: what is written down, who works on it, and the
// worker that goes on with it while another page is open.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { builtSite } = require("./built-site.cjs");

const read = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8"),
  source = read("core/loads.js"),
  later = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

// One browser: the tabs share what is stored and the locks.
function browser() {
  const kept = new Map(),
    tabs = new Set(),
    queues = new Map();
  function storageOf(tab) {
    const change = (key, value) => {
      const oldValue = kept.get(key) ?? null;
      if (value === null) kept.delete(key);
      else kept.set(key, value);
      if (oldValue !== value)
        for (const other of tabs)
          if (other !== tab) other.fire("storage", { key, oldValue, newValue: value });
    };
    return new Proxy(
      {
        getItem: (key) => kept.get(key) ?? null,
        setItem: (key, value) => change(key, String(value)),
        removeItem: (key) => change(key, null),
      },
      {
        ownKeys: () => [...kept.keys()],
        getOwnPropertyDescriptor: (_, key) => ({ value: kept.get(key), enumerable: true, configurable: true }),
      },
    );
  }
  async function request(name, options, work) {
    const queue = queues.get(name) || [];
    if (queue.length && options.ifAvailable) return work(null);
    queues.set(name, queue);
    await new Promise((mine) => {
      queue.push(mine);
      if (queue.length === 1) mine();
    });
    try {
      return await work({ name });
    } finally {
      queue.shift();
      queue[0]?.();
    }
  }
  function open({ hasFocus = true } = {}) {
    const listeners = {},
      tab = {
        fire: (type, event) => (listeners[type] || []).forEach((then) => then(event)),
        close() {
          tab.fire("pagehide", {});
          tabs.delete(tab);
        },
      },
      ctx = vm.createContext({
        addEventListener: (type, then) => (listeners[type] ||= []).push(then),
        crypto,
        navigator: { locks: { request } },
        localStorage: storageOf(tab),
        document: { dispatchEvent() {}, hasFocus: () => hasFocus },
        CustomEvent,
        AbortController,
        setTimeout,
        clearTimeout,
      });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    tabs.add(tab);
    return Object.assign(tab, { loads: ctx.Loads });
  }
  return { open, kept };
}
const DECK = { kind: "deck", ask: { type: "archidekt", number: "12" } };

test("a load outlives the page that asked for it, with how far it came", () => {
  const { open } = browser(),
    first = open(),
    { id } = first.loads.add({ ...DECK, title: "Elves" });
  first.loads.step(id, 0.4);
  first.close();
  const [load] = open().loads.list();
  assert.deepEqual([load.id, load.title, load.state, load.done], [id, "Elves", "going", 0.4]);
});

test("how far it came never goes back, here or in another tab", async () => {
  const { open } = browser(),
    here = open(),
    there = open(),
    { id } = here.loads.add(DECK);
  here.loads.step(id, 0.6);
  here.loads.step(id, 0.2);
  assert.equal(here.loads.get(id).done, 0.6);
  await later(350);
  assert.equal(there.loads.get(id).done, 0.6);
  there.loads.step(id, 0.3);
  assert.equal(there.loads.get(id).done, 0.6);
});

test("two tabs never work on the same load, and closing one hands it over", async () => {
  const { open } = browser(),
    here = open(),
    there = open(),
    { id } = here.loads.add(DECK),
    done = [];
  const working = here.loads.hold(id, () => new Promise(() => done.push("here")));
  await later();
  assert.equal(await there.loads.hold(id, () => done.push("there")), false);
  there.loads.whenFree(id, () => there.loads.hold(id, async () => done.push("there")));
  await later();
  assert.deepEqual(done, ["here"]);
  here.close();
  assert.equal(await working, true);
  await later(200);
  assert.deepEqual(done, ["here", "there"]);
});

test("once its deck is saved it is gone everywhere, and nobody takes it again", async () => {
  const { open, kept } = browser(),
    here = open(),
    there = open(),
    seen = [],
    { id } = here.loads.add(DECK);
  there.loads.watch((load, before) => seen.push(load?.state || before.state));
  here.loads.end(id, "landed");
  assert.deepEqual(seen, ["landed"]);
  assert.equal(there.loads.list().length, 0);
  assert.equal(await there.loads.hold(id, () => assert.fail("it was over")), false);
  assert.equal(kept.size, 0);
});

test("asked for again, one that failed starts over in its place", () => {
  const { loads } = browser().open(),
    { id } = loads.add(DECK);
  loads.change(id, { state: "failed", error: { key: "err.net" } });
  loads.add({ ...DECK, ask: { type: "archidekt", number: "13" } });
  assert.equal(loads.list().length, 2);
  loads.add(DECK);
  assert.deepEqual(
    Array.from(loads.list(), (l) => [l.ask.number, l.state]),
    [["13", "going"], ["12", "going"]],
  );
});

test("a load asked for in another window goes to the table in use", () => {
  const { open } = browser(),
    aside = open({ hasFocus: false }),
    used = open(),
    { id } = used.loads.add(DECK);
  assert.equal(used.loads.isForHere(id), true);
  assert.equal(aside.loads.isForHere(id), false);
  // Opened later, a page takes what it finds.
  assert.equal(open({ hasFocus: false }).loads.isForHere(id), true);
});

test("what nobody came back for is forgotten: a deck in a week, a PDF in a day", () => {
  const { open } = browser(),
    { loads } = open(),
    day = 864e5;
  loads.add({ ...DECK, title: "old", at: Date.now() - 8 * day });
  loads.add({ ...DECK, title: "new", at: Date.now() - 6 * day });
  loads.add({ kind: "pdf", title: "old", at: Date.now() - 2 * day });
  assert.deepEqual(Array.from(open().loads.list(), (l) => l.title), ["new"]);
});

test("the decks on their way are counted beside the ones on the table", () => {
  const { loads } = browser().open(),
    { id } = loads.add(DECK);
  loads.add({ kind: "deck", n: 3, title: "a file" });
  loads.add({ kind: "pdf", title: "sheets" });
  assert.equal(loads.waiting(), 4);
  assert.equal(loads.waiting([id]), 3);
});

function answers() {
  const kept = new Map(),
    asked = [];
  const ctx = vm.createContext({
    crypto,
    TextEncoder,
    caches: {
      open: async () => ({
        match: async (name) => kept.get(name)?.clone(),
        put: async (name, answer) => kept.set(name, answer),
      }),
    },
    fetch: async (url, opts) => {
      asked.push(url);
      return new Response(url + (opts?.body || ""), { status: /missing/.test(url) ? 404 : 200 });
    },
  });
  vm.runInContext(read("app/answers.js"), ctx);
  return { ask: ctx.Answers.ask, during: ctx.Answers.during, asked };
}

test("while a load runs, what was answered is not asked for again", async () => {
  const { ask, during, asked } = answers(),
    text = async (...of) => (await ask(...of)).text();
  await during(async () => {
    assert.equal(await text("/cards", { body: "a" }), "/cardsa");
    await later();
    assert.equal(await text("/cards", { body: "a" }), "/cardsa");
    assert.equal(await text("/cards", { body: "b" }), "/cardsb");
    await text("/missing");
    await later();
    await text("/missing");
  });
  assert.deepEqual(asked, ["/cards", "/cards", "/missing", "/missing"]);
  await ask("/cards", { body: "a" });
  assert.equal(asked.length, 5);
});

test("the bar goes on from what another page did", () => {
  const network = read("app/network.js"),
    from = network.indexOf("let loadTrack"),
    ctx = vm.createContext({ setStatus() {} });
  vm.runInContext(network.slice(from, network.indexOf("// `again` is what solves")), ctx);
  const run = (code) => vm.runInContext(code, ctx),
    steps = [];
  ctx.step = (done) => steps.push(Number(done.toFixed(2)));
  run("loadTrack = { from: 0, to: 1, done: 0.5, base: 0.5, step }; trackLoad(0); trackLoad(0.5); trackLoad(0.2); trackLoad(1)");
  assert.deepEqual(steps, [0.5, 0.75, 0.75, 1]);
  run("loadTrack = { from: 0, to: 0.05, done: 0.4, step }; trackLoad(1)");
  assert.equal(steps.at(-1), 0.4);
});

/* ---- The worker, as it is published ---- */

const elf = (lang, more = {}) => ({
  id: "elf-" + lang,
  oracle_id: "elf",
  name: "Llanowar Elves",
  lang,
  set: "tst",
  set_name: "Test",
  collector_number: "1",
  layout: "normal",
  frame: "2015",
  released_at: "2020-01-01",
  type_line: "Creature — Elf Druid",
  oracle_text: "{T}: Add {G}.",
  image_status: "highres_scan",
  finishes: ["nonfoil"],
  games: ["paper"],
  image_uris: { large: `https://cards.scryfall.io/large/${lang}.jpg` },
  ...more,
});
async function runWorker(load) {
  const html = fs.readFileSync(path.join(builtSite(), "index.html"), "utf8"),
    file = html.match(/data-worker="\/([^"]+)"/)[1],
    said = [],
    asked = [];
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    crypto,
    TextEncoder,
    URL,
    URLSearchParams,
    AbortSignal,
    AbortController,
    Response,
    DOMException,
    performance,
    navigator: { onLine: true },
    location: { origin: "https://site.test", href: "https://site.test/x.js" },
    addEventListener() {},
    setTimeout,
    clearTimeout,
    setInterval() {},
    queueMicrotask,
    postMessage: (message) => said.push(message),
    fetch: async (url, opts) => {
      asked.push(String(url));
      if (/api\/cards\/printings/.test(url)) {
        const { lang } = JSON.parse(opts.body);
        return Response.json({ data: lang === "en" ? [elf("en")] : [], missing: [] });
      }
      if (/No.{1,3}Such/.test(url)) return new Response("", { status: 404 });
      if (/api\/cards/.test(url)) return Response.json({ data: [elf("en")], not_found: [], has_more: false });
      if (/pollinations/.test(url)) return Response.json({ choices: [{ message: { content: "Elfos" } }] });
      if (/magicthegathering/.test(url)) return Response.json({ cards: [] });
      if (/api\//.test(url)) return new Response("", { status: 404 });
      return new Response("picture");
    },
  });
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(path.join(builtSite(), file), "utf8"), ctx);
  await ctx.onmessage({ data: { load: { kind: "deck", done: 0, ...load } } });
  return { said, asked, types: [...new Set(said.map((m) => m.type))] };
}
const LIST = { ask: { type: "list", text: "4 Llanowar Elves" } },
  AS_USUAL = { version: "source", translator: "ai", lands: "all", tokens: false, sideboard: true, maybeboard: false };

test("the worker brings what the table needs of a list", async () => {
  const { said, types, asked } = await runWorker({ ...LIST, options: { ...AS_USUAL, language: "en" } });
  assert.deepEqual(types.filter((type) => type !== "step"), ["about", "ready"], JSON.stringify(said.at(-1)));
  assert.equal(said.find((m) => m.art).art, "https://cards.scryfall.io/small/en.jpg");
  assert.equal(said.filter((m) => m.type === "step").at(-1).done, 1);
  assert.ok(!asked.some((url) => /pollinations/.test(url)));
});

test("a list that opens with a card nobody knows still shows one of the others", async () => {
  const { said } = await runWorker({ ask: { type: "list", text: "1 No Such Card\n4 Llanowar Elves" }, options: { ...AS_USUAL, language: "en" } });
  assert.equal(said.at(-1).type, "ready");
  assert.equal(said.find((m) => m.art).art, "https://cards.scryfall.io/small/en.jpg");
  const { said: none } = await runWorker({ ask: { type: "list", text: "1 No Such Card" }, options: { ...AS_USUAL, language: "en" } });
  assert.ok(!none.some((m) => m.art), "and one with no card at all has no picture");
});

test("in another language it brings the words and the scan too, and leaves the painting", async () => {
  const { said, types, asked } = await runWorker({ ...LIST, options: { ...AS_USUAL, language: "pt" } });
  assert.deepEqual(types.filter((type) => type !== "step"), ["about", "ready"], JSON.stringify(said.at(-1)));
  assert.equal(said.filter((m) => m.type === "step").at(-1).done, 0.5);
  assert.ok(asked.some((url) => /pollinations/.test(url)));
  assert.ok(asked.some((url) => /large\/en\.jpg/.test(url)));
});

test("a deck that is not there fails with its reason, to be read on any page", async () => {
  const { said } = await runWorker({ ask: DECK.ask, options: { ...AS_USUAL, language: "en" } });
  assert.deepEqual({ ...said.at(-1) }, { type: "failed", key: "src.notFound", isLost: false });
});

test("every page of the site has the notice, with the way to the table in its language", () => {
  const out = builtSite(),
    page = (name) => fs.readFileSync(path.join(out, name), "utf8"),
    worker = page("index.html").match(/data-worker="([^"]+)"/)[1];
  for (const [name, home] of [["about.html", "/"], ["pt/about.html", "/pt"], ["ja/guide.html", "/ja"]]) {
    const html = page(name),
      tag = html.match(/<section[^>]*\bid="loads"[^>]*>/)[0];
    assert.match(tag, /hidden/);
    assert.ok(tag.includes(`data-worker="${worker}"`), name);
    assert.ok(tag.includes(`data-home="${home}"`), `${name}: ${tag}`);
    // It is there from the first paint: nothing of it waits for a file.
    assert.ok(html.indexOf("window.Loads") < html.indexOf("<main"), name);
  }
});

test("a deck asked for to be played has a game of its own and is not on its way to the table", () => {
  const { loads: Loads } = browser().open(),
    ask = { type: "precon", fileName: "EndlessPunishment_DSC" },
    one = Loads.toPlay(ask, "horde");
  assert.equal(Loads.addressOf(one), `#play=horde&deck=${one.id}`);
  assert.equal(Loads.toPlay({ ...ask }).id, one.id, "asked again, it is the same game");
  assert.equal(Loads.addressOf(Loads.get(one.id)), `#play&deck=${one.id}`);
  assert.notEqual(Loads.toPlay({ type: "list", text: "1 Sol Ring" }).id, Loads.toPlay({ type: "list", text: "2 Sol Ring" }).id);
  assert.equal(Loads.waiting(), 0);
  Loads.add({ kind: "deck", ask });
  assert.equal(Loads.waiting(), 1, "the same precon to be printed is another thing");
  assert.equal(Loads.forGame({ lands: "none", tokens: true }).lands, "all");
});
