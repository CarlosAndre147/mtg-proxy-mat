// The service worker: what it keeps, what it opens when the network fails, how one version
// gives way to the next and how it is taken off a browser.
const { test, after } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm");
const { createHash } = require("node:crypto");
const { builtSite } = require("./built-site.cjs");
const { createApp } = require("../server/app.cjs");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/offline/worker.js"), "utf8"),
  REMOVAL = fs.readFileSync(path.join(__dirname, "../src/offline/removal.js"), "utf8"),
  ORIGIN = "https://site.example",
  later = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---- A small site in two versions ---- */

const hashed = (name, text) =>
  name.replace(".", `.${createHash("sha256").update(text).digest("hex").slice(0, 10)}.`);
function site(version) {
  const files = {},
    put = (name, text) => ((files[`/${hashed(name, text)}`] = text), hashed(name, text)),
    style = put("style.css", "same in both"),
    font = put("fonts/letters.woff2", "same font"),
    app = put("app1.js", `version ${version}`),
    played = put("play-horde.js", `rules ${version}`),
    words = put("locales/pt.js", `texts ${version}`),
    page = (text) => `<html><link href="/${style}"><script src="/${app}"></script>${text} ${version}</html>\n`;
  files["/icon.svg"] = `icon ${version}`;
  for (const lang of ["", "/pt"])
    for (const name of ["", "/guide", "/offline"]) files[lang + name || "/"] = page(name || "start");
  files["/img/molds/m15.png"] = `frame ${version}`;
  for (let i = 0; i < 25; i++) files[`/precons/deck-${i}`] = page(`deck ${i}`);
  return {
    files,
    app: `/${app}`,
    style: `/${style}`,
    font: `/${font}`,
    played: `/${played}`,
    build: {
      id: `v${version}`,
      files: [style, app],
      plain: ["icon.svg"],
      used: [font, played],
      tools: { id: `t${version}`, letters: [font], files: ["img/molds/m15.png"] },
      moved: { "old-deck": "deck-1#collector" },
      langs: {
        en: { pages: ["/", "/guide", "/offline"], files: [] },
        pt: { pages: ["/pt", "/pt/guide", "/pt/offline"], files: [words] },
      },
    },
  };
}
const typeOf = (name) => (/\.\w+$/.test(name) ? "text/plain" : "text/html; charset=utf-8");

/* ---- A browser that holds it ---- */

function browser() {
  const stores = new Map(),
    world = {
      site: site(1),
      up: true, // whether the server answers
      net: true, // whether there is a network at all
      asked: [],
      onAsk() {},
      open: [], // pages: each one says which files it is made of
      stuck: false, // the storage never answers
      preload: undefined, // what the browser asked for ahead of the worker
      gone: false,
      ofBrowser: {}, // what is in the cache the browser has of its own
    },
    urlOf = (key) => new URL(typeof key === "string" ? key : key.url, ORIGIN).href,
    bare = (url) => url.split("?")[0];
  function storeOf(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const kept = stores.get(name);
    return {
      async match(key, { ignoreSearch } = {}) {
        if (world.stuck) return new Promise(() => {});
        const url = urlOf(key),
          found = ignoreSearch ? [...kept.keys()].find((k) => bare(k) === bare(url)) : url,
          { body, headers } = kept.get(found) || {};
        return headers && new Response(body, { headers });
      },
      async put(key, response) {
        kept.set(urlOf(key), { body: await response.arrayBuffer(), headers: [...response.headers] });
      },
      delete: async (key) => kept.delete(urlOf(key)),
      keys: async () => [...kept.keys()].map((url) => ({ url })),
    };
  }
  const caches = {
    open: async (name) => (world.stuck ? new Promise(() => {}) : storeOf(name)),
    keys: async () => (world.stuck ? new Promise(() => {}) : [...stores.keys()]),
    delete: async (name) => stores.delete(name),
  };
  async function fetch(what, options = {}) {
    if (options.cache === "force-cache" && world.ofBrowser[urlOf(what)])
      return new Response(world.ofBrowser[urlOf(what)]);
    const url = new URL(urlOf(what)),
      name = url.pathname;
    world.asked.push(url.origin === ORIGIN ? name : url.href);
    world.onAsk(name);
    await later();
    if (!world.net) throw new TypeError("Failed to fetch");
    if (!world.up) return new Response("<h1>Bad gateway</h1>", { status: 502 });
    const text = (await world.answer?.(url)) ?? world.site.files[name];
    return text === undefined
      ? new Response("Not found", { status: 404 })
      : new Response(text, { headers: { "Content-Type": typeOf(name) } });
  }
  // Starts a worker, as a browser does each time it needs one.
  function start(code) {
    const listeners = {},
      queue = {},
      context = {
        caches, fetch, Response, Headers, URL, crypto, clearTimeout, MessageChannel, console,
        // A hundred times faster than the real one.
        setTimeout: (run, ms, ...more) => setTimeout(run, ms / 100, ...more),
        location: new URL(ORIGIN),
        navigator: {
          locks: {
            request: (name, work) => (queue[name] = (queue[name] || Promise.resolve()).catch(() => {}).then(() => work({}))),
          },
        },
        clients: {
          claim: async () => {},
          matchAll: async () =>
            world.open.map((page) => ({
              postMessage(message, [port] = []) {
                if (message.type === "removed") page.removed = true;
                if (message.type === "which-files" && page.files) port.postMessage(page.files);
                if (port) later(5).then(() => port.close());
              },
            })),
        },
        registration: { unregister: async () => (world.gone = true) },
        skipWaiting() {},
        addEventListener: (type, then) => (listeners[type] = then),
      };
    vm.runInNewContext(code, context);
    const fire = async (type, more = {}) => {
      const waits = [];
      listeners[type]?.({ waitUntil: (work) => waits.push(work), ...more });
      await Promise.all(waits);
    };
    return {
      fire,
      install: () => fire("install"),
      settle: (used) => fire("message", { data: { type: "settle", used } }),
      tools: (symbols = []) => fire("message", { data: { type: "tools", symbols } }),
      // Null when the request goes on as if there was no worker.
      async open(address, { mode = "navigate", method = "GET", cache = "default" } = {}) {
        let answer = null;
        const waits = [];
        listeners.fetch({
          request: { url: urlOf(address), method, mode, cache, headers: new Headers() },
          preloadResponse: world.preload,
          respondWith: (work) => (answer = work),
          waitUntil: (work) => waits.push(work),
        });
        const response = await answer;
        await Promise.all(waits);
        const to = response?.headers.get("Location");
        return response && { status: response.status, text: await response.text(), ...(to && { to }) };
      },
    };
  }
  const worker = (made = world.site) =>
    start(SOURCE.replace("const BUILD = {};", () => `const BUILD = ${JSON.stringify(made.build)};`));
  return {
    world,
    start,
    worker,
    stores,
    languages: (list) => storeOf("proxy-mat-offline-state").put("/languages", new Response(JSON.stringify(list))),
  };
}
const versionIn = ({ text }) => /(\d)<\/html>/.exec(text)[1];

test("without a network the kept pages open, in the language of the person", async () => {
  const { world, worker, languages } = browser();
  await languages(["pt"]);
  const it = worker();
  await it.install();
  world.net = false;
  assert.match((await it.open("/pt/guide?q=x")).text, /guide 1/);
  assert.match((await it.open("/pt")).text, /start 1/);
  assert.match((await it.open("/")).text, /start 1/, "it sends people to the page in their language");
  assert.equal((await it.open(world.site.app, { mode: "no-cors" })).text, "version 1");
  assert.equal((await it.open("/icon.svg", { mode: "no-cors" })).text, "icon 1");
  for (const address of ["/pt/precons/any-deck", "/fr/guide", "/guide"]) {
    const answer = await it.open(address);
    assert.equal(answer.status, 503, address);
    assert.match(answer.text, /^<html data-kept>.*offline 1/);
  }
});

test("a language used later is kept on the next page, without the rest being asked for again", async () => {
  const { world, worker, languages } = browser();
  const it = worker();
  await it.install();
  world.asked.length = 0;
  await languages(["pt", "en"]);
  await it.settle();
  assert.ok(!world.asked.includes(world.site.app));
  world.net = false;
  assert.match((await it.open("/pt/guide")).text, /guide 1/);
  assert.match((await it.open("/guide")).text, /guide 1/);
});

test("with a network, pages come from it and what is private never passes through", async () => {
  const { world, worker } = browser();
  const it = worker();
  await it.install();
  world.site = site(2);
  assert.match((await it.open("/guide")).text, /guide 2/);
  assert.equal((await it.open("/none")).status, 404);
  for (const [address, options] of [
    ["/api/account", { mode: "cors" }],
    ["/api/account/decks/x", { mode: "cors" }],
    ["/api/account/sign-in", {}],
    ["/stats", {}],
    ["/guide.md", {}],
    ["https://api.scryfall.com/cards/x", { mode: "cors" }],
    ["/api/links", { method: "POST", mode: "cors" }],
  ])
    assert.equal(await it.open(address, options), null, address);
});

test("a server that is out does not hide what is kept, nor a stuck storage what the server has", async () => {
  const { world, worker, stores } = browser();
  const it = worker();
  await it.install();
  world.up = false;
  assert.match((await it.open("/guide")).text, /guide 1/);
  assert.equal((await it.open("/precons/x")).status, 503);
  // Nor does the storage of the browser, stuck, hide what the server has.
  world.up = true;
  world.stuck = true;
  assert.match((await it.open("/guide")).text, /guide 1/);
  assert.equal((await it.open(world.site.app, { mode: "no-cors" })).text, "version 1");
  assert.ok(stores.size);
});

test("a page that comes from here says so, and one from the network does not", async () => {
  const { world, worker } = browser();
  const it = worker();
  await it.install();
  assert.doesNotMatch((await it.open("/guide")).text, /data-kept/);
  world.net = false;
  assert.match((await it.open("/guide")).text, /^<html data-kept>/);
});

test("the precons opened last open again, also after a new version, and the older ones give way", async () => {
  const { world, worker, stores } = browser();
  await worker().install();
  const first = worker();
  for (let i = 0; i < 25; i++) await first.open(`/precons/deck-${i}`);
  world.net = false;
  assert.match((await first.open("/precons/deck-24")).text, /deck 24 1/);
  assert.match((await first.open("/precons/deck-5")).text, /deck 5 1/);
  assert.equal((await first.open("/precons/deck-4")).status, 503);
  // Published again, with one of them gone.
  world.net = true;
  world.site = site(2);
  delete world.site.files["/precons/deck-5"];
  const second = worker();
  await second.install();
  await second.settle();
  world.net = false;
  assert.match((await second.open("/precons/deck-24")).text, /deck 24 2/);
  assert.equal((await second.open("/precons/deck-5")).status, 503);
  const list = JSON.parse(Buffer.from(stores.get("proxy-mat-offline-state").get(`${ORIGIN}/visited`).body));
  assert.deepEqual([list.length, list[0]], [19, "/precons/deck-24"]);
});

test("a precon of a version that is not kept yet is not mixed with this one", async () => {
  const { world, worker, stores } = browser();
  const it = worker();
  await it.install();
  world.site = site(2);
  assert.match((await it.open("/precons/deck-1")).text, /deck 1 2/);
  assert.ok(!stores.get("proxy-mat-offline-pages-v1").has(`${ORIGIN}/precons/deck-1`));
});

test("without a network, an old address leads where the server would send it", async () => {
  const { world, worker, languages } = browser();
  await languages(["pt", "en"]);
  const it = worker();
  await it.install();
  await it.open("/precons/deck-1");
  world.net = false;
  for (const [from, to] of [
    ["/precons/old-deck", "/precons/deck-1#collector"],
    ["/precons/deck-1.html?q=x", "/precons/deck-1?q=x"],
    ["/pt/guide/", "/pt/guide"],
    ["/pt/index.html", "/pt"],
    ["/index", "/"],
  ])
    assert.deepEqual(await it.open(from), { status: 302, text: "", to: ORIGIN + to }, from);
  assert.equal((await it.open("/pt/precons/old-deck")).status, 503, "the page it leads to is not kept");
});

test("what draws a changed card is kept once, and again when it changes", async () => {
  const { world, worker } = browser(),
    symbol = "https://svgs.scryfall.io/card-symbols/T.svg",
    frame = () => world.asked.filter((name) => name === "/img/molds/m15.png").length;
  const it = worker();
  await it.install();
  world.answer = (url) => (url.href === symbol ? "tap" : undefined);
  await it.tools([symbol, "https://elsewhere.example/x.svg"]);
  await it.tools([symbol]);
  assert.equal(frame(), 1);
  assert.ok(!world.asked.includes("https://elsewhere.example/x.svg"));
  assert.ok(!world.asked.includes(world.site.played), "a way of playing waits until somebody plays it");
  world.net = false;
  for (const [address, text] of [
    ["/img/molds/m15.png", "frame 1"],
    [world.site.font, "same font"],
    [symbol, "tap"],
  ])
    assert.equal((await it.open(address, { mode: "cors" })).text, text);
  world.net = true;
  world.site = site(2);
  const next = worker();
  await next.install();
  await next.tools([symbol]);
  world.net = false;
  assert.equal((await next.open("/img/molds/m15.png", { mode: "cors" })).text, "frame 2");
});

test("a way of playing goes on opening after a new version, for who has played it", async () => {
  for (const isPlayed of [true, false]) {
    const { world, worker } = browser(),
      open = (it) => it.open(world.site.played, { mode: "no-cors" });
    const it = worker();
    await it.install();
    if (isPlayed) await open(it);
    world.site = site(2);
    const next = worker();
    await next.install();
    world.net = false;
    if (isPlayed) assert.equal((await open(next)).text, "rules 2");
    else await assert.rejects(open(next));
  }
});

test("what was used before the worker was here is kept as soon as it is", async () => {
  const { world, worker, stores } = browser(),
    it = worker();
  await it.install();
  await it.settle([world.site.played, "/precons-list.json", "/api/account", world.site.app]);
  world.net = false;
  assert.equal((await it.open(world.site.played, { mode: "no-cors" })).text, "rules 1");
  assert.ok(![...stores.get("proxy-mat-offline-files").keys()].some((url) => /list|api/.test(url)));
});

test("a scan does not wait for a network that does not answer, when a larger one is kept", async () => {
  const { world, worker, stores } = browser();
  const it = worker();
  await it.install();
  const scan = (size, id) => `https://cards.scryfall.io/${size}/front/a/1/${id}.jpg`;
  stores.set(
    "proxy-mat-offline-pictures",
    new Map([[scan("large", "a1"), { body: Buffer.from("large scan"), headers: [["Content-Type", "image/jpeg"]] }]]),
  );
  let come;
  world.answer = () => new Promise((resolve) => (come = resolve));
  assert.equal((await it.open(scan("normal", "a1"), { mode: "no-cors" })).text, "large scan");
  const late = it.open(scan("normal", "b2"), { mode: "no-cors" });
  await new Promise((resolve) => setTimeout(resolve, 60));
  come("late scan");
  assert.equal((await late).text, "late scan");
});

test("an icon does not wait for a network that does not answer", async () => {
  const { world, worker } = browser();
  const it = worker();
  await it.install();
  world.answer = () => new Promise(() => {});
  assert.equal((await it.open("/icon.svg", { mode: "no-cors" })).text, "icon 1");
});

test("a sign-in the browser asked for ahead is not asked for twice", async () => {
  const { world, worker } = browser();
  const it = worker();
  await it.install();
  for (const address of ["/api/account/callback?code=x&state=y", "/stats", "/site.zip"]) {
    world.preload = Promise.resolve(new Response("came ahead"));
    world.asked.length = 0;
    assert.equal((await it.open(address)).text, "came ahead");
    assert.deepEqual(world.asked, []);
  }
});

test("a slow network gives way to what is kept, and every request ends", async () => {
  const { world, worker } = browser();
  const it = worker();
  await it.install();
  world.preload = new Promise(() => {});
  world.site = site(2);
  assert.match((await it.open("/guide")).text, /guide 1/);
  // With nothing kept and nothing that answers, it is asked for again without the worker.
  world.site.files["/precons/x"] = "<html>x 2</html>";
  assert.match((await it.open("/precons/x")).text, /x 2/);
  world.stuck = true;
  assert.match((await it.open("/guide")).text, /guide 2/);
});

test("whatever the moment a new version is published, no page is kept with files of another", async () => {
  const total = 14;
  let whole = 0;
  for (let moment = 0; moment <= total; moment++) {
    const { world, worker, stores, languages } = browser();
    await languages(["pt"]);
    const first = worker();
    let n = 0;
    world.onAsk = () => {
      if (++n > moment) world.site = site(2);
    };
    const isKept = await first.install().then(
      () => true,
      () => false,
    );
    whole += isKept;
    const pages = stores.get("proxy-mat-offline-pages-v1");
    assert.equal(!!pages?.has(`${ORIGIN}/whole`), isKept);
    for (const [url, { body }] of pages || [])
      if (/html/.test(Buffer.from(body))) assert.equal(versionIn({ text: Buffer.from(body).toString() }), "1", url);
    // The browser finds the new one and goes on from there.
    world.site = site(2);
    const second = worker();
    await second.install();
    world.net = false;
    assert.equal(versionIn(await second.open("/pt/guide")), "2");
    assert.equal((await second.open(world.site.app, { mode: "no-cors" })).text, "version 2");
  }
  assert.ok(whole > 0 && whole < total, "some moments come before the end and some after");
});

test("a page left open keeps the files of its version until it is closed", async () => {
  const { world, worker, stores } = browser(),
    old = world.site;
  await worker().install();
  world.site = site(2);
  const it = worker();
  await it.install();
  world.net = false;
  const oldFile = () => it.open(old.app, { mode: "no-cors" });
  world.open = [{ files: [old.app.slice(1), old.style.slice(1)] }, { files: [world.site.app.slice(1)] }];
  await it.settle();
  assert.equal((await oldFile()).text, "version 1");
  assert.equal(versionIn(await it.open("/guide")), "2", "a page opened now is of the new one");
  // One that does not answer may be of any version.
  world.open = [{ files: null }];
  await it.settle();
  assert.equal((await oldFile()).text, "version 1");
  world.open = [{ files: [world.site.app.slice(1)] }];
  await it.settle();
  assert.ok(![...stores.keys()].includes("proxy-mat-offline-pages-v1"));
  assert.ok(!stores.get("proxy-mat-offline-files").has(ORIGIN + old.app));
  assert.ok(stores.get("proxy-mat-offline-files").has(ORIGIN + world.site.style));
});

test("a deploy that is undone brings its version back to the front", async () => {
  const { world, worker } = browser();
  await worker().install();
  for (const number of [2, 1]) {
    world.site = site(number);
    const it = worker();
    await it.install();
    // An older worker that is still running does not take the place of the new one.
    await worker(site(3 - number)).settle().catch(() => {});
    world.net = false;
    assert.equal(versionIn(await it.open("/guide")), String(number));
    world.net = true;
  }
});

test("an answer that is not the file asked for is never kept", async () => {
  const { world, worker, stores } = browser();
  world.answer = (url) => (url.pathname === world.site.app ? "<html>Welcome to the hotel</html>" : undefined);
  await assert.rejects(worker().install());
  assert.ok(!stores.get("proxy-mat-offline-pages-v1")?.has(`${ORIGIN}/whole`));
  world.answer = null;
  const it = worker();
  await it.install();
  // Kept when it is used, after the same check.
  world.answer = (url) => (url.pathname === world.site.font ? "other letters" : undefined);
  await it.open(world.site.font, { mode: "cors" });
  assert.ok(!stores.get("proxy-mat-offline-files").has(ORIGIN + world.site.font));
  world.answer = null;
  await it.open(world.site.font, { mode: "cors" });
  world.net = false;
  assert.equal((await it.open(world.site.font, { mode: "cors" })).text, "same font");
});

test("the large scan of a deck serves where a smaller one was asked for", async () => {
  const { world, worker, stores } = browser(),
    scan = (size, id = "a1", stamp = "1") => `https://cards.scryfall.io/${size}/front/a/1/${id}.jpg?${stamp}`;
  const it = worker();
  await it.install();
  stores.set(
    "proxy-mat-offline-pictures",
    new Map([[scan("large"), { body: Buffer.from("large scan"), headers: [["Content-Type", "image/jpeg"]] }]]),
  );
  world.answer = (url) => (url.host === "cards.scryfall.io" ? "from Scryfall" : undefined);
  assert.equal((await it.open(scan("normal"), { mode: "no-cors" })).text, "from Scryfall");
  world.net = false;
  for (const size of ["large", "normal", "small"])
    assert.equal((await it.open(scan(size), { mode: "no-cors" })).text, "large scan", size);
  assert.equal((await it.open(scan("normal", "a1", "2"), { mode: "no-cors" })).text, "large scan");
  assert.equal((await it.open(scan("normal", "b2"), { mode: "no-cors" })).status, 0);
  // One that is not kept may still be with the browser, in the size the page showed.
  world.ofBrowser[scan("normal", "b2")] = "smaller";
  assert.equal((await it.open(scan("large", "b2"), { mode: "cors" })).text, "smaller");
  assert.equal(await it.open(scan("large"), { mode: "no-cors", cache: "no-store" }), null, "a question to Scryfall itself");
});

test("the removal erases the copies, tells the pages and takes itself away", async () => {
  const { world, worker, start, stores } = browser();
  await worker().install();
  stores.set("proxy-mat-answers", new Map());
  world.open = [{ files: [] }];
  const it = start(REMOVAL);
  await it.fire("install");
  await it.fire("activate");
  assert.deepEqual([...stores.keys()], ["proxy-mat-answers"]);
  assert.ok(world.gone);
  assert.ok(world.open[0].removed);
});

/* ---- The real one ---- */

const buildOf = (out) => {
  const [, json] = /BUILD=(\{"files".*?"id":"\w+"\})/.exec(fs.readFileSync(path.join(out, "sw.js"), "utf8"));
  return JSON.parse(json);
};
const fileOf = (address) => (address === "/" ? "index.html" : `${address.slice(1)}.html`);

test("the published worker names every file its pages need", () => {
  const out = builtSite(),
    build = buildOf(out),
    whenUsed = /^(?:covers|data|img\/(?:molds|custom-cards|play|rule-30cm))\b/;
  assert.equal(Object.keys(build.langs).length, 8);
  const sitemap = fs.readFileSync(path.join(out, "sitemap.xml"), "utf8");
  assert.doesNotMatch(sitemap, /\/offline</);
  for (const [lang, { pages, files }] of Object.entries(build.langs)) {
    const known = new Set([...build.files, ...build.plain, ...build.used, ...files]);
    for (const name of [...build.files, ...build.used, ...files]) {
      const hash = createHash("sha256").update(fs.readFileSync(path.join(out, name))).digest("hex");
      assert.ok(name.includes(`.${hash.slice(0, 10)}.`), name);
    }
    for (const address of pages) {
      const html = fs.readFileSync(path.join(out, fileOf(address)), "utf8");
      if (address.endsWith("/offline")) assert.match(html, /noindex/);
      for (const [, name] of html.matchAll(/<(?:script|link|img)\b[^>]*\s(?:src|href)="\/?([\w./-]+\.\w+)"/g))
        if (!/\.md$/.test(name)) assert.ok(known.has(name) || whenUsed.test(name), `${lang} ${address}: ${name}`);
    }
  }
  // A way of playing is kept once somebody has played it, with its pictures, and not before.
  const ofModes = (name) => /^(?:play-\w+\.|img\/modes\/)/.test(name);
  assert.ok(!build.files.some(ofModes) && !build.tools.letters.some(ofModes));
  for (const [, name] of fs
    .readFileSync(path.join(out, build.used.find((name) => /^play-modes\..*css$/.test(name))), "utf8")
    .matchAll(/url\(\/(img\/modes\/[^)]+)\)/g))
    assert.ok(build.used.includes(name), name);
  assert.deepEqual(
    [...build.files, ...build.plain, ...build.used, ...build.tools.files].filter((name) => name.endsWith(".gz")),
    [],
  );
  // What the scripts load later on.
  for (const part of ["vendor/jspdf", "load-worker."])
    assert.ok(build.files.some((name) => name.startsWith(part)), part);
  // A precon is kept when it is opened, and only if nothing it names is missing here.
  const known = new Set([...build.files, ...build.used, ...build.langs.pt.files]);
  for (const name of ["heavenly-inferno", "deck", "duel-decks"]) {
    const html = fs.readFileSync(path.join(out, "pt/precons", `${name}.html`), "utf8"),
      named = html.match(/[\w./-]+\.[0-9a-f]{10}\.(?:js|css|woff2)\b/g);
    assert.deepEqual(named.filter((file) => !known.has(file.replace(/^\//, ""))), [], name);
  }
  assert.ok(build.langs.ru.files.some((name) => name.startsWith("locales/ru.")));
  assert.ok(!build.langs.pt.files.some((name) => name.startsWith("locales/")));
});

const apps = [];
after(() => Promise.all(apps.map((app) => app.close())));
test("nothing between the server and the browser may keep the worker, and OFFLINE=0 replaces it", async () => {
  const root = builtSite();
  for (const offline of [true, false]) {
    const app = createApp({ root, offline, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "offline-data-")) });
    apps.push(app);
    await new Promise((ready) => app.server.listen(0, "127.0.0.1", ready));
    const answer = await fetch(`http://127.0.0.1:${app.server.address().port}/sw.js`);
    assert.equal(answer.headers.get("cache-control"), "no-store");
    assert.match(answer.headers.get("content-type"), /javascript/);
    assert.equal(/unregister\(\)/.test(await answer.text()), !offline);
  }
});
